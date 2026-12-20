import * as vscode from 'vscode';
import { AnalysisProvider, ClaudeCodeHandoff } from './analysis';
import type { Intensity, Issue, RawDiagnostic, Severity, ViewFile, ViewIssue, ViewState, WebviewMessage } from './core/protocol';
import { IssueTracker } from './core/tracker';
import { Decorations } from './decorations';
import { SecurityApi, SecurityMonitor } from './security/monitor';
import { BugBuddyView } from './view';

/** Language servers republish while you type; wait for them to settle. */
const DIAGNOSTIC_DEBOUNCE_MS = 350;
/** Switching editors fires "no editor" then the new one; coalesce the two. */
const EDITOR_DEBOUNCE_MS = 60;
/** However often diagnostics arrive, render at least this often. */
const MAX_WAIT_MS = 1000;
const MAP_ROWS = 60;

const SEVERITY: Record<vscode.DiagnosticSeverity, Severity> = {
  [vscode.DiagnosticSeverity.Error]: 'error',
  [vscode.DiagnosticSeverity.Warning]: 'warning',
  [vscode.DiagnosticSeverity.Information]: 'info',
  [vscode.DiagnosticSeverity.Hint]: 'hint',
};

function toRaw(d: vscode.Diagnostic): RawDiagnostic {
  return {
    severity: SEVERITY[d.severity],
    message: d.message,
    source: d.source ?? 'diagnostics',
    code: String((typeof d.code === 'object' ? d.code.value : d.code) ?? ''),
    line: d.range.start.line,
    character: d.range.start.character,
    endLine: d.range.end.line,
    endCharacter: d.range.end.character,
  };
}

const config = () => vscode.workspace.getConfiguration('bugBuddy');

function insectsFor(severity: Severity): number {
  const key = severity === 'info' ? 'information' : severity;
  const fallback = severity === 'error' ? 3 : severity === 'warning' ? 1 : 0;
  const value = Math.floor(Number(config().get(`insects.${key}`, fallback)));
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 6) : fallback;
}

/** Read-only window into the running extension, used by the integration tests. */
export interface BugBuddyApi {
  security: SecurityApi;
  snapshot(): {
    active: boolean;
    file: string | undefined;
    issues: ViewIssue[];
    workspaceIssues: Issue[];
    decorations: Record<string, { error: number[]; warning: number[]; info: number[] }>;
    webviewReady: boolean;
    webviewErrors: string[];
    rendered: { issueIds: string[]; insects: number } | undefined;
  };
}

class Controller implements vscode.Disposable {
  private readonly tracker = new IssueTracker();
  private readonly decorations: Decorations;
  private readonly view: BugBuddyView;
  private readonly status: vscode.StatusBarItem;
  private readonly analysis: AnalysisProvider = new ClaudeCodeHandoff();
  private readonly dirty = new Set<string>();
  private readonly added = new Set<string>();
  private readonly resolved = new Set<string>();
  private readonly subscriptions: vscode.Disposable[] = [];
  private timer: NodeJS.Timeout | undefined;
  private due = 0;
  private editor: vscode.TextEditor | undefined;
  private rendered: { issueIds: string[]; insects: number } | undefined;
  private readonly output = vscode.window.createOutputChannel('Bug Buddy');
  private readonly webviewErrors: string[] = [];
  private active = false;
  private decorationsCleared = false;
  private readonly security: SecurityMonitor;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.decorations = new Decorations(context.extensionUri);
    this.view = new BugBuddyView(context.extensionUri, (m) => this.handle(m));
    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.status.command = 'bugBuddy.toggle';

    this.security = new SecurityMonitor(
      context,
      this.output,
      () => config().get<Intensity>('animation.intensity', 'normal'),
      (alert) => this.view.post({ type: 'security', alert }),
    );

