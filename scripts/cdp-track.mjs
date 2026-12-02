/* cdp-track.mjs -- open a page in its OWN tab inside the user's running browser,
 * sample the DarkMode engine state over time, run an invert-parity census WHILE
 * the page is dark, ask the content script's own tone() why the guard did what
 * it did, then close the tab. Node 21+ (native WebSocket), no dependencies.
 *
 *   node scripts/cdp-track.mjs --port 9222 --url "https://example.com/x" [--ms 9000] [--keep]
 *
 * WHY A TRACKER AND NOT A SINGLE PROBE: the engine can apply at document_start
 * and be taken away again by a guard a second after load. One snapshot cannot
 * tell "never applied" from "applied then reverted", and those are different
 * bugs. The series answers it: cr-dark appears at t, and if it disappears at t2
 * something reverted it -- and `firstDark`/`lastDark`/`revertAt` say when.
 *
 * WHY THE CENSUS RUNS MID-DARK: measuring parity after the class is gone reports
 * every visual as net-zero and looks perfect. The census therefore runs the
 * first time the page is dark AND has settled (imgs stable across two samples).
 *
 * The census itself is the other half of correctness: a page-wide invert(1) is
 * only correct if every photo is restored by a second invert. A visual whose net
 * invert depth is ODD renders as a film negative. Reported with a path, so a
 * selector can be written.
 *
 * Read-only against the page: never clicks, types or scrolls. Creates and closes
 * one tab of its own. */
import { setTimeout as sleep } from 'node:timers/promises';

const argv = process.argv.slice(2);
const opt = (n, d = null) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const PORT = opt('port', '9222');
const URL_ = opt('url');
const MS = parseInt(opt('ms', '10000'), 10);
const KEEP = argv.includes('--keep');
if (!URL_) { console.error('need --url'); process.exit(2); }

const ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
const ws = new WebSocket(ver.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
const events = [];
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) reject(new Error(JSON.stringify(m.error)));
    else resolve(m.result);
  } else if (m.method) events.push(m);
});
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Page.enable', {}, sessionId);
await send('Runtime.enable', {}, sessionId);   // must be on BEFORE navigation to see contexts
await send('Page.navigate', { url: URL_ }, sessionId);

const SAMPLE = `(() => {
  const de = document.documentElement;
  if (!de) return { ready: false };
  const s = getComputedStyle(de);
  const b = document.body;
  return {
    t: Math.round(performance.now()),
    md: document.readyState,
    cls: (de.className || '').slice(0, 40),
    filt: s.filter,
    bodyBg: b ? getComputedStyle(b).backgroundColor : null,
    imgs: document.querySelectorAll('img').length,
    bgphoto: document.querySelectorAll('[data-cr-bgphoto]').length,
    toned: document.querySelectorAll('[data-dm-tone]').length,
    title: (document.title || '').slice(0, 50),
    href: location.href.slice(0, 90)
  };
})()`;

/* Parity census: net invert depth per painted visual. */
const CENSUS = `(() => {
  const invAmt = (s) => { const m = /invert\\(([\\d.]+)/.exec(s || ''); return m ? parseFloat(m[1]) : 0; };
  const depth = (el) => {
    let net = 0, n = el, d = 0;
    while (n && d++ < 80) {
      net += invAmt(getComputedStyle(n).filter);
      const r = n.getRootNode && n.getRootNode();
      if (r && r.host) { n = r.host; continue; }
      n = n.parentElement;
    }
    return net;
  };
  const path = (el) => {
    const parts = []; let n = el, d = 0;
    while (n && n.nodeType === 1 && d++ < 5) {
      let s = n.tagName.toLowerCase();
      if (n.id) { parts.unshift(s + '#' + n.id); break; }
      if (n.classList && n.classList.length) s += '.' + [...n.classList].slice(0, 2).join('.');
      parts.unshift(s); n = n.parentElement;
    }
    return parts.join('>');
  };
  const rows = [];
  const bag = { imgTotal: 0, imgVisible: 0, imgNegative: 0, imgRestored: 0, imgNetZero: 0, bgVisible: 0, bgNegative: 0, bgRestored: 0, bgNetZero: 0 };
  for (const el of document.querySelectorAll('img')) {
    bag.imgTotal++;
    const r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) continue;
    bag.imgVisible++;
    const d = depth(el);
    const odd = Math.abs(d % 2) > 0.01;
    if (odd) bag.imgNegative++; else if (d === 0) bag.imgNetZero++; else bag.imgRestored++;
    rows.push({ kind: 'img', net: d, src: (el.currentSrc || el.src || '').slice(-70), w: Math.round(r.width), path: path(el) });
  }
  for (const el of document.querySelectorAll('*')) {
    let st; try { st = getComputedStyle(el); } catch (e) { continue; }
    if (!st.backgroundImage || st.backgroundImage === 'none' || !/url\\(/.test(st.backgroundImage)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 60 || r.height < 40) continue;
    bag.bgVisible++;
    const d = depth(el);
    const odd = Math.abs(d % 2) > 0.01;
    if (odd) bag.bgNegative++; else if (d === 0) bag.bgNetZero++; else bag.bgRestored++;
    rows.push({ kind: 'bg', net: d, bg: st.backgroundImage.slice(0, 70), path: path(el) });
  }
  const odd = rows.filter((r) => Math.abs(r.net % 2) > 0.01);
  return { bag, oddCount: odd.length, oddSamples: odd.slice(0, 30), htmlClass: document.documentElement.className, url: location.href.slice(0, 110) };
})()`;

