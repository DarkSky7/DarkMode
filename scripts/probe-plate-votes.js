(async () => {
  const de = document.documentElement;
  const parts = (col) => { const m = String(col || '').match(/[\d.]+/g); if (!m || m.length < 3) return null; return { r: +m[0], g: +m[1], b: +m[2], a: m.length > 3 ? +m[3] : 1 }; };
  const lum = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
  const w = innerWidth, h = innerHeight, COLS = 5, ROWS = 4;
  const votes = [];
  let light = 0, dark = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = Math.round(w * ((c + 1) / (COLS + 1)));
      const y = Math.round(h * ((r + 1) / (ROWS + 1)));
      const rec = { x, y };
      let stack = null;
      try { stack = document.elementsFromPoint(x, y); } catch (e) { rec.vote = 'err'; votes.push(rec); continue; }
      rec.stackLen = stack.length;
      for (let i = 0; i < stack.length; i++) {
        const el = stack[i];
        if (el === de) { rec.vote = 'html(our canvas)'; break; }
        if (/^(IMG|VIDEO|CANVAS|SVG|PICTURE|IFRAME|OBJECT|EMBED)$/.test(el.tagName)) { rec.vote = 'media:' + el.tagName; break; }
        const cs = getComputedStyle(el);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') { rec.vote = 'bgimage:' + el.tagName + '.' + el.className; break; }
        const bg = parts(cs.backgroundColor);
        if (!bg || bg.a < 0.5) continue;
        const l = lum(bg);
        rec.el = el.tagName + (el.className ? '.' + String(el.className).split(' ')[0] : '') + '#' + (el.id || '');
        rec.bg = cs.backgroundColor; rec.l = +l.toFixed(3);
        rec.size = Math.round(el.getBoundingClientRect().width) + 'x' + Math.round(el.getBoundingClientRect().height);
        if (l >= 0.55) { rec.vote = 'light'; light++; } else if (l <= 0.28) { rec.vote = 'dark'; dark++; } else { rec.vote = 'midgrey'; }
        break;
      }
      votes.push(rec);
    }
  }
  const bodyCS = getComputedStyle(document.body).backgroundColor;
  return {
    viewport: w + 'x' + h,
    htmlClass: de.className,
    bodyBg: bodyCS,
    bodyLum: +(lum(parts(bodyCS)) || 0).toFixed(3),
    light, dark, decided: light + dark,
    lightShare: +((light + dark) ? light / (light + dark) : 0).toFixed(2),
    votes
  };
})()
