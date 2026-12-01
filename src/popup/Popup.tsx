import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../ui/styles.css';
import { StorageService } from '../services/StorageService';
import { MESSAGE_TYPES, type RuntimeResponse } from '../shared/messages';
import { openOrReuseExtensionPage } from '../shared/extensionPages';
import type { ApiRule, InterceptionState, RequestLogEntry } from '../shared/types';
import { Switch } from '../ui/components';

const storage = new StorageService();

interface ActiveTabInfo {
  id: number;
  url?: string;
  title?: string;
}

function Popup() {
  const [tab, setTab] = useState<ActiveTabInfo>();
  const [state, setState] = useState<InterceptionState>();
  const [rules, setRules] = useState<ApiRule[]>([]);
  const [logs, setLogs] = useState<RequestLogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    void load();

    const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName !== 'local') {
        return;
      }
      if (changes.rules) {
        setRules(changes.rules.newValue ?? []);
      }
      if (changes.logs) {
        setLogs(changes.logs.newValue ?? []);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  const enabled = Boolean(state?.enabled && state.attached);
  const hostname = useMemo(() => {
    if (!tab?.url) {
      return 'No website';
    }
    try {
      return new URL(tab.url).hostname || tab.url;
    } catch {
      return tab.url;
    }
  }, [tab?.url]);
  const canIntercept = Boolean(tab?.url && /^https?:/.test(tab.url));
  const activeRules = rules.filter((rule) => rule.enabled).length;
  const tabMatches = useMemo(
    () => logs.filter((log) => log.tabId === tab?.id && (log.result === 'fulfilled' || log.result === 'blocked')).length,
    [logs, tab?.id]
  );

  async function load() {
    setError(undefined);
    const [[activeTab], snapshot] = await Promise.all([
      chrome.tabs.query({ active: true, currentWindow: true }),
      storage.getSnapshot()
    ]);
    setRules(snapshot.rules);
    setLogs(snapshot.logs);

    if (!activeTab?.id) {
      setError('No active tab is available.');
      return;
    }

    setTab({ id: activeTab.id, url: activeTab.url, title: activeTab.title });

    const response = await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.GET_TAB_STATE,
      tabId: activeTab.id
    }) as RuntimeResponse<InterceptionState | undefined>;

    if (response.ok) {
      setState(response.data);
    } else {
      setError(response.error);
    }
  }

  async function setInterception(nextEnabled: boolean) {
    if (!tab) {
      return;
    }

    setBusy(true);
    setError(undefined);

    const response = await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.SET_TAB_INTERCEPTION,
      tabId: tab.id,
      enabled: nextEnabled,
      url: tab.url
    }) as RuntimeResponse<InterceptionState>;

    setBusy(false);

    if (response.ok) {
      setState(response.data);
    } else {
      setError(response.error);
    }
  }

  return (
    <main className="popup-shell">
      <header className="popup-header">
        <h1>API Studio</h1>
      </header>

      <section className={`popup-card ${enabled ? 'on' : ''}`}>
        <div className="popup-toggle-row">
          <div className="popup-site">
            <strong title={tab?.title}>{hostname}</strong>
            <span className="muted">
              {!canIntercept ? 'This page can’t be intercepted' : busy ? 'Working…' : enabled ? 'Intercepting this tab' : 'Interception off'}
            </span>
          </div>
          <Switch
            checked={enabled}
            disabled={!tab || busy || !canIntercept}
            label={enabled ? 'Stop intercepting this tab' : 'Intercept this tab'}
            onChange={(next) => void setInterception(next)}
          />
        </div>

        <div className="popup-stats">
          <div><strong>{activeRules}</strong><span>{activeRules === 1 ? 'rule on' : 'rules on'}</span></div>
          <div><strong>{tabMatches}</strong><span>{tabMatches === 1 ? 'match on this tab' : 'matches on this tab'}</span></div>
        </div>

        {error && <div className="status error">{error}</div>}
        {enabled && activeRules === 0 && <div className="status">No rules are on yet. Add one in Rules, or use Studio to find a request.</div>}
      </section>

      <div className="popup-actions">
        <button className="btn ghost" onClick={() => void openOrReuseExtensionPage('studio.html')}>Studio</button>
        <button className="btn ghost" onClick={() => void chrome.runtime.openOptionsPage()}>Rules</button>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Popup />);
