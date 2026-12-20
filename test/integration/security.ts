import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { SOURCES } from '../../src/core/security/advisory.collector';
import type { BugBuddyApi } from '../../src/extension';
import { runMocha, show, sleep, startBugBuddy, waitFor, write } from './helpers';

const fixture = (name: string) => fs.readFileSync(path.resolve(__dirname, '../../test/fixtures/security', name), 'utf8');

/** Recorded responses, dated now so the advisory always counts as recent. */
async function recorded(url: string): Promise<string> {
  if (url === SOURCES.feed) return fixture('feed.xml').replace(/<pubDate>[^<]*/g, `<pubDate>${new Date().toUTCString()}`);
  if (url.includes('json-parse-vulnerability.md')) return fixture('json-parse.md');
  if (url === SOURCES.wg) return fixture('security-wg.json');
  if (url.endsWith('.md')) return fixture('releases.md');
  return url.includes('143945') ? fixture('nvd.json') : '{"vulnerabilities":[]}';
}

export function run(): Promise<void> {
  return runMocha(() => {
    let api: BugBuddyApi;
    const radar = () => api.security.snapshot();
    type Radar = ReturnType<typeof radar>;

    async function until(what: string, condition: (s: Radar) => boolean): Promise<Radar> {
      const end = Date.now() + 30_000;
      while (Date.now() < end) {
        if (condition(radar())) return radar();
        await sleep(100);
      }
      return assert.fail(`timed out waiting for ${what}: ${JSON.stringify(radar())}`);
    }
    const tabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.label === 'Security Radar');

    before(async () => {
      api = await startBugBuddy();
      await show('app.js');
    });

    it('registers the security commands', async () => {
      const commands = await vscode.commands.getCommands(true);
      for (const name of ['openSecurityRadar', 'refreshSecurityAdvisories', 'simulateSecurityAlert', 'clearSecurityNotifications']) {
        assert.ok(commands.includes(`bugBuddy.${name}`), name);
      }
    });

    it('simulation: the mascot walks in with a bubble, beside the editor, without taking focus', async () => {
      await vscode.commands.executeCommand('bugBuddy.simulateSecurityAlert');
      const s = await until('the mascot to arrive', (s) => s.rendered?.mode === 'alert' && s.rendered.mascotEntered);
      assert.match(s.rendered!.bubble, /Local demonstration/);
      assert.match(s.rendered!.bubble, /CRITICAL: Node\.js JSON Parser Memory Corruption/);
      assert.ok(vscode.window.activeTextEditor?.document.fileName.endsWith('app.js'));
      assert.strictEqual(tabs().length, 1);
    });

    it('expands into the details', async () => {
      await sleep(1500);
      api.security.test!.press('expand');
      const s = await until('the details', (s) => !!s.rendered?.details.includes('Exploitation'));
      for (const text of ['Local demonstration', 'CVE-2026-143945', 'critical', 'Not verified', '26.x before 26.15.1', 'Fixed in', 'nodejs.org']) {
        assert.ok(s.rendered!.details.includes(text), text);
      }
    });

    it('leaves no trace of the demonstration in history, and dismisses', async () => {
      assert.deepStrictEqual(radar().stored, []);
      assert.deepStrictEqual(radar().notified, []);
      await vscode.commands.executeCommand('bugBuddy.simulateSecurityAlert');
      await until('the bubble again', (s) => s.rendered?.mode === 'alert');
      await sleep(1500);
      api.security.test!.press('dismiss');
      const s = await until('the window to close', (s) => !s.panelOpen);
      assert.deepStrictEqual(s.alerted, []);
    });

    it('announces a discovered advisory once', async () => {
      const before = radar().announcements;
      await api.security.test!.refresh(recorded);
      const s = await until('the alert', (s) => s.rendered?.mode === 'alert');
      assert.ok(s.stored.includes('CVE-2026-143945'));
      assert.ok(s.notified.includes('CVE-2026-143945'));
      assert.strictEqual(s.announcements, before + 1);
      api.security.test!.press('dismiss');
      await until('the window to close', (s) => !s.panelOpen);
      await api.security.test!.refresh(recorded);
      await sleep(500);
      assert.strictEqual(radar().announcements, before + 1);
      assert.strictEqual(radar().panelOpen, false);
    });

    it('keeps saved results when the network fails', async () => {
      await api.security.test!.refresh(async () => { throw new Error('offline'); });
      assert.strictEqual(radar().lastError, 'offline');
      assert.ok(radar().stored.length > 0);
    });

    it('reopens the radar', async () => {
      await vscode.commands.executeCommand('bugBuddy.openSecurityRadar');
      const s = await until('the radar', (s) => s.rendered?.mode === 'radar' && s.rendered.items > 0);
      assert.match(s.rendered!.details, /JSON\.parse/);
      await vscode.commands.executeCommand('bugBuddy.clearSecurityNotifications');
      assert.strictEqual(radar().panelOpen, false);
    });

    it('leaves diagnostics working, with no webview errors', async () => {
      await write('app.js', 'const = 5;\n');
      await waitFor(api, 'insects for a syntax error', (s) => s.issues.some((i) => i.severity === 'error'));
      assert.deepStrictEqual(radar().webviewErrors, []);
      assert.deepStrictEqual(api.snapshot().webviewErrors, []);
    });
  });
}
