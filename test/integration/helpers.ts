import * as assert from 'assert';
import Mocha from 'mocha';
import * as vscode from 'vscode';
import type { BugBuddyApi } from '../../src/extension';

export type Snapshot = ReturnType<BugBuddyApi['snapshot']>;

export function runMocha(define: () => void): Promise<void> {
  const mocha = new Mocha({ ui: 'bdd', timeout: 90_000, color: true });
  mocha.suite.emit('pre-require', global, '', mocha);
  define();
  return new Promise((resolve, reject) => {
    mocha.run((failures) => (failures ? reject(new Error(`${failures} test(s) failed`)) : resolve()));
  });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const file = (name: string) => vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0].uri, name);
export const lines = (s: Snapshot, severity: string) => [...new Set(s.issues.filter((i) => i.severity === severity).map((i) => i.line))];

export function assertDecorations(s: Snapshot): void {
  const applied = s.decorations[s.file!];
  assert.deepStrictEqual(applied.error, lines(s, 'error'));
  assert.deepStrictEqual(applied.warning, lines(s, 'warning').filter((l) => !applied.error.includes(l)));
}

/** Waits for a condition, and for the sidebar to have drawn exactly what the host tracks. */
export async function waitFor(api: BugBuddyApi, what: string, condition: (s: Snapshot) => boolean, timeout = 60_000): Promise<Snapshot> {
  const end = Date.now() + timeout;
  let last = api.snapshot();
  while (Date.now() < end) {
    last = api.snapshot();
    const synced = !!last.rendered && last.rendered.issueIds.join() === last.issues.map((i) => i.id).join() &&
      last.rendered.insects === Math.min(30, last.issues.reduce((n, i) => n + i.insects, 0));
    if (synced && condition(last)) return last;
    await sleep(100);
  }
  assert.fail(`timed out waiting for ${what}: ${JSON.stringify({ issues: last.issues, rendered: last.rendered, file: last.file })}`);
}

export async function show(name: string): Promise<vscode.TextEditor> {
  const document = await vscode.workspace.openTextDocument(file(name));
  return vscode.window.showTextDocument(document, { preview: false });
}

export async function write(name: string, text: string): Promise<void> {
  const { document } = await show(name);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
  assert.ok(await vscode.workspace.applyEdit(edit));
  await document.save();
}

export async function startBugBuddy(): Promise<BugBuddyApi> {
  const api = await vscode.extensions.getExtension<BugBuddyApi>('local-dev.bug-buddy')!.activate();
  await vscode.commands.executeCommand('bugBuddy.dashboard.focus');
  return api;
}
