import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../ui/styles.css';
import { createRuleFromLog, isPreviewTruncated } from '../services/RuleFactory';
import { StorageService } from '../services/StorageService';
import { openOrReuseExtensionPage } from '../shared/extensionPages';
import { prettyJsonPreview } from '../shared/jsonBody';
import { actionLabel } from '../shared/ruleActions';
import type { RequestLogEntry, StudioSettings } from '../shared/types';
import { CopyButton, MethodBadge, statusClass } from '../ui/components';

const storage = new StorageService();

type ResultFilter = 'all' | RequestLogEntry['result'];

const RESULT_LABELS: Record<RequestLogEntry['result'], string> = {
  matched: 'Matched',
  fulfilled: 'Modified',
  continued: 'Passed through',
  blocked: 'Blocked',
  discovered: 'Discovered',
  error: 'Error'
};
const LEGEND: RequestLogEntry['result'][] = ['fulfilled', 'continued', 'blocked', 'discovered', 'error'];
// Rendering a multi-megabyte <pre> is slow; show this much and offer Copy for the rest.
const MAX_DISPLAY_CHARS = 200_000;

function Studio() {
  const [logs, setLogs] = useState<RequestLogEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all');
  const [ruleFilter, setRuleFilter] = useState(() => new URLSearchParams(window.location.search).get('ruleId') ?? undefined);
  const [settings, setSettings] = useState<StudioSettings>({ discoverEnabled: false });

  useEffect(() => {
    void load();

    const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName === 'local' && changes.logs) {
        setLogs(changes.logs.newValue ?? []);
      }
      if (areaName === 'local' && changes.studioSettings) {
        setSettings(changes.studioSettings.newValue ?? { discoverEnabled: false });
      }
    };

    chrome.storage.onChanged.addListener(listener);
    return () => {
      chrome.storage.onChanged.removeListener(listener);
    };
  }, []);

  const filteredLogs = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return logs.filter((log) => {
      const matchesSearch = !normalizedSearch || `${log.method} ${log.url} ${log.ruleName ?? ''} ${log.statusCode ?? ''}`.toLowerCase().includes(normalizedSearch);
      const matchesResult = resultFilter === 'all' || log.result === resultFilter;
      const matchesRule = !ruleFilter || log.ruleId === ruleFilter;
      return matchesSearch && matchesResult && matchesRule;
    });
  }, [logs, resultFilter, ruleFilter, search]);

  const ruleFilterName = useMemo(() => logs.find((log) => log.ruleId === ruleFilter)?.ruleName, [logs, ruleFilter]);

  const selectedLog = useMemo(() => {
    return filteredLogs.find((log) => log.id === selectedId) ?? filteredLogs[0];
  }, [filteredLogs, selectedId]);

  async function load() {
    const snapshot = await storage.getSnapshot();
    setLogs(snapshot.logs);
    setSettings(snapshot.studioSettings);
  }

  async function clearLogs() {
    if (logs.length === 0 || !window.confirm(`Clear all ${logs.length} logged requests?`)) {
      return;
    }
    await storage.clearLogs();
    setLogs([]);
    setSelectedId(undefined);
  }

  async function createRule(log: RequestLogEntry) {
    const fullBody = log.responseBodyStored ? await storage.getResponseBody(log.id) : undefined;
    if (fullBody === undefined && isPreviewTruncated(log)) {
      const size = log.responseBodySize ? ` (${formatSize(log.responseBodySize)})` : '';
      const proceed = window.confirm(
        `The full response${size} is too large to keep, or is older than the stored history, so it can't be copied into the rule.\n\n` +
        'Create the rule with a placeholder body? You can paste the real response into it afterwards.'
      );
      if (!proceed) {
        return;
      }
    }
    const rule = createRuleFromLog(log, fullBody);
    await storage.upsertRule(rule);
    await openOrReuseExtensionPage(`options.html?ruleId=${encodeURIComponent(rule.id)}`, 'options.html');
  }

  function openRule(ruleId: string) {
    void openOrReuseExtensionPage(`options.html?ruleId=${encodeURIComponent(ruleId)}`, 'options.html');
  }

  async function toggleDiscover() {
    setSettings(await storage.setDiscoverEnabled(!settings.discoverEnabled));
  }

  function clearRuleFilter() {
    setRuleFilter(undefined);
    window.history.replaceState(null, '', window.location.pathname);
  }

  return (
    <main className="studio-shell">
      <header className="topbar">
        <div className="brand">
          <h1>API Studio</h1>
          <span>Request inspector</span>
        </div>
        <div className="inline">
          <button className="btn ghost inverse" onClick={clearLogs} disabled={logs.length === 0}>Clear log</button>
          <button className="btn primary" onClick={() => void chrome.runtime.openOptionsPage()}>Rules</button>
        </div>
      </header>

      <section className="studio-toolbar">
        <input
          type="search"
          aria-label="Search requests"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Filter by URL, method, status, or rule"
        />
        <select aria-label="Filter by result" value={resultFilter} onChange={(event) => setResultFilter(event.target.value as ResultFilter)}>
          <option value="all">All results</option>
          {LEGEND.map((result) => <option value={result} key={result}>{RESULT_LABELS[result]}</option>)}
        </select>
        {ruleFilter && (
          <span className="filter-chip">
            Rule: {ruleFilterName ?? 'selected rule'}
            <button type="button" aria-label="Clear rule filter" onClick={clearRuleFilter}>×</button>
          </span>
        )}
        <label className={`discover-toggle ${settings.discoverEnabled ? 'active' : ''}`} title="Capture Fetch/XHR responses that no rule matches, so you can create rules from real traffic.">
          <input type="checkbox" checked={settings.discoverEnabled} onChange={toggleDiscover} />
          Discover unmatched requests
        </label>
      </section>

      <section className="studio-grid">
        <RequestTimeline logs={filteredLogs} totalCount={logs.length} selectedId={selectedLog?.id} onSelect={setSelectedId} />
        <RequestDetails log={selectedLog} onCreateRule={createRule} onOpenRule={openRule} />
      </section>
    </main>
  );
}

