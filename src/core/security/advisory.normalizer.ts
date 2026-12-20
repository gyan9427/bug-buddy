import type { Advisory } from './advisory.types';
import type { FeedItem, NvdRecord, WgEntry } from './advisory.parser';

/** Node.js posts win; the other sources only fill what a post did not say. */
export function addWg(advisory: Advisory, entries: readonly WgEntry[]): Advisory {
  const entry = advisory.cve ? entries.find((e) => e.cves.includes(advisory.cve!)) : undefined;
  if (!entry) return advisory;
  return {
    ...advisory,
    severity: advisory.severity === 'unknown' ? entry.severity : advisory.severity,
    affected: advisory.affected.length ? advisory.affected : entry.affected,
    description: advisory.description ?? entry.overview ?? entry.description,
  };
}

export function addNvd(advisory: Advisory, record: NvdRecord | undefined): Advisory {
  if (!record) return advisory;
  return {
    ...advisory,
    cvss: record.cvss ?? advisory.cvss,
    severity: advisory.severity === 'unknown' ? record.severity : advisory.severity,
    description: advisory.description ?? record.description,
  };
}

/** For a post that could not be read: what the feed alone says, everything else unknown. */
export function fromFeedItem(item: FeedItem): Advisory {
  const cve = /CVE-\d{4}-\d{4,7}/.exec(item.title)?.[0];
  return {
    id: cve ?? item.slug,
    cve,
    title: item.title,
    published: item.published,
    severity: 'unknown',
    affected: [],
    unaffectedMajors: [],
    references: [item.url],
  };
}

/** Keeps what was known before when a newer fetch comes back with less. */
function combine(old: Advisory, next: Advisory): Advisory {
  return {
    ...next,
    cve: next.cve ?? old.cve,
    published: [old.published, next.published].filter(Boolean).sort()[0],
    severity: next.severity === 'unknown' ? old.severity : next.severity,
    cvss: next.cvss ?? old.cvss,
    affected: next.affected.length ? next.affected : old.affected,
    unaffectedMajors: next.unaffectedMajors.length ? next.unaffectedMajors : old.unaffectedMajors,
    description: next.description ?? old.description,
    conditions: next.conditions ?? old.conditions,
    consequences: next.consequences ?? old.consequences,
    remediation: next.remediation ?? old.remediation,
    references: [...new Set([...next.references, ...old.references])],
  };
}

/** One record per id; a CVE replaces the feed-only placeholder for the same post. */
export function mergeAdvisories(known: readonly Advisory[], incoming: readonly Advisory[]): Advisory[] {
  const byId = new Map(known.map((a) => [a.id, a]));
  for (const advisory of incoming) {
    const old = byId.get(advisory.id);
    byId.set(advisory.id, old ? combine(old, advisory) : advisory);
  }
  const covered = new Set([...byId.values()].filter((a) => a.cve).flatMap((a) => a.references));
  return [...byId.values()].filter((a) => a.cve || !covered.has(a.references[0]));
}
