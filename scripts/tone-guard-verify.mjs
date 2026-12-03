/* tone-guard-verify.mjs -- prove the 1.3.4 arbitration between a dark FRAME and a
 * light READING PLATE, with the real extension in a throwaway browser.
 *
 *   node scripts/tone-guard-verify.mjs [--dir <repo>] [--port 9334] [--out F:/tmp]
 *
 * WHY THIS HARNESS EXISTS (2026-12-03). toneNatural() used to answer from <body>'s
 * fill alone, which is right for a page whose canvas IS the body and wrong for the
 * 2008 table layouts that paint a dark frame around a white content cell
 * (pi.math.cornell.edu/~mec/Summer2008/spulido/arbitrage.html: body #333, content
 * cell 723x3117 of white). 1.3.4 lets a decisively light plate outrank a dark
 * frame, gated by `textShare` — the share of the page's visible text sitting
 * inside the plate's painters. That gate is the whole safety story, and it is the
 * thing that can silently regress: widen it and every dark site with a white
 * dialog gets inverted into a fake light page.
 *
 * TWO CASES, and the second protects the first:
 *
 *   A  dark frame + light reading plate   -> html.cr-dark, filter invert(1), dark page
 *   B  dark page + white MODAL over it    -> html.cr-ink, NOT inverted
 *
 * B is a page the light-plate measurement WANTS to call light (measured 15 of 20
 * sample points inside the dialog); only textShare (0.004 against 1.00 in A)
 * stops it. If this harness passes with both cases, the rule is discriminating on
 * the thing it claims to discriminate on.
 *
 * The screenshot of each case is written to --out so the pixels can be checked by
 * eye; the exit code is the verdict.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const DIR = opt('dir', new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const PORT_CDP = Number(opt('port', '9334'));
const OUT = opt('out', 'F:/tmp/msi/images');
const BRAVE = opt('brave', 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe');

const BODY = (n) => Array.from({ length: n }, (_, i) =>
  `<p>Paragraph ${i + 1} of the article. Enough sentences to look like a page someone actually reads, and long enough that the text share is decided by this text rather than by a caption.</p>`).join('\n');

/* A — the 2008 shape: dark frame, yellow-ish menu strip, one huge white content cell. */
const FRAMED = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>dark frame, light plate</title>
<style>
  body { margin:0; background:#333333; color:#000; font:16px/1.6 Georgia, serif; }
  .frame { width:940px; margin:0 auto; }
  .menu { background:#666; padding:8px 12px; }
  .menu span { background:#ffff00; color:#000; padding:2px 8px; }
  table { border-collapse:collapse; width:940px; }
  td.content { background:#ffffff; width:723px; padding:24px 40px; vertical-align:top; }
  td.side { background:#666666; width:180px; }
</style></head><body>
<div class="frame">
  <div class="menu"><span>menu</span></div>
  <table><tr>
    <td class="side">&nbsp;</td>
    <td class="content"><h1>Arbitrage opportunities</h1>${BODY(14)}</td>
  </tr></table>
</div></body></html>`;

/* B — a genuinely dark site with a big white dialog floating over its text. */
const MODAL = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>dark site, white modal</title>
<style>
  html, body { margin:0; background:#1b1e24; color:#d6d9e0; font:16px/1.6 Georgia, serif; }
  main { max-width:820px; margin:0 auto; padding:40px 24px 120px; }
  #modal { position:fixed; left:12vw; top:22vh; width:76vw; height:56vh; background:#fff; color:#111;
           border-radius:8px; box-shadow:0 18px 60px rgba(0,0,0,.55); padding:28px;
           font-family:system-ui, sans-serif; }
</style></head><body>
<main>${BODY(14)}</main>
<div id="modal" role="dialog" aria-label="consent">
  <h2>We value your privacy</h2><p>Accept cookies?</p>
</div></body></html>`;

const server = createServer((req, res) => {
  const u = (req.url || '/').split('?')[0];
  const send = (body) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(body); };
  if (u === '/framed.html') return send(FRAMED);
  if (u === '/modal.html') return send(MODAL);
  res.writeHead(404); res.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

const profile = mkdtempSync(join(tmpdir(), 'dm-tone-'));
const brave = spawn(BRAVE, [
  `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT_CDP}`,
  `--load-extension=${DIR}`, '--no-first-run', '--no-default-browser-check',
  '--window-size=1200,900', 'about:blank'
], { stdio: 'ignore' });

let wsUrl = null;
for (let i = 0; i < 80 && !wsUrl; i++) {
  try {
    const v = await (await fetch(`http://127.0.0.1:${PORT_CDP}/json/version`)).json();
    if (v.webSocketDebuggerUrl) wsUrl = v.webSocketDebuggerUrl;
  } catch (e) {}
  if (!wsUrl) await sleep(500);
}
if (!wsUrl) { console.error('FAIL — throwaway browser never opened its debug port'); brave.kill(); process.exit(1); }

const list = await (await fetch(`http://127.0.0.1:${PORT_CDP}/json/list`)).json();
const page = list.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const waiting = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++seq;
  waiting.set(id, (m) => (m.error ? rej(new Error(method + ': ' + JSON.stringify(m.error))) : res(m.result)));
  ws.send(JSON.stringify({ id, method, params }));
});
const evalIn = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || 'eval threw');
  return r.result.value;
};
await send('Page.enable');
mkdirSync(OUT, { recursive: true });

const STATE = `(() => {
  const de = document.documentElement;
  return {
    cls: de.className,
    filter: getComputedStyle(de).filter,
    ver: de.getAttribute('data-ver') || null,
    bodyBg: getComputedStyle(document.body).backgroundColor
  };
})()`;

const results = [];
async function runCase(path, expect, label) {
  await send('Page.navigate', { url: BASE + path });
  await send('Page.bringToFront');
  await sleep(6500);
  await send('Page.bringToFront');
  const st = await evalIn(STATE);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(OUT, 'tone-guard-' + path.replace(/\W/g, '') + '.png');
  writeFileSync(file, Buffer.from(shot.data, 'base64'));
  const hasDark = /(^|\s)cr-dark(\s|$)/.test(st.cls);
  const inked = /(^|\s)cr-ink(\s|$)/.test(st.cls);
  const inverted = /invert/.test(st.filter);
  const ok = expect === 'darken'
    ? (hasDark && inverted && !inked)
    : (!hasDark && !inverted && inked);
  results.push({ label, expect, ok, state: st, shot: file });
  return ok;
}

try {
  await runCase('/framed.html', 'darken', 'A dark frame + light reading plate -> inverted');
  await runCase('/modal.html', 'leave', 'B dark page + white modal -> left native (ink only)');
} finally {
  try { brave.kill(); } catch (e) {}
  try { server.close(); } catch (e) {}
  try { rmSync(profile, { recursive: true, force: true }); } catch (e) {}
}

let failed = 0;
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label}`);
  console.log(`      class=${JSON.stringify(r.state.cls)} filter=${r.state.filter} v=${r.state.ver} shot=${r.shot}`);
  if (!r.ok) failed++;
}
console.log(failed ? `\n${failed} of ${results.length} assertions FAILED` : `\nall ${results.length} assertions passed`);
process.exit(failed ? 1 : 0);
