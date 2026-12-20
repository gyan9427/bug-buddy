import { gsap } from 'gsap';
import { GUTTER, INSECT_SIZE, Point, allocateInsects, layoutPerches, lineToY } from '../src/core/layout';
import type { HostMessage, ViewIssue, ViewState, WebviewMessage } from '../src/core/protocol';
import type { SidebarAlert } from '../src/core/security/protocol';
import { INSECT_SVG, MASCOT_SVG } from './insects';

declare function acquireVsCodeApi(): { postMessage(message: WebviewMessage): void };
const vscode = acquireVsCodeApi();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $('stage');
const map = $('map');
const mascot = $('mascot');
const layer = $('insects');

type InsectState = 'flying' | 'landing' | 'crawling' | 'perched' | 'celebrating' | 'returning';

interface Insect {
  key: string;
  issueId: string;
  el: HTMLButtonElement;
  perch: Point;
  timeline?: gsap.core.Timeline;
}

const insects = new Map<string, Insect>();
let state: ViewState | undefined;
let moodTimer: number | undefined;

mascot.innerHTML = MASCOT_SVG;

const send = (type: 'ready' | 'activate' | 'deactivate' | 'analyze' | 'settings' | 'showIssues' | 'openRadar') => vscode.postMessage({ type });
$('power').addEventListener('click', () => send(state?.active === false ? 'activate' : 'deactivate'));
$('analyze').addEventListener('click', () => send('analyze'));
$('settings').addEventListener('click', () => send('settings'));
$('all').addEventListener('click', () => send('showIssues'));
for (const id of ['security', 'radar']) $(id).addEventListener('click', () => send('openRadar'));

