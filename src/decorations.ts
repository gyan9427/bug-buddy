import * as vscode from 'vscode';
import type { Issue } from './core/protocol';

const KINDS = ['error', 'warning', 'info'] as const;
type Kind = (typeof KINDS)[number];

const STYLE: Record<Kind, { theme: string; tint: string }> = {
  error: { theme: 'editorError.foreground', tint: 'rgba(240, 86, 86, 0.10)' },
  warning: { theme: 'editorWarning.foreground', tint: 'rgba(230, 170, 40, 0.09)' },
  info: { theme: 'editorInfo.foreground', tint: 'rgba(80, 160, 240, 0.07)' },
};

export class Decorations implements vscode.Disposable {
  private readonly types: Record<Kind, vscode.TextEditorDecorationType>;
  /** What was last applied per document; VS Code cannot be asked, so tests read this. */
  readonly applied = new Map<string, Record<Kind, number[]>>();

  constructor(extensionUri: vscode.Uri) {
    const create = (kind: Kind) =>
      vscode.window.createTextEditorDecorationType({
        isWholeLine: true,
        backgroundColor: STYLE[kind].tint,
        overviewRulerColor: new vscode.ThemeColor(STYLE[kind].theme),
        overviewRulerLane: vscode.OverviewRulerLane.Right,
        gutterIconPath: vscode.Uri.joinPath(extensionUri, 'resources', `gutter-${kind}.svg`),
        gutterIconSize: '85%',
      });
    this.types = { error: create('error'), warning: create('warning'), info: create('info') };
  }

  /** Decorates every visible editor; pass nothing to clear. */
  apply(issuesFor: (uri: string) => readonly Issue[]): void {
    this.applied.clear();
    for (const editor of vscode.window.visibleTextEditors) {
      const uri = editor.document.uri.toString();
      const issues = issuesFor(uri);
      const lines: Record<Kind, number[]> = { error: [], warning: [], info: [] };
      // One decoration per line, coloured by its worst issue.
      const byLine = new Map<number, Issue[]>();
      for (const issue of issues) {
        const line = Math.min(issue.line, editor.document.lineCount - 1);
        byLine.set(line, [...(byLine.get(line) ?? []), issue]);
      }
      const options: Record<Kind, vscode.DecorationOptions[]> = { error: [], warning: [], info: [] };
      for (const [line, group] of byLine) {
        const kind = KINDS.find((k) => group.some((i) => i.severity === k));
        if (!kind) continue;
        const hover = new vscode.MarkdownString('**Bug Buddy**');
        for (const issue of group) {
          hover.appendMarkdown('\n\n');
          hover.appendText(`${issue.severity}: ${issue.message} (${issue.source})`);
        }
        options[kind].push({ range: editor.document.lineAt(line).range, hoverMessage: hover });
        lines[kind].push(line);
      }
      for (const kind of KINDS) editor.setDecorations(this.types[kind], options[kind]);
      this.applied.set(uri, lines);
    }
  }

  dispose(): void {
    for (const kind of KINDS) this.types[kind].dispose();
  }
}
