# Bug Buddy demo workspace

Press F5 in the extension folder ("Run Bug Buddy (demo workspace)"), then open the Bug Buddy icon in the activity bar.

1. Open `app.js`. The mascot idles; no bugs.
2. Change `return total;` to `return totl;`. Three insects emerge for the error.
3. Add `const spare = 1;` inside `cartTotal`. One insect emerges for the warning.
4. Open `pricing.ts` and change `price: 12.5` to `price: 'free'`.
5. Undo the changes and watch the insects celebrate and go home.
6. `intentional-issues.js` is broken from the start, for a quick look.
