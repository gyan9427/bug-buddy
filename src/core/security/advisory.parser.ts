// Turns each source's raw text into partial advisories. Input is untrusted: anything
// that does not match the expected shape is left out rather than guessed.
import type { Advisory, AffectedRange, AdvisorySeverity, Cvss } from './advisory.types';
import { parseVersion } from './version.matcher';

export interface FeedItem {
  title: string;
  url: string;
  slug: string;
  published?: string;
}


const POST_URL = /^https:\/\/nodejs\.org\/en\/blog\/vulnerability\/([a-z0-9][a-z0-9.-]{0,120})$/;
const CVE = /CVE-\d{4}-\d{4,7}/;

const isoDate = (text: unknown): string | undefined => {
  const t = typeof text === 'string' ? Date.parse(text) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
};

// Input is remote and the regexes run on the extension host, so sizes are bounded first:
// a hostile document must not be able to freeze the editor.
const MAX_DOCUMENT = 300_000;
const MAX_LINE = 4000;

const bounded = (text: string) => {
  if (text.length > MAX_DOCUMENT) throw new Error('document too large to parse');
  return text;
};

const decode = (text: string) =>
  text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
    .trim();

/** Markdown to plain text. The result is only ever shown with textContent. */
export function plain(markdown: string): string {
  return markdown
    .slice(0, 20_000)
    .replace(/\[([^\[\]]{0,500})\]\([^()\s]{0,2000}\)/g, '$1')
    .replace(/<[^>\n]{1,200}>/g, '')
    .replace(/\*\*|`/g, '')
    // Unwrap hard-wrapped lines, keeping paragraphs and list items.
    .replace(/([^\n])\n(?!\n|\s*(?:[-*] |\d+\. ))\s*/g, '$1 ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 6000);
}

export function parseFeed(xml: string): FeedItem[] {
  if (!/<rss[\s>]/.test(xml)) throw new Error('not an RSS feed');
  const items: FeedItem[] = [];
  // Split rather than match across the document, which is quadratic when tags are not closed.
  for (const chunk of bounded(xml).split('</item>').slice(0, -1)) {
    const start = chunk.lastIndexOf('<item');
    if (start < 0) continue;
    const body = chunk.slice(start, start + MAX_LINE);
    const tag = (name: string) => decode(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(body)?.[1] ?? '');
    const url = tag('link');
    const slug = POST_URL.exec(url)?.[1];
    const title = tag('title').slice(0, 300);
    if (slug && title) items.push({ title, url, slug, published: isoDate(tag('pubDate')) });
  }
  return items;
}

function severityOf(text: unknown): AdvisorySeverity {
  const s = String(text ?? '').toLowerCase();
  return s === 'critical' || s === 'high' || s === 'medium' || s === 'low' ? s : 'unknown';
}

const lineStart = (version: string) => {
  const v = parseVersion(version)!;
  return `${v.core[0]}.0.0${v.pre.length ? '-0' : ''}`;
};

/** Reads the "Affected versions:" bullets, e.g. "Node.js 26, up to 26.15.0, is affected. The fix is available in 26.15.1." */
function affectedBullets(block: string): { affected: AffectedRange[]; unaffectedMajors: number[] } {
  const affected: AffectedRange[] = [];
  const unaffectedMajors: number[] = [];
  for (const bullet of plain(block).split('\n').filter((l) => /^[-*] /.test(l))) {
    const major = /Node\.js (\d{1,3})\b/.exec(bullet)?.[1];
    if (!major) continue;
    if (/\bnot affected\b/i.test(bullet)) {
      unaffectedMajors.push(+major);
      continue;
    }
    const version = (re: RegExp) => {
      const v = re.exec(bullet)?.[1]?.replace(/[.-]+$/, '');
      return v && parseVersion(v) ? v : undefined;
    };
    const fixed = version(/fix(?:ed)? (?:is )?(?:available )?in (?:Node\.js )?v?([\d][0-9A-Za-z.-]*)/i);
    const lastAffected = version(/up to (?:and including )?v?(\d+\.\d+\.\d+[0-9A-Za-z.-]*)/i);
    if (!/\baffected\b/i.test(bullet)) continue;
    const known = fixed ?? lastAffected;
    affected.push({ introduced: known ? lineStart(known) : `${major}.0.0`, ...(fixed ? { fixed } : lastAffected ? { lastAffected } : {}) });
  }
  return { affected, unaffectedMajors };
}

/** The markdown source of a nodejs.org vulnerability post: one advisory per CVE heading. */
export function parsePost(markdown: string, item: FeedItem): Advisory[] {
  const text = bounded(markdown).split('\n').map((l) => l.replace(/\r$/, '').slice(0, MAX_LINE)).join('\n')
    .replace(/^---\n[\s\S]*?\n---\n/, '');
  const second = text.split(/^(?=## )/m);
  const action = second.find((s) => /^## Recommended action/i.test(s));
  const remediation = action && plain(action.replace(/^##[^\n]*\n/, ''));

  // Release posts name the fixed releases only in the download list.
  const downloads = new Map<number, string>();
  const downloadSection = second.find((s) => /^## Downloads/i.test(s)) ?? '';
  for (const [, v] of downloadSection.matchAll(/\[Node\.js v?(\d+\.\d+\.\d+)\]/g)) downloads.set(+v.split('.')[0], v);

  const advisories: Advisory[] = [];
  for (const section of text.split(/^(?=##?#? )/m)) {
    // Posts use "##" or "###" per issue. The advisory's own id is the last one in brackets:
    // a title may also name an earlier CVE ("Incomplete fix for CVE-...").
    const heading = /^###? (.*)/.exec(section)?.[1].slice(0, 600).trimEnd();
    const tail = heading && /\((CVE-\d{4}-\d{4,7})[^)]{0,100}\)[ \t]{0,10}(?:-[ \t]{0,10}\((critical|high|medium|low)\))?$/i.exec(heading);
    if (!heading || !tail) continue;
    const cve = tail[1];
    const body = section.slice(section.indexOf('\n') + 1);
    const cut = (re: RegExp) => re.exec(body)?.index ?? body.length;
    const impactAt = cut(/^Impact:/m);
    const conditionsAt = cut(/^Conditions for[^\n]*:/m);
    const affectedAt = cut(/^Affected versions:/m);
    const until = (from: number) => Math.min(...[conditionsAt, affectedAt, body.length].filter((i) => i > from));

    let { affected, unaffectedMajors } = affectedBullets(body.slice(affectedAt));
    if (!affected.length) {
      // "affects Node.js 26.x, 24.x, and 22.x" or "affects all users in active release lines: 24.x, 26.x".
      const stated = /\baffects (?:all users (?:in|of) )?(?:(?:the )?active release lines: |Node\.js |the )?((?:\d+\.x(?:,? and |, | )?)+)/i
        .exec(plain(body).replace(/\s+/g, ' '))?.[1] ?? '';
      affected = [...stated.matchAll(/(\d+)\.x/g)].map(([, m]) => ({ introduced: `${m}.0.0`, ...(downloads.has(+m) ? { fixed: downloads.get(+m) } : {}) }));
    }
    const thanks = (s: string) => s.replace(/(^|\n)Thank(?:s| you)\b[\s\S]*$/, '').trim();
    advisories.push({
      id: cve,
      cve,
      title: plain(heading.slice(0, tail.index).trimEnd()).slice(0, 300),
      published: item.published,
      severity: severityOf(tail[2]),
      affected,
      unaffectedMajors,
      description: thanks(plain(body.slice(0, Math.min(impactAt, conditionsAt, affectedAt)))) || undefined,
      consequences: impactAt < body.length ? thanks(plain(body.slice(impactAt, until(impactAt)).replace(/^Impact:/, ''))) || undefined : undefined,
      conditions: conditionsAt < body.length ? plain(body.slice(conditionsAt, until(conditionsAt)).replace(/^Conditions for[^\n]*:/, '')) || undefined : undefined,
      remediation: remediation || undefined,
      references: [item.url],
    });
  }
  return advisories;
}

export interface WgEntry {
  cves: string[];
  severity: AdvisorySeverity;
  affected: AffectedRange[];
  description?: string;
  overview?: string;
  url?: string;
}

/** nodejs/security-wg vuln/core/index.json. Only the "N.x" / "^N.a.b" forms are trusted. */
export function parseSecurityWg(json: string): WgEntry[] {
  const data: unknown = JSON.parse(json);
  if (typeof data !== 'object' || data === null) throw new Error('unexpected security-wg shape');
  return Object.values(data).flatMap((raw): WgEntry[] => {
    const e = raw as Record<string, unknown>;
    if (!e || !Array.isArray(e.cve)) return [];
    const patched = new Map<number, string>();
    for (const [, v] of String(e.patched ?? '').matchAll(/\^(\d+\.\d+\.\d+)/g)) patched.set(+v.split('.')[0], v);
    const lines = String(e.vulnerable ?? '').split('||').map((s) => /^(\d+)\.x$/.exec(s.trim())?.[1]);
    const affected = lines.every(Boolean)
      ? lines.map((m) => ({ introduced: `${m}.0.0`, ...(patched.has(+m!) ? { fixed: patched.get(+m!) } : {}) }))
      : [];
    const str = (v: unknown, max: number) => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
    return [{
      cves: e.cve.filter((c): c is string => typeof c === 'string' && CVE.test(c)),
      severity: severityOf(e.severity),
      affected,
      description: str(e.description, 300),
      overview: str(e.overview, 6000),
      url: POST_URL.test(String(e.ref)) ? String(e.ref) : undefined,
    }];
  });
}

export interface NvdRecord {
  cvss?: Cvss;
  severity: AdvisorySeverity;
  description?: string;
}

export function parseNvd(json: string, cve: string): NvdRecord | undefined {
  const data = JSON.parse(json) as { vulnerabilities?: { cve?: Record<string, any> }[] };
  const record = data.vulnerabilities?.find((v) => v.cve?.id === cve)?.cve;
  if (!record) return undefined;
  const metrics = ['cvssMetricV40', 'cvssMetricV31', 'cvssMetricV30'].flatMap((k) => record.metrics?.[k] ?? []);
  const metric = metrics.find((m: any) => m.type === 'Primary') ?? metrics[0];
  const score = metric?.cvssData?.baseScore;
  const cvss = typeof score === 'number' && score >= 0 && score <= 10
    ? { score, version: String(metric.cvssData.version ?? ''), vector: String(metric.cvssData.vectorString ?? '').slice(0, 200), source: 'NVD' }
    : undefined;
  const description = record.descriptions?.find((d: any) => d.lang === 'en')?.value;
  return {
    cvss,
    severity: cvss ? severityOf(metric.cvssData.baseSeverity) : 'unknown',
    description: typeof description === 'string' ? description.slice(0, 6000) : undefined,
  };
}
