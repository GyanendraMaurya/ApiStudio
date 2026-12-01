import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../ui/styles.css';
import { StorageService } from '../services/StorageService';
import { createBlankRule } from '../services/RuleFactory';
import { openOrReuseExtensionPage } from '../shared/extensionPages';
import { formatJsonBody, minifyJsonBody, verifyJsonBody, type JsonFormatResult, type JsonIndent } from '../shared/jsonBody';
import type { ApiRule, HttpMethod, RequestLogEntry, RuleActionType, UrlMatchType } from '../shared/types';

const storage = new StorageService();
const METHODS: HttpMethod[] = ['ANY', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const ACTIONS: RuleActionType[] = ['replaceBody', 'modifyJson', 'customStatus', 'delay', 'block'];
const JSON_INDENT_KEY = 'apiStudio.jsonIndent';
const JSON_INDENTS: { value: JsonIndent; label: string }[] = [
  { value: 2, label: '2 spaces' },
  { value: 4, label: '4 spaces' },
  { value: 'tab', label: 'Tabs' }
];

function loadJsonIndent(): JsonIndent {
  const stored = localStorage.getItem(JSON_INDENT_KEY);
  return JSON_INDENTS.find((option) => String(option.value) === stored)?.value ?? 2;
}

function Options() {
  const [rules, setRules] = useState<ApiRule[]>([]);
  const [logs, setLogs] = useState<RequestLogEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [draft, setDraft] = useState<ApiRule>(createBlankRule);
  const [errors, setErrors] = useState<string[]>([]);
  const [saveMessage, setSaveMessage] = useState<string>();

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

  const selectedRule = useMemo(() => rules.find((rule) => rule.id === selectedId), [rules, selectedId]);

  async function load() {
    const snapshot = await storage.getSnapshot();
    const ruleIdFromUrl = new URLSearchParams(window.location.search).get('ruleId');
    const selectedRule = snapshot.rules.find((rule) => rule.id === ruleIdFromUrl) ?? snapshot.rules[0];
    setRules(snapshot.rules);
    setLogs(snapshot.logs);
    if (selectedRule) {
      setSelectedId(selectedRule.id);
      setDraft(selectedRule);
    }
  }

  function selectRule(rule: ApiRule) {
    setSelectedId(rule.id);
    setDraft(rule);
    setErrors([]);
    setSaveMessage(undefined);
  }

  function startNewRule() {
    const next = createBlankRule();
    setSelectedId(undefined);
    setDraft(next);
    setErrors([]);
    setSaveMessage(undefined);
  }

  async function saveRule() {
    const validationErrors = validateRule(draft);
    setErrors(validationErrors);

    if (validationErrors.length > 0) {
      setSaveMessage(undefined);
      return;
    }

    const now = Date.now();
    const rule = {
      ...draft,
      updatedAt: now,
      createdAt: selectedRule?.createdAt ?? draft.createdAt
    };
    const nextRules = await storage.upsertRule(rule);
    setRules(nextRules);
    setSelectedId(rule.id);
    setDraft(rule);
    setSaveMessage('Saved successfully');
    window.setTimeout(() => setSaveMessage(undefined), 2200);
  }

  async function deleteRule(ruleId: string) {
    const nextRules = await storage.deleteRule(ruleId);
    setRules(nextRules);
    const nextSelected = nextRules[0];
    setSelectedId(nextSelected?.id);
    setDraft(nextSelected ?? createBlankRule());
  }

  async function deleteAllRules() {
    if (rules.length === 0 || !window.confirm(`Delete all ${rules.length} rules? This cannot be undone.`)) {
      return;
    }

    await storage.deleteAllRules();
    setRules([]);
    setSelectedId(undefined);
    setDraft(createBlankRule());
    setErrors([]);
    setSaveMessage(undefined);
  }

  async function toggleRule(rule: ApiRule) {
    const nextRule = { ...rule, enabled: !rule.enabled, updatedAt: Date.now() };
    const nextRules = await storage.upsertRule(nextRule);
    setRules(nextRules);
    if (draft.id === rule.id) {
      setDraft(nextRule);
    }
  }

  async function clearLogs() {
    await storage.clearLogs();
    setLogs([]);
  }

  function openStudio() {
    void openOrReuseExtensionPage('studio.html');
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>API Studio</h1>
          <span>Rules, response transforms, and request activity</span>
        </div>
        <div className="inline">
          <button className="btn" onClick={openStudio}>Open Studio</button>
          <button className="btn" onClick={startNewRule}>New rule</button>
        </div>
      </header>

      <section className="layout">
        <aside className="panel">
          <div className="panel-header">
            <h2>Rules</h2>
            <div className="inline">
              <span className="pill">{rules.length}</span>
              <button className="btn danger compact" disabled={rules.length === 0} onClick={deleteAllRules}>Delete all</button>
            </div>
          </div>
          <div className="panel-body rule-list">
            {rules.length === 0 && <div className="muted">No rules yet. Create one to intercept matching responses.</div>}
            {rules.map((rule) => (
              <article className={`rule-row ${rule.id === draft.id ? 'active' : ''}`} key={rule.id}>
                <div className="rule-title">
                  <span className="rule-name" title={rule.name}>{rule.name}</span>
                  <span className="pill">{rule.enabled ? 'On' : 'Off'}</span>
                </div>
                <div className="muted rule-meta">{rule.match.method} · {rule.match.urlType} · {rule.action.type}</div>
                <div className="inline rule-actions">
                  <button className="btn ghost" onClick={() => selectRule(rule)}>Edit</button>
                  <button className="btn ghost" onClick={() => toggleRule(rule)}>{rule.enabled ? 'Disable' : 'Enable'}</button>
                  <button className="btn danger" onClick={() => deleteRule(rule.id)}>Delete</button>
                </div>
              </article>
            ))}
          </div>
        </aside>

        <section className="stack">
          <RuleEditor draft={draft} setDraft={setDraft} errors={errors} saveMessage={saveMessage} onSave={saveRule} />
          <RequestLog logs={logs} onClear={clearLogs} />
        </section>
      </section>
    </main>
  );
}

interface RuleEditorProps {
  draft: ApiRule;
  setDraft: (rule: ApiRule) => void;
  errors: string[];
  saveMessage?: string;
  onSave: () => void;
}

function RuleEditor({ draft, setDraft, errors, saveMessage, onSave }: RuleEditorProps) {
  const [responseBodyMessage, setResponseBodyMessage] = useState<{ text: string; error: boolean }>();
  const [jsonIndent, setJsonIndent] = useState<JsonIndent>(loadJsonIndent);
  const responseBodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setResponseBodyMessage(undefined);
  }, [draft.id, draft.action.type]);

  function update(next: Partial<ApiRule>) {
    setDraft({ ...draft, ...next });
  }

  function updateResponseBody(responseBody: string) {
    setResponseBodyMessage(undefined);
    update({ action: { ...draft.action, responseBody } });
  }

  function applyJsonResult(result: JsonFormatResult, successText: string) {
    if (!result.valid) {
      setResponseBodyMessage({ text: `Invalid JSON: ${result.error}`, error: true });
      const textarea = responseBodyRef.current;
      textarea?.focus();
      textarea?.setSelectionRange(result.offset, result.offset);
      return;
    }

    updateResponseBody(result.formatted);
    const cleanedNote = result.cleaned ? ' (removed comments / trailing commas)' : '';
    setResponseBodyMessage({ text: successText + cleanedNote, error: false });
  }

  function formatResponseBody(indent = jsonIndent) {
    applyJsonResult(formatJsonBody(draft.action.responseBody ?? '', indent), 'JSON formatted');
  }

  function minifyResponseBody() {
    applyJsonResult(minifyJsonBody(draft.action.responseBody ?? ''), 'JSON minified');
  }

  function changeJsonIndent(indent: JsonIndent) {
    setJsonIndent(indent);
    localStorage.setItem(JSON_INDENT_KEY, String(indent));
    if (draft.action.responseBody?.trim()) {
      formatResponseBody(indent);
    }
  }

  // Auto-format when a paste replaces the whole body (empty field or everything selected).
  function handleResponseBodyPaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const textarea = event.currentTarget;
    const replacesAll = textarea.selectionStart === 0 && textarea.selectionEnd === textarea.value.length;
    if (!replacesAll) {
      return;
    }

    const result = formatJsonBody(event.clipboardData.getData('text'), jsonIndent);
    if (result.valid) {
      event.preventDefault();
      applyJsonResult(result, 'Pasted JSON formatted');
    }
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <h2>Rule editor</h2>
        <label className="inline muted">
          <input type="checkbox" checked={draft.enabled} onChange={(event) => update({ enabled: event.target.checked })} />
          Enabled
        </label>
      </div>
      <div className="panel-body stack">
        {errors.length > 0 && (
          <ul className="error-list">
            {errors.map((error) => <li key={error}>{error}</li>)}
          </ul>
        )}

        <div className="field">
          <label>Name</label>
          <input value={draft.name} onChange={(event) => update({ name: event.target.value })} />
        </div>

        <div className="split">
          <div className="field">
            <label>URL match</label>
            <select
              value={draft.match.urlType}
              onChange={(event) => update({ match: { ...draft.match, urlType: event.target.value as UrlMatchType } })}
            >
              <option value="exact">Exact</option>
              <option value="contains">Contains</option>
              <option value="regex">Regex</option>
            </select>
          </div>
          <div className="field">
            <label>Method</label>
            <select
              value={draft.match.method}
              onChange={(event) => update({ match: { ...draft.match, method: event.target.value as HttpMethod } })}
            >
              {METHODS.map((method) => <option value={method} key={method}>{method}</option>)}
            </select>
          </div>
        </div>

        <div className="field">
          <label>URL value</label>
          <input
            value={draft.match.urlValue}
            placeholder="https://api.example.com/users or /users"
            onChange={(event) => update({ match: { ...draft.match, urlValue: event.target.value } })}
          />
        </div>

        <div className="split">
          <div className="field">
            <label>Action</label>
            <select
              value={draft.action.type}
              onChange={(event) => update({ action: { ...draft.action, type: event.target.value as RuleActionType } })}
            >
              {ACTIONS.map((action) => <option value={action} key={action}>{action}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Status code</label>
            <input
              type="number"
              min="100"
              max="599"
              value={draft.action.statusCode ?? 200}
              onChange={(event) => update({ action: { ...draft.action, statusCode: Number(event.target.value) } })}
            />
          </div>
        </div>

        <div className="field">
          <label>Delay milliseconds</label>
          <input
            type="number"
            min="0"
            value={draft.action.delayMs ?? 0}
            onChange={(event) => update({ action: { ...draft.action, delayMs: Number(event.target.value) } })}
          />
        </div>

        {(draft.action.type === 'replaceBody' || draft.action.type === 'customStatus') && (
          <div className="field">
            <div className="field-label-row">
              <label>Response body</label>
              <div className="json-toolbar">
                <select
                  className="compact"
                  aria-label="JSON indentation"
                  value={String(jsonIndent)}
                  onChange={(event) => changeJsonIndent(JSON_INDENTS.find((option) => String(option.value) === event.target.value)!.value)}
                >
                  {JSON_INDENTS.map((option) => <option value={String(option.value)} key={option.label}>{option.label}</option>)}
                </select>
                <button className="btn ghost compact" type="button" onClick={() => formatResponseBody()}>Format</button>
                <button className="btn ghost compact" type="button" onClick={minifyResponseBody}>Minify</button>
              </div>
            </div>
            <textarea
              ref={responseBodyRef}
              className="code-input"
              spellCheck={false}
              value={draft.action.responseBody ?? ''}
              onChange={(event) => updateResponseBody(event.target.value)}
              onPaste={handleResponseBodyPaste}
              onKeyDown={(event) => {
                if (event.key.toLowerCase() === 'f' && event.shiftKey && (event.metaKey || event.ctrlKey || event.altKey)) {
                  event.preventDefault();
                  formatResponseBody();
                }
              }}
            />
            {responseBodyMessage && (
              <span className={responseBodyMessage.error ? 'field-message error' : 'field-message'}>
                {responseBodyMessage.text}
              </span>
            )}
          </div>
        )}

        {draft.action.type === 'modifyJson' && (
          <div className="field">
            <label>Transform JavaScript</label>
            <textarea
              value={draft.action.transformCode ?? 'return input;'}
              onChange={(event) => update({ action: { ...draft.action, transformCode: event.target.value } })}
            />
          </div>
        )}

        <div className="save-row">
          <button className="btn primary" onClick={onSave}>Save rule</button>
          {saveMessage && <span className="save-message">{saveMessage}</span>}
        </div>
      </div>
    </section>
  );
}

