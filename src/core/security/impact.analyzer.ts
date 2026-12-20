import type { Advisory, AdvisorySeverity, Evidence, Impact, MinimumSeverity } from './advisory.types';
import { matchVersion, parseDeclared } from './version.matcher';

export const UNDETERMINED = 'Project applicability not yet determined.';

export function analyzeImpact(advisory: Advisory, found: readonly Evidence[]): Impact {
  const evidence = found.map((e) => {
    const declared = parseDeclared(e.value);
    return { ...e, verdict: declared ? matchVersion(declared, advisory.affected, advisory.unaffectedMajors) : ('unknown' as const) };
  });
  const has = (v: string) => evidence.some((e) => e.verdict === v);
  const project = evidence.filter((e) => e.kind === 'project');
  if (has('affected')) {
    return { status: 'affected', evidence, summary: 'Confirmed affected version: a Node.js version used here is in the affected range. Whether it can be exploited depends on the conditions below.' };
  }
  if (has('potential')) {
    return { status: 'potential', evidence, summary: 'Potentially affected: this project allows Node.js versions that are in the affected range.' };
  }
  // The local runtime alone says nothing about what the project is deployed on.
  if (project.length && evidence.every((e) => e.verdict === 'not-affected')) {
    return { status: 'not-affected', evidence, summary: 'Not affected: every Node.js version found is outside the affected ranges.' };
  }
  const local = evidence.find((e) => e.kind === 'runtime' && e.verdict === 'not-affected');
  return { status: 'unknown', evidence, summary: local ? `${UNDETERMINED} Your local Node.js ${local.value} is not in an affected range.` : UNDETERMINED };
}

const RANK: Record<AdvisorySeverity, number> = { unknown: 0, low: 1, medium: 2, high: 3, critical: 4 };

export const bySeverityThenDate = (a: Advisory, b: Advisory) =>
  RANK[b.severity] - RANK[a.severity] || (b.published ?? '').localeCompare(a.published ?? '') || a.id.localeCompare(b.id);

/** Older advisories are listed in the radar but never interrupt anyone, e.g. on first install. */
export const RECENT_DAYS = 30;

export interface NotifyOptions {
  minimumSeverity: MinimumSeverity;
  notified: ReadonlySet<string>;
  now: Date;
}

export function isEligible(advisory: Advisory, impact: Impact, options: NotifyOptions): boolean {
  if (options.notified.has(advisory.id) || impact.status === 'not-affected') return false;
  const published = Date.parse(advisory.published ?? '');
  if (Number.isFinite(published) && options.now.getTime() - published > RECENT_DAYS * 86_400_000) return false;
  // Unrated: interrupt only when it is known to apply.
  if (advisory.severity === 'unknown') return impact.status === 'affected';
  return RANK[advisory.severity] >= RANK[options.minimumSeverity];
}

/** "22:00-07:00" in local time; empty or malformed means no quiet hours. */
export function inQuietHours(setting: string, now: Date): boolean {
  const m = /^\s*([01]?\d|2[0-3]):([0-5]\d)\s*-\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/.exec(setting);
  if (!m) return false;
  const start = +m[1] * 60 + +m[2];
  const end = +m[3] * 60 + +m[4];
  const t = now.getHours() * 60 + now.getMinutes();
  return start <= end ? t >= start && t < end : t >= start || t < end;
}
