import type { Advisory, AdvisorySeverity, Impact } from './advisory.types';
import type { Intensity } from '../protocol';

export interface RadarItem {
  advisory: Advisory;
  impact: Impact;
  isNew: boolean;
}

export interface RadarState {
  type: 'radar';
  /** "alert" is the mascot arriving with a bubble; "radar" is the full window. */
  mode: 'alert' | 'radar';
  items: RadarItem[];
  selected: string | null;
  intensity: Intensity;
  monitoring: boolean;
  checking: boolean;
  lastSuccess: string | null;
  error: string | null;
  canSimulate: boolean;
}

export type RadarHostMessage =
  | RadarState
  /** Presses a button in the panel, for the integration tests. */
  | { type: 'press'; button: 'expand' | 'dismiss' };

export interface RadarRendered {
  mode: 'alert' | 'radar';
  mascotEntered: boolean;
  bubble: string;
  details: string;
  items: number;
}

export type RadarMessage =
  | { type: 'ready' | 'expand' | 'dismiss' | 'refresh' | 'simulate' | 'settings' }
  | { type: 'select'; id: string }
  | { type: 'openReference'; id: string }
  | { type: 'error'; message: string }
  | ({ type: 'rendered' } & RadarRendered);

export function parseRadarMessage(raw: unknown): RadarMessage | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const m = raw as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  switch (m.type) {
    case 'ready':
    case 'expand':
    case 'dismiss':
    case 'refresh':
    case 'simulate':
    case 'settings':
      return { type: m.type };
    case 'select':
    case 'openReference':
      return typeof m.id === 'string' && m.id.length < 160 ? { type: m.type, id: m.id } : undefined;
    case 'error':
      return typeof m.message === 'string' ? { type: 'error', message: m.message.slice(0, 500) } : undefined;
    case 'rendered':
      return (m.mode === 'alert' || m.mode === 'radar') && typeof m.mascotEntered === 'boolean' && Number.isInteger(m.items)
        ? { type: 'rendered', mode: m.mode, mascotEntered: m.mascotEntered, bubble: text(m.bubble, 500) ?? '', details: text(m.details, 20_000) ?? '', items: m.items as number }
        : undefined;
    default:
      return undefined;
  }
}

export interface SidebarAlert {
  severity: AdvisorySeverity;
  title: string;
  count: number;
  simulated: boolean;
}
