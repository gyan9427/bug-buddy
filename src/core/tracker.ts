import type { Issue, RawDiagnostic } from './protocol';

export interface Changes {
  added: Issue[];
  removed: Issue[];
}

const fingerprint = (d: RawDiagnostic) => JSON.stringify([d.severity, d.source, d.code, d.message]);
const rangeKey = (d: RawDiagnostic) => `${d.line}:${d.character}:${d.endLine}:${d.endCharacter}`;
const distance = (a: RawDiagnostic, b: RawDiagnostic) =>
  Math.abs(a.line - b.line) * 10_000 + Math.abs(a.character - b.character);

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
      unmatched.set(key, [...(unmatched.get(key) ?? []), issue]);
    }

    const incoming = [...unique.values()];
    const matches = new Map<RawDiagnostic, Issue>();
    // Closest pairs first, so two identical messages cannot swap identities.
    const pairs = incoming.flatMap((d) => (unmatched.get(fingerprint(d)) ?? []).map((old) => ({ d, old })));
    pairs.sort((a, b) => distance(a.d, a.old) - distance(b.d, b.old));
    const taken = new Set<Issue>();
    for (const { d, old } of pairs) {
      if (matches.has(d) || taken.has(old)) continue;
      matches.set(d, old);
      taken.add(old);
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
