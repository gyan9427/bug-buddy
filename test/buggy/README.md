# Deliberately buggy files

Open this folder in the Extension Development Host and click through the files. These files are meant to be broken; do not fix them here.

| File | Expected in Bug Buddy |
|---|---|
| 01-syntax-error.js | 1 error, line 3 |
| 02-undefined-variable.js | 2 errors, line 5 |
| 03-unused-variables.js | 2 warnings, lines 3 and 4 |
| 04-type-mismatch.ts | 2 errors, lines 2 and 8 |
| 05-null-and-arguments.ts | 3 errors, lines 8, 11 and 17 |
| 06-broken-config.json | at least 1 error from VS Code's JSON service |
| 07-styles.css | 2 warnings, lines 3 and 6 |
| 08-logic-bugs.js | nothing: valid code, wrong behaviour (ask Claude Code) |
| 09-clean.js | nothing |
| 10-many-bugs.js | 12 errors, 36 insects wanted, 30 drawn, at least one on every bug |

The automated check is `test/integration/buggy.ts`.