function RequestLog({ logs, onClear }: { logs: RequestLogEntry[]; onClear: () => void }) {
  return (
    <section className="panel">
      <div className="panel-header">
        <h2>Request log</h2>
        <button className="btn ghost" onClick={onClear}>Clear</button>
      </div>
      <div className="panel-body">
        {logs.length === 0 ? (
          <div className="muted">Matched requests and errors will appear here.</div>
        ) : (
          <table className="log-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Method</th>
                <th>Result</th>
                <th>Rule</th>
                <th>URL</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td>{new Date(log.createdAt).toLocaleTimeString()}</td>
                  <td>{log.method}</td>
                  <td>{log.error ?? log.result}</td>
                  <td>{log.ruleName ?? '-'}</td>
                  <td className="url-cell">{log.url}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

function validateRule(rule: ApiRule): string[] {
  const errors: string[] = [];
  if (!rule.name.trim()) {
    errors.push('Rule name is required.');
  }
  if (!rule.match.urlValue.trim()) {
    errors.push('URL value is required.');
  }
  if (rule.match.urlType === 'regex') {
    try {
      new RegExp(rule.match.urlValue);
    } catch (error) {
      errors.push(`Regex is invalid: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (rule.action.statusCode !== undefined && (rule.action.statusCode < 100 || rule.action.statusCode > 599)) {
    errors.push('Status code must be between 100 and 599.');
  }
  if ((rule.action.delayMs ?? 0) < 0) {
    errors.push('Delay must be zero or greater.');
  }
  if ((rule.action.type === 'replaceBody' || rule.action.type === 'customStatus')) {
    const result = verifyJsonBody(rule.action.responseBody ?? '');
    if (!result.valid) {
      errors.push(`Response body must be valid JSON: ${result.error}`);
    }
  }
  if (rule.action.type === 'modifyJson' && !rule.action.transformCode?.trim()) {
    errors.push('Transform JavaScript is required.');
  }
  return errors;
}

createRoot(document.getElementById('root')!).render(<Options />);
