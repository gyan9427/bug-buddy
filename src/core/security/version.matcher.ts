import type { AffectedRange, Applicability } from './advisory.types';

interface Version {
  core: [number, number, number];
  pre: string[];
}

export function parseVersion(text: string): Version | undefined {
  const m = /^v?(\d{1,4})\.(\d{1,5})\.(\d{1,5})(?:-([0-9A-Za-z.-]+))?$/.exec(text.trim());
  return m ? { core: [+m[1], +m[2], +m[3]], pre: m[4]?.split('.') ?? [] } : undefined;
}

function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i];
  // A prerelease sorts before its release.
  if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const [x, y] = [a.pre[i], b.pre[i]];
    if (x === y) continue;
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    const numeric = /^\d+$/.test(x) && /^\d+$/.test(y);
    return numeric ? +x - +y : x < y ? -1 : 1;
  }
  return 0;
}

export function compareVersions(a: string, b: string): number {
  return compare(parseVersion(a)!, parseVersion(b)!);
}

export function isAffectedVersion(version: string, range: AffectedRange): boolean {
  const v = parseVersion(version);
  const from = parseVersion(range.introduced);
  if (!v || !from || compare(v, from) < 0) return false;
  const fixed = range.fixed ? parseVersion(range.fixed) : undefined;
  if (fixed) return compare(v, fixed) < 0;
  const last = range.lastAffected ? parseVersion(range.lastAffected) : undefined;
  // No known end: the rest of that release line.
  return last ? compare(v, last) <= 0 : v.core[0] === from.core[0];
}

/** A declared version: one exact release, or a set of [from, to) spans. */
export type Declared = { exact: string } | { spans: { from: string; to?: string }[] };

const at = (major: number, minor = 0, patch = 0) => `${major}.${minor}.${patch}`;

/** One comparator set such as ">=20 <23", "^24.1.0", "26.x" or "22 - 24". */
function parseSet(set: string): { from: string; to?: string } | { exact: string } | undefined {
  let from = at(0);
  let to: string | undefined;
  const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(set);
  const tokens = hyphen ? [`>=${hyphen[1]}`, `<=${hyphen[2]}`] : set.replace(/([<>=^~])\s+/g, '$1').split(/\s+/);
  for (const token of tokens) {
    const m = /^(>=|<=|>|<|=|\^|~)?v?(\d+|x|\*)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(-[0-9A-Za-z.-]+)?$/i.exec(token);
    if (!m) return undefined;
    const [, op = '', ...parts] = m;
    const pre = m[5] ?? '';
    const [major, minor, patch] = parts.slice(0, 3).map((p) => (p === undefined || /^[x*]$/i.test(p) ? undefined : +p));
    if (major === undefined) continue;
    const full = minor !== undefined && patch !== undefined;
    if (full && (op === '' || op === '=') && tokens.length === 1) return { exact: at(major, minor, patch) + pre };
    const low = at(major, minor, patch) + pre;
    const next = minor === undefined ? at(major + 1) : patch === undefined ? at(major, minor + 1) : at(major, minor, patch + 1);
    const lower = (v: string) => { if (compareVersions(v, from) > 0) from = v; };
    const upper = (v: string) => { if (!to || compareVersions(v, to) < 0) to = v; };
    if (op === '>=') lower(low);
    else if (op === '>') lower(full ? at(major, minor, patch! + 1) : next);
    else if (op === '<') upper(low);
    else if (op === '<=') upper(next);
    else {
      lower(low);
      if (op === '^') upper(major > 0 || minor === undefined ? at(major + 1) : at(0, minor + 1));
      else if (op === '~') upper(minor === undefined ? at(major + 1) : at(major, minor + 1));
      else upper(next);
    }
  }
  return { from, to };
}

/** Undefined for things like "lts/*" that do not name versions. */
export function parseDeclared(text: string): Declared | undefined {
  const sets = text.trim().split('||').map((s) => s.trim()).filter(Boolean).map(parseSet);
  if (!sets.length || sets.some((s) => !s)) return undefined;
  if (sets.length === 1 && 'exact' in sets[0]!) return sets[0] as { exact: string };
  return {
    spans: sets.map((s) => ('exact' in s! ? { from: s.exact, to: nextPatch(s.exact) } : s as { from: string; to?: string })),
  };
}

function nextPatch(version: string): string {
  const [a, b, c] = parseVersion(version)!.core;
  return at(a, b, c + 1);
}

const majorOf = (version: string) => parseVersion(version)!.core[0];

export function matchVersion(declared: Declared, affected: AffectedRange[], unaffectedMajors: number[]): Applicability {
  if (!affected.length) return 'unknown';
  const mentioned = new Set([...affected.map((r) => majorOf(r.introduced)), ...unaffectedMajors]);
  if ('exact' in declared) {
    if (affected.some((r) => isAffectedVersion(declared.exact, r))) return 'affected';
    return mentioned.has(majorOf(declared.exact)) ? 'not-affected' : 'unknown';
  }
  const highest = Math.max(...mentioned);
  let allStated = true;
  for (const span of declared.spans) {
    for (const range of affected) {
      // Version ranges do not select prereleases, so alpha-only ranges cannot overlap them.
      if (parseVersion(range.introduced)!.pre.length) continue;
      const start = compareVersions(span.from, range.introduced) > 0 ? span.from : range.introduced;
      if ((!span.to || compareVersions(start, span.to) < 0) && isAffectedVersion(start, range)) return 'potential';
    }
    const last = span.to
      ? majorOf(span.to) - (compareVersions(span.to, at(majorOf(span.to))) === 0 ? 1 : 0)
      : Math.max(highest, majorOf(span.from));
    for (let m = majorOf(span.from); m <= Math.min(last, majorOf(span.from) + 100); m++) allStated &&= mentioned.has(m);
  }
  return allStated ? 'not-affected' : 'unknown';
}
