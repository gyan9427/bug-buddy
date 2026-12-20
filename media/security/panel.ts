import { gsap } from 'gsap';
import type { Advisory, AffectedRange } from '../../src/core/security/advisory.types';
import type { RadarHostMessage, RadarItem, RadarMessage, RadarState } from '../../src/core/security/protocol';
import { MASCOT_SVG } from '../insects';

declare function acquireVsCodeApi(): { postMessage(message: RadarMessage): void };
const vscode = acquireVsCodeApi();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const mascot = $('mascot');
const bubble = $('bubble');
const details = $('details');
mascot.innerHTML = MASCOT_SVG;

let state: RadarState | undefined;
let started = false;
let entered = false;
let shown = '';
let entrance: gsap.core.Timeline | undefined;

const motion = () =>
  document.body.classList.contains('vscode-reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'off'
    : state?.intensity ?? 'normal';

/** All text comes from remote advisories, so it is only ever set as text. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' }) : 'Unknown');
const chosen = () => state?.items.find((i) => i.advisory.id === state?.selected) ?? state?.items[0];

function affectedText(ranges: AffectedRange[]): string {
  if (!ranges.length) return 'Unknown';
  return ranges
    .map((r) => {
      const line = r.introduced.split('.')[0];
      return r.fixed ? `${line}.x before ${r.fixed}` : r.lastAffected ? `${line}.x up to ${r.lastAffected}` : `${line}.x`;
    })
    .join(', ');
}

const fixedText = (a: Advisory) => a.affected.flatMap((r) => (r.fixed ? [r.fixed] : [])).join(', ') || 'Unknown';

/**
 * A hidden or covered window gets no animation frames, so GSAP alone could leave the mascot
 * off screen or a button doing nothing. A timer finishes the animation in that case.
 */
function guarantee(timeline: gsap.core.Timeline, finished: () => void): void {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    window.clearTimeout(deadline);
    timeline.progress(1);
    finished();
  };
  const deadline = window.setTimeout(finish, timeline.totalDuration() * 1000 + 500);
  timeline.eventCallback('onComplete', finish);
}

// ---------- alert ----------

function enter(item: RadarItem): void {
  if (started) return;
  started = true;
  mascot.dataset.state = 'detecting';
  if (motion() === 'off') {
    entered = true;
    return;
  }
  const speed = motion() === 'subtle' ? 1.4 : 1;
  entrance = gsap
    .timeline()
    .from(mascot, { x: () => window.innerWidth / 2 + 120, rotation: 12, duration: 0.8 * speed, ease: 'back.out(1.4)' })
    .to(mascot, { y: -10, duration: 0.15, yoyo: true, repeat: 1 })
    .from(bubble, { scale: 0.2, opacity: 0, duration: 0.35, ease: 'back.out(2)' }, '-=0.1')
    .to(mascot, { rotation: item.advisory.severity === 'critical' ? -7 : 0, duration: 0.09, repeat: 3, yoyo: true });
  guarantee(entrance, () => {
    entered = true;
    mascot.dataset.state = 'idle';
    report();
  });
}

function dismiss(): void {
  entrance?.progress(1).kill();
  const done = () => vscode.postMessage({ type: 'dismiss' });
  if (motion() === 'off') return done();
  mascot.dataset.state = 'idle';
  guarantee(
    gsap
      .timeline()
      .to(bubble, { scale: 0.2, opacity: 0, duration: 0.2, ease: 'power2.in' })
      .to(mascot, { x: window.innerWidth / 2 + 120, rotation: 14, duration: 0.45, ease: 'back.in(1.4)' }),
    done,
  );
}

function renderAlert(item: RadarItem): void {
  const { advisory } = item;
  const others = state!.items.filter((i) => i.isNew).length - 1;
  $('bubble-demo').hidden = !advisory.simulated;
  $('bubble-title').textContent = `I found a Node.js vulnerability`;
  $('bubble-text').textContent =
    `${advisory.severity === 'unknown' ? 'Unrated' : advisory.severity.toUpperCase()}: ${advisory.title}` +
    (others > 0 ? ` (and ${others} more)` : '') + `. ${item.impact.summary}`;
  enter(item);
}

// ---------- radar ----------

