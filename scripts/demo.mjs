// Runs Demos A-E in a real Extension Development Host and records them.
//   VSCODE_EXECUTABLE_PATH=/usr/share/code/code node scripts/demo.mjs
// Uses a throwaway profile and a copy of demo/, drives the UI over the Chrome
// DevTools Protocol, and writes screenshots and a recording to docs/.
// Set BUG_BUDDY_HEADED=1 to watch it on your own display. Needs Node 22+.
// Set BUG_BUDDY_EXTENSIONS_DIR to a folder with the VSIX installed to test the
// packaged extension instead; its output then goes to a temporary folder.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const binary = process.env.VSCODE_EXECUTABLE_PATH;
if (!binary) throw new Error('Set VSCODE_EXECUTABLE_PATH to the VS Code binary (not the `code` shell wrapper).');
const port = Number(process.env.BUG_BUDDY_DEBUG_PORT ?? 9339);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-buddy-demo-'));
const workspace = path.join(temp, 'demo');
const installed = process.env.BUG_BUDDY_EXTENSIONS_DIR;
const docs = installed ? fs.mkdtempSync(path.join(os.tmpdir(), 'bug-buddy-vsix-')) : path.join(root, 'docs');
const shots = path.join(docs, 'screenshots');
const frames = path.join(temp, 'frames');
for (const dir of [shots, frames, path.join(temp, 'user', 'User')]) fs.mkdirSync(dir, { recursive: true });
fs.cpSync(path.join(root, 'demo'), workspace, { recursive: true });
fs.writeFileSync(path.join(temp, 'user', 'User', 'settings.json'), JSON.stringify({
  'workbench.startupEditor': 'none', 'workbench.colorTheme': 'Default Dark Modern',
  'workbench.secondarySideBar.defaultVisibility': 'hidden', 'chat.disableAIFeatures': true,
  'editor.minimap.enabled': false, 'editor.fontSize': 15, 'window.commandCenter': false,
  'extensions.ignoreRecommendations': true, 'git.enabled': false, 'update.mode': 'none', 'bugBuddy.security.enabled': false, 'telemetry.telemetryLevel': 'off',
}));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE' && !k.startsWith('VSCODE_')));
const child = spawn(binary, [
  workspace, ...(installed ? [] : [`--extensionDevelopmentPath=${root}`]), '--disable-workspace-trust',
  `--user-data-dir=${path.join(temp, 'user')}`, `--extensions-dir=${installed ?? path.join(temp, 'extensions')}`,
  `--remote-debugging-port=${port}`, '--new-window',
  ...(process.env.BUG_BUDDY_HEADED ? [] : ['--ozone-platform=headless']),
], { env, stdio: 'ignore', detached: true });

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    } else {
      const listener = listeners.get(message.method);
      if (typeof listener === 'function') listener(message.params);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const options = { returnByValue: true, awaitPromise: true, userGesture: true };
  const unwrap = ({ result, exceptionDetails }) => {
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const evaluate = async (expression) => unwrap(await send('Runtime.evaluate', { expression, ...options }));
  /** Calls a function in the page, passing values as data so they never become part of the code. */
  const call = async (functionDeclaration, ...args) => {
    const { result } = await send('Runtime.evaluate', { expression: 'globalThis' });
    return unwrap(await send('Runtime.callFunctionOn', { objectId: result.objectId, functionDeclaration, arguments: args.map((value) => ({ value })), ...options }));
  };
  return { send, evaluate, call, on: (method, fn) => listeners.set(method, fn), close: () => socket.close() };
}

async function target(match) {
  for (let i = 0; i < 200; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const found = list.find(match);
      if (found) return connect(found.webSocketDebuggerUrl);
    } catch { /* VS Code is still starting */ }
    await sleep(150);
  }
  throw new Error('DevTools target not found');
}

const log = [];
const say = (text) => { log.push(text); console.log(text); };
let page, view;

/** Evaluates inside the sidebar document; `d` and `w` are its document and window. */
const inView = (body) => view.evaluate(`(() => { const f = document.getElementById('active-frame'); const d = f?.contentDocument; const w = f?.contentWindow; ${body} })()`);
const summary = () => inView(`
  const text = (id) => d.getElementById(id)?.textContent;
  return { mood: text('mood'), file: text('map-file'), bugs: +text('total-count'), errors: +text('error-count'), warnings: +text('warning-count'),
    badge: text('badge'), mascot: d.getElementById('mascot').dataset.state,
    insects: [...d.querySelectorAll('.insect:not([data-leaving])')].map((e) => e.dataset.state),
    leaving: [...d.querySelectorAll('.insect[data-leaving]')].map((e) => e.dataset.state) };`);

