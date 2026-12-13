import * as vscode from 'vscode';
import type { Issue } from './core/protocol';
import { buildAnalysisPrompt } from './core/report';

/** Seam for a future supported AI integration; detection never depends on it. */
export interface AnalysisProvider {
  analyze(document: vscode.TextDocument, issues: readonly Issue[]): Promise<void>;
}

/** Writes a prompt to the clipboard and a preview tab. The developer decides what to do with it. */
export class ClaudeCodeHandoff implements AnalysisProvider {
  async analyze(document: vscode.TextDocument, issues: readonly Issue[]): Promise<void> {
    const prompt = buildAnalysisPrompt(
      vscode.workspace.asRelativePath(document.uri),
      document.getText().split(/\r?\n/),
      issues,
    );
    await vscode.env.clipboard.writeText(prompt);
    const report = await vscode.workspace.openTextDocument({ language: 'markdown', content: prompt });
    await vscode.window.showTextDocument(report, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true, preview: true });
    vscode.window.setStatusBarMessage('$(bug) Prompt copied. Paste it into Claude Code.', 6000);
  }
}
