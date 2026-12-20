import { mergeAdvisories, addNvd, addWg, fromFeedItem } from './advisory.normalizer';
import { FeedItem, WgEntry, parseFeed, parseNvd, parsePost, parseSecurityWg } from './advisory.parser';
import type { Advisory } from './advisory.types';

export type FetchText = (url: string) => Promise<string>;

export const SOURCES = {
  feed: 'https://nodejs.org/en/feed/vulnerability.xml',
  // The markdown nodejs.org is built from: stable to parse, unlike the rendered page.
  post: (slug: string) => `https://raw.githubusercontent.com/nodejs/nodejs.org/main/apps/site/pages/en/blog/vulnerability/${slug}.md`,
  wg: 'https://raw.githubusercontent.com/nodejs/security-wg/main/vuln/core/index.json',
  nvd: (cve: string) => `https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${cve}`,
};

const POSTS_WITHIN_DAYS = 120;
const MAX_POSTS = 8;
/** NVD allows five anonymous requests per 30 seconds; the rest wait for the next check. */
const MAX_NVD = 4;

export interface Collection {
  advisories: Advisory[];
  /** Optional sources that failed. A failed feed throws instead. */
  warnings: string[];
}

export async function collectAdvisories(fetchText: FetchText, known: readonly Advisory[], now: Date): Promise<Collection> {
  const warnings: string[] = [];
  const attempt = async <T>(label: string, run: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await run();
    } catch (error) {
      warnings.push(`${label}: ${error instanceof Error ? error.message : error}`);
      return undefined;
    }
  };

  const feed = parseFeed(await fetchText(SOURCES.feed));
  if (!feed.length) throw new Error('the Node.js feed had no readable items');
  const recent = feed
    .sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''))
    .filter((i, n) => n === 0 || now.getTime() - Date.parse(i.published ?? '') < POSTS_WITHIN_DAYS * 86_400_000)
    .slice(0, MAX_POSTS);

  const fromPost = async (item: FeedItem): Promise<Advisory[]> => {
    const parsed = await attempt(item.slug, async () => parsePost(await fetchText(SOURCES.post(item.slug)), item));
    if (parsed?.length) return parsed;
    return known.some((a) => a.references.includes(item.url)) ? [] : [fromFeedItem(item)];
  };
  const [posts, wg] = await Promise.all([
    Promise.all(recent.map(fromPost)),
    attempt<WgEntry[]>('security-wg', async () => parseSecurityWg(await fetchText(SOURCES.wg))),
  ]);
  let advisories = mergeAdvisories(known, posts.flat().map((a) => addWg(a, wg ?? [])));

  const unscored = advisories.filter((a) => a.cve && !a.cvss)
    .sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''))
    .slice(0, MAX_NVD);
  for (const advisory of unscored) {
    const record = await attempt(`NVD ${advisory.cve}`, async () => parseNvd(await fetchText(SOURCES.nvd(advisory.cve!)), advisory.cve!));
    advisories = advisories.map((a) => (a.id === advisory.id ? addNvd(a, record) : a));
  }
  return { advisories, warnings };
}
