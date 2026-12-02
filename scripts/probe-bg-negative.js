/* probe-bg-negative.js -- for every background-image visual rendering as a
 * NEGATIVE (odd invert depth) on a page that is dark RIGHT NOW, replay
 * startBgPhotoFix's gates in the engine's own order and name the one that
 * stopped it. Uses the engine's own predicates, so the answer is the engine's
 * answer, not a re-implementation.
 *
 * Gates, in order (content.js -> startBgPhotoFix -> pass):
 *   AREA       box < 64 px²
 *   GRADIENT   background-image holds a gradient (not individually restorable)
 *   VECTOR     .svg / data:image/svg+xml (gauge, dial, logo: must invert)
 *   NESTED     an ancestor already carries data-cr-bgphoto
 *   UNMEASURED fetch/decode failed -> crBgskip
 *   TEXT       visible text inside (restoring would flip its ink to light-theme)
 *   TILE       repeating AND background-size:auto
 *   FLAT       sampled as neither photo, pattern, lightArt, nor big+saturated
 *   NONE       not blocked -- restored, or the async sample had not resolved
 *
 * MUST run while the page is dark (--probe2 in cdp-track.mjs does exactly that):
 * after the engine backs out, every visual measures net-zero and this reports a
 * clean page that a human is looking at as a film negative.
 */
(async function () {
  const depth = (el) => {
    let n = 0, x = el;
    while (x && x.nodeType === 1) {
      if (/invert\(\s*(?:1|100%)\s*\)/.test(getComputedStyle(x).filter || '')) n++;
      x = x.parentElement;
      if (n > 40) break;
    }
    return n;
  };
  const path = (el) => {
    const parts = [];
    let n = el, d = 0;
    while (n && n.nodeType === 1 && d++ < 5) {
      let s = n.tagName.toLowerCase();
      if (n.id) { parts.unshift(s + '#' + n.id); break; }
      if (n.classList && n.classList.length) s += '.' + [].slice.call(n.classList, 0, 2).join('.');
      parts.unshift(s);
      n = n.parentElement;
    }
    return parts.join('>');
  };
  const out = {
    env: {
      href: location.href.slice(0, 100),
      crDark: document.documentElement.classList.contains('cr-dark'),
      handles: {
        imgStats: typeof window.__crImgStats,
        showsText: typeof window.__crShowsText,
        isVectorArt: typeof window.__crIsVectorArt,
      },
    },
  };
  if (!out.env.crDark) { out.warning = 'page is NOT dark: every visual measures net-zero, this report is meaningless'; }

  const rows = [], hist = {};
  for (const el of [].slice.call(document.querySelectorAll('*'))) {
    if (/^(IMG|VIDEO|CANVAS|OBJECT|EMBED|IFRAME|svg)$/i.test(el.tagName)) continue;
    let cs;
    try { cs = getComputedStyle(el); } catch (e) { continue; }
    const bi = cs.backgroundImage || '';
    if (bi.indexOf('url(') === -1) continue;
    if (depth(el) % 2 === 0) continue;                    // already true colour
    const box = el.getBoundingClientRect();
    const area = Math.round(box.width) * Math.round(box.height);

    let gate = 'NONE', stats = null;
    const m = /url\(["']?([^"')]+)["']?\)/.exec(bi);
    if (area < 64) gate = 'AREA';
    else if (/gradient/.test(bi)) gate = 'GRADIENT';
    else if (window.__crIsVectorArt && window.__crIsVectorArt(bi)) gate = 'VECTOR';
    else if (el.parentElement && el.parentElement.closest('[data-cr-bgphoto="1"]')) gate = 'NESTED';
    else if (el.dataset.crBgskip) gate = 'UNMEASURED';
    else {
      const hadText = window.__crShowsText ? window.__crShowsText(el) : null;
      const repeats = cs.backgroundRepeat !== 'no-repeat';
      const autoSize = cs.backgroundSize === 'auto';
      if (m && window.__crImgStats) {
        try { stats = await window.__crImgStats(m[1]); } catch (e) { stats = { error: String(e && e.message) }; }
      }
      if (hadText) gate = 'TEXT';
      else if (repeats && autoSize) gate = 'TILE';
      else if (!stats || stats.error) gate = 'UNMEASURED';
      else {
        const big = area >= 10000;
        const ok = stats.photo || stats.pattern || stats.lightArt || (big && stats.sat >= 0.12);
        gate = ok ? 'NONE' : 'FLAT';
      }
      rows.push({
        gate, area, size: Math.round(box.width) + 'x' + Math.round(box.height),
        hadText, repeats, autoSize,
        textLen: (el.textContent || '').trim().length,
        bgphoto: el.dataset.crBgphoto || '',
        stats: stats ? {
          photo: stats.photo, pattern: stats.pattern, lightArt: stats.lightArt,
          sat: +(stats.sat || 0).toFixed(3), distinct: stats.distinct,
          chroma: stats.chroma, spread: +(stats.spread || 0).toFixed(2),
          meanL: +(stats.meanL || 0).toFixed(2), coverage: +(stats.coverage || 0).toFixed(2),
        } : null,
        url: m ? m[1].slice(-56) : '',
        path: path(el),
      });
      hist[gate] = (hist[gate] || 0) + 1;
      continue;
    }
    rows.push({ gate, area, size: Math.round(box.width) + 'x' + Math.round(box.height), url: m ? m[1].slice(-56) : '', path: path(el) });
    hist[gate] = (hist[gate] || 0) + 1;
  }
  out.negativeBgCount = rows.length;
  out.gateHistogram = hist;
  out.rows = rows.slice(0, 20);
  return out;
})();