/* The content script's own answer, plus the evidence toneNatural() used. Runs in
 * the EXTENSION world (chrome.* + __darkMode live there); returns a marker so
 * the wrong world can be told apart from a throwing one. */
const TONE = `(() => {
  const h = window.__darkMode;
  if (!h || typeof h.tone !== 'function') return { world: 'not-the-content-script' };
  const de = document.documentElement, body = document.body;
  const out = {
    world: 'content-script',
    version: h.version, host: h.host,
    dark: h.isDark(), auto: h.auto(), remembered: h.remembered(), autoApplied: h.autoApplied(),
    tone: h.tone(), toneIgnoreFilter: h.tone(true)
  };
  const ds = getComputedStyle(de);
  out.htmlBg = ds.backgroundColor; out.colorScheme = String(ds.colorScheme || '');
  out.prefersDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  out.bodyBg = body ? getComputedStyle(body).backgroundColor : null;
  /* reproduce the ink fallback exactly, keeping the samples that decided it */
  if (body) {
    let sum = 0, n = 0; const kept = [];
    const els = Array.prototype.slice.call(body.querySelectorAll('*'), 0, 4000);
    for (let i = 0; i < els.length && n < 300; i++) {
      const el = els[i];
      if (el.nodeType !== 1 || el.id === 'dm-tuner-root' || el.hasAttribute('data-dm-tone')) continue;
      let owns = false;
      for (let k = el.firstChild; k; k = k.nextSibling) { if (k.nodeType === 3 && k.nodeValue && k.nodeValue.trim()) { owns = true; break; } }
      if (!owns) continue;
      let c; try { c = getComputedStyle(el); } catch (e) { continue; }
      const m2 = String(c.webkitTextFillColor || c.color || '').match(/[\\d.]+/g);
      if (!m2 || m2.length < 3) continue;
      if ((m2.length > 3 ? +m2[3] : 1) < 0.3) continue;
      const lum = (0.2126 * +m2[0] + 0.7152 * +m2[1] + 0.0722 * +m2[2]) / 255;
      sum += lum; n++;
      if (kept.length < 12) kept.push({ tag: el.tagName, color: c.color, fill: c.webkitTextFillColor, lum: +lum.toFixed(2), txt: (el.textContent || '').trim().slice(0, 24) });
    }
    out.ink = { n, mean: n ? +(sum / n).toFixed(3) : null, samples: kept };
  }
  return out;
})()`;

/* find the content script's isolated world inside THIS tab */
async function extWorld(hint) {
  await sleep(300);
  const ctxs = events.filter((e) => e.method === 'Runtime.executionContextCreated' && e.sessionId === sessionId).map((e) => e.params.context);
  const cands = ctxs.filter((c) => c.auxData && c.auxData.type === 'isolated');
  const byName = hint ? cands.find((c) => (c.name || '').toLowerCase().includes(hint.toLowerCase())) : null;
  const order = byName ? [byName, ...cands.filter((c) => c !== byName)] : cands;
  for (const c of order) {
    try {
      const t = await send('Runtime.evaluate', { expression: 'typeof window.__darkMode', contextId: c.id, returnByValue: true }, sessionId);
      if (t.result && t.result.value === 'object') return { id: c.id, name: c.name, origin: c.origin };
    } catch (e) {}
  }
  return { contexts: ctxs.map((c) => (c.origin || '') + '/' + (c.name || '') + '/' + JSON.stringify(c.auxData && c.auxData.type)) };
}

/* optional second probe, evaluated in the CONTENT SCRIPT's world while the page
 * is still dark -- that is where the engine's own predicates (__crImgStats,
 * __crShowsText, __crIsVectorArt) and its handles live. */
const PROBE2 = opt('probe2');
const probe2Src = PROBE2 ? (await import('node:fs')).readFileSync(PROBE2, 'utf8') : null;
let probe2Out = null, probe2End = null;
/* optional screenshot, taken at the SAME moment as the census -- while the page
 * is dark. A shot taken after the guard backs out shows a light page and proves
 * nothing. Written next to the repo (F:/tmp by owner rule), never to C:. */