const reducedMotion = () =>
  document.body.classList.contains('vscode-reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const motion = () => (reducedMotion() ? 'off' : state?.intensity ?? 'normal');
const speed = () => (motion() === 'subtle' ? 0.7 : motion() === 'playful' ? 1.25 : 1);

// ---------- mascot ----------

type MascotState = 'idle' | 'sleeping' | 'detecting' | 'celebrating';

function restingMascot(): MascotState {
  return state?.active === false ? 'sleeping' : 'idle';
}

function setMascot(next: MascotState, holdMs = 0): void {
  window.clearTimeout(moodTimer);
  moodTimer = undefined;
  mascot.dataset.state = next;
  gsap.killTweensOf(mascot);
  gsap.set(mascot, { clearProps: 'transform' });
  if (motion() !== 'off') {
    if (next === 'detecting') {
      gsap.timeline()
        .to(mascot, { y: -14, scale: 1.08, duration: 0.18, ease: 'back.out(3)' })
        .to(mascot, { rotation: -8, duration: 0.09, repeat: 5, yoyo: true })
        .to(mascot, { y: 0, scale: 1, rotation: 0, duration: 0.3, ease: 'bounce.out' });
    } else if (next === 'celebrating') {
      gsap.timeline()
        .to(mascot, { y: -20, duration: 0.25, ease: 'power2.out' })
        .to(mascot, { rotation: 360, duration: 0.45, ease: 'power1.inOut' }, '<')
        .to(mascot, { y: 0, duration: 0.35, ease: 'bounce.out' });
      confetti();
    }
  }
  if (holdMs) moodTimer = window.setTimeout(() => setMascot(restingMascot()), holdMs);
}

function confetti(): void {
  const count = motion() === 'playful' ? 18 : motion() === 'normal' ? 10 : 0;
  const home = homePoint();
  for (let i = 0; i < count; i++) {
    const piece = document.createElement('span');
    piece.className = `confetti c${i % 4}`;
    layer.append(piece);
    const angle = (i / count) * Math.PI * 2;
    gsap.fromTo(
      piece,
      { x: home.x, y: home.y, opacity: 1 },
      {
        x: home.x + Math.cos(angle) * gsap.utils.random(40, 80),
        y: home.y + Math.sin(angle) * gsap.utils.random(25, 55),
        rotation: gsap.utils.random(-270, 270),
        opacity: 0,
        duration: 0.9,
        ease: 'power2.out',
        onComplete: () => piece.remove(),
      },
    );
  }
}

// ---------- geometry ----------

const homePoint = (): Point => ({ x: mascot.offsetLeft + mascot.offsetWidth / 2, y: mascot.offsetTop + mascot.offsetHeight / 2 });

function perches(): Map<string, Point> {
  if (!state?.file) return new Map();
  const wanted = allocateInsects(state.issues, state.maxInsects).map(({ issue, n }) => ({
    key: `${issue.id}#${n}`,
    line: issue.line,
    character: issue.character + n,
  }));
  const points = layoutPerches(wanted, state.file.lineCount, map.clientWidth, map.clientHeight);
  for (const point of points.values()) {
    point.x += map.offsetLeft + map.clientLeft;
    point.y += map.offsetTop + map.clientTop;
  }
  return points;
}

// ---------- insects ----------

const setState = (insect: Insect, value: InsectState) => (insect.el.dataset.state = value);

/** Flies along a curve from the current position, leaning into the direction of travel. */
function fly(insect: Insect, to: () => Point, duration: number): gsap.core.Tween {
  const progress = { t: 0 };
  let path: { from: Point; control: Point } | undefined;
  // GSAP may render a tween (onUpdate) before onStart, so the path is built on first use.
  const start = () => {
    const from = { x: Number(gsap.getProperty(insect.el, 'x')), y: Number(gsap.getProperty(insect.el, 'y')) };
    const target = to();
    const bend = motion() === 'playful' ? 110 : 60;
    const control = { x: (from.x + target.x) / 2 + gsap.utils.random(-bend, bend), y: Math.min(from.y, target.y) - gsap.utils.random(10, bend) };
    return { from, control };
  };
  return gsap.to(progress, {
    t: 1,
    duration,
    ease: 'power1.inOut',
    onUpdate: () => {
      const { from, control } = (path ??= start());
      const t = progress.t;
      const target = to();
      const mix = (a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * (1 - t) * t * b + t ** 2 * c;
      const x = mix(from.x, control.x, target.x);
      const lean = gsap.utils.clamp(-40, 40, (x - Number(gsap.getProperty(insect.el, 'x'))) * 8);
      gsap.set(insect.el, { x, y: mix(from.y, control.y, target.y), rotation: lean });
    },
  });
}

function crawl(insect: Insect): void {
  if (motion() === 'off' || motion() === 'subtle') {
    setState(insect, 'perched');
    gsap.set(insect.el, { x: insect.perch.x, y: insect.perch.y, rotation: 0 });
    return;
  }
  setState(insect, 'crawling');
  const reach = motion() === 'playful' ? 7 : 4;
  insect.timeline = gsap
    .timeline({ repeat: -1, repeatRefresh: true, delay: gsap.utils.random(0, 2) })
    .to(insect.el, {
      x: () => insect.perch.x + gsap.utils.random(-reach, reach),
      y: () => insect.perch.y + gsap.utils.random(-reach / 2, reach / 2),
      rotation: () => gsap.utils.random(-25, 25),
      duration: () => gsap.utils.random(0.7, 1.4),
      ease: 'sine.inOut',
    })
    .to(insect.el, { duration: () => gsap.utils.random(0.4, 2) });
}

function spawn(issue: ViewIssue, key: string, perch: Point, order: number, isNew: boolean): void {
  const el = document.createElement('button');
  el.className = `insect ${issue.severity}`;
  el.innerHTML = INSECT_SVG;
  el.title = `${issue.severity}, line ${issue.line + 1}: ${issue.message}`;
  el.setAttribute('aria-label', el.title);
  el.dataset.issue = issue.id;
  el.addEventListener('click', () => vscode.postMessage({ type: 'open', id: issue.id }));
  layer.append(el);
  const insect: Insect = { key, issueId: issue.id, el, perch };
  insects.set(key, insect);

  if (motion() === 'off') {
    gsap.set(el, { xPercent: -50, yPercent: -50, x: perch.x, y: perch.y });
    setState(insect, 'perched');
    return;
  }
  const home = homePoint();
  gsap.set(el, { xPercent: -50, yPercent: -50, x: home.x, y: home.y, scale: 0, opacity: 0 });
  setState(insect, 'flying');
  // New bugs wait for the mascot to notice; known ones just hop back.
  const delay = (isNew ? 0.45 : 0) + Math.min(order, 12) * 0.08;
  insect.timeline = gsap
    .timeline({ delay, onComplete: () => crawl(insect) })
    .to(el, { opacity: 1, scale: 1, duration: 0.2, ease: 'back.out(2)' })
    .add(fly(insect, () => insect.perch, (isNew ? 1.1 : 0.6) / speed()))
    .call(() => void setState(insect, 'landing'))
    .to(el, { rotation: 0, scaleY: 0.7, scaleX: 1.2, duration: 0.1 })
    .to(el, { scaleY: 1, scaleX: 1, duration: 0.25, ease: 'elastic.out(1, 0.5)' });
}

function dismiss(insect: Insect, fixed: boolean): void {
  insects.delete(insect.key);
  insect.timeline?.kill();
  gsap.killTweensOf(insect.el);
  insect.el.disabled = true;
  insect.el.dataset.leaving = 'true';
  const remove = () => {
    gsap.killTweensOf(insect.el);
    insect.el.remove();
  };
  if (motion() === 'off') return remove();
  if (!fixed) {
    gsap.to(insect.el, { opacity: 0, scale: 0.3, duration: 0.25, onComplete: remove });
    return;
  }
  setState(insect, 'celebrating');
  insect.timeline = gsap
    .timeline({ onComplete: remove })
    .to(insect.el, { scale: 1.5, rotation: '+=360', duration: 0.45, ease: 'back.out(2)' })
    .to(insect.el, { scale: 1, duration: 0.15 })
    .call(() => void setState(insect, 'returning'))
    .add(fly(insect, homePoint, 0.9 / speed()))
    .to(insect.el, { opacity: 0, scale: 0.2, duration: 0.2 }, '-=0.2');
}

function syncInsects(added: Set<string>, resolved: Set<string>): void {
  const points = perches();
  for (const insect of [...insects.values()]) {
    if (!points.has(insect.key)) dismiss(insect, resolved.has(insect.issueId));
  }
  let order = 0;
  for (const issue of state?.issues ?? []) {
    for (let n = 0; n < issue.insects; n++) {
      const key = `${issue.id}#${n}`;
      const perch = points.get(key);
      if (!perch) continue;
      const existing = insects.get(key);
      if (existing) {
        move(existing, perch);
        existing.el.title = `${issue.severity}, line ${issue.line + 1}: ${issue.message}`;
      } else {
        spawn(issue, key, perch, order++, added.has(issue.id));
      }
    }
  }
}

function move(insect: Insect, perch: Point): void {
  if (Math.hypot(perch.x - insect.perch.x, perch.y - insect.perch.y) < 1) return;
  insect.perch = perch;
  // Insects in flight follow the new target by themselves.
  if (insect.el.dataset.state === 'crawling' || insect.el.dataset.state === 'perched') {
    gsap.to(insect.el, { x: perch.x, y: perch.y, duration: motion() === 'off' ? 0 : 0.4, overwrite: 'auto' });
  }
}

// ---------- map, text, list ----------

function renderMap(): void {
  const file = state?.file;
  $('map-file').textContent = file ? file.name : 'No file open';
  const rows = $('rows');
  rows.replaceChildren();
  const labels = $('labels');
  labels.replaceChildren();
  if (!file) {
    $('viewport').hidden = true;
    return;
  }
  const height = map.clientHeight;
  file.rows.forEach((length, i) => {
    if (!length) return;
    const bar = document.createElement('i');
    bar.style.top = `${lineToY(Math.floor((i * file.lineCount) / file.rows.length), file.lineCount, height)}px`;
    bar.style.width = `${length * (map.clientWidth - GUTTER - 8)}px`;
    rows.append(bar);
  });
  let lastY = -Infinity;
  for (const issue of state!.issues) {
    const y = Math.min(Math.max(lineToY(issue.line, file.lineCount, height), INSECT_SIZE / 2), height - INSECT_SIZE / 2);
    if (y - lastY < 11) continue;
    lastY = y;
    const label = document.createElement('span');
    label.className = issue.severity;
    label.textContent = `L${issue.line + 1}`;
    label.style.top = `${y}px`;
    labels.append(label);
  }
  renderViewport(file.viewport.top, file.viewport.bottom);
}

function renderViewport(top: number, bottom: number): void {
  const file = state?.file;
  if (!file) return;
  file.viewport = { top, bottom };
  const box = $('viewport');
  const height = map.clientHeight;
  const lines = Math.max(file.lineCount, 16);
  box.hidden = false;
  box.style.top = `${(top / lines) * height}px`;
  box.style.height = `${(Math.min(bottom + 1 - top, lines) / lines) * height}px`;
}

function renderText(): void {
  const s = state!;
  const errors = s.issues.filter((i) => i.severity === 'error').length;
  const warnings = s.issues.filter((i) => i.severity === 'warning').length;
  const total = s.issues.length;
  $('total-count').textContent = String(total);
  $('error-count').textContent = String(errors);
  $('warning-count').textContent = String(warnings);
  $('badge').textContent = s.active ? 'ACTIVE' : 'PAUSED';
  $('badge').classList.toggle('paused', !s.active);
  $('power').textContent = s.active ? 'Deactivate' : 'Activate';
  $<HTMLButtonElement>('analyze').disabled = !s.file;

  const [mood, subline] = !s.active
    ? ['Napping…', 'Activate me when you want a lookout.']
    : !s.file
      ? ['Waiting for a file', 'Open one and I will look around.']
      : total
        ? [`${total} ${total === 1 ? 'bug' : 'bugs'} spotted`, errors ? 'My scouts are marking the spots.' : 'Nothing broken, just worth a look.']
        : ['All clear!', 'Nothing to chase in this file.'];
  $('mood').textContent = mood;
  $('subline').textContent = subline;

  const all = $('all');
  all.textContent = s.workspaceCount > total ? `${s.workspaceCount} in workspace →` : '';

  const list = $('list');
  list.replaceChildren();
  for (const issue of s.issues.slice(0, 100)) {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.className = `row ${issue.severity}`;
    const message = document.createElement('strong');
    message.textContent = issue.message;
    const meta = document.createElement('small');
    meta.textContent = `${issue.severity} · line ${issue.line + 1}:${issue.character + 1} · ${issue.source}`;
    button.append(message, meta);
    button.addEventListener('click', () => vscode.postMessage({ type: 'open', id: issue.id }));
    row.append(button);
    list.append(row);
  }
  if (!total) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = s.active ? 'No bugs here. Lovely work! 🌱' : 'Bug Buddy is paused.';
    list.append(empty);
  }
}

// ---------- sound (off unless enabled) ----------

let audio: AudioContext | undefined;
function chirp(notes: number[]): void {
  if (!state?.sound) return;
  audio ??= new AudioContext();
  void audio.resume();
  notes.forEach((frequency, i) => {
    const oscillator = audio!.createOscillator();
    const gain = audio!.createGain();
    const start = audio!.currentTime + i * 0.09;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.04, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.08);
    oscillator.connect(gain).connect(audio!.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.09);
  });
}

