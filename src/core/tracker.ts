import type { Issue, RawDiagnostic } from './protocol';

export interface Changes {
  added: Issue[];
  removed: Issue[];
}

const fingerprint = (d: RawDiagnostic) => JSON.stringify([d.severity, d.source, d.code, d.message]);
const rangeKey = (d: RawDiagnostic) => `${d.line}:${d.character}:${d.endLine}:${d.endCharacter}`;
const distance = (a: RawDiagnostic, b: RawDiagnostic) =>
  Math.abs(a.line - b.line) * 10_000 + Math.abs(a.character - b.character);

const MAX_PAIRS = 10_000;

/**
 * Gives diagnostics a stable identity. VS Code republishes the whole list for a
 * file on every change, so an issue is "the same" when severity, source, code and
 * message match; among equals the nearest position wins. An edit that only moves
 * a line therefore keeps the id and does not spawn a new insect.
 */
export class IssueTracker {
  private readonly byUri = new Map<string, Issue[]>();
  private sequence = 0;

  update(uri: string, diagnostics: readonly RawDiagnostic[]): Changes {
    const unique = new Map<string, RawDiagnostic>();
    for (const d of diagnostics) unique.set(`${fingerprint(d)}@${rangeKey(d)}`, d);

    const unmatched = new Map<string, Issue[]>();
    for (const issue of this.byUri.get(uri) ?? []) {
      const key = fingerprint(issue);
      const group = unmatched.get(key);
      if (group) group.push(issue);
      else unmatched.set(key, [issue]);
    }

    const incoming = [...unique.values()];
    const matches = new Map<RawDiagnostic, Issue>();
    const taken = new Set<Issue>();
    const pair = (d: RawDiagnostic, old: Issue) => {
      if (matches.has(d) || taken.has(old)) return;
      matches.set(d, old);
      taken.add(old);
    };
    // Issues that did not move match directly, which is nearly all of them on a republish.
    const unmoved = new Map([...unmatched.values()].flat().map((old) => [`${fingerprint(old)}@${rangeKey(old)}`, old]));
    for (const d of incoming) {
      const old = unmoved.get(`${fingerprint(d)}@${rangeKey(d)}`);
      if (old) pair(d, old);
    }
    const moved = new Map<string, RawDiagnostic[]>();
    for (const d of incoming) {
      if (matches.has(d)) continue;
      const key = fingerprint(d);
      const group = moved.get(key);
      if (group) group.push(d);
      else moved.set(key, [d]);
    }
    for (const [key, group] of moved) {
      const olds = (unmatched.get(key) ?? []).filter((old) => !taken.has(old));
      if (group.length * olds.length > MAX_PAIRS) {
        // Thousands of identical messages: pair in document order instead of comparing all of them.
        const byPosition = (a: RawDiagnostic, b: RawDiagnostic) => a.line - b.line || a.character - b.character;
        group.sort(byPosition);
        olds.sort(byPosition);
        for (let i = 0; i < Math.min(group.length, olds.length); i++) pair(group[i], olds[i]);
        continue;
      }
      // Closest pairs first, so two identical messages cannot swap identities.
      const pairs = group.flatMap((d) => olds.map((old) => ({ d, old })));
      pairs.sort((a, b) => distance(a.d, a.old) - distance(b.d, b.old));
      for (const { d, old } of pairs) pair(d, old);
    }

    const added: Issue[] = [];
    const next = incoming.map((d) => {
      const previous = matches.get(d);
      const issue: Issue = { ...d, uri, id: previous?.id ?? `bug-${++this.sequence}` };
      if (!previous) added.push(issue);
      return issue;
    });
    const removed = (this.byUri.get(uri) ?? []).filter((old) => !taken.has(old));

    next.sort((a, b) => a.line - b.line || a.character - b.character);
    if (next.length) this.byUri.set(uri, next);
    else this.byUri.delete(uri);
    return { added, removed };
  }

  issuesFor(uri: string): readonly Issue[] {
    return this.byUri.get(uri) ?? [];
  }

  all(): Issue[] {
    return [...this.byUri.values()].flat();
  }

  find(id: string): Issue | undefined {
    return this.all().find((i) => i.id === id);
  }

  clear(): void {
    this.byUri.clear();
  }
}