const SHOT = opt('shot');
const shotAt = { midDark: null, end: null };
async function shoot(tag) {
  if (!SHOT) return null;
  try {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, sessionId);
    const file = SHOT.replace(/\.png$/i, '') + '-' + tag + '.png';
    (await import('node:fs')).writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  } catch (e) { return 'shot failed: ' + String(e.message).slice(0, 80); }
}

const series = [];
let censusMidDark = null, toneMidDark = null, censusEnd = null, toneEnd = null, worldInfo = null;
const t0 = Date.now();
let lastImgs = -1;
while (Date.now() - t0 < MS) {
  let s = { err: 'no value' };
  try {
    const r = await send('Runtime.evaluate', { expression: SAMPLE, returnByValue: true }, sessionId);
    s = (r.result && r.result.value) || { err: (r.exceptionDetails && r.exceptionDetails.text) || 'no value' };
  } catch (e) { s = { err: String(e.message).slice(0, 80) }; }
  series.push(s);
  const isDark = (s.cls || '').includes('cr-dark');
  /* settled = image count unchanged since last sample, and either a real page or
     2.5 s in -- a small fixture has no images and must still be measurable. */
  if (isDark && !censusMidDark && s.imgs === lastImgs && (s.imgs > 20 || (s.t || 0) > 2500)) {
    const c = await send('Runtime.evaluate', { expression: CENSUS, returnByValue: true }, sessionId);
    censusMidDark = (c.result && c.result.value) || c;
    shotAt.midDark = await shoot('dark');
    const w = await extWorld(opt('world', 'DarkMode'));
    worldInfo = w;
    if (w.id) {
      const t = await send('Runtime.evaluate', { expression: TONE, contextId: w.id, returnByValue: true }, sessionId);
      toneMidDark = (t.result && t.result.value) || (t.exceptionDetails && { threw: t.exceptionDetails.text });
      if (probe2Src) {
        const p2 = await send('Runtime.evaluate', { expression: probe2Src, contextId: w.id, returnByValue: true, awaitPromise: true }, sessionId);
        probe2Out = (p2.result && p2.result.value) || (p2.exceptionDetails && { threw: (p2.exceptionDetails.exception && p2.exceptionDetails.exception.description) || p2.exceptionDetails.text });
      }
    } else toneMidDark = { world: 'not-found', contexts: w.contexts };
  }
  lastImgs = s.imgs;
  await sleep(250);
}

/* end-of-run re-measure: same questions, later */
try {
  const c = await send('Runtime.evaluate', { expression: CENSUS, returnByValue: true }, sessionId);
  censusEnd = (c.result && c.result.value) || c;
  const w = worldInfo && worldInfo.id ? worldInfo : await extWorld(opt('world', 'DarkMode'));
  if (w.id) {
    const t = await send('Runtime.evaluate', { expression: TONE, contextId: w.id, returnByValue: true }, sessionId);
    toneEnd = (t.result && t.result.value) || (t.exceptionDetails && { threw: t.exceptionDetails.text });
    /* the same probe again at the END, and this one always runs: on a page that
       never darkened (because the guard handed it straight back, or because it is
       DENY-listed) the mid-dark probe above never fires, and "no data" must not
       read as "no problem". */
    if (probe2Src) {
      const p2 = await send('Runtime.evaluate', { expression: probe2Src, contextId: w.id, returnByValue: true, awaitPromise: true }, sessionId);
      probe2End = (p2.result && p2.result.value) || (p2.exceptionDetails && { threw: (p2.exceptionDetails.exception && p2.exceptionDetails.exception.description) || p2.exceptionDetails.text });
    }
  }
} catch (e) { censusEnd = { err: String(e.message).slice(0, 100) }; }

const fmt = (s) => `${String(s.t ?? '?').padStart(5)}ms ${(s.md ?? '?').padEnd(11)} cls=${JSON.stringify(s.cls ?? '')} filt=${s.filt ?? '?'} imgs=${s.imgs ?? '?'} toned=${s.toned ?? '?'} bp=${s.bgphoto ?? '?'}`;
const firstDark = (series.find((s) => (s.cls || '').includes('cr-dark')) || {}).t ?? null;
const lastDark = ([...series].reverse().find((s) => (s.cls || '').includes('cr-dark')) || {}).t ?? null;
const revertAt = lastDark !== null && series.some((s) => (s.t ?? 0) > lastDark && !(s.cls || '').includes('cr-dark')) ? series.find((s) => (s.t ?? 0) > lastDark && !(s.cls || '').includes('cr-dark')).t : null;

console.log(JSON.stringify({
  url: URL_,
  firstDark, lastDark, revertAt,
  series: series.map(fmt),
  censusMidDark, censusEnd, toneMidDark, toneEnd, extWorld: worldInfo,
  probe2: probe2Out, probe2End, shots: shotAt,
}, null, 2));

if (!KEEP) await send('Target.closeTarget', { targetId });
ws.close();
