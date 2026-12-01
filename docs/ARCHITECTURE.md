# API Studio Architecture

## Overview

API Studio is a Chrome Manifest V3 extension. It intercepts API traffic by attaching Chrome's Debugger API to a single active tab and sending Chrome DevTools Protocol commands.

The extension has four main runtime surfaces:

- Popup: current-tab interception switch with active-rule and match counts.
- Options page: rule editor and request log.
- Studio page: full-tab request inspector and rule creation from real requests.
- Options (Rules) page: rule list with on/off switches, an editor that only shows fields the chosen action uses, unsaved-change protection (confirm on switch, `beforeunload`, Cmd/Ctrl+S), delete with Undo, and recent matches for the selected rule.
- Background service worker: interception engine.
- Offscreen plus sandbox pages: isolated JavaScript transform execution for JSON responses.

## End-To-End Flow

1. The user opens the popup from the Chrome toolbar.
2. `Popup.tsx` asks Chrome for the active tab with `chrome.tabs.query`.
3. The popup sends a runtime message to the background service worker with the tab ID.
4. `background.ts` forwards the request to `DebuggerManager`.
5. `DebuggerManager` attaches `chrome.debugger` to the tab.
6. `DebuggerManager` enables the CDP Fetch domain with `Fetch.enable`.
7. Chrome pauses matching network requests and emits `Fetch.requestPaused`.
8. `DebuggerManager` checks the request against an in-memory `RuleEngine` (see Performance).
9. The request is continued, blocked, delayed, or fulfilled with a modified response.
10. A request log entry is queued and written to `chrome.storage.local` in a batch, after the request has been released.
11. The Studio page reads logs and lets the user inspect matched, modified, blocked, or discovered requests.

## Chrome Debugger And CDP

`chrome.debugger` is the extension-safe transport into Chrome DevTools Protocol. API Studio currently uses the CDP Fetch domain:

- `Fetch.enable`: tells Chrome to pause requests/responses.
- `Fetch.requestPaused`: event Chrome emits when a request/response is paused.
- `Fetch.continueRequest`: resumes the request normally.
- `Fetch.failRequest`: blocks the request.
- `Fetch.getResponseBody`: reads the original response body while paused at response stage.
- `Fetch.fulfillRequest`: replaces the response that the page receives.

The extension currently limits handling to API-like resource types: `XHR` and `Fetch`.

## Popup To Website Tab Connection

The popup does not directly touch website JavaScript. It only discovers the active tab ID and sends messages to the background service worker.

The background worker attaches the debugger to that tab ID. From then on, Chrome routes paused network events for that tab to the extension through `chrome.debugger.onEvent`.

Current scope is current-tab only. Other tabs are unaffected until interception is enabled for them.

## Options And Studio To Interception Connection

The options page, Studio page, and background worker communicate through shared extension storage.

- The options page writes rules to `chrome.storage.local`.
- The Studio page writes starter rules to `chrome.storage.local` when the user creates a rule from a request.
- After creating a rule, Studio opens or reuses `options.html?ruleId=...`; the Options page reads that query parameter and selects the rule for editing.
- The background worker reads rules from `chrome.storage.local` whenever a request is paused.
- The background worker writes logs to `chrome.storage.local`.
- The options and Studio pages listen for storage changes and refresh their UI.

There is no direct connection from the options or Studio page to a website tab.

## Storage

API Studio uses `chrome.storage.local`, not browser `localStorage`.

Storage belongs to the extension and is persisted inside the user's Chrome profile. It survives browser restarts and extension reloads as long as Chrome treats the extension as the same extension ID.

Current storage shape:

```ts
{
  rules: ApiRule[];
  tabStates: Record<string, InterceptionState>;
  logs: RequestLogEntry[];
  studioSettings: StudioSettings;
  // One key per log entry whose full body is kept (see below).
  [`responseBody:${logId}`]: string;
}
```

Rules are user configuration. Tab states track whether a tab is enabled/attached. Studio settings store UI/runtime options such as Discover mode. Logs keep the latest 100 request events. Request logs may include status code, duration, original response preview, modified response preview, matched rule, and action metadata. Response previews are capped at 8,000 characters for quick display.

Full response bodies are stored separately so rules created from large responses get the complete, valid JSON instead of a truncated preview:

