import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { HostMessage, WebviewMessage, parseWebviewMessage } from './core/protocol';

export class BugBuddyView implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly id = 'bugBuddy.dashboard';
  private view?: vscode.WebviewView;
  private readonly subscriptions: vscode.Disposable[] = [];
  /** True once the script in the current webview has said it is listening. */
  ready = false;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly onMessage: (message: WebviewMessage) => void,
  ) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.release();
    this.view = view;
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    this.subscriptions.push(
      view.webview.onDidReceiveMessage((raw: unknown) => {
        const message = parseWebviewMessage(raw);
        if (!message) return;
        if (message.type === 'ready') this.ready = true;
        this.onMessage(message);
      }),
      view.onDidDispose(() => this.release()),
    );
    view.webview.html = this.html(view.webview);
  }

  post(message: HostMessage): void {
    if (this.ready) void this.view?.webview.postMessage(message);
  }

  private release(): void {
    this.ready = false;
    this.view = undefined;
    while (this.subscriptions.length) this.subscriptions.pop()?.dispose();
  }

  dispose(): void {
    this.release();
  }

  private html(webview: vscode.Webview): string {
    const uri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', file));
    const nonce = randomBytes(16).toString('hex');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${uri('style.css')}">
<title>Bug Buddy</title>
</head>
<body>
<main>
  <header>
    <div class="copy" aria-live="polite"><strong id="mood">Waking up…</strong><p id="subline"></p></div>
    <span id="badge" class="badge">ACTIVE</span>
  </header>
  <button id="security" class="security-alert" hidden></button>
  <section id="stage" class="stage" aria-label="Bug Buddy's home and a map of the active file">
    <div class="home"><div id="mascot" class="mascot" data-state="idle"></div></div>
    <div class="map-title"><span id="map-file">No file open</span><span class="hint">map of file</span></div>
    <div id="map" class="map"><div id="rows"></div><div id="viewport" class="viewport" hidden></div><div id="labels"></div></div>
    <div id="insects"></div>
  </section>
  <p class="caveat">Insects show <em>where in the file</em> each issue is. The real markers are in the editor gutter. Click a bug to jump there.</p>
  <section class="stats">
    <div><strong id="total-count">0</strong><span>Bugs</span></div>
    <div class="error"><strong id="error-count">0</strong><span>Errors</span></div>
    <div class="warning"><strong id="warning-count">0</strong><span>Warnings</span></div>
  </section>
  <div class="actions">
    <button id="power">Deactivate</button>
    <button id="analyze" class="secondary" title="Copies a prompt for Claude Code. The extension sends nothing.">Ask Claude Code</button>
    <button id="radar" class="secondary">Security Radar</button>
    <button id="settings" class="secondary">Settings</button>
  </div>
  <section>
    <div class="section-title"><strong>Sightings in this file</strong><button id="all" class="link"></button></div>
    <ul id="list"></ul>
  </section>
</main>
<script nonce="${nonce}" src="${uri('main.js')}"></script>
</body>
</html>`;
  }
}