// ---------- security alert ----------

let alertTitle = '';
function onSecurity(alert: SidebarAlert | null): void {
  const button = $('security');
  button.hidden = !alert;
  if (!alert) {
    alertTitle = '';
    if (!moodTimer) setMascot(restingMascot());
    return;
  }
  const more = alert.count > 1 ? ` (+${alert.count - 1} more)` : '';
  button.className = `security-alert ${alert.severity}`;
  button.textContent = `🛡 ${alert.simulated ? 'Demo: ' : ''}${alert.severity} Node.js alert: ${alert.title}${more}`;
  if (alert.title !== alertTitle) setMascot('detecting', 1600);
  alertTitle = alert.title;
}

// ---------- messages ----------

// Surface webview failures in the Bug Buddy output channel instead of a hidden console.
window.addEventListener('error', (event) => vscode.postMessage({ type: 'error', message: String(event.message).slice(0, 500) }));

function reportRendered(): void {
  vscode.postMessage({
    type: 'rendered',
    issueIds: state?.issues.map((i) => i.id) ?? [],
    insects: insects.size,
  });
}

function onState(next: ViewState): void {
  const sameFile = !!next.file && state?.file?.uri === next.file.uri;
  const added = new Set(next.added);
  const resolved = new Set(sameFile ? next.resolved : []);
  const wasResting = state?.active;
  state = next;
  document.body.dataset.motion = motion();
  renderText();
  renderMap();

  const arrivals = next.issues.filter((i) => added.has(i.id));
  const fixed = [...insects.values()].some((i) => resolved.has(i.issueId));
  if (!next.active) setMascot('sleeping');
  else if (arrivals.length) {
    setMascot('detecting', 1600);
    chirp([660, 880]);
  } else if (fixed) {
    setMascot('celebrating', 1500);
    chirp([523, 659, 784]);
  } else if (wasResting !== next.active || !moodTimer) {
    setMascot('idle');
  }
  syncInsects(added, resolved);
  reportRendered();
}

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  // VS Code delivers the extension's messages under the webview's own origin.
  if (event.origin !== window.origin) return;
  if (event.data.type === 'state') onState(event.data);
  else if (event.data.type === 'security') onSecurity(event.data.alert);
  else if (event.data.type === 'viewport') renderViewport(event.data.top, event.data.bottom);
});

let resizeFrame = 0;
new ResizeObserver(() => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    if (!state) return;
    renderMap();
    const points = perches();
    for (const insect of insects.values()) {
      const point = points.get(insect.key);
      if (point) move(insect, point);
    }
  });
}).observe(stage);

send('ready');