    const command = (name: string, run: () => unknown) => vscode.commands.registerCommand(`bugBuddy.${name}`, run);
    this.subscriptions.push(
      this.decorations,
      this.security,
      this.output,
      this.view,
      this.status,
      vscode.window.registerWebviewViewProvider(BugBuddyView.id, this.view),
      command('activate', () => this.setEnabled(true)),
      command('deactivate', () => this.setEnabled(false)),
      command('toggle', () => this.setEnabled(!this.active)),
      command('analyzeFile', () => this.analyze()),
      command('showIssues', () => this.showIssues()),
      command('clearDecorations', () => {
        this.decorationsCleared = true;
        this.decorations.apply(() => []);
      }),
      vscode.languages.onDidChangeDiagnostics((e) => {
        if (!this.active) return;
        for (const uri of e.uris) this.dirty.add(uri.toString());
        this.schedule(DIAGNOSTIC_DEBOUNCE_MS);
      }),
      vscode.window.onDidChangeActiveTextEditor(() => this.schedule(EDITOR_DEBOUNCE_MS)),
      vscode.window.onDidChangeVisibleTextEditors(() => this.schedule(EDITOR_DEBOUNCE_MS)),
      vscode.window.onDidChangeTextEditorVisibleRanges((e) => {
        if (e.textEditor !== this.editor) return;
        this.view.post({ type: 'viewport', ...viewportOf(e.textEditor) });
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration('bugBuddy')) return;
        const wanted = config().get('enabled', true);
        if (wanted !== this.active) this.apply(wanted);
        else this.render();
      }),
    );
    this.apply(config().get('enabled', true));
  }

  private async setEnabled(value: boolean): Promise<void> {
    // Write where the setting already lives, or a workspace value would override the change.
    const scoped = config().inspect('enabled');
    const target = scoped?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
    this.apply(value);
    await config().update('enabled', value, target);
  }

  private apply(enabled: boolean): void {
    this.active = enabled;
    this.decorationsCleared = false;
    this.dirty.clear();
    this.added.clear();
    this.resolved.clear();
    this.tracker.clear();
    if (enabled) {
      for (const [uri] of vscode.languages.getDiagnostics()) this.dirty.add(uri.toString());
    }
    this.flush();
  }

  private schedule(delay: number): void {
    if (this.timer) clearTimeout(this.timer);
    else this.due = Date.now() + MAX_WAIT_MS;
    this.timer = setTimeout(() => this.flush(), Math.max(0, Math.min(delay, this.due - Date.now())));
  }

  private flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    for (const uri of this.dirty) {
      const diagnostics = vscode.languages.getDiagnostics(vscode.Uri.parse(uri)).map(toRaw);
      const tracked = diagnostics.filter((d) => d.severity !== 'hint' || insectsFor('hint') > 0);
      const { added, removed } = this.tracker.update(uri, tracked);
      // Diagnostics also vanish when a file is closed; that is not a fix.
      const stillOpen = vscode.workspace.textDocuments.some((d) => !d.isClosed && d.uri.toString() === uri);
      for (const issue of added) this.added.add(issue.id);
      if (stillOpen) for (const issue of removed) this.resolved.add(issue.id);
      if (added.length && uri === this.editor?.document.uri.toString()) this.decorationsCleared = false;
    }
    this.dirty.clear();
    this.render();
  }

  private currentEditor(): vscode.TextEditor | undefined {
    const focused = vscode.window.activeTextEditor;
    if (focused) return focused;
    // Focus moved to a panel: keep the last file while it is still on screen.
    const uri = this.editor?.document.uri.toString();
    return vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === uri);
  }

  private viewIssues(): ViewIssue[] {
    if (!this.active || !this.editor) return [];
    return this.tracker
      .issuesFor(this.editor.document.uri.toString())
      .map((i) => ({ ...i, insects: insectsFor(i.severity) }));
  }

  private render(): void {
    this.editor = this.currentEditor();
    this.decorations.apply((uri) => (this.active && !this.decorationsCleared ? this.tracker.issuesFor(uri) : []));

    const issues = this.viewIssues();
    this.status.text = this.active ? `$(bug) Bug Buddy: ${issues.length}` : '$(bug) Bug Buddy: off';
    this.status.tooltip = this.active ? 'Bug Buddy is on patrol. Click to deactivate.' : 'Click to activate Bug Buddy.';
    this.status.show();

    if (!this.view.ready) return;
    const state: ViewState = {
      type: 'state',
      active: this.active,
      file: this.editor ? fileOf(this.editor) : null,
      issues,
      added: [...this.added],
      resolved: [...this.resolved],
      workspaceCount: this.tracker.all().length,
      intensity: config().get<Intensity>('animation.intensity', 'normal'),
      sound: config().get('sound.enabled', false),
      maxInsects: config().get('insects.maxOnScreen', 30),
    };
    this.added.clear();
    this.resolved.clear();
    this.view.post(state);
  }

  private handle(message: WebviewMessage): void {
    switch (message.type) {
      case 'ready':
        this.added.clear();
        this.resolved.clear();
        this.render();
        this.security.resendSidebar();
        break;
      case 'openRadar':
        void this.security.openRadar();
        break;
      case 'activate':
        void this.setEnabled(true);
        break;
      case 'deactivate':
        void this.setEnabled(false);
        break;
      case 'analyze':
        void this.analyze();
        break;
      case 'settings':
        void vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${this.context.extension.id}`);
        break;
      case 'showIssues':
        void this.showIssues();
        break;
      case 'open':
        // Only ids we track can be opened, so the webview cannot name an arbitrary file.
        void this.open(this.tracker.find(message.id));
        break;
      case 'error':
        this.output.appendLine(`Sidebar error: ${message.message}`);
        if (this.webviewErrors.length < 20) this.webviewErrors.push(message.message);
        break;
      case 'rendered':
        this.rendered = { issueIds: message.issueIds, insects: message.insects };
        break;
    }
  }

  private async open(issue: Issue | undefined): Promise<void> {
    if (!issue) return;
    try {
      const uri = vscode.Uri.parse(issue.uri);
      const document = await vscode.workspace.openTextDocument(uri);
      const visible = vscode.window.visibleTextEditors.find((e) => e.document === document);
      const editor = await vscode.window.showTextDocument(document, { viewColumn: visible?.viewColumn, preview: true });
      const position = document.validatePosition(new vscode.Position(issue.line, issue.character));
      editor.selection = new vscode.Selection(position, position);
      editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    } catch (error) {
      void vscode.window.showWarningMessage(`Bug Buddy could not open that file: ${error instanceof Error ? error.message : error}`);
    }
  }

  private async showIssues(): Promise<void> {
    const issues = this.tracker.all();
    if (!issues.length) {
      vscode.window.setStatusBarMessage(this.active ? '$(bug) No bugs spotted.' : '$(bug) Bug Buddy is off.', 4000);
      return;
    }
    const icon: Record<Severity, string> = { error: 'error', warning: 'warning', info: 'info', hint: 'lightbulb' };
    const picked = await vscode.window.showQuickPick(
      issues.map((issue) => ({
        label: `$(${icon[issue.severity]}) ${issue.message}`,
        description: `${vscode.workspace.asRelativePath(vscode.Uri.parse(issue.uri))}:${issue.line + 1}`,
        issue,
      })),
      { title: 'Bug Buddy: issues', matchOnDescription: true },
    );
    await this.open(picked?.issue);
  }

  private async analyze(): Promise<void> {
    const editor = this.currentEditor();
    if (!editor) {
      vscode.window.setStatusBarMessage('$(bug) Open a file first.', 4000);
      return;
    }
    const document = editor.document;
    const issues = vscode.languages
      .getDiagnostics(document.uri)
      .filter((d) => d.severity !== vscode.DiagnosticSeverity.Hint)
      .map((d, i) => ({ ...toRaw(d), id: `analysis-${i}`, uri: document.uri.toString() }))
      .sort((a, b) => a.line - b.line);
    await this.analysis.analyze(document, issues);
  }

  api(): BugBuddyApi {
    return {
      security: this.security.api(),
      snapshot: () => ({
        active: this.active,
        file: this.editor?.document.uri.toString(),
        issues: this.viewIssues(),
        workspaceIssues: this.tracker.all(),
        decorations: Object.fromEntries(this.decorations.applied),
        webviewReady: this.view.ready,
        webviewErrors: [...this.webviewErrors],
        rendered: this.rendered,
      }),
    };
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    while (this.subscriptions.length) this.subscriptions.pop()?.dispose();
  }
}

function viewportOf(editor: vscode.TextEditor): { top: number; bottom: number } {
  const ranges = editor.visibleRanges;
  return { top: ranges[0]?.start.line ?? 0, bottom: ranges[ranges.length - 1]?.end.line ?? 0 };
}

function fileOf(editor: vscode.TextEditor): ViewFile {
  const { document } = editor;
  const count = Math.min(document.lineCount, MAP_ROWS);
  const rows = Array.from({ length: count }, (_, i) => {
    const line = document.lineAt(Math.floor((i * document.lineCount) / count));
    return Math.min(line.text.trimEnd().length / 80, 1);
  });
  return {
    uri: document.uri.toString(),
    name: vscode.workspace.asRelativePath(document.uri),
    lineCount: document.lineCount,
    rows,
    viewport: viewportOf(editor),
  };
}

export function activate(context: vscode.ExtensionContext): BugBuddyApi {
  const controller = new Controller(context);
  context.subscriptions.push(controller);
  return controller.api();
}

export function deactivate(): void {
  // Everything is owned by context.subscriptions.
}