async function until(what, check, timeout = 45_000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await summary().catch(() => undefined);
    if (last && check(last)) return last;
    await sleep(60);
  }
  throw new Error(`Timed out waiting for ${what}: ${JSON.stringify(last)}`);
}
const settled = (s) => s.insects.every((x) => x === 'crawling' || x === 'perched') && s.leaving.length === 0;

async function shot(name) {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(data, 'base64'));
  say(`  screenshot: docs/screenshots/${name}.png`);
}
async function mouseClick({ x, y }) {
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  }
}
/** A real mouse click on an element inside the sidebar. */
async function clickInView(selector) {
  const inner = await view.call(`function (selector) {
    const f = document.getElementById('active-frame'); const e = f.contentDocument.querySelector(selector); e.scrollIntoView({ block: 'nearest' });
    const r = e.getBoundingClientRect(); const o = f.getBoundingClientRect(); return { x: o.x + r.x + r.width / 2, y: o.y + r.y + r.height / 2 };
  }`, selector);
  const outer = await page.evaluate(`(() => { const r = [...document.querySelectorAll('iframe.webview')].find((e) => e.offsetWidth).getBoundingClientRect(); return { x: r.x, y: r.y }; })()`);
  await mouseClick({ x: inner.x + outer.x, y: inner.y + outer.y });
}
async function key(keyName, code, keyCode, modifiers = 0) {
  for (const type of ['rawKeyDown', 'keyUp']) {
    await page.send('Input.dispatchKeyEvent', { type, key: keyName, code, windowsVirtualKeyCode: keyCode, modifiers });
  }
}
async function openFile(name) {
  await key('p', 'KeyP', 80, 2); // Ctrl+P
  await sleep(500);
  await page.send('Input.insertText', { text: name });
  await sleep(700);
  await key('Enter', 'Enter', 13);
  await sleep(500);
}
const read = (name) => fs.readFileSync(path.join(workspace, name), 'utf8');
const write = (name, text) => fs.writeFileSync(path.join(workspace, name), text);
const cursor = () => page.evaluate(`[...document.querySelectorAll('.statusbar-item')].map((e) => e.textContent).find((t) => /^Ln \\d+, Col \\d+/.test(t))`);
const activeTab = () => page.evaluate(`document.querySelector('.editor-group-container.active .tab.active')?.getAttribute('aria-label')`);
const gutterMarks = () => page.evaluate(`document.querySelectorAll('.glyph-margin-widgets .cgmr').length`);
const squiggles = () => page.evaluate(`({ error: document.querySelectorAll('.view-overlays .squiggly-error').length, warning: document.querySelectorAll('.view-overlays .squiggly-warning').length })`);

