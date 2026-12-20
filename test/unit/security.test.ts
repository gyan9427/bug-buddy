import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { SOURCES, collectAdvisories } from '../../src/core/security/advisory.collector';
import { fromFeedItem, mergeAdvisories } from '../../src/core/security/advisory.normalizer';
import { parseFeed, parseNvd, parsePost, parseSecurityWg } from '../../src/core/security/advisory.parser';
import { AdvisoryStore } from '../../src/core/security/advisory.store';
import type { Advisory, Evidence } from '../../src/core/security/advisory.types';
import { demoAdvisory } from '../../src/core/security/demo';
import { analyzeImpact, inQuietHours, isEligible } from '../../src/core/security/impact.analyzer';
import { projectEvidence } from '../../src/core/security/project.parser';
import { parseRadarMessage } from '../../src/core/security/protocol';
import { compareVersions, matchVersion, parseDeclared } from '../../src/core/security/version.matcher';

const fixture = (name: string) => fs.readFileSync(path.resolve(__dirname, '../../test/fixtures/security', name), 'utf8');
const NOW = new Date('2026-12-20T12:00:00Z');
const items = parseFeed(fixture('feed.xml'));
const json = parsePost(fixture('json-parse.md'), items[0])[0];
const releases = parsePost(fixture('releases.md'), items[1]);
const runtime = (value: string): Evidence => ({ source: 'node', value, kind: 'runtime' });
const project = (value: string): Evidence => ({ source: '.nvmrc', value, kind: 'project' });

describe('parsing the real sources', () => {
  it('reads the feed', () => {
    assert.equal(items.length, 2);
    assert.equal(items[0].slug, 'december-2026-json-parse-vulnerability');
    assert.equal(items[0].published, '2026-12-17T00:00:00.000Z');
    assert.throws(() => parseFeed('<html>error page</html>'));
    assert.deepEqual(parseFeed('<rss><channel><item><title>x</title><link>https://evil.example/a</link></item></channel></rss>'), []);
  });

  it('reads the JSON.parse advisory', () => {
    assert.equal(json.id, 'CVE-2026-143945');
    assert.equal(json.severity, 'critical');
    assert.equal(json.title, 'Memory corruption in JSON.parse() on malformed input');
    assert.deepEqual(json.affected, [
      { introduced: '27.0.0-0', fixed: '27.0.0-alpha.0.4.0' },
      { introduced: '26.0.0', fixed: '26.15.1' },
    ]);
    assert.deepEqual(json.unaffectedMajors, [24, 22]);
    assert.match(json.description!, /SyntaxError/);
    assert.match(json.consequences!, /Remote code execution/);
    assert.match(json.conditions!, /nginx/);
    assert.match(json.remediation!, /Restart every Node\.js process/);
    assert.equal(json.cvss, undefined);
  });

  it('reads a multi-CVE release post, with fixed versions from the download list', () => {
    assert.deepEqual(releases.map((a) => [a.id, a.severity]), [
      ['CVE-2026-143941', 'high'], ['CVE-2026-143936', 'medium'], ['CVE-2026-143946', 'medium'], ['CVE-2026-123873', 'low'],
    ]);
    assert.deepEqual(releases[1].affected, [{ introduced: '26.0.0', fixed: '26.15.0' }, { introduced: '24.0.0', fixed: '24.24.0' }]);
    assert.doesNotMatch(releases[0].consequences!, /Thanks/);
  });

  it('reads the other release post layouts', () => {
    const lines = (name: string) => parsePost(fixture(name), items[1]).map((a) => [a.id, a.affected.map((r) => `${r.introduced}<${r.fixed}`).join(' ')]);
    assert.deepEqual(lines('releases-active-lines.md'), [
      ['CVE-2026-123863', '24.0.0<24.22.3 26.0.0<26.13.1'],
      ['CVE-2026-123872', '22.0.0<22.23.5 24.0.0<24.22.3 26.0.0<26.13.1'],
    ]);
    assert.deepEqual(lines('releases-h2.md').map((l) => l[0]), ['CVE-2026-105483', 'CVE-2026-111497']);
    assert.ok(lines('releases-h2.md').every((l) => l[1].startsWith('2') && !l[1].includes('undefined')));
  });

  it('takes the advisory id from the end of a heading that names another CVE', () => {
    const [a] = parsePost('### Incomplete fix for CVE-2026-1111: still broken (CVE-2026-2222) - (high)\n\nText.\n', items[0]);
    assert.equal(a.id, 'CVE-2026-2222');
    assert.equal(a.title, 'Incomplete fix for CVE-2026-1111: still broken');
  });

  it('reads security-wg and NVD', () => {
    const wg = parseSecurityWg(fixture('security-wg.json'));
    assert.deepEqual(wg[1].affected[2], { introduced: '26.0.0', fixed: '26.12.1' });
    const nvd = parseNvd(fixture('nvd.json'), 'CVE-2026-143945')!;
    assert.equal(nvd.cvss!.score, 9.8);
    assert.equal(nvd.cvss!.version, '3.0');
    assert.equal(parseNvd('{"vulnerabilities":[]}', 'CVE-2026-1'), undefined);
  });

  it('leaves missing fields unknown', () => {
    const [bare] = parsePost('## Details\n\n### Something (CVE-2026-9999)\n\nA flaw.\n', items[0]);
    assert.equal(bare.severity, 'unknown');
    assert.deepEqual(bare.affected, []);
    assert.equal(bare.conditions, undefined);
    assert.equal(bare.remediation, undefined);
    assert.equal(analyzeImpact(bare, [runtime('26.1.0')]).status, 'unknown');
  });
});