const RequestTimeline = memo(function RequestTimeline({
  logs,
  totalCount,
  selectedId,
  onSelect
}: {
  logs: RequestLogEntry[];
  totalCount: number;
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    event.preventDefault();
    const index = logs.findIndex((log) => log.id === selectedId);
    const next = logs[Math.max(0, Math.min(logs.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))];
    if (next) {
      onSelect(next.id);
      listRef.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus();
    }
  }

  return (
    <section className="panel timeline-panel">
      <div className="panel-header">
        <h2>Requests <span className="pill">{logs.length === totalCount ? totalCount : `${logs.length} / ${totalCount}`}</span></h2>
        <div className="legend" aria-label="Result colours">
          {LEGEND.map((result) => (
            <span key={result}><span className={`result-dot ${result}`} />{RESULT_LABELS[result]}</span>
          ))}
        </div>
      </div>
      <div className="timeline-list" ref={listRef} onKeyDown={onKeyDown}>
        {logs.length === 0 && (
          <div className="empty-state">
            {totalCount === 0
              ? 'No requests yet. Enable interception from the toolbar popup and use a site that calls an API.'
              : 'No requests match these filters.'}
          </div>
        )}
        {logs.map((log) => (
          <button
            className={`timeline-row ${log.id === selectedId ? 'selected' : ''}`}
            key={log.id}
            data-id={log.id}
            aria-current={log.id === selectedId}
            onClick={() => onSelect(log.id)}
          >
            <MethodBadge method={log.method} />
            <span className={`result-dot ${log.result}`} title={RESULT_LABELS[log.result]} aria-label={RESULT_LABELS[log.result]} />
            <span className="timeline-main">
              <strong>{formatUrl(log.url)}</strong>
              <small>{timelineLabel(log)} · {formatTime(log.createdAt)}</small>
            </span>
            <span className="timeline-meta">
              <span className={`status-code ${statusClass(log.statusCode)}`}>{log.statusCode ?? '-'}</span>
              {typeof log.durationMs === 'number' && <small>{log.durationMs}ms</small>}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
});

function RequestDetails({
  log,
  onCreateRule,
  onOpenRule
}: {
  log?: RequestLogEntry;
  onCreateRule: (log: RequestLogEntry) => void;
  onOpenRule: (ruleId: string) => void;
}) {
  const [fullBody, setFullBody] = useState<{ logId: string; text: string }>();

  useEffect(() => {
    if (!log?.responseBodyStored) {
      return;
    }
    let cancelled = false;
    void storage.getResponseBody(log.id).then((text) => {
      if (!cancelled && text !== undefined) {
        setFullBody({ logId: log.id, text });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [log?.id, log?.responseBodyStored]);

  const loadedFullBody = fullBody && fullBody.logId === log?.id ? fullBody.text : undefined;
  // New entries keep the sent body in responseBodyPreview; older ones may also have modifiedResponsePreview.
  const mainPreview = loadedFullBody ?? log?.modifiedResponsePreview ?? log?.responseBodyPreview;
  const prettyMain = useMemo(() => (mainPreview ? prettyJsonPreview(mainPreview) : undefined), [mainPreview]);
  const partial = Boolean(log && !loadedFullBody && isPreviewTruncated(log));
  const displayMain = prettyMain && prettyMain.length > MAX_DISPLAY_CHARS ? prettyMain.slice(0, MAX_DISPLAY_CHARS) : prettyMain;
  const originalPreview = log?.originalResponsePreview && log.originalResponsePreview !== log.responseBodyPreview
    ? log.originalResponsePreview
    : undefined;
  const prettyOriginal = useMemo(() => (originalPreview ? prettyJsonPreview(originalPreview) : undefined), [originalPreview]);

  if (!log) {
    return (
      <section className="panel details-panel">
        <div className="empty-state">Select a request to inspect it.</div>
      </section>
    );
  }

  return (
    <section className="panel details-panel">
      <div className="panel-header">
        <h2 className="details-title">
          <MethodBadge method={log.method} />
          <span className={`status-code ${statusClass(log.statusCode)}`}>{log.statusCode ?? '-'}</span>
          <span className="muted">{RESULT_LABELS[log.result]}{typeof log.durationMs === 'number' ? ` · ${log.durationMs}ms` : ''}</span>
        </h2>
        <div className="inline">
          {log.ruleId && <button className="btn ghost compact" onClick={() => onOpenRule(log.ruleId!)}>Open rule</button>}
          <button className="btn primary compact" onClick={() => onCreateRule(log)}>Create rule</button>
        </div>
      </div>
      <div className="details-body">
        {log.error && <div className="status error">{log.error}</div>}

        <div className="field">
          <div className="field-label-row">
            <label>URL</label>
            <CopyButton text={log.url} />
          </div>
          <div className="code-box">{log.url}</div>
        </div>

        {log.ruleName && (
          <div className="detail-line">
            <span className="muted">Rule</span>
            <strong>{log.ruleName}</strong>
            <span className="muted">· {actionLabel(log.actionType)}</span>
          </div>
        )}

        <div className="field preview-field">
          <div className="field-label-row">
            <label>{log.result === 'fulfilled' && log.ruleId ? 'Response sent to the page' : 'Response'}</label>
            {prettyMain && <CopyButton text={prettyMain} />}
          </div>
          {partial && (
            <span className="field-hint">
              {log.responseBodyPreview
                ? `Showing the first ${formatSize(log.responseBodyPreview.length)}${log.responseBodySize ? ` of ${formatSize(log.responseBodySize)}` : ''}. The full response was too large to keep.`
                : `The response${log.responseBodySize ? ` (${formatSize(log.responseBodySize)})` : ''} was too large to capture.`}
            </span>
          )}
          {displayMain !== prettyMain && (
            <span className="field-hint">Showing the first {formatSize(MAX_DISPLAY_CHARS)}. Copy gets the whole response.</span>
          )}
          <pre className="preview-box">{displayMain ?? 'No response stored for this request.'}</pre>
        </div>

        {prettyOriginal && (
          <div className="field">
            <div className="field-label-row">
              <label>Original response</label>
              <CopyButton text={prettyOriginal} />
            </div>
            <pre className="preview-box compact">{prettyOriginal}</pre>
          </div>
        )}
      </div>
    </section>
  );
}

function formatSize(chars: number): string {
  return chars >= 1_000_000 ? `${(chars / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(chars / 1000))} KB`;
}

function formatTime(value: number): string {
  return new Date(value).toLocaleTimeString();
}

function formatUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.hostname}${url.pathname}${url.search}`;
  } catch {
    return value;
  }
}

function timelineLabel(log: RequestLogEntry): string {
  if (log.ruleName) {
    return log.ruleName;
  }
  return RESULT_LABELS[log.result];
}

createRoot(document.getElementById('root')!).render(<Studio />);
