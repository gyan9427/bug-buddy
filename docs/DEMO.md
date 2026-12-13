# Demonstration

Run on 2026-12-13 with VS Code 1.148.0 on Linux, in an Extension Development Host with a throwaway profile, on a headless display. `scripts/demo.mjs` drove it with real mouse and keyboard events. Screenshots are unedited captures of that run; `demo.mp4` / `demo.gif` record demos A–D and re-activation, and `demo-log.txt` holds the observed values.

Code changes in demos B–D were written to the file on disk, which VS Code reloads, not typed.

## A. Clean workspace
![clean](screenshots/a-clean.png)

## B. An error appears
The mascot reacts, three scouts fly out, then settle at line 8 of the map. The editor shows the squiggle, tint and gutter bug.

![detecting](screenshots/b1-detecting.png)
![flying](screenshots/b2-flying.png)
![perched](screenshots/b3-perched.png)

## C. Several issues, and navigation
Three errors and one warning give 10 insects. Clicking the insect for line 17 moved the cursor from `Ln 1, Col 1` to `Ln 17, Col 30`.

![multiple](screenshots/c1-multiple.png)
![navigated](screenshots/c2-clicked-insect.png)

## D. Fixing
![celebrating](screenshots/d1-celebrating.png)
![returning](screenshots/d2-returning.png)
![all clear](screenshots/d3-all-clear.png)

Deactivated:

![sleeping](screenshots/e0-sleeping.png)

## E. AI workflow
There are two separate things here.

**1. What the packaged extension does.** "Ask Claude Code" builds a prompt, copies it and previews it. No model runs inside the extension. The exact clipboard content is in `example-analysis-prompt.md`.

![hand-off](screenshots/e1-ask-claude.png)

**2. What Claude Code then did** (the development agent, in the session that built this version, not the extension):

| Diagnostic | Cause | Minimal fix |
|---|---|---|
| Line 4, `unused` never read (6133) | Declared, never used | Delete the line |
| Line 5, cannot find `usr` (2552) | Typo for the parameter `user` | `user.name` |
| Line 9, variable declaration expected (1134, twice) | `const = 5;` has no name. Both diagnostics come from this one line | Delete `broken()`, or name the variable |

Beyond the diagnostics: `greet()` throws if `user` is undefined; nothing in the file declares that it cannot be.

Check: with those fixes applied to a copy, `tsc -p` on the demo configuration reported 0 errors (before: the two syntax errors, which hide the semantic ones from command-line `tsc`).

## Settings and Show Issues
![show issues](screenshots/f1-show-issues.png)
![settings](screenshots/f2-settings.png)