describe('normalising and deduplicating', () => {
  it('keeps one record per CVE and does not lose known fields', () => {
    const scored = { ...json, cvss: { score: 9.8, version: '3.0', vector: '', source: 'NVD' } };
    const merged = mergeAdvisories([scored], [{ ...json, severity: 'unknown', affected: [] }]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].severity, 'critical');
    assert.equal(merged[0].cvss!.score, 9.8);
    assert.equal(merged[0].affected.length, 2);
  });

  it('replaces the feed-only placeholder once the post is readable', () => {
    assert.deepEqual(mergeAdvisories([fromFeedItem(items[0])], [json]).map((a) => a.id), ['CVE-2026-143945']);
  });

  const fake = (broken: string[] = []) => async (url: string) => {
    if (broken.some((b) => url.includes(b))) throw new Error('HTTP 503');
    if (url === SOURCES.feed) return fixture('feed.xml');
    if (url === SOURCES.wg) return fixture('security-wg.json');
    if (url === SOURCES.post(items[0].slug)) return fixture('json-parse.md');
    if (url === SOURCES.post(items[1].slug)) return fixture('releases.md');
    return url.includes('143945') ? fixture('nvd.json') : '{"vulnerabilities":[]}';
  };

  it('collects, and survives unavailable or malformed optional sources', async () => {
    const all = await collectAdvisories(fake(), [], NOW);
    assert.equal(all.advisories.length, 5);
    assert.equal(all.advisories.find((a) => a.id === json.id)!.cvss!.score, 9.8);
    const degraded = await collectAdvisories(fake(['nvd', 'security-wg', 'json-parse-vulnerability.md']), [], NOW);
    const stub = degraded.advisories.find((a) => a.title.includes('26.15.1'))!;
    assert.equal(stub.severity, 'unknown');
    assert.ok(degraded.warnings.length >= 2);
    const again = await collectAdvisories(fake(['json-parse-vulnerability.md']), all.advisories, NOW);
    assert.equal(again.advisories.length, 5);
    await assert.rejects(collectAdvisories(fake(['feed']), [], NOW));
  });

  it('never stores the demonstration', async () => {
    const memory = new Map<string, unknown>();
    const store = new AdvisoryStore({ get: (k) => memory.get(k), update: async (k, v) => void memory.set(k, v) });
    await store.saveAdvisories([demoAdvisory(), json], NOW);
    await store.markNotified([demoAdvisory().id, json.id, json.id]);
    assert.deepEqual(store.read().advisories.map((a) => a.id), [json.id]);
    assert.deepEqual(store.read().notified, [json.id]);
    memory.set('bugBuddy.security.state', { advisories: 'junk' });
    assert.deepEqual(store.read().advisories, []);
  });
});

