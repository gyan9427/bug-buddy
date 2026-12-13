# Audit of the 0.1.0 MVP (2026-12-13)

**Kept**: diagnostics listing, click-to-open, status-bar toggle, webview CSP with nonce, `textContent` rendering, GSAP + esbuild, visual style.

| Area | Finding | Resolution |
|---|---|---|
| Build | Failed on the development machine: a Yarn PnP manifest in a parent folder took over module resolution | gsap aliased by path |
| Tooling | No lockfile, launch config or tests; webview code never type-checked | Added |
| Bug | A sidebar opened after activation received no state and showed "All clear!" | `ready` handshake |
| Bug | Identity included the line number, so edits re-announced every bug | `IssueTracker` |
| Decorations | Active editor only; no hover or gutter icon; emoji `before` text shifted code | Rewritten |
| Security | Webview could ask the host to open any URI; nonce from `Math.random` | Open by id only; `crypto` |
| Lifecycle | Message listener never disposed | All disposables owned |
| Performance | Every event rescanned the workspace and rebuilt the DOM | Debounce, per-file updates |
| Animation | One emoji wiggle; no insects or location view | Rebuilt |
| Commands | Activate, Deactivate, Show Issues, Clear Decorations missing | Added |
| AI | Ollama module, settings and docs | Removed |

## Found while testing the new version

GSAP can call `onUpdate` before `onStart`. The flight path was built in `onStart`, so it threw, leaking about 39 DOM nodes per fix cycle and able to stall a flight. All tests passed at the time; a memory measurement exposed it. Fixed in `media/main.ts`, and both suites now fail on webview errors.
