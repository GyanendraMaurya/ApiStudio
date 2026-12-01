# Project Structure

Root folder:

```text
/Users/gyanendramaurya/Desktop/projects/ApiStudio
```

## Top-Level Files

- `package.json`: npm scripts and dependencies.
- `package-lock.json`: locked dependency versions.
- `vite.config.ts`: Vite multi-entry build for popup, options, Studio, background, offscreen, and sandbox.
- `tsconfig.json`: strict TypeScript configuration.
- `public/manifest.json`: Manifest V3 extension manifest copied into `dist`.
- `public/icons/`: Chrome extension icon PNGs (everything in `public/` ships in the extension).
- `design/icon-source.png`: full-size source artwork for the icons; kept outside `public/` so it is not packaged.
- `popup.html`: popup entry HTML.
- `options.html`: options page entry HTML.
- `studio.html`: full-page Studio entry HTML.
- `offscreen.html`: offscreen document entry HTML.
- `sandbox.html`: sandbox iframe entry HTML.
- `README.md`: project overview and development workflow.
- `AGENTS.md`: short AI/contributor instructions.

## Source Folders

```text
src/background
```

Background service worker and CDP orchestration.

- `background.ts`: runtime message entrypoint.
- `DebuggerManager.ts`: attach/detach debugger, listen to CDP events, apply rules, fulfill/block/continue requests. Keeps the compiled rules and Discover setting in memory.
- `LogWriter.ts`: batches request log entries into serialized storage writes so logging never blocks a request.
- `LogWriter.test.ts`: batching and write-ordering tests.
- `TransformSandboxClient.ts`: creates offscreen document and sends transform requests.
- `chromeAsync.ts`: small wrappers around Chrome debugger APIs.

```text
src/options
```

React options page for rules CRUD and request logs.

- `Options.tsx`: rule list, editor, validation, save message, request log table.

```text
src/popup
```

React popup page.

- `Popup.tsx`: active-tab lookup, interception switch, active-rule and per-tab match counts, links to Studio and Rules.

```text
src/studio
```

React full-page request inspector.

- `Studio.tsx`: request timeline (arrow-key navigation), details panel with copy buttons, search/result filters, Discover toggle, and create-rule-from-request action. `studio.html?ruleId=<id>` filters the timeline to one rule.

```text
src/services
```

Shared services used across extension surfaces.

- `RuleEngine.ts`: pure rule matching logic.
- `RuleFactory.ts`: creates blank rules and starter rules from request logs.
- `StorageService.ts`: typed wrapper around `chrome.storage.local`.
- `RuleEngine.test.ts`: rule matching tests.
- `RuleFactory.test.ts`: rule creation tests.
- `StorageService.test.ts`: storage constants/default tests.

```text
src/shared
```

Shared types and utilities.

- `types.ts`: rule, action, storage, log, and tab state types.
- `messages.ts`: runtime message constants and response types.
- `base64.ts`: UTF-8 safe base64 helpers and ID helper.
- `jsonBody.ts`: JSON body validation, format, minify, and preview pretty-printing built on `jsonc-parser` (token based, so number literals and key order are preserved).
- `jsonBody.test.ts`: JSON body helper tests.
- `ruleActions.ts`: action labels/hints, which editor fields each action uses (mirrors `DebuggerManager`), and unsaved-change comparison.
- `ruleActions.test.ts`: rule action helper tests.
- `extensionPages.ts`: opens or reuses extension pages in a tab.

```text
src/offscreen
```

Offscreen page logic.

- `offscreen.ts`: receives transform requests from background and forwards them to the sandbox iframe.

```text
src/sandbox
```

Sandbox-only code.

- `sandbox.ts`: runs user transform JavaScript in a sandboxed page and returns the result.

```text
src/ui
```

Shared UI styling and small components.

- `styles.css`: popup, options, and Studio layout and components.
- `components.tsx`: shared `Switch`, `Toast` (with Undo action), `CopyButton`, `MethodBadge`, and status-code colour helper.

## Build Output

```text
dist
```

This is the folder loaded in `chrome://extensions` as an unpacked extension.

Do not edit files in `dist` directly. Edit source files and run:

```bash
npm run build
```

or during development:

```bash
npm run watch
```
