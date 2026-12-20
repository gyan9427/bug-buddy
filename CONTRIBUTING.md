# Contributing to Bug Buddy

Bug reports, ideas and pull requests are welcome.

## Set up

Node.js 22 and VS Code 1.85 or later.

```bash
git clone https://github.com/<your-username>/bug-buddy.git   # your fork
cd bug-buddy
npm ci
npm run build
```

Open the folder in VS Code and press **F5**.

## Before you open a pull request

```bash
npm test
```

This type-checks, runs the unit tests and runs the integration tests in a real VS Code (downloaded on first run). On Linux without a display, set `BUG_BUDDY_TEST_ARGS=--ozone-platform=headless`, or use `xvfb-run -a npm test`.

- Branch from `main` and keep a pull request to one change.
- Add or update a test for behaviour you change.
- For visual changes, attach a screenshot or short recording.
- `test/buggy/` is broken on purpose. Do not fix those files; add new ones for new cases.

## Ground rules

- No API keys or model dependencies in the extension.
- The only network calls are Security Radar's, to the public hosts listed in `src/security/fetch.ts`. Nothing about the user's code is sent.
- Keep `src/core/` free of VS Code and DOM imports.
- Every disposable is owned, and webview messages go through `parseWebviewMessage`.
- Webview errors fail the tests. Do not silence them.
- Characters and artwork must be original or properly licensed.

## Good places to start

See **Deferred** in the README, and the gaps listed under "Not verified" in `docs/TEST_REPORT.md`: other operating systems, VS Code 1.85, light and high-contrast themes, ESLint diagnostics.

Contributions are accepted under the project's MIT license.