- `StorageService.addLog(entry, fullBody)` keeps the body under `responseBody:<logId>` when it is at most 1,000,000 characters (`MAX_STORED_BODY_CHARS`), and sets `responseBodySize` / `responseBodyStored` on the log entry.
- Kept bodies share a 4,000,000-character budget (`MAX_TOTAL_STORED_BODY_CHARS`); the oldest are dropped first. Bodies are also removed when their log entry leaves the 100-entry history or the log is cleared. If a write hits the storage quota, the entry is saved without its body.
- Bodies use their own keys (not inside `logs`) so log updates and `storage.onChanged` payloads stay small, and `getSnapshot()` never loads them. Studio reads a body only for the selected request.
- When the full body is not available, Studio says the response is partial and "Create rule" asks before using a placeholder body. `createRuleFromLog` never uses a truncated preview as a rule body.

## Rule Engine

`RuleEngine` receives all saved rules and finds the first enabled rule matching:

- URL match type: `exact`, `contains`, or `regex`.
- URL value.
- HTTP method, or `ANY`.

Invalid regex patterns are treated as non-matches and returned as errors so they can be logged or displayed.

Current behavior: first enabled matching rule wins.

## Response Modification

At request stage:

- If no rule matches and Discover mode is off, API Studio calls `Fetch.continueRequest` without logging.
- If no rule matches and Discover mode is on, API Studio pauses again at response stage. For text-like responses (JSON, text, XML, JavaScript, GraphQL, form data) up to 1,000,000 characters by `Content-Length`, it reads the body, fulfills it back to the page unchanged, and logs it as `discovered` with a preview and the full body. Binary or larger responses are continued without reading the body and logged with metadata only.
- If the action is `block`, API Studio calls `Fetch.failRequest`.
- Otherwise, it stores the matched rule by CDP request ID and continues with `interceptResponse: true`.

At response stage:

- `delay` waits and then continues the original response.
- `replaceBody` and `customStatus` read the original response body, fulfill the modified response, and log the sent body (`responseBodyPreview`) and the original (`originalResponsePreview`).
- `modifyJson` reads the original body, transforms JSON in the sandbox flow, fulfills with transformed JSON, and logs the sent and original previews the same way.
- New log entries no longer duplicate the sent body into `modifiedResponsePreview` (older entries may still have it; Studio reads either).
- Fulfilled responses store small previews for inspection and rule creation. Studio pretty-prints JSON previews for display only (truncated or non-JSON previews are shown raw); stored previews are unchanged.

`Fetch.fulfillRequest` requires base64-encoded response bodies, handled by `src/shared/base64.ts`.

## Performance

Every Fetch/XHR request on an intercepted tab is paused, so the paused-request path must stay cheap:

- Rules are compiled once into a `RuleEngine` (regexes built, disabled rules dropped) and kept in memory in `DebuggerManager`. The Discover setting is cached the same way. Both are refreshed from `chrome.storage.onChanged` and reloaded lazily after the service worker restarts.
- Invalid regex errors are logged once per rules change, not on every request.
- Logging never blocks a request: `DebuggerManager.log()` hands entries to `LogWriter`, which batches them (every 250 ms or 25 entries) into one `StorageService.addLogs` call and serializes writes so concurrent requests cannot overwrite each other's entries.
- Requests are released (continued, failed, or fulfilled) before their log entry is queued.
- Full bodies live under per-entry keys, so log writes and `storage.onChanged` payloads stay small.
- Release builds (`npm run build`) omit source maps; `npm run watch` builds in development mode with source maps.

## Sandboxed JavaScript Transforms

Manifest V3 extension pages cannot freely execute arbitrary dynamic code. To support user-authored JSON transform JavaScript, API Studio uses a sandbox page.

Flow:

1. Background calls `TransformSandboxClient.runTransform`.
2. The client ensures `offscreen.html` exists.
3. The offscreen page hosts `sandbox.html` in an iframe.
4. The sandbox page runs the transform with `new Function`.
5. The transformed value is returned to the background.
6. The background serializes it as JSON and fulfills the response.

The sandbox page is declared in `manifest.json` under `sandbox.pages` and has a separate sandbox CSP.

## Important Constraints

- Attaching `chrome.debugger` shows Chrome's standard debugging notification to the user.
- The extension uses the `tabs` permission to find and focus existing API Studio extension pages instead of opening duplicates.
- Only one debugger client can attach to a tab at a time; Chrome DevTools or another extension may conflict.
- The current implementation is Chrome/Chromium focused.
- Service workers can be suspended by Chrome; persistent state must live in storage, not only in memory.
- Discover mode is on by default so first-time users see traffic in Studio. Unmatched request capture stops when the user turns it off in Studio.
- Studio currently shows recent locally stored logs, not a long-term database or backend-backed history.
- Request modification, header editing, profiles, import/export, WebSockets, and HAR recording are future features.
