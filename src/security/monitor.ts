import * as vscode from 'vscode';
import { collectAdvisories, FetchText } from '../core/security/advisory.collector';
import { AdvisoryStore } from '../core/security/advisory.store';
import type { Advisory, Evidence, MinimumSeverity } from '../core/security/advisory.types';
import { demoAdvisory } from '../core/security/demo';
import { analyzeImpact, bySeverityThenDate, inQuietHours, isEligible } from '../core/security/impact.analyzer';
import type { RadarItem, RadarMessage, RadarRendered, SidebarAlert } from '../core/security/protocol';
import type { Intensity } from '../core/protocol';
import { detectNodeVersions } from './environment';
import { fetchText } from './fetch';
import { RadarPanel } from './panel';

const FIRST_CHECK_MS = 4000;
/** How often to see whether quiet hours have ended. */
const QUIET_RETRY_MS = 5 * 60_000;

const settings = () => vscode.workspace.getConfiguration('bugBuddy.security');

export interface SecurityApi {
  snapshot(): {
    panelOpen: boolean;
    rendered: RadarRendered | undefined;
    stored: string[];
    notified: string[];
    alerted: string[];
    announcements: number;
    webviewErrors: string[];
    lastError: string | null;
  };
  /** Present in the test host only. */
  test?: { refresh(fetch: FetchText): Promise<void>; press(button: 'expand' | 'dismiss'): void };
}

