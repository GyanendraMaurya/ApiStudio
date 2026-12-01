import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../ui/styles.css';
import { StorageService } from '../services/StorageService';
import { createBlankRule } from '../services/RuleFactory';
import { openOrReuseExtensionPage } from '../shared/extensionPages';
import { formatJsonBody, minifyJsonBody, verifyJsonBody, type JsonFormatResult, type JsonIndent } from '../shared/jsonBody';
import { RULE_ACTIONS, RULE_ACTION_TYPES, actionLabel, sameRuleContent } from '../shared/ruleActions';
import type { ApiRule, HttpMethod, RequestLogEntry, RuleActionType, UrlMatchType } from '../shared/types';
import { MethodBadge, Switch, Toast, statusClass, type ToastState } from '../ui/components';

const storage = new StorageService();
const METHODS: HttpMethod[] = ['ANY', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const JSON_INDENT_KEY = 'apiStudio.jsonIndent';
const JSON_INDENTS: { value: JsonIndent; label: string }[] = [
  { value: 2, label: '2 spaces' },
  { value: 4, label: '4 spaces' },
  { value: 'tab', label: 'Tabs' }
];
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const SAVE_SHORTCUT = IS_MAC ? '⌘S' : 'Ctrl+S';
const RULE_ACTIVITY_LIMIT = 8;

function loadJsonIndent(): JsonIndent {
  const stored = localStorage.getItem(JSON_INDENT_KEY);
  return JSON_INDENTS.find((option) => String(option.value) === stored)?.value ?? 2;
}

/** Stable function identity that always calls the latest implementation (keeps memoized rows from re-rendering). */
function useStableCallback<Args extends unknown[], Result>(fn: (...args: Args) => Result): (...args: Args) => Result {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args: Args) => ref.current(...args), []);
}

