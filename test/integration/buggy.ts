import * as assert from 'assert';
import * as vscode from 'vscode';
import type { BugBuddyApi } from '../../src/extension';
import { assertDecorations, file, runMocha, show, sleep, Snapshot, startBugBuddy, waitFor, write } from './helpers';

/** [severity, 1-based line] for every issue a file should produce. */
const EXPECTED: Record<string, [string, number][]> = {
  '01-syntax-error.js': [['error', 3]],
  '02-undefined-variable.js': [['error', 5], ['error', 5]],
  '03-unused-variables.js': [['warning', 3], ['warning', 4]],
  '04-type-mismatch.ts': [['error', 2], ['error', 8]],
  '05-null-and-arguments.ts': [['error', 8], ['error', 11], ['error', 17]],
  '07-styles.css': [['warning', 3], ['warning', 6]],
};

/** Corrected versions, to check that each kind of bug clears. */
const FIXED: Record<string, [from: string, to: string][]> = {
  '01-syntax-error.js': [['width * height;', 'width * height);']],
  '02-undefined-variable.js': [[' + shipping + taxx', '']],
  '03-unused-variables.js': [['  const upper = name.toUpperCase();\n  const length = name.length;\n', '']],
  '04-type-mismatch.ts': [["'three'", '3'], ["'21'", '21']],
  '05-null-and-arguments.ts': [['user.name.toUpperCase()', "user?.name.toUpperCase() ?? ''"], ['{ id: 1 }', "{ id: 1, name: 'Guest' }"], ["join('Ada')", "join('Ada', 'Lovelace')"]],
  '06-broken-config.json': [['"shop"\n', '"shop",\n'], ['"1.0.0",\n', '"1.0.0"\n']],
  '07-styles.css': [['colr', 'color'], ['\n.unused {\n}\n', '']],
};

export function run(): Promise<void> {
  return runMocha(() => {
    let api: BugBuddyApi;
    const found = (s: Snapshot) => s.issues.map((i) => [i.severity, i.line + 1]);
    const open = async (name: string, what: string, condition: (s: Snapshot) => boolean) => {
      await show(name);
      return waitFor(api, `${name}: ${what}`, (s) => s.file === file(name).toString() && condition(s));
    };

    before(async () => {
      api = await startBugBuddy();
    });

    for (const [name, expected] of Object.entries(EXPECTED)) {
      it(`${name} is reported as expected`, async () => {
        const s = await open(name, 'its issues', (s) => s.issues.length === expected.length);
        assert.deepStrictEqual(found(s), expected);
        assert.strictEqual(s.rendered!.insects, expected.reduce((n, [severity]) => n + (severity === 'error' ? 3 : 1), 0));
        assertDecorations(s);
      });
    }

    it('06-broken-config.json is reported by the JSON service', async () => {
      const s = await open('06-broken-config.json', 'an error', (s) => s.issues.some((i) => i.severity === 'error'));
      assertDecorations(s);
    });

    for (const name of ['08-logic-bugs.js', '09-clean.js']) {
      it(`${name} draws no insects`, async () => {
        await open(name, 'to load', () => true);
        await sleep(4000); // give the language service time to report anything
        const s = await open(name, 'to stay clean', (s) => s.issues.length === 0);
        assert.strictEqual(s.rendered!.insects, 0);
      });
    }

    it('10-many-bugs.js lists all 12 but draws at most 30 insects', async () => {
      const s = await open('10-many-bugs.js', '12 errors', (s) => s.issues.length === 12);
      assert.strictEqual(s.rendered!.insects, 30);
      assertDecorations(s);
    });

    for (const [name, replacements] of Object.entries(FIXED)) {
      it(`${name} clears when fixed`, async () => {
        await open(name, 'its issues', (s) => s.issues.length > 0);
        let text = (await show(name)).document.getText();
        for (const [from, to] of replacements) {
          assert.ok(text.includes(from), `missing ${from}`);
          text = text.replace(from, to);
        }
        await write(name, text);
        const s = await open(name, 'to clear', (s) => s.issues.length === 0);
        assert.strictEqual(s.rendered!.insects, 0);
        assert.deepStrictEqual(s.decorations[s.file!], { error: [], warning: [], info: [] });
      });
    }

    it('had no sidebar errors', async () => {
      assert.deepStrictEqual(api.snapshot().webviewErrors, []);
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });
  });
}
