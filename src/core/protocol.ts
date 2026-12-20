// Types and message contract shared by the extension host and the webview.
// No vscode or DOM imports: both sides and the unit tests use this file.
import type { SidebarAlert } from './security/protocol';

export type Severity = 'error' | 'warning' | 'info' | 'hint';
export type Intensity = 'off' | 'subtle' | 'normal' | 'playful';

export interface RawDiagnostic {
  severity: Severity;
  message: string;
  source: string;
  code: string;
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
}

export interface Issue extends RawDiagnostic {
  /** Stable for as long as the diagnostic exists, even when edits move it. */
  id: string;
  uri: string;
}

export interface ViewIssue extends Issue {
  insects: number;
}

export interface ViewFile {
  uri: string;
  name: string;
  lineCount: number;
  /** Relative length (0..1) of sampled lines, to draw the code map. */
  rows: number[];
  viewport: { top: number; bottom: number };
}

export interface ViewState {
  type: 'state';
  active: boolean;
  file: ViewFile | null;
  issues: ViewIssue[];
  /** Ids newly detected since the last message. */
  added: string[];
  /** Ids that were fixed since the last message. */
  resolved: string[];
  workspaceCount: number;
  intensity: Intensity;
  sound: boolean;
  maxInsects: number;
}

export type HostMessage =
  | ViewState
  | { type: 'viewport'; top: number; bottom: number }
  | { type: 'security'; alert: SidebarAlert | null };

export type WebviewMessage =
  | { type: 'ready' | 'activate' | 'deactivate' | 'analyze' | 'settings' | 'showIssues' | 'openRadar' }
  | { type: 'open'; id: string }
  | { type: 'error'; message: string }
  | { type: 'rendered'; issueIds: string[]; insects: number };

/** Everything arriving from the webview goes through here; unknown shapes are dropped. */
export function parseWebviewMessage(raw: unknown): WebviewMessage | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case 'ready':
    case 'activate':
    case 'deactivate':
    case 'analyze':
    case 'settings':
    case 'showIssues':
    case 'openRadar':
      return { type: m.type };
    case 'open':
      return typeof m.id === 'string' && m.id.length < 40 ? { type: 'open', id: m.id } : undefined;
    case 'error':
      return typeof m.message === 'string' ? { type: 'error', message: m.message.slice(0, 500) } : undefined;
    case 'rendered':
      return Array.isArray(m.issueIds) && m.issueIds.every((i) => typeof i === 'string') && Number.isInteger(m.insects)
        ? { type: 'rendered', issueIds: m.issueIds as string[], insects: m.insects as number }
        : undefined;
    default:
      return undefined;
  }
}