function Options() {
  const [rules, setRules] = useState<ApiRule[]>([]);
  const [logs, setLogs] = useState<RequestLogEntry[]>([]);
  const [draft, setDraft] = useState<ApiRule>(createBlankRule);
  // The version of the draft that is saved (or the blank rule it started from), used to detect unsaved edits.
  const [baseline, setBaseline] = useState<ApiRule>(draft);
  const [errors, setErrors] = useState<string[]>([]);
  const [saveMessage, setSaveMessage] = useState<string>();
  const [toast, setToast] = useState<ToastState>();

  const savedRule = useMemo(() => rules.find((rule) => rule.id === draft.id), [rules, draft.id]);
  const isNew = !savedRule;
  const dirty = !sameRuleContent(draft, baseline);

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

  // Warn before closing the tab with unsaved edits.
  useEffect(() => {
    if (!dirty) {
      return;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // Cmd/Ctrl+S saves the current rule.
  const saveRef = useRef<() => void>(() => undefined);
  saveRef.current = () => void saveRule();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 's' && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function load() {
    const snapshot = await storage.getSnapshot();
    const ruleIdFromUrl = new URLSearchParams(window.location.search).get('ruleId');
    const initialRule = snapshot.rules.find((rule) => rule.id === ruleIdFromUrl) ?? snapshot.rules[0];
    setRules(snapshot.rules);
    setLogs(snapshot.logs);
    if (initialRule) {
      openRule(initialRule);
    }
  }

  function openRule(rule: ApiRule) {
    setDraft(rule);
    setBaseline(rule);
    setErrors([]);
    setSaveMessage(undefined);
  }

  function confirmDiscard(): boolean {
    return !dirty || window.confirm(`Discard unsaved changes to "${draft.name || 'this rule'}"?`);
  }

  function selectRule(rule: ApiRule) {
    if (rule.id === draft.id || !confirmDiscard()) {
      return;
    }
    openRule(rule);
  }

  function startNewRule() {
    if (!confirmDiscard()) {
      return;
    }
    openRule(createBlankRule());
  }

  function discardChanges() {
    openRule(savedRule ?? createBlankRule());
  }

  async function saveRule() {
    const validationErrors = validateRule(draft);
    setErrors(validationErrors);

    if (validationErrors.length > 0) {
      setSaveMessage(undefined);
      return;
    }

    const rule = { ...draft, updatedAt: Date.now(), createdAt: savedRule?.createdAt ?? draft.createdAt };
    const nextRules = await storage.upsertRule(rule);
    setRules(nextRules);
    setDraft(rule);
    setBaseline(rule);
    setSaveMessage('Saved');
    window.setTimeout(() => setSaveMessage(undefined), 2200);
  }

  async function deleteRule(rule: ApiRule) {
    const index = rules.findIndex((item) => item.id === rule.id);
    const nextRules = await storage.deleteRule(rule.id);
    setRules(nextRules);
    const nextSelected = nextRules[Math.min(index, nextRules.length - 1)];
    openRule(nextSelected ?? createBlankRule());
    setToast({
      id: Date.now(),
      title: 'Rule deleted',
      detail: rule.name,
      actionLabel: 'Undo',
      onAction: async () => {
        setRules(await storage.insertRule(rule, index));
        openRule(rule);
      }
    });
  }

  async function deleteAllRules() {
    if (rules.length === 0 || !window.confirm(`Delete all ${rules.length} rules? This cannot be undone.`)) {
      return;
    }

    await storage.deleteAllRules();
    setRules([]);
    openRule(createBlankRule());
  }

  async function setRuleEnabled(rule: ApiRule, enabled: boolean) {
    const nextRule = { ...rule, enabled, updatedAt: Date.now() };
    setRules(await storage.upsertRule(nextRule));
    // Keep any other unsaved edits in the editor; only sync the enabled flag.
    if (draft.id === rule.id) {
      setDraft((current) => ({ ...current, enabled }));
      setBaseline((current) => ({ ...current, enabled }));
    }
  }

  function openStudio(ruleId?: string) {
    const path = ruleId ? `studio.html?ruleId=${encodeURIComponent(ruleId)}` : 'studio.html';
    void openOrReuseExtensionPage(path, 'studio.html');
  }

  const onSelectRule = useStableCallback(selectRule);
  const onToggleRule = useStableCallback(setRuleEnabled);
  const onOpenRuleInStudio = useStableCallback(() => openStudio(draft.id));

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>API Studio</h1>
          <span>Rules</span>
        </div>
        <div className="inline">
          <button className="btn ghost inverse" onClick={() => openStudio()}>Open Studio</button>
          <button className="btn primary" onClick={startNewRule}>New rule</button>
        </div>
      </header>

      <section className="layout">
        <aside className="panel rules-panel">
          <div className="panel-header">
            <h2>Rules <span className="pill">{rules.length}</span></h2>
            <button className="btn ghost compact danger-text" disabled={rules.length === 0} onClick={deleteAllRules}>Delete all</button>
          </div>
          {rules.length === 0 ? (
            <div className="empty-state">No rules yet. Use <strong>New rule</strong>, or create one from a request in Studio.</div>
          ) : (
            <ul className="rule-list">
              {isNew && dirty && (
                <li className="rule-row active">
                  <div className="rule-select">
                    <span className="rule-name">{draft.name || 'New rule'} <span className="dirty-dot" title="Unsaved changes" /></span>
                    <span className="rule-meta muted">Not saved yet</span>
                  </div>
                </li>
              )}
              {rules.map((rule) => (
                <RuleRow
                  key={rule.id}
                  rule={rule}
                  active={rule.id === draft.id}
                  dirty={rule.id === draft.id && dirty}
                  onSelect={onSelectRule}
                  onToggle={onToggleRule}
                />
              ))}
            </ul>
          )}
        </aside>

        <section className="stack">
          <RuleEditor
            draft={draft}
            setDraft={setDraft}
            isNew={isNew}
            dirty={dirty}
            errors={errors}
            saveMessage={saveMessage}
            onSave={saveRule}
            onDiscard={discardChanges}
            onDelete={() => savedRule && deleteRule(savedRule)}
          />
          {!isNew && <RuleActivity ruleId={draft.id} logs={logs} onOpenStudio={onOpenRuleInStudio} />}
        </section>
      </section>

      <Toast toast={toast} onDismiss={() => setToast(undefined)} />
    </main>
  );
}

interface RuleRowProps {
  rule: ApiRule;
  active: boolean;
  dirty: boolean;
  onSelect: (rule: ApiRule) => void;
  onToggle: (rule: ApiRule, enabled: boolean) => void;
}

const RuleRow = memo(function RuleRow({ rule, active, dirty, onSelect, onToggle }: RuleRowProps) {
  return (
    <li className={`rule-row ${active ? 'active' : ''} ${rule.enabled ? '' : 'disabled'}`}>
      <button className="rule-select" type="button" aria-current={active} onClick={() => onSelect(rule)}>
        <span className="rule-name" title={rule.name}>
          {rule.name}
          {dirty && <span className="dirty-dot" title="Unsaved changes" />}
        </span>
        <span className="rule-match">
          <MethodBadge method={rule.match.method} />
          <span className="rule-url" title={rule.match.urlValue}>{rule.match.urlValue || '(no URL)'}</span>
        </span>
        <span className="rule-meta muted">{actionLabel(rule.action.type)} · {rule.match.urlType}</span>
      </button>
      <Switch checked={rule.enabled} label={`${rule.enabled ? 'Disable' : 'Enable'} ${rule.name}`} onChange={(enabled) => onToggle(rule, enabled)} />
    </li>
  );
});

interface RuleEditorProps {
  draft: ApiRule;
  setDraft: React.Dispatch<React.SetStateAction<ApiRule>>;
  isNew: boolean;
  dirty: boolean;
  errors: string[];
  saveMessage?: string;
  onSave: () => void;
  onDiscard: () => void;
  onDelete: () => void;
}

function RuleEditor({ draft, setDraft, isNew, dirty, errors, saveMessage, onSave, onDiscard, onDelete }: RuleEditorProps) {
  const [responseBodyMessage, setResponseBodyMessage] = useState<{ text: string; error: boolean }>();
  const [jsonIndent, setJsonIndent] = useState<JsonIndent>(loadJsonIndent);
  const responseBodyRef = useRef<HTMLTextAreaElement>(null);
  const actionInfo = RULE_ACTIONS[draft.action.type];

  useEffect(() => {
    setResponseBodyMessage(undefined);
  }, [draft.id, draft.action.type]);

  function update(next: Partial<ApiRule>) {
    setDraft((current) => ({ ...current, ...next }));
  }

  function updateMatch(next: Partial<ApiRule['match']>) {
    setDraft((current) => ({ ...current, match: { ...current.match, ...next } }));
  }

  function updateAction(next: Partial<ApiRule['action']>) {
    setDraft((current) => ({ ...current, action: { ...current.action, ...next } }));
  }

  function updateResponseBody(responseBody: string) {
    setResponseBodyMessage(undefined);
    updateAction({ responseBody });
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
        <h2>
          {isNew ? 'New rule' : 'Edit rule'}
          {dirty && <span className="pill warn">Unsaved</span>}
        </h2>
        <label className="inline muted" htmlFor="rule-enabled">
          Enabled
          <Switch id="rule-enabled" checked={draft.enabled} label="Rule enabled" onChange={(enabled) => update({ enabled })} />
        </label>
      </div>
      <div className="panel-body stack">
        {errors.length > 0 && (
          <ul className="error-list">
            {errors.map((error) => <li key={error}>{error}</li>)}
          </ul>
        )}

        <div className="field">
          <label htmlFor="rule-name">Name</label>
          <input id="rule-name" value={draft.name} onChange={(event) => update({ name: event.target.value })} />
        </div>

        <fieldset className="form-section">
          <legend>When a request matches</legend>
          <div className="match-row">
            <div className="field">
              <label htmlFor="rule-method">Method</label>
              <select id="rule-method" value={draft.match.method} onChange={(event) => updateMatch({ method: event.target.value as HttpMethod })}>
                {METHODS.map((method) => <option value={method} key={method}>{method}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="rule-url-type">URL</label>
              <select id="rule-url-type" value={draft.match.urlType} onChange={(event) => updateMatch({ urlType: event.target.value as UrlMatchType })}>
                <option value="contains">contains</option>
                <option value="exact">equals</option>
                <option value="regex">matches regex</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="rule-url-value">Value</label>
              <input
                id="rule-url-value"
                className="mono"
                value={draft.match.urlValue}
                placeholder={draft.match.urlType === 'regex' ? '^https://api\\.example\\.com/users/\\d+' : '/api/users'}
                spellCheck={false}
                onChange={(event) => updateMatch({ urlValue: event.target.value })}
              />
            </div>
          </div>
        </fieldset>

        <fieldset className="form-section">
          <legend>Then</legend>
          <div className="field">
            <label htmlFor="rule-action">Action</label>
            <select id="rule-action" value={draft.action.type} onChange={(event) => updateAction({ type: event.target.value as RuleActionType })}>
              {RULE_ACTION_TYPES.map((type) => <option value={type} key={type}>{RULE_ACTIONS[type].label}</option>)}
            </select>
            <span className="field-hint">{actionInfo.hint}</span>
          </div>

          {(actionInfo.usesStatusCode || actionInfo.usesDelay) && (
            <div className="split">
              {actionInfo.usesStatusCode && (
                <div className="field">
                  <label htmlFor="rule-status">Status code</label>
                  <input
                    id="rule-status"
                    type="number"
                    min="100"
                    max="599"
                    value={draft.action.statusCode ?? 200}
                    onChange={(event) => updateAction({ statusCode: Number(event.target.value) })}
                  />
                </div>
              )}
              {actionInfo.usesDelay && (
                <div className="field">
                  <label htmlFor="rule-delay">Delay (ms)</label>
                  <input
                    id="rule-delay"
                    type="number"
                    min="0"
                    step="100"
                    value={draft.action.delayMs ?? 0}
                    onChange={(event) => updateAction({ delayMs: Number(event.target.value) })}
                  />
                </div>
              )}
            </div>
          )}

          {actionInfo.usesResponseBody && (
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="rule-body">Response body</label>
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
                id="rule-body"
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

          {actionInfo.usesTransform && (
            <div className="field">
              <label htmlFor="rule-transform">Transform JavaScript</label>
              <textarea
                id="rule-transform"
                className="code-input"
                spellCheck={false}
                value={draft.action.transformCode ?? 'return input;'}
                onChange={(event) => updateAction({ transformCode: event.target.value })}
              />
            </div>
          )}
        </fieldset>

        <div className="save-row">
          <button className="btn primary" onClick={onSave} disabled={!dirty && !isNew}>
            {isNew ? 'Create rule' : 'Save changes'}
          </button>
          {dirty && !isNew && <button className="btn ghost" onClick={onDiscard}>Discard</button>}
          <span className="muted kbd-hint">{SAVE_SHORTCUT}</span>
          {saveMessage && <span className="save-message">{saveMessage}</span>}
          {!isNew && <button className="btn ghost danger-text push-right" onClick={onDelete}>Delete rule</button>}
        </div>
      </div>
    </section>
  );
}

const RuleActivity = memo(function RuleActivity({
  ruleId,
  logs,
  onOpenStudio
}: {
  ruleId: string;
  logs: RequestLogEntry[];
  onOpenStudio: () => void;
}) {
  const matches = useMemo(() => logs.filter((log) => log.ruleId === ruleId), [logs, ruleId]);

  return (
    <section className="panel">
      <div className="panel-header">
        <h2>Recent matches <span className="pill">{matches.length}</span></h2>
        <button className="btn ghost compact" onClick={onOpenStudio}>View in Studio</button>
      </div>
      {matches.length === 0 ? (
        <div className="empty-state">No matches yet. Enable interception on a tab from the toolbar popup, then use the page.</div>
      ) : (
        <ul className="activity-list">
          {matches.slice(0, RULE_ACTIVITY_LIMIT).map((log) => (
            <li key={log.id}>
              <MethodBadge method={log.method} />
              <span className={`status-code ${statusClass(log.statusCode)}`}>{log.statusCode ?? '-'}</span>
              <span className="activity-url" title={log.url}>{log.url}</span>
              <span className="muted">{log.error ? 'error' : log.result} · {new Date(log.createdAt).toLocaleTimeString()}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});

function validateRule(rule: ApiRule): string[] {
  const errors: string[] = [];
  const actionInfo = RULE_ACTIONS[rule.action.type];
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
  if (actionInfo.usesStatusCode && rule.action.statusCode !== undefined && (rule.action.statusCode < 100 || rule.action.statusCode > 599)) {
    errors.push('Status code must be between 100 and 599.');
  }
  if (actionInfo.usesDelay && (rule.action.delayMs ?? 0) < 0) {
    errors.push('Delay must be zero or greater.');
  }
  if (actionInfo.usesResponseBody) {
    const result = verifyJsonBody(rule.action.responseBody ?? '');
    if (!result.valid) {
      errors.push(`Response body must be valid JSON: ${result.error}`);
    }
  }
  if (actionInfo.usesTransform && !rule.action.transformCode?.trim()) {
    errors.push('Transform JavaScript is required.');
  }
  return errors;
}

createRoot(document.getElementById('root')!).render(<Options />);
