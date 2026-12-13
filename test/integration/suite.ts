import * as assert from 'assert';
import Mocha from 'mocha';
import * as vscode from 'vscode';
import type { BugBuddyApi } from '../../src/extension';

type Snapshot = ReturnType<BugBuddyApi['snapshot']>;

export function run(): Promise<void> {
  const mocha = new Mocha({ ui: 'bdd', timeout: 90_000, color: true });
  mocha.suite.emit('pre-require', global, '', mocha);
  define();
  return new Promise((resolve, reject) => {
    mocha.run((failures) => (failures ? reject(new Error(`${failures} test(s) failed`)) : resolve()));
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function define(): void {
  let api: BugBuddyApi;
  const snapshot = () => api.snapshot();
  const root = () => vscode.workspace.workspaceFolders![0].uri;
  const file = (name: string) => vscode.Uri.joinPath(root(), name);
  const originals = new Map<string, string>();

  /** Waits for a condition, and for the sidebar to have drawn exactly what the host tracks. */
  async function until(what: string, condition: (s: Snapshot) => boolean, timeout = 60_000): Promise<Snapshot> {
    const end = Date.now() + timeout;
    let last = snapshot();
    while (Date.now() < end) {
      last = snapshot();
      const ids = last.issues.map((i) => i.id).join();
      const synced = !!last.rendered && last.rendered.issueIds.join() === ids &&
        last.rendered.insects === Math.min(30, last.issues.reduce((n, i) => n + i.insects, 0));
      if (synced && condition(last)) return last;
      await sleep(100);
    }
    assert.fail(`timed out waiting for ${what}: ${JSON.stringify({ issues: last.issues, rendered: last.rendered, file: last.file })}`);
  }

  async function show(name: string): Promise<vscode.TextEditor> {
    const document = await vscode.workspace.openTextDocument(file(name));
    if (!originals.has(name)) originals.set(name, document.getText());
    return vscode.window.showTextDocument(document, { preview: false });
  }

  async function write(name: string, text: string): Promise<void> {
    const { document } = await show(name);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
    assert.ok(await vscode.workspace.applyEdit(edit));
    await document.save();
  }

  const restore = (name: string) => write(name, originals.get(name)!);
  const clean = (name: string) => until(`${name} to be clean`, (s) => s.file === file(name).toString() && s.issues.length === 0);
  const lines = (s: Snapshot, severity: string) => [...new Set(s.issues.filter((i) => i.severity === severity).map((i) => i.line))];

  function assertDecorations(s: Snapshot): void {
    const applied = s.decorations[s.file!];
    assert.deepStrictEqual(applied.error, lines(s, 'error'));
    assert.deepStrictEqual(applied.warning, lines(s, 'warning').filter((l) => !applied.error.includes(l)));
  }

  before(async () => {
    const extension = vscode.extensions.getExtension<BugBuddyApi>('local-dev.bug-buddy')!;
    api = await extension.activate();
    await vscode.commands.executeCommand('bugBuddy.dashboard.focus');
    await show('app.js');
    await until('the sidebar to render', (s) => s.webviewReady && s.file === file('app.js').toString());
  });

  it('activates and registers all six commands', async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const name of ['activate', 'deactivate', 'toggle', 'analyzeFile', 'showIssues', 'clearDecorations']) {
      assert.ok(commands.includes(`bugBuddy.${name}`), name);
    }
  });

  it('shows a clean file with no insects', async () => {
    const s = await clean('app.js');
    assert.strictEqual(s.rendered!.insects, 0);
    assert.strictEqual(s.active, true);
  });

  it('1. JavaScript syntax error: three insects per error', async () => {
    await write('app.js', originals.get('app.js')! + '\nconst = 5;\n');
    const s = await until('a syntax error', (s) => s.issues.some((i) => i.severity === 'error'));
    assert.ok(s.issues.filter((i) => i.severity === 'error').every((i) => i.insects === 3));
    assertDecorations(s);
    await restore('app.js');
    await clean('app.js');
  });

  it('2. TypeScript type mismatch', async () => {
    await show('pricing.ts');
    await write('pricing.ts', originals.get('pricing.ts')!.replace('price: 12.5', "price: 'free'"));
    const s = await until('TS2322', (s) => s.issues.some((i) => i.code === '2322'));
    assert.strictEqual(s.issues[0].line, 7);
    assert.strictEqual(s.rendered!.insects, 3);
    assertDecorations(s);
    await restore('pricing.ts');
    await clean('pricing.ts');
  });

  it('3. undefined variable', async () => {
    await show('app.js');
    await write('app.js', originals.get('app.js')!.replace('return total;', 'return totl;'));
    const s = await until('an undefined name', (s) => s.issues.some((i) => /totl/.test(i.message) && i.severity === 'error'));
    assertDecorations(s);
    await restore('app.js');
    await clean('app.js');
  });

  it('4. unused variable: a warning with one insect', async () => {
    await write('app.js', originals.get('app.js')!.replace('let total = 0;', 'const spare = 1;\n  let total = 0;'));
    const s = await until('an unused warning', (s) => s.issues.some((i) => i.code === '6133'));
    assert.strictEqual(s.issues[0].severity, 'warning');
    assert.strictEqual(s.rendered!.insects, 1);
    assertDecorations(s);
    await restore('app.js');
    await clean('app.js');
  });

  it('keeps ids across republishes and moved lines (no duplicate insects)', async () => {
    const broken = originals.get('app.js')!.replace('return total;', 'return totl;');
    await write('app.js', broken);
    const first = await until('the error', (s) => s.issues.length > 0);
    await write('app.js', `// moved down\n\n${broken}`);
    const moved = await until('the error to move', (s) => s.issues[0]?.line === first.issues[0].line + 2);
    assert.deepStrictEqual(moved.issues.map((i) => i.id), first.issues.map((i) => i.id));
    assert.strictEqual(moved.rendered!.insects, first.rendered!.insects);
  });

  it('5. fixing an issue removes its insects and decorations', async () => {
    await restore('app.js');
    const s = await clean('app.js');
    assert.strictEqual(s.rendered!.insects, 0);
    assert.deepStrictEqual(s.decorations[s.file!], { error: [], warning: [], info: [] });
  });

  it('6. switching files keeps sidebar, decorations and ids in step', async () => {
    await show('intentional-issues.js');
    const before = await until('the demo issues', (s) => s.issues.length >= 3 && lines(s, 'error').length >= 2 && lines(s, 'warning').length === 1);
    assertDecorations(before);
    await show('app.js');
    await clean('app.js');
    await show('intentional-issues.js');
    const after = await until('the demo issues again', (s) => s.issues.length === before.issues.length);
    assert.deepStrictEqual(after.issues.map((i) => i.id), before.issues.map((i) => i.id));
  });

  it('7. closing the editor empties the sidebar', async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    const s = await until('no file', (s) => s.file === undefined);
    assert.strictEqual(s.rendered!.insects, 0);
    assert.deepStrictEqual(s.decorations, {});
    await show('intentional-issues.js');
    await until('the issues to return', (s) => s.issues.length >= 3);
  });

  it('8. deactivate and re-activate', async () => {
    const before = snapshot();
    await vscode.commands.executeCommand('bugBuddy.deactivate');
    const off = await until('it to switch off', (s) => !s.active);
    assert.strictEqual(off.rendered!.insects, 0);
    assert.strictEqual(off.workspaceIssues.length, 0);
    assert.deepStrictEqual(off.decorations[off.file!], { error: [], warning: [], info: [] });
    await vscode.commands.executeCommand('bugBuddy.toggle');
    const on = await until('it to switch on', (s) => s.active && s.issues.length === before.issues.length);
    assertDecorations(on);
  });

  it('survives 25 off/on cycles without accumulating anything', async () => {
    const before = snapshot();
    for (let i = 0; i < 25; i++) {
      await vscode.commands.executeCommand('bugBuddy.deactivate');
      await vscode.commands.executeCommand('bugBuddy.activate');
    }
    const after = await until('a settled state', (s) => s.active && s.issues.length === before.issues.length);
    assert.strictEqual(after.rendered!.insects, before.rendered!.insects);
    assert.strictEqual(after.workspaceIssues.length, before.workspaceIssues.length);
  });

  it('honours the severity mapping, and deduplicates identical diagnostics', async () => {
    await show('app.js');
    await clean('app.js');
    const collection = vscode.languages.createDiagnosticCollection('test');
    const make = (line: number, severity: vscode.DiagnosticSeverity) => new vscode.Diagnostic(new vscode.Range(line, 0, line, 4), `level ${severity}`, severity);
    const { Error: error, Information: info, Hint: hint } = vscode.DiagnosticSeverity;
    const config = vscode.workspace.getConfiguration('bugBuddy');
    try {
      collection.set(file('app.js'), [make(2, error), make(2, error), make(3, info), make(4, hint)]);
      const s = await until('the defaults', (s) => s.issues.length === 2);
      assert.deepStrictEqual(s.issues.map((i) => [i.severity, i.insects]), [['error', 3], ['info', 0]]);
      await config.update('insects.error', 1, vscode.ConfigurationTarget.Global);
      await config.update('insects.information', 1, vscode.ConfigurationTarget.Global);
      await until('the new mapping', (s) => s.rendered?.insects === 2);
    } finally {
      collection.dispose();
      await config.update('insects.error', undefined, vscode.ConfigurationTarget.Global);
      await config.update('insects.information', undefined, vscode.ConfigurationTarget.Global);
    }
    await clean('app.js');
  });

  it('Clear Decorations removes markers until something new appears', async () => {
    await show('intentional-issues.js');
    await until('the demo issues', (s) => s.issues.length >= 3);
    await vscode.commands.executeCommand('bugBuddy.clearDecorations');
    assert.deepStrictEqual(snapshot().decorations[snapshot().file!], { error: [], warning: [], info: [] });
    assert.ok(snapshot().issues.length >= 3);
    await write('intentional-issues.js', originals.get('intentional-issues.js') ?? (await show('intentional-issues.js')).document.getText());
    const text = (await show('intentional-issues.js')).document.getText();
    await write('intentional-issues.js', `${text}export const more = nothing;\n`);
    const s = await until('a new issue', (s) => s.issues.some((i) => /nothing/.test(i.message)));
    assertDecorations(s);
    await write('intentional-issues.js', text);
  });

  it('animations run to the end without webview errors', async () => {
    for (let i = 0; i < 4; i++) {
      await show('intentional-issues.js');
      await until('issues', (s) => s.issues.length >= 3);
      await sleep(i * 700); // interrupt flights at different points
      await show('app.js');
      await clean('app.js');
    }
    await show('intentional-issues.js');
    await sleep(3000);
    assert.deepStrictEqual(snapshot().webviewErrors, []);
  });

  it('every animation intensity, and sound, work without errors', async () => {
    const config = vscode.workspace.getConfiguration('bugBuddy');
    try {
      await config.update('sound.enabled', true, vscode.ConfigurationTarget.Global);
      for (const intensity of ['off', 'subtle', 'playful']) {
        await config.update('animation.intensity', intensity, vscode.ConfigurationTarget.Global);
        await show('app.js');
        await clean('app.js');
        await write('app.js', originals.get('app.js')!.replace('return total;', 'return totl;'));
        await until(`insects at ${intensity}`, (s) => s.rendered?.insects === 3);
        await sleep(2000);
        await restore('app.js');
        await clean('app.js');
        await sleep(1500);
      }
      assert.deepStrictEqual(snapshot().webviewErrors, []);
    } finally {
      await config.update('sound.enabled', undefined, vscode.ConfigurationTarget.Global);
      await config.update('animation.intensity', undefined, vscode.ConfigurationTarget.Global);
    }
  });

  it('Analyze Active File copies a prompt and keeps the file active', async () => {
    await show('intentional-issues.js');
    await until('the demo issues', (s) => s.issues.length >= 3);
    const previous = await vscode.env.clipboard.readText();
    await vscode.env.clipboard.writeText('');
    await vscode.commands.executeCommand('bugBuddy.analyzeFile');
    const prompt = await vscode.env.clipboard.readText();
    await vscode.env.clipboard.writeText(previous);
    assert.match(prompt, /intentional-issues\.js/);
    assert.match(prompt, /usr/);
    assert.strictEqual(vscode.window.activeTextEditor!.document.uri.toString(), file('intentional-issues.js').toString());
  });
}