/** Independent of the diagnostics engine: it has its own data, timer and window. */
export class SecurityMonitor implements vscode.Disposable {
  private readonly store: AdvisoryStore;
  private readonly panel: RadarPanel;
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  private readonly subscriptions: vscode.Disposable[] = [];
  private pollTimer: NodeJS.Timeout | undefined;
  private quietTimer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | undefined;
  private lastError: string | null = null;
  private evidence: Evidence[] = [];
  private demo: Advisory | undefined;
  private mode: 'alert' | 'radar' = 'radar';
  private selected: string | null = null;
  /** Ids in the alert currently waiting for the user. */
  private alerted: string[] = [];
  private announcements = 0;
  private rendered: RadarRendered | undefined;
  private readonly webviewErrors: string[] = [];
  private disposed = false;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly output: vscode.OutputChannel,
    private readonly intensity: () => Intensity,
    private readonly sidebar: (alert: SidebarAlert | null) => void,
  ) {
    this.store = new AdvisoryStore(context.globalState);
    this.panel = new RadarPanel(context.extensionUri, (m) => this.handle(m), () => this.panelClosed());
    this.status.command = 'bugBuddy.openSecurityRadar';
    const command = (name: string, run: () => unknown) => vscode.commands.registerCommand(`bugBuddy.${name}`, run);
    this.subscriptions.push(
      this.panel,
      this.status,
      command('openSecurityRadar', () => this.openRadar()),
      command('refreshSecurityAdvisories', () => this.refresh(true)),
      command('simulateSecurityAlert', () => this.simulate()),
      command('clearSecurityNotifications', () => this.clear()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration('bugBuddy.security')) return;
        this.schedule(FIRST_CHECK_MS);
        this.push();
      }),
    );
    // Tests drive the checks themselves, with recorded responses instead of the network.
    if (context.extensionMode !== vscode.ExtensionMode.Test) this.schedule(FIRST_CHECK_MS);
  }

  private get enabled(): boolean {
    return settings().get('enabled', true);
  }

  private schedule(delay?: number): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = undefined;
    if (this.disposed || !this.enabled || this.context.extensionMode === vscode.ExtensionMode.Test) return;
    const minutes = Number(settings().get('pollingInterval', 30));
    const interval = Math.min(Math.max(Number.isFinite(minutes) ? minutes : 30, 15), 1440) * 60_000;
    this.pollTimer = setTimeout(() => void this.refresh(false), delay ?? interval);
  }

  /** Only one check runs at a time; a second caller waits for the same one. */
  refresh(manual: boolean, fetch: FetchText = fetchText): Promise<void> {
    this.inFlight ??= this.check(fetch).finally(() => {
      this.inFlight = undefined;
      this.schedule();
      this.push();
    });
    this.push();
    return this.inFlight.then(() => {
      if (manual) {
        vscode.window.setStatusBarMessage(
          this.lastError ? '$(warning) Security Radar could not reach Node.js. Showing saved results.' : '$(shield) Security advisories are up to date.',
          5000,
        );
      }
    });
  }

  private async check(fetch: FetchText): Promise<void> {
    try {
      const { advisories, warnings } = await collectAdvisories(fetch, this.store.read().advisories, new Date());
      if (this.disposed) return;
      for (const warning of warnings) this.output.appendLine(`Security Radar: ${warning}`);
      await this.store.saveAdvisories(advisories, new Date());
      this.lastError = null;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.output.appendLine(`Security Radar: check failed: ${this.lastError}`);
    }
    await this.announce();
  }

  private items(): RadarItem[] {
    const { advisories } = this.store.read();
    const hideUnaffected = !settings().get('showUnaffectedAdvisories', true);
    const alerted = new Set(this.alerted);
    const all = [...(this.demo ? [this.demo] : []), ...advisories.sort(bySeverityThenDate)];
    return all
      .map((advisory) => ({ advisory, impact: analyzeImpact(advisory, this.evidence), isNew: alerted.has(advisory.id) }))
      .filter((i) => i.advisory.simulated || !hideUnaffected || i.impact.status !== 'not-affected');
  }

  /** Raises at most one alert, however many advisories are new. */
  private async announce(): Promise<void> {
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = undefined;
    if (this.disposed || !this.enabled) return;
    this.evidence = await detectNodeVersions();
    const data = this.store.read();
    const now = new Date();
    const options = {
      minimumSeverity: settings().get<MinimumSeverity>('minimumSeverity', 'high'),
      notified: new Set(data.notified),
      now,
    };
    const fresh = data.advisories
      .filter((a) => isEligible(a, analyzeImpact(a, this.evidence), options))
      .sort(bySeverityThenDate);
    if (!fresh.length) return;
    if (inQuietHours(settings().get('quietHours', ''), now)) {
      // Not marked as notified, so it is raised when quiet hours end.
      this.quietTimer = setTimeout(() => void this.announce(), QUIET_RETRY_MS);
      return;
    }
    const ids = fresh.map((a) => a.id);
    await this.store.markNotified(ids);
    this.alerted = [...ids, ...this.alerted.filter((i) => !ids.includes(i))];
    this.raise(fresh[0]);
  }

  private raise(primary: Advisory): void {
    this.announcements++;
    this.selected = primary.id;
    this.updateIndicators();
    if (settings().get('autoAnimate', true)) {
      // Do not yank someone out of the full window they are already reading.
      if (!this.panel.open) this.mode = 'alert';
      this.panel.show(false);
      this.push();
      return;
    }
    const label = primary.simulated ? '[Local demonstration] ' : '';
    void vscode.window
      // Notifications turn [text](command:...) into links, and the title is remote text.
      .showWarningMessage(`${label}Bug Buddy: ${primary.severity} Node.js vulnerability: ${primary.title.replace(/\[/g, '(').replace(/\]/g, ')')}`, 'Open Security Radar')
      .then((choice) => choice && this.openRadar());
  }

  private alertFor(): SidebarAlert | null {
    const known = [...(this.demo ? [this.demo] : []), ...this.store.read().advisories];
    const waiting = known.filter((a) => this.alerted.includes(a.id));
    const primary = waiting.find((a) => a.id === this.selected) ?? waiting[0];
    return primary ? { severity: primary.severity, title: primary.title, count: waiting.length, simulated: !!primary.simulated } : null;
  }

  private updateIndicators(): void {
    const alert = this.alertFor();
    this.sidebar(alert);
    if (!alert) return this.status.hide();
    this.status.text = `$(shield) ${alert.simulated ? 'Demo alert' : `${alert.count} security`}`;
    this.status.tooltip = `${alert.title}. Click to open Security Radar.`;
    this.status.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    this.status.show();
  }

  /** The sidebar asks for this when its webview (re)loads. */
  resendSidebar(): void {
    this.sidebar(this.alertFor());
  }

  async openRadar(): Promise<void> {
    this.mode = 'radar';
    this.evidence = await detectNodeVersions();
    this.panel.show(true);
    this.push();
  }

  async simulate(): Promise<void> {
    this.evidence = await detectNodeVersions();
    // Start from a fresh window so the whole entrance plays every time, without dismissing real alerts.
    const waiting = this.alerted.filter((i) => !i.startsWith('DEMO-'));
    this.panel.close();
    this.alerted = waiting;
    this.demo = demoAdvisory();
    this.alerted = [this.demo.id, ...this.alerted.filter((i) => i !== this.demo!.id)];
    this.raise(this.demo);
  }

  /** Marks everything known as seen and puts the mascot back. */
  async clear(): Promise<void> {
    await this.store.markNotified(this.store.read().advisories.map((a) => a.id));
    this.alerted = [];
    this.demo = undefined;
    this.selected = null;
    this.panel.close();
    this.updateIndicators();
  }

  private dismiss(): void {
    this.alerted = [];
    this.demo = undefined;
    this.selected = null;
    this.panel.close();
    this.updateIndicators();
  }

  /** Closing the tab, from the bubble or the full window, means the alert has been seen. */
  private panelClosed(): void {
    this.rendered = undefined;
    this.mode = 'radar';
    if (!this.disposed) this.dismiss();
  }

  private push(): void {
    if (!this.panel.ready) return;
    this.panel.post({
      type: 'radar',
      mode: this.mode,
      items: this.items(),
      selected: this.selected,
      intensity: this.intensity(),
      monitoring: this.enabled,
      checking: !!this.inFlight,
      lastSuccess: this.store.read().lastSuccess ?? null,
      error: this.lastError,
      canSimulate: this.context.extensionMode !== vscode.ExtensionMode.Production,
    });
  }

  private handle(message: RadarMessage): void {
    switch (message.type) {
      case 'ready':
        this.push();
        break;
      case 'expand':
        this.mode = 'radar';
        this.push();
        break;
      case 'dismiss':
        this.dismiss();
        break;
      case 'refresh':
        void this.refresh(true);
        break;
      case 'simulate':
        void this.simulate();
        break;
      case 'settings':
        void vscode.commands.executeCommand('workbench.action.openSettings', 'bugBuddy.security');
        break;
      case 'select':
        this.selected = message.id;
        this.push();
        break;
      case 'openReference': {
        // The webview names an advisory, never a URL.
        const url = this.items().find((i) => i.advisory.id === message.id)?.advisory.references[0];
        if (url?.startsWith('https://nodejs.org/')) void vscode.env.openExternal(vscode.Uri.parse(url));
        break;
      }
      case 'error':
        this.output.appendLine(`Security Radar window error: ${message.message}`);
        if (this.webviewErrors.length < 20) this.webviewErrors.push(message.message);
        break;
      case 'rendered': {
        const { type: _, ...rendered } = message;
        this.rendered = rendered;
        break;
      }
    }
  }

  api(): SecurityApi {
    return {
      snapshot: () => ({
        panelOpen: this.panel.open,
        rendered: this.rendered,
        stored: this.store.read().advisories.map((a) => a.id),
        notified: this.store.read().notified,
        alerted: [...this.alerted],
        announcements: this.announcements,
        webviewErrors: [...this.webviewErrors],
        lastError: this.lastError,
      }),
      ...(this.context.extensionMode === vscode.ExtensionMode.Test && {
        test: {
          refresh: (fetch: FetchText) => this.refresh(false, fetch),
          press: (button: 'expand' | 'dismiss') => this.panel.post({ type: 'press', button }),
        },
      }),
    };
  }

  dispose(): void {
    this.disposed = true;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.quietTimer) clearTimeout(this.quietTimer);
    while (this.subscriptions.length) this.subscriptions.pop()?.dispose();
  }
}
