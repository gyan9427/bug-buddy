import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { RadarHostMessage, RadarMessage, parseRadarMessage } from '../core/security/protocol';

/** The radar window, opened beside the editor without taking focus from it. */
export class RadarPanel implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  ready = false;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly onMessage: (message: RadarMessage) => void,
    private readonly onClosed: () => void,
  ) {}

  get open(): boolean {
    return !!this.panel;
  }

  show(focus: boolean): void {
    if (this.panel) return this.panel.reveal(this.panel.viewColumn, !focus);
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel(
      'bugBuddy.securityRadar',
      'Security Radar',
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: !focus },
      { enableScripts: true, localResourceRoots: [media] },
    );
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'resources', 'activity.svg');
    panel.webview.onDidReceiveMessage((raw: unknown) => {
      const message = parseRadarMessage(raw);
      if (!message) return;
      if (message.type === 'ready') this.ready = true;
      this.onMessage(message);
    });
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.ready = false;
      this.onClosed();
    });
    panel.webview.html = this.html(panel.webview);
  }

  post(message: RadarHostMessage): void {
    if (this.ready) void this.panel?.webview.postMessage(message);
  }

  close(): void {
    this.panel?.dispose();
  }

  dispose(): void {
    this.close();
  }

  private html(webview: vscode.Webview): string {
    const uri = (...file: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', ...file));
    const nonce = randomBytes(16).toString('hex');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${uri('style.css')}">
<link rel="stylesheet" href="${uri('security', 'security-panel.css')}">
<title>Security Radar</title>
</head>
<body>
<main>
  <section id="alert" class="alert-view" hidden>
    <div id="bubble" class="bubble" role="alert">
      <p id="bubble-demo" class="demo-tag" hidden>Local demonstration, not a live vulnerability</p>
      <strong id="bubble-title"></strong>
      <p id="bubble-text"></p>
      <div class="actions"><button id="expand">Show me</button><button id="dismiss" class="secondary">Dismiss</button></div>
    </div>
    <div class="walker"><div id="mascot" class="mascot" data-state="idle"></div></div>
  </section>
  <section id="radar" hidden>
    <header>
      <div class="copy"><strong>Security Radar</strong><p id="status" aria-live="polite"></p></div>
      <div class="tools"><button id="refresh" class="link">Refresh</button><button id="settings" class="link">Settings</button><button id="simulate" class="link" hidden>Simulate</button></div>
    </header>
    <article id="details"></article>
    <div class="section-title"><strong>Node.js advisories</strong></div>
    <ul id="list"></ul>
  </section>
</main>
<script nonce="${nonce}" src="${uri('security', 'security-panel.js')}"></script>
</body>
</html>`;
  }
}
