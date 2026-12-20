# Bug Buddy

[![CI](https://github.com/gyan9427/bug-buddy/actions/workflows/ci.yml/badge.svg)](https://github.com/gyan9427/bug-buddy/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

A playful code-quality and security companion for VS Code. It does two things: [Security Radar](#security-radar) alerts you to new Node.js vulnerabilities and tells you whether your project is affected, and it watches the diagnostics your language tools already produce and turns them into cartoon insects: a mascot in the sidebar notices a problem, scouts fly to its place on a map of the file, and they celebrate and go home when you fix it.

Code analysis runs locally and needs no API key or model. The one network feature is Security Radar, which downloads public Node.js security advisories and can be turned off.

![Bug Buddy demo](docs/demo.gif)

## What you get

- **Sidebar** (activity bar, bug icon): mascot, status, counts, issue list, Activate/Deactivate, Ask Claude Code, Settings.
- **Editor**: line tint, gutter bug, overview-ruler mark and hover text for errors, warnings and information diagnostics.
- **Navigation**: click an insect or a list row to jump to that line and column.
- **Severity mapping**: error 3 insects, warning 1, information 0, hint 0. All configurable.

Insects live inside the sidebar. VS Code does not let an extension draw over the text editor, so their position on the *map of file* shows where an issue is; the real markers are the editor decorations.

Detection covers any language that publishes VS Code diagnostics. It is tested with the built-in JavaScript and TypeScript service.

## Run it

Needs Node.js 22.12 or later and VS Code 1.85 or later.

```bash
npm install
npm run build
```

Open this folder in VS Code and press **F5** ("Run Bug Buddy (demo workspace)"). In the new window, click the bug icon and follow `demo/README.md`. Unused-variable warnings and undefined names in `.js` files need type checking, which `demo/tsconfig.json` turns on.

## Package and install

```bash
npm run package                                   # writes bug-buddy-0.3.0.vsix
code --install-extension bug-buddy-0.3.0.vsix
```

## Commands

| Command (prefix "Bug Buddy:") | Effect |
|---|---|
| Activate / Deactivate / Toggle | Turn detection, insects and decorations on or off |
| Analyze Active File | Copy a Claude Code prompt for the file's diagnostics and preview it |
| Show Issues | Pick from every tracked issue in the workspace |
| Clear Decorations | Hide Bug Buddy's editor markers until a new issue appears or you reactivate. VS Code's own squiggles stay |

## Settings

| Setting | Default | |
|---|---|---|
| `bugBuddy.enabled` | `true` | On/off |
| `bugBuddy.insects.error` / `.warning` / `.information` / `.hint` | 3 / 1 / 0 / 0 | Insects per diagnostic |
| `bugBuddy.insects.maxOnScreen` | 30 | Drawing cap; every bug gets one insect before any gets more |
| `bugBuddy.animation.intensity` | `normal` | `off`, `subtle`, `normal`, `playful`. VS Code's reduce-motion setting forces `off` |
| `bugBuddy.sound.enabled` | `false` | Short chirps |

## Security Radar

Watches Node.js security advisories. When a new one matters, Bug Buddy walks in beside your editor with a bubble; **Show me** opens the details. Closing the window marks it as seen, and the same advisory never interrupts twice.

The security settings are user settings only, so a repository you open cannot switch your alerts off.

**Commands:** Open Security Radar, Refresh Security Advisories, Simulate Node.js Security Alert, Clear Security Notifications.

| Setting (`bugBuddy.security.`) | Default | |
|---|---|---|
| `enabled` | `true` | Background checks |
| `pollingInterval` | `30` | Minutes, 15 to 1440 |
| `minimumSeverity` | `high` | Lowest severity that alerts |
| `autoAnimate` | `true` | Off: a plain VS Code notification |
| `showUnaffectedAdvisories` | `true` | List advisories that do not affect you; they never alert |
| `quietHours` | empty | e.g. `22:00-07:00` |

**Sources:** the nodejs.org vulnerability feed, the markdown of each post (from the `nodejs/nodejs.org` repository), `nodejs/security-wg`, and NVD for CVSS scores. Nothing about your project is sent. No language model is involved.

**Is my project affected?** The root of each workspace folder is read (`.nvmrc`, `.node-version`, `package.json` engines and volta, `Dockerfile`), and `node --version` is run from your home directory. An exact version in an affected range is *confirmed*; a range that allows one is *potential*. A patched local Node.js alone never counts as *not affected*.

**Limits**

- The window opens beside the editor: VS Code does not let extensions draw over code.
- Each VS Code window checks on its own, so two windows can each announce a new advisory.
- Advisories are parsed from prose. If nodejs.org changes its layout, fields show as unknown.
- Only posts from the last 120 days (at most 8) are read, and only advisories under 30 days old alert.
- NVD allows few anonymous requests, so CVSS scores arrive over several checks.
- OSV is not queried. It mirrors the CVE records for Node.js itself.

## The AI workflow

"Analyze Active File" does **not** run a model. It builds a prompt (diagnostics plus a few lines of context), puts it on the clipboard and opens a preview. You paste it into Claude Code, which reads your files with your own session. A Claude subscription is not an API a packaged extension can call, so none is assumed.

## Architecture

```
language servers ──► vscode.languages diagnostics
                          │  debounced, only the changed files
                   extension.ts (controller)
                     ├─ core/tracker.ts   stable ids, added / removed
                     ├─ decorations.ts    visible editors
                     ├─ analysis.ts       AnalysisProvider → clipboard hand-off
                     └─ view.ts ──postMessage(state)──► media/main.ts
                                 ◄─ parseWebviewMessage ─┘  mascot, insects, map, list
```

| Path | Role |
|---|---|
| `src/core/` | Pure TypeScript with no VS Code or DOM imports: message contract, tracker, map layout, prompt builder |
| `src/extension.ts` | Lifecycle, commands, events. Owns every disposable |
| `media/` | Webview: GSAP timelines, original SVG characters, CSS states |

Design points:

- **Identity**: a diagnostic is the same issue when severity, source, code and message match; the nearest position wins. Editing above it moves the insect instead of spawning a new one.
- **Trust boundary**: the webview runs under `default-src 'none'` with a nonce. Every message is validated, and it can only open issues by id, never by path.
- **Scope**: the sidebar shows the active file. The tracker covers the workspace.
- **Extending AI**: implement `AnalysisProvider` in `src/analysis.ts`. Detection does not depend on it.

## Tests

```bash
npm test                  # type-check, unit tests, integration tests in a real VS Code
npm run test:unit         # no VS Code needed
# test/buggy/ holds deliberately broken files; the integration run checks each one
```

Integration tests download VS Code unless `VSCODE_EXECUTABLE_PATH` points to a binary (Linux package: `/usr/share/code/code`). `BUG_BUDDY_TEST_ARGS=--ozone-platform=headless` runs them without a window on Linux.

`VSCODE_EXECUTABLE_PATH=/usr/share/code/code node scripts/demo.mjs` replays the recorded demo (needs `ffmpeg` for the video).

See `docs/TEST_REPORT.md`, `docs/DEMO.md` and `docs/AUDIT.md`.

## Implemented and deferred

**Implemented**: diagnostic tracking and deduplication; the eight states (idle, sleeping, detecting, flying, landing, crawling, celebrating, returning); decorations with gutter icons and hovers; click-to-navigate; ten commands; Node.js Security Radar; severity, intensity and sound settings; Claude Code hand-off; VSIX packaging.

**Deferred**: an in-extension AI provider; insects for several files at once; persistence of issue ids across window reloads; VS Code for the Web; Marketplace publishing (needs a publisher id and an icon).

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Notes

- Build tooling resolves `gsap` by path, so a stray Yarn PnP manifest in a parent folder cannot break the build.
- GSAP ships under its own [standard license](https://gsap.com/standard-license), not MIT. Read it before distributing.