function renderDetails(item: RadarItem | undefined): void {
  details.replaceChildren();
  if (!item) {
    details.append(el('p', state!.checking ? 'Checking for advisories…' : 'No advisories to show yet. Press Refresh to check now.'));
    return;
  }
  const { advisory: a, impact } = item;
  if (a.simulated) details.append(el('p', 'Local demonstration, not a newly discovered live vulnerability', 'demo-tag'));

  const badges = el('div', '', 'badges');
  const severity = el('span', a.severity === 'unknown' ? 'Severity unknown' : a.severity, `sev ${a.severity}`);
  badges.append(severity, el('span', a.cve ?? 'No CVE id', 'sev'));
  details.append(badges, el('h1', a.title));

  const applicability = el('div', '', `applicability ${impact.status}`);
  applicability.append(el('p', impact.summary));
  if (impact.evidence.length) {
    const list = el('ul');
    const verdict = { affected: 'affected', potential: 'may be affected', 'not-affected': 'not affected', unknown: 'not determined' };
    for (const e of impact.evidence) list.append(el('li', `${e.source}: ${e.value} (${verdict[e.verdict]})`));
    applicability.append(list);
  }
  details.append(applicability);

  const facts = el('dl', '', 'facts');
  const cvss = a.cvss ? `${a.cvss.score.toFixed(1)} (CVSS ${a.cvss.version}, ${a.cvss.source})` : 'Not verified';
  for (const [name, value] of [['CVSS', cvss], ['Published', date(a.published)], ['Affected', affectedText(a.affected)], ['Fixed in', fixedText(a)]]) {
    facts.append(el('dt', name), el('dd', value));
  }
  details.append(facts);

  const fixed = fixedText(a);
  const sections: [string, string | undefined][] = [
    ['What is wrong', a.description],
    ['Exploitation conditions', a.conditions],
    ['Potential consequences', a.consequences],
    ['What to do', a.remediation ?? (fixed !== 'Unknown' ? `Upgrade to the fixed release for your line: ${fixed}. Then restart your Node.js processes.` : undefined)],
  ];
  for (const [title, text] of sections) {
    details.append(el('h2', title), el('p', text ?? 'Not stated in the data collected. See the official advisory.', text ? '' : 'unknown'));
  }
  if (a.references.length) {
    const link = el('button', 'Read the official advisory on nodejs.org →', 'link');
    link.addEventListener('click', () => vscode.postMessage({ type: 'openReference', id: a.id }));
    details.append(link);
  }

  // Animate only when a different advisory appears, not on every refresh.
  if (shown !== a.id && motion() !== 'off') {
    gsap.from(details, { scale: 0.94, opacity: 0, duration: 0.3, ease: 'power2.out', clearProps: 'all' });
    gsap.from(severity, { scale: 1.6, duration: 0.5, delay: 0.2, ease: 'elastic.out(1, 0.45)', clearProps: 'transform' });
  }
  shown = a.id;
}

function renderList(selected: RadarItem | undefined): void {
  const list = $('list');
  list.replaceChildren();
  for (const { advisory, impact } of state!.items) {
    const row = el('li');
    const button = el('button', '', `row ${advisory.severity}`);
    button.setAttribute('aria-current', String(advisory.id === selected?.advisory.id));
    const applies = { affected: 'affects you', potential: 'may affect you', 'not-affected': 'not affected', unknown: 'applicability unknown' }[impact.status];
    button.append(
      el('strong', `${advisory.simulated ? '[Demo] ' : ''}${advisory.title}`),
      el('small', `${advisory.severity} · ${date(advisory.published)} · ${applies}`),
    );
    button.addEventListener('click', () => vscode.postMessage({ type: 'select', id: advisory.id }));
    row.append(button);
    list.append(row);
  }
}

/** Tells the host what is actually on screen. */
function report(): void {
  const alert = !$('alert').hidden;
  vscode.postMessage({
    type: 'rendered',
    mode: alert ? 'alert' : 'radar',
    mascotEntered: entered,
    bubble: alert ? bubble.textContent ?? '' : '',
    details: alert ? '' : details.textContent ?? '',
    items: state?.items.length ?? 0,
  });
}

function render(): void {
  const s = state!;
  const item = chosen();
  const alert = s.mode === 'alert' && !!item;
  $('alert').hidden = !alert;
  $('radar').hidden = alert;
  if (alert) renderAlert(item);
  else {
    $('status').textContent = [
      s.monitoring ? '' : 'Monitoring is off.',
      s.checking ? 'Checking…' : s.lastSuccess ? `Last checked ${new Date(s.lastSuccess).toLocaleString()}` : 'Not checked yet',
      s.error ? `Latest check failed (${s.error}); showing saved results.` : '',
    ].filter(Boolean).join(' · ');
    $('simulate').hidden = !s.canSimulate;
    renderDetails(item);
    renderList(item);
  }
  report();
}

$('expand').addEventListener('click', () => vscode.postMessage({ type: 'expand' }));
$('dismiss').addEventListener('click', dismiss);
for (const id of ['refresh', 'settings', 'simulate'] as const) {
  $(id).addEventListener('click', () => vscode.postMessage({ type: id }));
}
window.addEventListener('error', (event) => vscode.postMessage({ type: 'error', message: String(event.message).slice(0, 500) }));
window.addEventListener('message', (event: MessageEvent<RadarHostMessage>) => {
  // VS Code delivers the extension's messages under the webview's own origin.
  if (event.origin !== window.origin) return;
  if (event.data.type === 'press') return $(event.data.button).click();
  state = event.data;
  document.body.dataset.motion = motion();
  render();
});
vscode.postMessage({ type: 'ready' });
