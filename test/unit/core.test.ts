import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INSECT_SIZE, allocateInsects, layoutPerches, lineToY } from '../../src/core/layout';
import { RawDiagnostic, parseWebviewMessage } from '../../src/core/protocol';
import { buildAnalysisPrompt } from '../../src/core/report';
import { IssueTracker } from '../../src/core/tracker';

const diagnostic = (line: number, message = 'boom', extra: Partial<RawDiagnostic> = {}): RawDiagnostic => ({
  severity: 'error', message, source: 'ts', code: '1', line, character: 0, endLine: line, endCharacter: 3, ...extra,
});

describe('IssueTracker', () => {
  it('reports a diagnostic once, however often it is republished', () => {
    const tracker = new IssueTracker();
    assert.equal(tracker.update('a', [diagnostic(1)]).added.length, 1);
    for (let i = 0; i < 5; i++) assert.deepEqual(tracker.update('a', [diagnostic(1)]), { added: [], removed: [] });
  });

  it('collapses exact duplicates', () => {
    const tracker = new IssueTracker();
    tracker.update('a', [diagnostic(1), diagnostic(1)]);
    assert.equal(tracker.issuesFor('a').length, 1);
  });

  it('keeps ids when edits move identical messages', () => {
    const tracker = new IssueTracker();
    tracker.update('a', [diagnostic(2), diagnostic(8)]);
    const ids = tracker.issuesFor('a').map((i) => i.id);
    const change = tracker.update('a', [diagnostic(11), diagnostic(5)]);
    assert.deepEqual(change, { added: [], removed: [] });
    assert.deepEqual(tracker.issuesFor('a').map((i) => [i.id, i.line]), [[ids[0], 5], [ids[1], 11]]);
  });

  it('removes only the fixed one of two identical messages', () => {
    const tracker = new IssueTracker();
    tracker.update('a', [diagnostic(2), diagnostic(20)]);
    const [first, second] = tracker.issuesFor('a');
    const { removed } = tracker.update('a', [diagnostic(21)]);
    assert.deepEqual(removed.map((i) => i.id), [first.id]);
    assert.equal(tracker.issuesFor('a')[0].id, second.id);
  });

  it('treats a severity change as a new issue and keeps files apart', () => {
    const tracker = new IssueTracker();
    tracker.update('a', [diagnostic(1)]);
    tracker.update('b', [diagnostic(1)]);
    const change = tracker.update('a', [diagnostic(1, 'boom', { severity: 'warning' })]);
    assert.equal(change.added.length, 1);
    assert.equal(change.removed.length, 1);
    assert.equal(tracker.all().length, 2);
    tracker.update('a', []);
    assert.equal(tracker.all().length, 1);
    tracker.clear();
    assert.equal(tracker.all().length, 0);
  });
});

describe('layoutPerches', () => {
  const perch = (key: string, line: number) => ({ key, line, character: 0 });

  it('orders by line and never stacks two insects on one spot', () => {
    const points = layoutPerches([perch('c', 90), perch('a', 1), perch('a2', 1), perch('b', 2)], 100, 240, 200);
    assert.ok(points.get('a')!.y < points.get('c')!.y);
    const seen = new Set([...points.values()].map((p) => `${p.x},${p.y}`));
    assert.equal(seen.size, 4);
  });

  it('keeps neighbouring lines at their own height', () => {
    const points = layoutPerches([perch('a', 3), perch('b', 4)], 16, 240, 224);
    assert.equal(points.get('a')!.y, lineToY(3, 16, 224));
    assert.equal(points.get('b')!.y, lineToY(4, 16, 224));
    assert.notEqual(points.get('a')!.x, points.get('b')!.x);
  });

  it('keeps every insect inside the map, even past the end of the file', () => {
    const many = Array.from({ length: 30 }, (_, i) => perch(`k${i}`, i < 15 ? 0 : 5000));
    for (const p of layoutPerches(many, 10, 200, 180).values()) {
      assert.ok(p.x >= 0 && p.x <= 200, `x ${p.x}`);
      assert.ok(p.y >= INSECT_SIZE / 2 && p.y <= 180 - INSECT_SIZE / 2, `y ${p.y}`);
    }
  });
});

describe('allocateInsects', () => {
  const issues = Array.from({ length: 12 }, (_, id) => ({ id, insects: 3 }));

  it('gives every issue one insect before any gets a second', () => {
    const drawn = allocateInsects(issues, 30);
    assert.equal(drawn.length, 30);
    assert.equal(new Set(drawn.map((d) => d.issue.id)).size, 12);
  });

  it('draws the full mapping when there is room, and nothing for zero', () => {
    assert.equal(allocateInsects(issues.slice(0, 2), 30).length, 6);
    assert.equal(allocateInsects([{ insects: 0 }], 30).length, 0);
    assert.equal(allocateInsects([], 30).length, 0);
  });
});

describe('parseWebviewMessage', () => {
  it('accepts the contract and drops everything else', () => {
    assert.deepEqual(parseWebviewMessage({ type: 'ready', extra: 1 }), { type: 'ready' });
    assert.deepEqual(parseWebviewMessage({ type: 'open', id: 'bug-1', uri: 'file:///etc/passwd' }), { type: 'open', id: 'bug-1' });
    for (const bad of [null, 'ready', 7, {}, { type: 'exec' }, { type: 'open' }, { type: 'open', id: 3 },
      { type: 'open', id: 'x'.repeat(100) }, { type: 'rendered', issueIds: [1], insects: 1 }]) {
      assert.equal(parseWebviewMessage(bad), undefined, JSON.stringify(bad));
    }
  });
});

describe('buildAnalysisPrompt', () => {
  it('quotes the offending line with context', () => {
    const lines = ['a', 'b', 'c', 'd', 'e', 'f'];
    const prompt = buildAnalysisPrompt('x.js', lines, [{ ...diagnostic(3, 'bad d'), id: 'bug-1', uri: 'u' }]);
    assert.match(prompt, /x\.js/);
    assert.match(prompt, /> 4 \| d/);
    assert.match(prompt, /bad d/);
    assert.doesNotMatch(prompt, /1 \| a/);
  });
});