let failed = false;
try {
  page = await target((t) => t.type === 'page' && /workbench/.test(t.url));
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false });

  // Record the whole run.
  const recorded = [];
  page.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
    const file = path.join(frames, `${String(recorded.length).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    recorded.push({ file, at: metadata.timestamp });
    page.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });

  await sleep(5000);
  const icon = await page.evaluate(`(() => { const r = document.querySelector('.activitybar [aria-label^="Bug Buddy"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await mouseClick(icon);
  view = await target((t) => t.type === 'iframe' && t.url.startsWith('vscode-webview:'));
  const webviewErrors = [];
  view.on('Runtime.exceptionThrown', ({ exceptionDetails: e }) => webviewErrors.push(e.exception?.description ?? e.text));
  await view.send('Runtime.enable');
  await page.send('Page.startScreencast', { format: 'jpeg', quality: 85, everyNthFrame: 2 });

  say('Demo A: clean workspace');
  await until('the sidebar', (s) => s.mood !== 'Waking up…');
  await openFile('app.js');
  let s = await until('a clean app.js', (s) => s.file === 'app.js' && s.bugs === 0 && s.badge === 'ACTIVE' && s.mascot === 'idle');
  say(`  mascot=${s.mascot}, "${s.mood}", bugs=${s.bugs}`);
  await sleep(1500);
  await shot('a-clean');

  say('Demo B: introduce an error');
  const clean = read('app.js');
  write('app.js', clean.replace('return total;', 'return totl;'));
  s = await until('detection', (s) => s.mascot === 'detecting');
  say(`  mascot=${s.mascot}, insects=${s.insects.length}`);
  await sleep(250);
  await shot('b1-detecting');
  await until('flight', (s) => s.insects.includes('flying'));
  await sleep(450);
  await shot('b2-flying');
  s = await until('landing', (s) => s.insects.length === 3 && settled(s));
  say(`  insects=${s.insects.length} [${s.insects}], errors=${s.errors}; editor squiggles=${JSON.stringify(await squiggles())}, gutter marks=${await gutterMarks()}`);
  await sleep(1200);
  await shot('b3-perched');

  say('Demo C: multiple issues and navigation');
  write('app.js', read('app.js')
    .replace('let total = 0;', 'const spare = 1;\n  let total = 0;')
    .replace('return total - total * (percent / 100);', 'const rate = percnt / 100;\n  return total - total * rate;') + '\nexport const sum = cartTotal(missingCart);\n');
  s = await until('several issues', (s) => s.errors >= 3 && s.warnings >= 1 && settled(s) && s.insects.length === s.errors * 3 + s.warnings);
  say(`  bugs=${s.bugs} (errors=${s.errors}, warnings=${s.warnings}), insects=${s.insects.length}`);
  await sleep(1200);
  await shot('c1-multiple');
  const rows = await inView(`return [...d.querySelectorAll('#list .row')].map((e) => e.innerText.replace(/\\n/g, ' | '));`);
  rows.forEach((r) => say(`    ${r}`));
  const last = await inView(`const all = [...d.querySelectorAll('.insect')]; const bottom = all.reduce((a, b) => (new w.DOMMatrix(w.getComputedStyle(b).transform).m42 > new w.DOMMatrix(w.getComputedStyle(a).transform).m42 ? b : a));
    bottom.dataset.demo = 'target'; return bottom.title;`);
  say(`  clicking insect "${last}"; cursor before: ${await cursor() ?? 'unknown'}`);
  await inView(`d.querySelector('[data-demo=target]').getAnimations?.(); return 0;`);
  await clickInView('[data-demo=target]');
  await sleep(1000);
  const after = await cursor();
  const wanted = Number(/line (\d+)/.exec(last)[1]);
  say(`  cursor after: ${after}`);
  if (!after?.startsWith(`Ln ${wanted},`)) throw new Error(`Navigation failed: expected line ${wanted}, got ${after}`);
  await shot('c2-clicked-insect');

  say('Demo D: resolve the issues');
  write('app.js', clean);
  s = await until('celebration', (s) => s.leaving.includes('celebrating'));
  say(`  leaving: ${s.leaving.length} insects, state=${s.leaving[0]}, mascot=${s.mascot}`);
  await shot('d1-celebrating');
  s = await until('the flight home', (s) => s.leaving.includes('returning'));
  await sleep(250);
  await shot('d2-returning');
  s = await until('all clear', (s) => s.bugs === 0 && s.insects.length === 0 && s.leaving.length === 0);
  say(`  bugs=${s.bugs}, insects=${s.insects.length}, "${s.mood}", gutter marks=${await gutterMarks()}`);
  await sleep(1800);
  await shot('d3-all-clear');

  say('Deactivate / activate from the sidebar');
  await openFile('intentional-issues.js');
  s = await until('the prepared issues', (s) => s.file === 'intentional-issues.js' && s.errors >= 2 && s.warnings >= 1 && settled(s));
  await clickInView('#power');
  s = await until('sleep', (s) => s.badge === 'PAUSED' && s.mascot === 'sleeping' && s.insects.length + s.leaving.length === 0);
  say(`  mascot=${s.mascot}, badge=${s.badge}, gutter marks=${await gutterMarks()}`);
  await sleep(1200);
  await shot('e0-sleeping');
  await clickInView('#power');
  s = await until('wake', (s) => s.badge === 'ACTIVE' && s.bugs >= 3 && settled(s) && s.insects.length > 0);
  say(`  re-activated: bugs=${s.bugs}, insects=${s.insects.length}`);
  await page.send('Page.stopScreencast');

  say('Demo E: hand-off to Claude Code');
  await clickInView('#analyze');
  await sleep(2000);
  await shot('e1-ask-claude');
  // Paste what the extension copied into an empty file, to show the real clipboard content.
  write('claude-prompt.md', '');
  await openFile('claude-prompt.md');
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: 2, commands: ['paste'] });
  await sleep(600);
  await key('s', 'KeyS', 83, 2);
  await sleep(1200);
  const prompt = read('claude-prompt.md');
  if (!prompt.includes('intentional-issues.js')) throw new Error('The analysis prompt was not on the clipboard');
  fs.writeFileSync(path.join(docs, 'example-analysis-prompt.md'), prompt);
  say(`  prompt (${prompt.length} characters) saved to docs/example-analysis-prompt.md; the extension sent it nowhere`);

  say('Show Issues and Settings');
  await openFile('intentional-issues.js');
  await until('the prepared issues', (s) => s.file === 'intentional-issues.js' && s.bugs >= 3);
  await key('P', 'KeyP', 80, 10); // Ctrl+Shift+P
  await sleep(500);
  await page.send('Input.insertText', { text: 'Bug Buddy: Show Issues' });
  await sleep(700);
  await key('Enter', 'Enter', 13);
  await sleep(1000);
  await shot('f1-show-issues');
  await key('Escape', 'Escape', 27);
  await clickInView('#settings');
  await sleep(2500);
  await shot('f2-settings');
  // Settings opens as a modal; close it with its own button.
  const close = await page.evaluate(`(() => { const e = [...document.querySelectorAll('.monaco-modal-editor-block .codicon-close')].at(-1); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (close) await mouseClick(close);
  else { await key('Escape', 'Escape', 27); await key('Escape', 'Escape', 27); await key('w', 'KeyW', 87, 2); }
  await sleep(800);

  say('Memory: up to 60 break/fix + off/on cycles, after forced GC');
  await openFile('app.js');
  await until('a clean app.js', (s) => s.file === 'app.js' && s.bugs === 0 && s.leaving.length === 0);
  const counters = async () => {
    await view.send('HeapProfiler.enable');
    await view.send('HeapProfiler.collectGarbage');
    const c = await view.send('Memory.getDOMCounters');
    const h = await view.send('Runtime.getHeapUsage');
    const attached = await inView(`return d.getElementsByTagName('*').length;`);
    return { attachedElements: attached, domNodes: c.nodes, listeners: c.jsEventListeners, heapMB: +(h.usedSize / 1048576).toFixed(1) };
  };
  const cycle = async (n) => {
    for (let i = 0; i < n; i++) {
      write('app.js', clean.replace('return total;', 'return totl;'));
      await until('insects', (s) => s.insects.length === 3);
      write('app.js', clean);
      await until('no insects', (s) => s.bugs === 0 && s.insects.length + s.leaving.length === 0);
      await inView(`d.getElementById('power').click(); return 0;`);
      await until('off', (s) => s.badge === 'PAUSED');
      await inView(`d.getElementById('power').click(); return 0;`);
      await until('on', (s) => s.badge === 'ACTIVE');
    }
  };
  await cycle(3); // warm up
  let done = 0;
  for (const target of [0, 10, 30, 60]) {
    await cycle(target - done);
    done = target;
    await sleep(2500);
    say(`  after ${String(done).padStart(2)} cycles: ${JSON.stringify(await counters())}`);
  }

  say(`Uncaught webview exceptions during the whole run: ${webviewErrors.length}`);
  if (webviewErrors.length) throw new Error(webviewErrors[0]);

  // Assemble the recording, keeping real timing.
  const list = recorded.map((f, i) => `file '${f.file}'\nduration ${Math.min((recorded[i + 1]?.at ?? f.at + 1) - f.at, 2).toFixed(3)}`).join('\n');
  fs.writeFileSync(path.join(temp, 'frames.txt'), `${list}\nfile '${recorded.at(-1).file}'\n`);
  const ffmpeg = (...args) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' }).status === 0;
  const video = path.join(docs, 'demo.mp4');
  if (ffmpeg('-f', 'concat', '-safe', '0', '-i', path.join(temp, 'frames.txt'), '-vf', 'fps=20,scale=1360:860', '-pix_fmt', 'yuv420p', video)) say(`Recording: docs/demo.mp4 (${recorded.length} frames)`);
  ffmpeg('-i', video, '-vf', 'fps=8,scale=900:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer', path.join(docs, 'demo.gif'));
  say('All demo steps completed.');
} catch (error) {
  failed = true;
  console.error(error);
  if (page) await shot('failure').catch(() => {});
} finally {
  fs.writeFileSync(path.join(docs, 'demo-log.txt'), log.join('\n') + '\n');
  view?.close();
  page?.close();
  try { process.kill(-child.pid); } catch { /* already gone */ }
  await sleep(1500);
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  process.exit(failed ? 1 : 0);
}