describe('version matching', () => {
  const match = (v: string) => matchVersion(parseDeclared(v)!, json.affected, json.unaffectedMajors);

  it('handles exact releases, including the boundaries and alphas', () => {
    assert.equal(match('26.0.0'), 'affected');
    assert.equal(match('26.15.0'), 'affected');
    assert.equal(match('v26.15.1'), 'not-affected');
    assert.equal(match('24.3.0'), 'not-affected');
    assert.equal(match('20.0.0'), 'unknown');
    assert.equal(match('27.0.0-alpha.0.3.0'), 'affected');
    assert.equal(match('27.0.0-alpha.0.4.0'), 'not-affected');
    assert.ok(compareVersions('27.0.0-alpha.1', '27.0.0') < 0);
  });

  it('treats ranges as possibly affected, never confirmed', () => {
    for (const spec of ['26', '26.x', '^26.1.0', '>=22', '22 || 26', '>= 24 < 27']) assert.equal(match(spec), 'potential', spec);
    for (const spec of ['24', '^22.1.0', '>=26.15.1 <27', '22 || 24']) assert.equal(match(spec), 'not-affected', spec);
    assert.equal(match('^18'), 'unknown');
    assert.equal(parseDeclared('lts/*'), undefined);
  });
});

describe('project detection and impact', () => {
  it('reads project files without running anything', () => {
    assert.equal(projectEvidence('.nvmrc', 'v26.3.0\n')[0].value, '26.3.0');
    assert.equal(projectEvidence('package.json', '{"engines":{"node":">=22"}}')[0].value, '>=22');
    assert.deepEqual(projectEvidence('package.json', '{oops'), []);
    assert.deepEqual(projectEvidence('Dockerfile', 'FROM node:26-alpine AS a\nFROM nginx:1\nFROM node:${V}\n').map((e) => e.value), ['26']);
  });

  it('separates confirmed, potential, not affected and unknown', () => {
    assert.equal(analyzeImpact(json, [project('26.3.0')]).status, 'affected');
    assert.equal(analyzeImpact(json, [project('26'), runtime('26.15.1')]).status, 'potential');
    assert.equal(analyzeImpact(json, [project('24'), runtime('24.1.0')]).status, 'not-affected');
    assert.equal(analyzeImpact(json, []).summary, 'Project applicability not yet determined.');
    // A patched local runtime does not clear a project that declares nothing.
    assert.equal(analyzeImpact(json, [runtime('26.15.1')]).status, 'unknown');
  });
});

describe('notification rules', () => {
  const eligible = (a: Advisory, evidence: Evidence[] = [], extra: { notified?: string[] } = {}) =>
    isEligible(a, analyzeImpact(a, evidence), { minimumSeverity: 'high', notified: new Set(extra.notified), now: NOW });

  it('applies severity, history, age and applicability', () => {
    assert.ok(eligible(json));
    assert.ok(!eligible(json, [], { notified: [json.id] }));
    assert.ok(!eligible(json, [project('24.1.0')]));
    assert.ok(!eligible(releases[1]));
    assert.ok(!eligible({ ...json, published: '2026-09-01T00:00:00Z' }));
    assert.ok(!eligible({ ...json, severity: 'unknown' }));
    assert.ok(eligible({ ...json, severity: 'unknown' }, [project('26.1.0')]));
  });

  it('knows quiet hours that wrap past midnight', () => {
    const at = (h: number) => new Date(2026, 11, 20, h, 30);
    assert.ok(inQuietHours('22:00-07:00', at(23)));
    assert.ok(inQuietHours('22:00-07:00', at(3)));
    assert.ok(!inQuietHours('22:00-07:00', at(12)));
    assert.ok(!inQuietHours('', at(3)));
    assert.ok(!inQuietHours('nonsense', at(3)));
  });

  it('drops unknown webview messages', () => {
    assert.equal(parseRadarMessage({ type: 'run', command: 'x' }), undefined);
    assert.deepEqual(parseRadarMessage({ type: 'openReference', id: 'a', url: 'https://x' }), { type: 'openReference', id: 'a' });
  });
});
