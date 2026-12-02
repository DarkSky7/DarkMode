/* probe-plate-points.js -- replay plateTone() point by point and print the
 * chain it walked, so "it abstained" becomes a specific reason instead of a
 * shrug. Read-only. Run in the content-script world (cdp-track --probe2). */
(() => {
  const out = { url: location.href.slice(0, 90), crDark: document.documentElement.classList.contains('cr-dark'), points: [] };
  const de = document.documentElement;
  const w = innerWidth, h = innerHeight;
  const tag = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
    (el.classList && el.classList.length ? '.' + [].slice.call(el.classList, 0, 2).join('.') : '');
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      const x = Math.round(w * ((c + 1) / 6)), y = Math.round(h * ((r + 1) / 5));
      const stack = document.elementsFromPoint(x, y) || [];
      const rec = { x, y, chain: [], vote: 'none' };
      for (let i = 0; i < stack.length; i++) {
        const el = stack[i];
        if (el === de) { rec.vote = 'none (reached html = our forced #fff)'; break; }
        let cs; try { cs = getComputedStyle(el); } catch (e) { break; }
        const entry = { el: tag(el), bg: cs.backgroundColor, bi: (cs.backgroundImage || '').slice(0, 30), media: /^(IMG|VIDEO|CANVAS|SVG|PICTURE|IFRAME|OBJECT|EMBED)$/.test(el.tagName) };
        if (rec.chain.length < 4) rec.chain.push(entry);
        if (entry.media) { rec.vote = 'abstain (media)'; break; }
        if (cs.backgroundImage && cs.backgroundImage !== 'none') { rec.vote = 'abstain (bg-image)'; break; }
        const m = cs.backgroundColor.match(/[\d.]+/g);
        const a = m && m.length > 3 ? +m[3] : 1;
        if (!m || a < 0.5) continue;
        const l = (0.2126 * +m[0] + 0.7152 * +m[1] + 0.0722 * +m[2]) / 255;
        rec.vote = 'vote ' + (l >= 0.55 ? 'LIGHT' : l <= 0.28 ? 'DARK' : 'mid-grey(none)') + ' lum=' + l.toFixed(2) + ' on ' + tag(el);
        break;
      }
      out.points.push(rec);
    }
  }
  /* what does the engine itself answer, and how does the page's own body look */
  try {
    out.engineTone = window.__darkMode ? { tone: window.__darkMode.tone(), ignore: window.__darkMode.tone(true) } : 'no handle';
    out.enginePlate = window.__darkMode && window.__darkMode.plate ? window.__darkMode.plate() : 'not exposed';
  } catch (e) { out.engineTone = String(e); }
  out.htmlBg = getComputedStyle(de).backgroundColor;
  out.bodyBg = document.body ? getComputedStyle(document.body).backgroundColor : null;
  const votes = out.points.map((p) => p.vote.split(' ')[0]);
  out.tally = votes.reduce((a, v) => (a[v] = (a[v] || 0) + 1, a), {});
  return out;
})();
