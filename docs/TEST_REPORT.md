# Test report (2026-12-13)

Environment: Linux x64, Node 22.22.2, VS Code 1.148.0, headless display.

| Run | Result |
|---|---|
| Type-check (extension, webview, tests) | pass |
| Unit tests | 12 / 12 |
| Integration tests (Extension Development Host) | 35 / 35 (17 demo workspace, 18 `test/buggy/`) |
| Demo script, development build | all steps, 0 uncaught webview exceptions |
| Demo script, installed VSIX in a clean profile | all steps, 0 uncaught webview exceptions |
| `npm audit --omit=dev` | 0 vulnerabilities (8 moderate in development tooling) |

## Required scenarios (integration suite, real JS/TS language service)

| # | Scenario | Asserted | Result |
|---|---|---|---|
| 1 | JavaScript syntax error | error reported, 3 insects each, decorations on its lines | pass |
| 2 | TypeScript type mismatch | TS2322 on line 8, 3 insects | pass |
| 3 | Undefined variable | error naming `totl` | pass |
| 4 | Unused variable | warning, 1 insect | pass |
| 5 | Fixing an issue | insects and decorations gone | pass |
| 6 | Switching files | sidebar follows; same ids on return | pass |
| 7 | Closing the editor | sidebar empties; issues return on reopen | pass |
| 8 | Deactivate / re-activate | nothing drawn while off; restored after | pass |

Also passing: six commands registered; ids kept when lines move; identical diagnostics collapsed; severity mapping changes applied; Clear Decorations; all intensities and sound enabled without errors; Analyze Active File; 25 off/on cycles.

"Sidebar synchronised" means the webview reported the issue ids and insect count it actually drew, and they matched the host. Decorations are compared with what the extension applied (VS Code cannot be queried for them); the gutter icon itself was checked in the live DOM and screenshots.

## Buggy files (`test/buggy/`)

Expected issues and lines are asserted for JS, TS, CSS and JSON files; fixed versions clear; a clean file and a file of pure logic bugs draw nothing; the 30-insect cap holds. A list-row click moved the cursor to `Ln 17, Col 21` and `Ln 8, Col 10`; picking `missing12` in Show Issues moved it to `Ln 13, Col 24`.

Running `08-logic-bugs.js` directly confirms its three bugs, none of which any diagnostic reports.

## Memory (webview, after forced GC)

| Break/fix + off/on cycles | DOM nodes | Listeners | Heap |
|---|---|---|---|
| 0 | 212 | 32 | 1.7 MB |
| 10 | 212 | 32 | 1.7 MB |
| 30 | 212 | 32 | 1.8 MB |
| 60 | 212 | 32 | 1.8 MB |

## Not verified

- Any OS other than Linux, or VS Code 1.85 (the declared minimum).
- A visible, physical display: all runs were headless.
- That the chirps are audible. Only that the code path raises no error.
- Third-party diagnostic sources such as ESLint (a test-made diagnostic collection stands in).
- Light and high-contrast themes, multi-root and remote workspaces, very large files.
- Extension-host heap profiling; only tracked state was checked there.
