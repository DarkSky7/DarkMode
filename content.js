/* DarkMode content script — document_start. Inert by default.
   Acts only when:
     (a) host is in the remembered allowlist (storage.sync.darkHosts) → apply
         at document_start so there is no light flash; or
     (b) the user asks via popup message → apply/revert this tab now.
   Engine = CSS filter inversion (resistant-case weapon): it inverts inline
   styles, canvases and SVG that polite per-element darkening cannot reach.
   The inversion is gated on <html class="cr-dark"> — rules live in
   content.css and do nothing until the class exists. */
(function () {
  'use strict';
  const VERSION = '1.3.11';
  const HOST = location.hostname.replace(/^www\./, '');

  if (window.top !== window) return; // frames: parent handles the page
  if (window.__darkMode) return;     // already injected (popup fallback re-execution)

  const KEY = 'cr-dark';        // filter-inversion engine
  const KEY_REPAINT = 'cr-repaint';  // measurement-repaint engine
  /* A THIRD, FILTER-FREE MODE: palette-only (1.3.3). A page that ships its own
     dark theme (Google's SERP is the measured case: body rgb(34,36,42), no
     color-scheme declaration) must not be inverted — inverting it fakes the
     light version, which is why this engine backs out. But backing out ALL the
     way left its ink at the site's plain white, and the palette is the whole
     product: measured on `google.com/search?q=casimir+effect+negative+energy`,
     63 of 63 visible text elements rendered near-white with zero tint. So this
     class says "do not touch the paint; the ink is still ours". It gates the
     tone rules only (tuner.js DARK_SCOPE); content.css has no rules for it and
     MUST NOT gain any — a rule here would paint a page we do not own. */
  const KEY_INK = 'cr-ink';
  // Elements that render media themselves — never treated as "a painted surface".
  const MEDIA_TAGS_BG = /^(IMG|VIDEO|CANVAS|SVG|PICTURE|IFRAME|OBJECT|EMBED)$/;

  /* ── DECLARED BEFORE THE DENY/BLOCKED EARLY RETURNS, DELIBERATELY (1.0.11) ──
     `const` is hoisted but NOT initialized, so anything after a `return` sits in
     the temporal dead zone for the rest of that execution. The Gmail branch
     returns at the DENY check below; MEDIA_TAGS was declared after it, so every
     call to the Gmail surface fixer threw
         ReferenceError: Cannot access 'MEDIA_TAGS' before initialization
     and the surrounding catch swallowed it. Symptom: the CSS rules still applied
     (they need no JS), so Gmail LOOKED handled while the measurement-driven
     normaliser never repainted a single surface. Measured 2026-11-05 with
     zero [data-cr-surf] markers on a live thread, and reproduced by calling
     window.__crGmailFix() from the extension's own isolated world.
     Anything a hoisted function may touch from an early-return path belongs
     here. */
  const MEDIA_TAGS = /^(IMG|VIDEO|CANVAS|SVG|PICTURE|IFRAME|OBJECT|EMBED)$/;
  const repaintStarted = { done: false };
  const bgPhotoStarted = { done: false };
  const inkArtStarted = { done: false };
  const shadowMedia = { done: false };

  /* ── REPAINT LIST — sites where the invert is the WRONG TOOL but the site
     also has no dark theme of its own (2026-11-05) ──────────────────────────

     The wardrobe app is a light PHP/tables app whose body background is
     rgb(148,201,239). Inverting that yields rgb(107,54,16) — mud brown — and
     the page is a garment catalogue, so any hint of colour shift on 100+ photos
     is unacceptable. There is nothing to "remember" inverting for.

     So these hosts get the OTHER engine: no filter at all. We paint a dark
     canvas, then the surface normaliser (shared with Gmail) repaints light
     surfaces dark and lifts dark ink, skipping images/video/canvas/svg so the
     photos keep their true colours. Same measurement discipline, different
     weapon. */
  const REPAINT = {
    'carlyletheassolutions.com': { label: 'CTS Wardrobe' }
  };
  /* ── A LOAD-BALANCING SUBDOMAIN IS THE SAME SITE (1.3.1) ───────────────────
     Mike, 2026-12-04: "current Chromium Dark Mode of Carlyle's has a lot of
     gray background where black used to be; text is or went to black with some
     white, but little cyan except for icons in the individual outfit panes."

     Measured: the wardrobe URL redirected to **us2.carlyletheassolutions.com**,
     which is the identical app on a different node — but the lookup below was an
     exact hostname match, so `us2.…` fell through to the FILTER engine and the
     page was inverted instead of repainted. That single miss produces every
     symptom he described, because this app is precisely the case inversion
     cannot serve (see the block above): its light-blue body inverts to mud
     brown, its light panels invert into mid greys, and ink designed dark is
     flipped light while ink designed light is flipped dark — so the page reads
     as grey slabs with black text and the accent can only survive in odd-parity
     complements.

     The general point: an entry names a SITE, and sub-domains of that site are
     still that site. `www.` was already special-cased; a CDN/LB prefix was not,
     and any site behind one (us2., cdn., m., shop.) would have silently lost its
     engine. Match the entry itself or any prefix of it, never the other way
     round (login.example.com must not claim example.co.uk). */
  /* ── A SUBDOMAIN IS THE SAME SITE (1.3.2) ─────────────────────────────────
     Mike, 2026-12-05: "I'd prefer it treated the whole site identically" — on
     AliExpress every page had to be enabled again, and the per-site state is
     keyed by hostname, so `www.aliexpress.us`, `us.aliexpress.com` and
     `m.aliexpress.us` are three different sites to an exact-match lookup.
     `www.` was already stripped above, which hides the problem on the obvious
     URLs and leaves every CDN/locale/load-balancing prefix (m., us., ar., us2.)
     falling through to the auto-dark default with no memory behind it.

     The rule is the one repaintEntry() below was given in 1.3.1: an entry names
     a SITE, so it matches its own host or any subdomain of it — never the other
     way round (`login.example.com` must not claim `example.co.uk`, and
     `4.0.aliexpress.us` must not hand the state of `aliexpress.us` to a
     lookalike TLD).
     ────────────────────────────────────────────────────────────────────────── */
  function mapEntry(map, host) {
    if (!map || typeof map !== 'object') return undefined;
    if (Object.prototype.hasOwnProperty.call(map, host)) return map[host];
    for (const key in map) {
      if (!Object.prototype.hasOwnProperty.call(map, key)) continue;
      if (host.length > key.length && host.slice(-(key.length + 1)) === '.' + key) return map[key];
    }
    return undefined;
  }

  function repaintEntry(host) {
    return mapEntry(REPAINT, host) || null;
  }
  const REPAINT_HIT = repaintEntry(HOST);
  const ENGINE = REPAINT_HIT ? 'repaint' : 'filter';
  const OWN_KEY = ENGINE === 'repaint' ? KEY_REPAINT : KEY;

  /* A PAGE THAT REWRITES className CANNOT BE ALLOWED TO DISARM THE ENGINE
     (1.3.0). Wikipedia was measured adding `client-nojs` at parse time and
     replacing the WHOLE class string with `client-js …` at 9 ms; our marker was
     added at 5 ms and was gone at 9 ms, so the page rendered light with no error
     anywhere — and 1.1.1 behaved identically, which is why this looked like "the
     already-dark guard misfires". It was never the guard: the marker was wiped.
     Many CMS themes and skins do exactly this. So the class is re-asserted
     whenever it disappears while the engine is still WANTED, and `revert()` is
     the only thing that stops it. */
  let engineWanted = false;
  let classGuard = null;
  let reasserts = 0;
  function assertEngineClass() {
    if (!engineWanted) return;
    const de = document.documentElement;
    if (!de) return;
    try {
      if (!de.classList.contains(OWN_KEY)) {
        const before = de.className;
        de.classList.add(OWN_KEY);
        reasserts++;
        if (reasserts <= 3) {
          try {
            console.warn('[DarkMode] page replaced className, engine class re-asserted:',
              before.slice(0, 60) + '…');
          } catch (_) {}
        }
        /* the filter just came back: media and background photos were computed
           against an un-inverted tree, so let them re-decide */
        try { if (window.__dmResweep) window.__dmResweep(); } catch (e) {}
      }
    } catch (e) {}
  }
  function startClassGuard() {
    if (classGuard || typeof MutationObserver === 'undefined') return;
    const de = document.documentElement;
    if (!de) return;
    try {
      classGuard = new MutationObserver(function () { assertEngineClass(); });
      classGuard.observe(de, { attributes: true, attributeFilter: ['class'] });
    } catch (e) { classGuard = null; }
  }

  function apply() {
    engineWanted = true;
    document.documentElement.classList.remove(KEY_INK);   // ink-only mode yields to a real invert
    document.documentElement.classList.add(OWN_KEY);
    startClassGuard();
    if (ENGINE === 'repaint') startSurfaceRepaint();
    else { startBgPhotoFix(); startInkArtFix(); }
    startShadowMediaFix();    // media inside shadow roots: page CSS cannot reach it
    /* The palette sweep (tuner.js) is gated on this class, so it has to be told
       when the class appears or disappears — otherwise "darken this page" now
       darkens but leaves the ink white until the next page load (1.1.0). */
    try { if (window.__dmResweep) window.__dmResweep(); } catch (e) {}
  }
  function revert() {
    engineWanted = false;
    document.documentElement.classList.remove(KEY_INK);   // "off" means off, ink included
    document.documentElement.classList.remove(OWN_KEY);
    // an engine change must not leave the other engine's class behind
    document.documentElement.classList.remove(ENGINE === 'repaint' ? KEY : KEY_REPAINT);
    /* Undo the INLINE paint before re-sweeping (1.1.1). The cap/dimmer/label
       passes write `!important` inline values that the class does not control, so
       a revert without this leaves inverted images and dimmed fills on a page that
       is otherwise back to its own colours — measured on Google's SERP, which is
       natively dark and therefore triggers apply-then-revert on every load. */
    try { if (window.__dmUnpaint) window.__dmUnpaint(); } catch (e) {}
    /* A dark-island marker is a PARITY claim (1.2.0): leaving it behind after
       the page filter is gone would make tuner.js skip ink work on a page that
       is no longer inverted. The `data-cr-bgphoto` marker is harmless without
       `html.cr-dark` (its CSS is gated on the class), but the island marker is
       read by our own sweeps, so it must go. */
    try {
      const isl = document.querySelectorAll('[data-dm-island]');
      for (let i = 0; i < isl.length; i++) isl[i].removeAttribute('data-dm-island');
    } catch (e) {}
    try { if (window.__dmResweep) window.__dmResweep(); } catch (e) {}
  }
  function isDark() { return document.documentElement.classList.contains(OWN_KEY); }

  /* ── HAND A NATIVELY-DARK PAGE BACK, WITH ITS INK STILL OURS (1.3.3) ───────
     The two guards below end with this instead of a bare revert(). Order
     matters: revert() must run FIRST because it restores the inline paint our
     brightness passes wrote (the 1.1.1 lesson — leftover `filter: invert(1)`
     on 47 images), and it re-sweeps with no engine class, which clears every
     stale `data-dm-tone`. Only then does the ink class go on, and the sweep
     re-tags the site's own white/grey ink against the site's own plates.

     Nothing else is started: no class guard (engineWanted stays false),
     no surface normaliser, no brightness ceiling — `engineOn()` in tuner.js
     deliberately does NOT accept `cr-ink`, so capSurfaces() never runs and the
     page's fills are never touched. Ink only. */
  function handBackToNative() {
    revert();
    try {
      document.documentElement.classList.add(KEY_INK);
      if (window.__dmResweep) window.__dmResweep();
    } catch (e) {}
  }
  function isInked() { return document.documentElement.classList.contains(KEY_INK); }

  /* ── DENY LIST — sites where inverting is the WRONG TOOL (2026-10-28) ──────
     An app that ships its own themes plus its own accent colours cannot be
     served by a colour-wheel invert: invert(1) maps cyan -> brown, so the
     Gmail Accent tint the user chose comes back as a different colour, while
     plain dark ink comes back white. Measured on Gmail with the light-grey
     theme: html class "aAX cr-dark", filter invert(1), accent painted
     rgb(123,200,206) by gmail-accent -> renders rgb(132,55,49), i.e. brown.
     toneNatural() cannot catch this: the page IS genuinely light, so the
     existing "don't invert an already-dark page" guard correctly says "go" —
     and produces garbage anyway.

     So the fix is to be smart enough to REFUSE the invert. Gmail has a native
     dark theme and DarkMode content.css patches the few surfaces that theme
     leaves white — gated on a class WE set from measurement (cr-gmail-dark).
     Delete an entry to allow the site again. */
  const DENY = {
    'mail.google.com': 'Gmail has a native dark theme, and inverting its accents ' +
      'turns them brown. Use Gmail\'s own dark theme — DarkMode is not needed here.'
  };
  if (Object.prototype.hasOwnProperty.call(DENY, HOST)) {
    const why = DENY[HOST];
    revert();                              // clear any stale class from storage/older version
    try {                                  // forget a previously remembered entry
      chrome.storage.sync.get('darkHosts', (got) => {
        const hosts = got.darkHosts || {};
        if (hosts[HOST]) { delete hosts[HOST]; chrome.storage.sync.set({ darkHosts: hosts }); }
      });
    } catch (e) {}
    chrome.runtime.onMessage.addListener((msg, _s, respond) => {
      respond({ dark: false, host: HOST, v: VERSION, tone: 'themed', denied: true, reason: why });
      return false;
    });
    try { chrome.runtime.sendMessage({ type: 'dmHostState', host: HOST, dark: false, denied: true }); } catch (e) {}
    window.__darkMode = {
      apply() {}, revert() {}, isDark: () => false,
      tone: () => 'themed', host: HOST, version: VERSION, denied: why
    };
    markGmailTone();
    startGmailSurfaceFix();   // hoisted: repaints the surfaces Gmail's theme leaves white
    return;
  }

  /* Gmail's OWN theme leaves a handful of containers white; content.css carries
     narrow rules for exactly those, gated on html.cr-gmail-dark. That class is
     set from MEASUREMENT, never from a Gmail class name: measured 2026-10-28,
     Gmail puts `aAX` on <html> under BOTH its dark theme (body bg
     rgb(17,17,17)) and its light-grey theme (body bg rgb(248,250,253)) — so
     `aAX` is not a dark marker and keying on it would darken a light Gmail.
     Re-decide whenever Gmail repaints its theme. */
  function markGmailTone() {
    const GM = 'cr-gmail-dark';
    const sync = () => {
      try {
        const dark = (toneNatural(true) === 'dark');
        document.documentElement.classList.toggle(GM, dark);
      } catch (e) {}
    };
    try {
      sync();
      window.addEventListener('load', sync);
      const mo = new MutationObserver(sync);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
      if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
      setTimeout(sync, 1500);   // Gmail repaints theme surfaces after load
    } catch (e) {}
  }

  /* ── SURFACE NORMALISER — one implementation, two callers (1.0.8) ─────────
     Why measurement and not selectors: 1.0.4 shipped three hard-coded Gmail
     class rules. Measured live 2026-10-28 on an OPEN CONVERSATION, Gmail
     rendered THREE white surfaces — .nH.a98.iY (thread card 807x2126),
     .nH.btDi4d.rT5Apb (Reply/Forward bar 791x68) and .nr.wR (the button row
     inside that bar 719x36). The whitelist covered two of three, and would
     break again the next time Gmail renames a class.

     So instead: SAMPLE the page's own palette (its darkest large surface and
     its lightest real ink), then repaint any near-white background to that
     sampled surface, and lift near-black ink. Order matters both ways:
     painting a surface without lightening its ink makes text vanish, and
     lightening ink on a surface we did not paint makes it vanish on white.

     Two callers, one engine:
       Gmail        — gated on the page MEASURING dark (its own theme is the
                      source of darkness; we only patch leftover white bands).
                      Ink is lifted ONLY inside surfaces we repainted.
       Repaint sites — gated on our own class, because these pages have no dark
                      theme. We supply the darkness, so ink must be lifted
                      page-wide (globalInk) or the page is dark-on-dark.
                      Media is never painted, so photos keep true colour.

     Idempotency is mandatory (a self-triggering observer is what hangs pages):
     every write is guarded by a data-cr-surf / data-cr-ink marker, so a second
     pass writes nothing, produces no mutations, and the loop settles. */

  function startSurfaceNormaliser(cfg) {
    const conf = Object.assign({
      rootSel: '[role=main]',
      gate: () => true,
      fallbackSurf: 'rgb(28,31,38)',
      fallbackInk: 'rgb(232,234,240)',
      globalInk: false,
      tiles: false          // clearing background images is opt-in per engine
    }, cfg || {});
    let palette = null, armed = false;

    function parseColor(s) {
      const m = String(s).match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
      if (!m) return null;
      return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    }
    function lum(c) { return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255; }

    /* THE PALETTE REPLACES THE LIFT ON REPAINT SITES (1.3.1). Mike, 2026-11-30:
       "can you get more of the white text displayed in something like the
       existing cyan on carlyletheassolutions.com ... button names, titles, text
       entry box, outfit names". Measured there: 108 near-white text owners, 0
       accented. Two reasons, and both are in this file's neighbours:
         * sweepTone() was gated to the INVERT engines, so no accent rule was
           emitted at all (fixed in tuner.js);
         * the ink written here is inline `!important`, which no stylesheet
           outranks — and on a repaint site `lift(c)` is near-white BY
           CONSTRUCTION, so even an accent rule that existed could not repaint it.
       So the ink has to come from the palette at the point of the write. Ask the
       tuner for the live palette (it resolves master + per-site override) and use
       it whenever it can carry the text against the plate; keep the lift when it
       cannot. */
    function paletteFromTuner() {
      try {
        const t = window.__dmTuner;
        const st = t && t.state ? t.state() : null;
        if (!st || !st.accent || !st.ink) return null;
        const c = parseColor(st.ink);
        return c && c[3] > 0.5 ? c : null;
      } catch (e) { return null; }
    }

    /* Does this element directly own visible text? Colour inherits, so only the
       elements that actually render glyphs need a colour written onto them.
       Form controls are included because their visible text is not a text node. */
    const TEXT_OWNER_TAGS = /^(INPUT|TEXTAREA|SELECT|OPTION|BUTTON)$/;
    function ownsText(el) {
      if (TEXT_OWNER_TAGS.test(el.tagName)) return true;
      const kids = el.childNodes;
      for (let k = 0; k < kids.length; k++) {
        const n = kids[k];
        if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim()) return true;
      }
      return false;
    }

    /* Lift a dark colour for legibility on a dark canvas WITHOUT destroying the
       app's meaning: near-grey ink becomes the palette ink, but a coloured
       accent (the wardrobe app paints brand/heading links a mid-dark blue
       rgb(32,101,148)) keeps its hue and gains lightness instead of turning
       grey. Flattening accents to one ink colour is what makes "dark mode"
       extensions feel like a filter rather than a theme. */
    function toHsl(c) {
      const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const l = (max + min) / 2, d = max - min;
      let h = 0, s = 0;
      if (d) {
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        else if (max === g) h = ((b - r) / d + 2) / 6;
        else h = ((r - g) / d + 4) / 6;
      }
      return [h, s, l];
    }
    function hue2rgb(p, q, t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    function lift(c) {
      const hsl = toHsl(c);
      const h = hsl[0], s = hsl[1], l = hsl[2];
      if (s < 0.15) return palette.ink;          // near-grey -> plain ink
      const nl = Math.max(l, 0.70), ns = Math.max(s, 0.35);
      const q = nl < 0.5 ? nl * (1 + ns) : nl + ns - nl * ns;
      const p = 2 * nl - q;
      const R = Math.round(hue2rgb(p, q, h + 1 / 3) * 255);
      const G = Math.round(hue2rgb(p, q, h) * 255);
      const B = Math.round(hue2rgb(p, q, h - 1 / 3) * 255);
      return 'rgb(' + R + ',' + G + ',' + B + ')';
    }
    const norm = s => String(s || '').replace(/\s+/g, '').toLowerCase();

    /* ── why contrast, not luminance (1.0.8) ────────────────────────────────
       The first cut skipped any ink with lum <= 0.30, where lum was the cheap
       (0.2126R+0.7152G+0.0722B)/255. That test is blind to saturated mid-tones:
       the wardrobe app paints headings rgb(32,101,148), whose cheap luminance is
       0.352 — "legible" by that rule — while its real WCAG contrast on our
       rgb(20,22,26) canvas is 2.89:1, i.e. unreadable. Measured, not guessed:
       those were the only two elements left under 3:1 after the rewrite.
       So: compute the effective backdrop by walking ancestors, compute the WCAG
       contrast ratio, and lift anything under 4.5:1. */
    function wcagLum(c) {
      const v = [c[0], c[1], c[2]].map(function (x) {
        x /= 255;
        return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    }
    function contrast(a, b) {
      const hi = Math.max(a, b), lo = Math.min(a, b);
      return (hi + 0.05) / (lo + 0.05);
    }
    /* the colour actually behind this element: nearest ancestor with a
       non-transparent background. Bounded walk — 107k elements x unbounded
       ancestor traversal is not acceptable on a page this size. */
    function effectiveBg(el) {
      let n = el, hops = 0;
      while (n && n !== document.documentElement && hops++ < 8) {
        const b = parseColor(getComputedStyle(n).backgroundColor);
        if (b && b[3] > 0.4) return b;
        n = n.parentElement;
      }
      const root = parseColor(getComputedStyle(document.body).backgroundColor);
      return root && root[3] > 0.4 ? root : [20, 22, 26, 1];
    }

    function root() { return document.querySelector(conf.rootSel) || document.body || null; }

    /* ── tiled background images (1.0.9) ────────────────────────────────────
       Themes paint a surface with BOTH a colour and a repeating image tile that
       covers it:
         background: #d7ebf9 url(ui-bg_flat_100_d7ebf9_40x100.png) 50% 50% repeat-x;
       Pass 1 can only write background-color, so on the wardrobe app it darkened
       the colour UNDER an opaque cyan plate and seven header bars stayed light.
       Measured, not guessed: computed background-color rgb(28,31,38) already
       applied, with a 40x100 #d7ebf9 repeat-x tile painting over it.
       So MEASURE the tile: fetch, decode, downsample, and treat it as a
       decorative plate only if it is near-uniform AND light. A photo or a
       patterned texture is left untouched — clearing real imagery is not dark
       mode, it is data loss. Cached per URL: one theme tile serves dozens of
       elements. */
    const tileCache = new Map();     // url -> {rgb, alpha, flat, light} | null
    const tilePending = new Set();

    function tileUrls(bgImage) {
      if (!bgImage || bgImage === 'none' || /gradient/.test(bgImage)) return [];
      const out = [], re = /url\((["']?)([^"')]+)\1\)/g;
      let m;
      while ((m = re.exec(bgImage))) out.push(m[2]);
      return out;
    }

    function resolveTile(url) {
      if (tileCache.has(url)) return Promise.resolve(tileCache.get(url));
      if (tilePending.has(url)) return Promise.resolve(null);
      tilePending.add(url);
      return fetch(url, { credentials: 'omit' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
        .then(function (b) { return createImageBitmap(b); })
        .then(function (bm) {
          const W = 16, H = 16;                 // downsample: averages the plate
          const cx = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
          cx.drawImage(bm, 0, 0, W, H);
          const d = cx.getImageData(0, 0, W, H).data;
          let r = 0, g = 0, bl = 0, a = 0, mn = 1, mx = 0;
          const n = W * H;
          for (let i = 0; i < d.length; i += 4) {
            r += d[i]; g += d[i + 1]; bl += d[i + 2]; a += d[i + 3];
            const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
            if (l < mn) mn = l;
            if (l > mx) mx = l;
          }
          const res = {
            rgb: [Math.round(r / n), Math.round(g / n), Math.round(bl / n)],
            alpha: a / n / 255,
            flat: (mx - mn) < 0.09,             // near-uniform -> plate, not a photo
            light: ((mn + mx) / 2) > 0.55
          };
          if (bm.close) bm.close();
          tileCache.set(url, res);
          return res;
        })
        /* Unreadable (cross-origin, CSP, decode failure): LEAVE IT ALONE and
           say so. A silent skip here is how the first version "shipped" and
           still showed cyan. */
        .catch(function (e) {
          tileCache.set(url, null);
          try { console.warn('[DarkMode] tile unmeasured, left as-is:', url, e && e.message); } catch (_) {}
          return null;
        })
        .then(function (v) { tilePending.delete(url); return v; });
    }

    /* One async pass per element at most; re-entry is harmless because clearing
       the image makes the element stop qualifying. */
    function fixTiles(scope) {
      const els = scope.querySelectorAll('*');
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (MEDIA_TAGS.test(el.tagName)) continue;
        const cs = getComputedStyle(el);
        const urls = tileUrls(cs.backgroundImage);
        if (!urls.length) continue;
        const box = el.getBoundingClientRect();
        if (box.width * box.height < 200) continue;      // ignore 1px spacers
        for (let u = 0; u < urls.length; u++) {
          (function (url) {
            resolveTile(url).then(function (t) {
              if (!t || !t.flat || !t.light) return;     // photo/pattern: hands off
              if (getComputedStyle(el).backgroundImage === 'none') return;
              el.style.setProperty('background-color', palette.surf, 'important');
              el.style.setProperty('background-image', 'none', 'important');
              el.dataset.crTile = '1';
            });
          })(urls[u]);
        }
      }
    }

    /* sample the page's own palette, so the patch matches whatever dark theme
       the page already has instead of imposing a hard-coded grey */
    function sample() {
      const r = root();
      if (!r) return null;
      const els = r.querySelectorAll('*');
      const n = Math.min(els.length, 7000);
      let surf = null, ink = null;
      for (let i = 0; i < n && !(surf && ink); i++) {
        const el = els[i];
        const cs = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        if (!surf) {
          const b = parseColor(cs.backgroundColor);
          if (b && b[3] > 0.9 && lum(b) < 0.22 && box.width * box.height > 20000) surf = cs.backgroundColor;
        }
        if (!ink) {
          const c = parseColor(cs.color);
          const t = el.textContent ? el.textContent.trim() : '';
          if (c && c[3] > 0.5 && lum(c) > 0.55 && t.length > 8 && box.width > 40) ink = cs.color;
        }
      }
      return { surf: surf || conf.fallbackSurf, ink: ink || conf.fallbackInk };
    }

    function fix() {
      if (!conf.gate()) return;
      const r = root();
      if (!r) return;
      palette = palette || sample();
      if (!palette) return;
      const els = r.querySelectorAll('*');

      // pass 1 — repaint near-white surfaces (never media)
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (MEDIA_TAGS.test(el.tagName)) continue;
        /* NO marker short-circuit here. The app rewrites inline styles when it
           re-renders (observed: the brand list is rebuilt after a modal is
           dismissed), which wipes our write but LEAVES data-cr-surf behind — so
           trusting the marker would skip the element forever and it would stay
           white. The luminance test below is both the selection rule and the
           idempotency guard: once our dark colour is applied the element no
           longer qualifies, so a second pass writes nothing. */
        const b = parseColor(getComputedStyle(el).backgroundColor);
        if (!b || b[3] <= 0.4 || lum(b) < 0.75) continue;
        el.style.setProperty('background-color', palette.surf, 'important');
        el.dataset.crSurf = '1';
      }

      // pass 2 — lift near-black ink
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (MEDIA_TAGS.test(el.tagName)) continue;
        /* Only restyle elements that actually OWN text. Colour is inherited, so
           writing it onto wrappers is pure cost: measured on the wardrobe app,
           the naive pass wrote 37,732 inline colours across 107,850 elements,
           most of them layout divs. Form controls are included because their
           visible text is not a text node. */
        if (!ownsText(el)) continue;
        const c = parseColor(getComputedStyle(el).color);
        if (!c || c[3] <= 0.4) continue;
        /* Legibility is a RATIO against what is actually behind the text, not an
           absolute brightness. Lifting everything below 0.30 luminance missed
           saturated mid-tones (measured: rgb(32,101,148) at 2.89:1 on our dark
           canvas was left alone). Lift below 4.5:1 (WCAG AA for body text). */
        const bgc = effectiveBg(el);
        if (contrast(wcagLum(c), wcagLum(bgc)) >= 4.5) continue;
        /* Gmail: only inside a surface WE made dark (leaves dark-on-dark alone). */
        // Repaint sites: page-wide, because WE made the page dark and an element
        // with no background of its own now sits on our dark canvas.
        if (!conf.globalInk) {
          /* `inkScopes` (1.0.13): a surface can be ours without carrying a
             marker — content.css darkens Gmail's .nH.a98.iY / .btDi4d.rT5Apb /
             .r4 containers by CSS alone. Measured on a live thread: the subject
             .hP kept color rgb(31,31,31) on a rgb(17,17,17) panel, contrast
             1.15:1, because it was not inside [data-cr-surf] and so was never
             lifted. Any scope listed here counts as ours for ink purposes. */
          let ours = false;
          const scopes = conf.inkScopes || ['[data-cr-surf="1"]'];
          for (let s = 0; s < scopes.length && !ours; s++) {
            if (el.closest(scopes[s])) ours = true;
          }
          if (!ours) continue;
        }
        /* Palette first on a repaint site: `lift(c)` there is a lighter version of
           the ORIGINAL colour, i.e. near-white for the white ink these apps use.
           Keep legibility in charge — the palette is only taken when it clears
           4:1 against the plate, otherwise the lifted ink stands. */
        let ink = conf.globalInk ? lift(c) : palette.ink;
        if (conf.globalInk) {
          const pal = paletteFromTuner();
          if (pal && contrast(wcagLum(pal), wcagLum(bgc)) >= 4.0) {
            ink = 'rgb(' + pal[0] + ',' + pal[1] + ',' + pal[2] + ')';
          }
        }
        el.style.setProperty('color', ink, 'important');
        el.dataset.crInk = '1';
      }

      /* pass 3 — light flat plates that paint over pass 1's colour. Async
         (the tile must be decoded), idempotent (cleared = no longer matches),
         and conservative (photos and patterns are never touched). */
      if (conf.tiles) { try { fixTiles(r); } catch (e) {} }
    }

    /* A swallowed exception here is how the 1.0.11 TDZ bug hid: the CSS half
       still worked, so Gmail looked handled while the JS half did nothing.
       Fail loudly, once per distinct message, so a broken pass is visible in
       DevTools instead of silently producing a half-dark page. */
    let warned = '';
    function warnOnce(e) {
      const msg = (e && (e.stack || e.message)) || String(e);
      if (warned === msg) return;
      warned = msg;
      try { console.warn('[DarkMode] surface pass failed:', msg); } catch (_) {}
    }

    /* trailing-edge debounce; the writes above are idempotent so this settles */
    function schedule() {
      if (armed) return;
      armed = true;
      setTimeout(function () { armed = false; try { fix(); } catch (e) { warnOnce(e); } }, 450);
    }

    try {
      if (conf.gate()) fix();
      window.addEventListener('load', schedule);
      /* Observe documentElement, NOT body. content.js runs at document_start,
         where document.body is still null — so `mo.observe(document.body, ...)`
         silently attaches to nothing and only the one-shot scan ever runs.
         That was a real defect (1.0.6): Gmail rendered its Reply/Forward button
         row LATER, the observer that should have caught it was never attached,
         so .nr.wR stayed white while the rest of the bar was dark. Failing
         quietly is how a fix looks "shipped" and still isn't working. */
      const mo = new MutationObserver(schedule);
      mo.observe(document.documentElement, {
        childList: true, subtree: true,
        attributes: true, attributeFilter: ['class', 'style']
      });
      /* pages paint chrome on their own timetable; a short ladder costs nothing
         and covers re-renders the observer can still miss. The wardrobe app
         loads 30 tables and 100+ images after the initial HTML. */
      [300, 1200, 2500, 5000, 9000, 15000, 22000, 30000].forEach(function (t) { setTimeout(schedule, t); });
    } catch (e) { warnOnce(e); }
    return fix;
  }

  /* Gmail: patch the bands its own dark theme leaves white. */
  function startGmailSurfaceFix() {
    window.__crGmailFix = startSurfaceNormaliser({
      /* body, NOT [role=main] (1.0.12). Measured 2026-11-05: Gmail's compose
         panes are DIV.J-M.J-M-ayU, appended outside [role=main], and they were
         still pure white (rgb(255,255,255), 71,047 / 63,535 / 24,236 px) with
         `?compose=` open. Scanning only main meant the biggest remaining white
         areas were never examined. The gate and the ink rule are unchanged, so
         widening the scan does not widen what gets restyled:
         globalInk stays false, so text is only lifted inside a surface we
         actually repainted. */
      rootSel: 'body',
      gate: function () { return toneNatural(true) === 'dark'; },
      fallbackSurf: 'rgb(32,33,36)',
      fallbackInk: 'rgb(224,224,224)',
      globalInk: false,
      /* content.css darkens these by CSS alone, so they carry no marker but are
         still ours: ink inside them must be lifted too (1.0.13). */
      inkScopes: ['[data-cr-surf="1"]', '.nH.a98.iY', '.nH.btDi4d.rT5Apb', '.nH.r4']
    });
  }

  /* ── BACKGROUND-IMAGE MEDIA (1.0.10) ───────────────────────────────────────
     The invert engine restores media ELEMENTS (img/picture/video/canvas/…) so
     photos are not film negatives. It cannot restore a photo that is painted as
     a CSS background-image, because no element is doing the painting — the page
     filter inverts it and the re-invert rules never match.

     Measured on aliexpress.us (2026-11-05), rendered pixels versus the actual
     source file fetched independently:
       .coupon-3--coupon--3kpjCy-   rendered rgb(1,22,16)   source rgb(252,252,252)
       .root-sidecart               rendered rgb(14,19,29)  source rgb(248,248,248)
     Both were exactly the complement (distance 34/41 to complement versus
     682/717 to the true colour). All 586 <img> elements on the same page were
     correctly restored, which is why only SOME photos looked inverted.

     So: mark elements that paint a bitmap background and let CSS invert them a
     second time, cancelling the page filter. Two rules keep it honest:

     * Area floor 10,000 px² (≈100x100). Sprites and icons are smaller, and
       restoring a dark icon to its original colour on a dark page would erase
       it — the opposite of a fix.
     * Tiles are excluded: `background-repeat` other than no-repeat WITH
       `background-size: auto` means a repeating plate (jQuery UI uses exactly
       `repeat-x` + auto), and those are SUPPOSED to invert dark. Anything else
       — cover, contain, 100% 100%, no-repeat — is treated as artwork.

     Gradients are skipped entirely: we cannot restore a gradient's colours
     individually, and inverting the element would drag its text back to light. */
  /* ── MEDIA INSIDE SHADOW ROOTS (1.0.25, 2026-11-16) ──────────────────────
     content.css is a PAGE stylesheet, and a page stylesheet does not apply
     inside a shadow root. So every <img>, <video> and <canvas> inside a web
     component inherits the page filter and none of our re-inversion: it renders
     as a photograph negative, and no amount of page-level CSS fixes it.

     Measured with scripts/test-logo-a11y.py: an <img> inside an open shadow
     root sat at net invert depth 1 while the identical <img> in the light DOM
     sat at depth 2. This is the one failure class that scales with the site's
     architecture rather than with any element's own styling — the new AliExpress
     order centre is a component app, and it is the likeliest explanation for
     "ALL the product images are inverted" while the search page is fine.

     Fix: adopt the same rules into every OPEN shadow root as a constructable
     stylesheet. `:host-context(html.cr-dark)` is what makes one rule tree work
     for every root: it matches the host whenever an ancestor of the host is the
     darkened <html>, so the sheet stays inert when dark mode is off.

     Closed roots cannot be reached (by design) — those stay inverted, and
     report()/the popup are where that would have to be surfaced. */
  const SHADOW_MEDIA_CSS = [
    ':host-context(html.cr-dark) img,',
    ':host-context(html.cr-dark) video,',
    ':host-context(html.cr-dark) canvas,',
    ':host-context(html.cr-dark) iframe,',
    ':host-context(html.cr-dark) embed,',
    ':host-context(html.cr-dark) object,',
    ':host-context(html.cr-dark) svg image',
    '{ filter: invert(1) !important; }',
    /* a restored background photo: the page filter is already cancelled for the
       subtree, so media must not be inverted a third time. */
    ':host-context(html.cr-dark) [data-cr-bgphoto="1"] img,',
    ':host-context(html.cr-dark) [data-cr-bgphoto="1"] video,',
    ':host-context(html.cr-dark) [data-cr-bgphoto="1"] canvas,',
    ':host-context(html.cr-dark) [data-cr-bgphoto="1"] svg image',
    '{ filter: none !important; }'
  ].join(String.fromCharCode(10));

  function startShadowMediaFix() {
    if (shadowMedia.done) return;
    shadowMedia.done = true;
    let sheet = null;
    try {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(SHADOW_MEDIA_CSS);
    } catch (e) {
      return;                       // no constructable stylesheets: leave as-is
    }
    const seen = new WeakSet();

    function adopt(root) {
      if (!root || seen.has(root)) return;
      seen.add(root);
      try {
        const cur = root.adoptedStyleSheets || [];
        if (cur.indexOf(sheet) === -1) root.adoptedStyleSheets = cur.concat([sheet]);
      } catch (e) {}
    }

    function walk(node, depth) {
      if (!node || depth > 12 || !node.querySelectorAll) return;
      const els = node.querySelectorAll('*');
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (el.shadowRoot) {
          adopt(el.shadowRoot);
          walk(el.shadowRoot, depth + 1);      // components nest
        }
      }
    }

    let armed = false;
    function schedule() {
      if (armed || !isDark()) return;
      armed = true;
      setTimeout(function () {
        armed = false;
        try { walk(document, 0); } catch (e) {}
      }, 300);
    }

    try {
      const mo = new MutationObserver(schedule);
      mo.observe(document.documentElement, { childList: true, subtree: true });
      /* attachShadow() on an ALREADY-inserted element fires no mutation, so the
         timer ladder matters as much as the observer. It is cheap: `walk` only
         reads shadowRoot and stops there. */
      [400, 1200, 3000, 6000, 12000, 24000].forEach(function (t) { setTimeout(schedule, t); });
      schedule();
    } catch (e) {}
  }

  /* ── THE IMAGE MEASURER IS MODULE-SCOPED (1.3.4) ────────────────────────
     It was written inside startBgPhotoFix() because the background-plate pass
     was its first and only caller. The ink-art pass (startInkArtFix) needs the
     same measurement and the same url -> stats cache: two measurers would
     fetch every image twice and could disagree about the same file. Moving it
     out is a scope change only — the maths and the thresholds are untouched. */
  const bgStats = new Map();   // url -> Promise<{sat} | null>

  function imageColourfulness(url) {
    if (bgStats.has(url)) return bgStats.get(url);
    const p = fetch(url, { credentials: 'omit' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
      .then(function (b) { return createImageBitmap(b); })
      .then(function (bm) {
        const W = 16, H = 16;
        const cx = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
        cx.drawImage(bm, 0, 0, W, H);
        const d = cx.getImageData(0, 0, W, H).data;
        let sat = 0, n = 0, minL = 1, maxL = 0, sumL = 0;
        const buckets = new Set();
        /* CHROMA PAIRS (1.3.1): how many distinct HUE relationships the sample
           spans, independent of how light or dark it is. A photograph or a
           printed pattern crosses several; a two-tone glyph, a flat plate and
           a greyscale antialias ramp all collapse to one or two. This is the
           test that separates "a picture" from "UI furniture painted in
           colour", and unlike mean saturation it does not care whether the
           picture happens to be muted. */
        const chroma = new Set();
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 40) continue;
          const r = d[i] / 255, g = d[i + 1] / 255, bl = d[i + 2] / 255;
          const hi = Math.max(r, g, bl), lo = Math.min(r, g, bl);
          sat += hi === 0 ? 0 : (hi - lo) / hi;
          /* A photograph spreads over many colours and a wide luminance range;
             flat UI art (a plate, a badge, a glyph on a solid) uses a handful.
             This is what lets SMALL backgrounds be judged: size alone cannot
             tell an 80x80 product thumbnail from an 80x80 icon. */
          buckets.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
          chroma.add((((d[i] - d[i + 1] + 255) >> 3) << 6) | (((d[i + 1] - d[i + 2] + 255) >> 3)));
          const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
          if (l < minL) minL = l;
          if (l > maxL) maxL = l;
          sumL += l;
          n++;
        }
        /* ── INK-ON-PAPER ARTWORK, SAMPLED PROPERLY (1.3.4) ─────────────────
           The 16x16 sample above is tuned for "is there a picture here", and a
           line of black type on white paper reads as a PHOTO by its maths
           (spread 0.35+, distinct 8+) — which is exactly backwards for a page
           rendering its equations as bitmaps. Deciding that needs a finer
           sample and a different question: is this image two-tone with almost
           nothing in between, or does it spread across the mid tones like a
           photograph?

           Measured through this same maths on the Cornell arbitrage page
           (F:/tmp/darkmode-cornell/calibrate.py), 64x64:
             ts1.png (equation)  paper 0.725  ink 0.001  mid 0.274  -> artwork
             sf.png  (equation)  paper 0.875  ink 0.002  mid 0.123  -> artwork
             corner.jpg (curl)   paper 0.768  ink 0.217  mid 0.016  -> artwork
             greyscale PHOTO     paper 0.099  ink 0.724  mid 0.177  -> photo
             icon8.png (pen/paper illustration) mid 0.457        -> leave alone
           A photograph is never this polarised: even a flat white studio sweep
           lands its subject in the mid band, and a black-and-white photograph
           spends most of its pixels between the two rails. */
        let paper = 0, inkDark = 0, midTone = 0, opaque64 = 0;
        try {
          const W2 = 64, H2 = 64;
          const cx2 = new OffscreenCanvas(W2, H2).getContext('2d', { willReadFrequently: true });
          cx2.drawImage(bm, 0, 0, W2, H2);
          const d2 = cx2.getImageData(0, 0, W2, H2).data;
          for (let i2 = 0; i2 < d2.length; i2 += 4) {
            if (d2[i2 + 3] < 40) continue;
            opaque64++;
            const l2 = (0.2126 * d2[i2] + 0.7152 * d2[i2 + 1] + 0.0722 * d2[i2 + 2]) / 255;
            if (l2 >= 0.80) paper++;
            else if (l2 <= 0.35) inkDark++;
            else midTone++;
          }
        } catch (e) { opaque64 = 0; }
        const pFrac = opaque64 ? paper / opaque64 : 1;
        const iFrac = opaque64 ? inkDark / opaque64 : 0;
        const mFrac = opaque64 ? midTone / opaque64 : 1;
        if (bm.close) bm.close();
        const s = n ? sat / n : 0;
        const distinct = buckets.size;
        const spread = n ? maxL - minL : 0;
        const meanL = n ? sumL / n : 0;
        const coverage = n / (W * H);          // opaque fraction of the sample
        /* Two different things are worth restoring, and size cannot tell
           either of them from UI furniture:

           PHOTO     MIXED tonal content -- wide luminance spread plus enough
                     distinct colour buckets to be a real image. NOT a
                     saturation test: mean saturation is dominated by the
                     background, and measured on the live AliExpress order page
                     a gold fitting on white scored sat 0.0055 while spreading
                     over 21 colour buckets and 0.965 luminance. Every product
                     photo on a white sweep reads as "flat plate" under a mean,
                     so the mean was the bug (1.0.26).
           LIGHT ART coverage well under 1 (it was cut out of its background),
                     mostly light ink, with real tonal structure -- a WORDMARK.
                     The AliExpress header logo is exactly this: 156x40,
                     saturation 0.085, 6 colour buckets, spread 0.685, and it
                     renders as a dark smudge under the page filter. A white
                     dial disc (the Ambient Weather bug) is OPAQUE, so coverage
                     1.0 keeps it out; a dark glyph stays out on tone. */
        /* Cut out of its background (coverage < 1) and mostly light ink. Under
           the page filter that ink turns dark and disappears into the dark
           page, so it must be given back its colours. Two guards keep the
           dial lesson: an OPAQUE plate has coverage 1.0 and never qualifies,
           and a dark glyph (meanL low) is left to invert, which is what makes
           it readable. No distinct/spread requirement here on purpose -- a
           pure white glyph on transparency has spread 0 and still needs
           restoring. */
        const lightArt = coverage >= 0.08 && coverage <= 0.85 && meanL >= 0.5;
        /* PATTERN (1.3.1) — an OPAQUE raster that is a PICTURE rather than a
           fill. A repeating fabric or wallpaper tile is tonally EVEN BY
           CONSTRUCTION (that is what makes it repeat without a seam), so the
           `photo` test's demand for spread >= 0.35 can never describe one.

           A saturation floor was tried and REJECTED on measurement: three
           visible chips on the measured page are genuinely muted fabrics —
           `44327.zoom.jpg` distinct 29, coverage 1.0, sat 0.096 — and sat
           0.15 excluded them. Muted is not the same as flat.

           Three independent conditions describe "a texture", and each is doing
           separate work. Measured, with synthetic controls built through this
           same maths:

             condition            fabric 44323   white plate + dark glyph   grey ramp
             distinct >= 20              25               13                  16
             chroma  >= 2                 2                1                   1
             spread  <= 0.60          0.249             ~0.8                ~1.0

           * `distinct` — a picture spans many colour buckets.
           * `chroma`  — it crosses more than one hue relationship. This is
             what refuses greyscale artwork of any tone (chroma 1), including
             the Ambient Weather white dial disc.
           * `spread <= 0.60` — a TEXTURE is tonally COMPACT, while a glyph on
             a plate is bimodal (ink and plate at opposite ends). This is the
             mirror of `photo`, which demands a WIDE spread; between them the
             two cover both extremes and leave the middle to UI furniture.

           Restoring a low-contrast coloured glyph on a pale plate remains
           possible in principle; `hadText` still vetoes every element that
           carries visible text, which is the case that actually bites. */
        const pattern = coverage >= 0.85 && distinct >= 20 &&
                        chroma.size >= 2 && spread <= 0.60;
        /* THE INK-ART VERDICT (1.3.4) — computed here, after meanL/coverage/
           chroma exist. Declared in the same order as the rest of this maths:
           a first attempt sat above them and every measurement threw
           ReferenceError into the .catch below, which returns null, which the
           pass reads as 'unmeasurable'. Silent, and it looked like a CORS
           failure. */
        /* PAPER: an opaque plate that is mostly near-white carrying dark glyphs.
           `chroma <= 2` keeps colour artwork out (a yellow menu plate, the
           tangent callout) — those are UI, and inverting them is the page
           filter's job, not a restore. */
        const paperArt = coverage >= 0.90 && meanL >= 0.62 && chroma.size <= 2 &&
                         pFrac >= 0.55 && mFrac <= 0.30 && iFrac >= 0.002;
        /* CUT-OUT INK: transparency carries the shape and EVERY opaque pixel is
           dark — the gm.png binomial tree is 90% transparent and its opaque
           remainder is entirely black and red lines, labels and dots. Nothing
           is left of it at true colour on a dark page but invisible black type.
           The mid-tone ceiling is what refuses a dark product photograph cut
           out of its background, which is the case this must never flip. */
        const cutInk = coverage >= 0.02 && coverage <= 0.85 && iFrac >= 0.50 &&
                       mFrac <= 0.15 && pFrac <= 0.10;
        const inkArt = paperArt || cutInk;

        return { sat: s, distinct: distinct, spread: spread, meanL: meanL,
                 coverage: coverage, lightArt: lightArt, pattern: pattern,
                 chroma: chroma.size,
                 paper: pFrac, inkFrac: iFrac, mid: mFrac, inkArt: inkArt,
                 photo: spread >= 0.35 && distinct >= 8 };
      })
      .catch(function (e) {
        try { console.warn('[DarkMode] background image unmeasured, left inverted:', url, e && e.message); } catch (_) {}
        return null;
      });
    bgStats.set(url, p);
    return p;
  }
  /* read-only handle for scripts/probe-bg-skipped.js: same cache, same maths. */
  try { window.__crImgStats = imageColourfulness; } catch (e) {}

  function startBgPhotoFix() {
    if (bgPhotoStarted.done) return;
    bgPhotoStarted.done = true;
    let armed = false;

    /* ── WHAT MAY BE "RESTORED" (1.0.21, 2026-11-11) ────────────────────────
       Restoring a background image means double-inverting the ELEMENT, which
       cancels the page filter for its whole subtree. That is only safe when
       nothing in the subtree needs the page filter:

       * TEXT — restored text keeps the site's light-theme ink. On the Ambient
         Weather dashboard `a.header` (station name, 28 chars) was restored for
         the sake of a 12px SVG carrot and rendered #313236 on a #000000 page:
         contrast 1.64:1, i.e. invisible. Text is the thing the filter exists to
         fix, so text always wins.
       * VECTOR ART — an SVG is a gauge, a dial, a logo, a clock face. It is not
         a photograph and there is nothing to preserve: restoring
         `wind-circle.svg` kept the wind dial's WHITE DISC white on a dark
         dashboard, and `clock-bkg-small.svg` did the same behind the sun/moon
         widget. Both were measured on the live page after the user reported
         "a white circle in the center of the windspeed dial".
       * RASTERS must actually look photographic. A flat plate is UI furniture;
         sample it and require real colourfulness before restoring. Anything
         unmeasurable is left inverted and warned about, never silently restored.
       ─────────────────────────────────────────────────────────────────────── */


    function isVectorArt(bgImage) {
      if (/data:image\/svg\+xml/i.test(bgImage)) return true;
      return /\.svg(?:[?#"')]|$)/i.test(bgImage);
    }

    /* ── "HAS TEXT" HAS TO MEAN "SHOWS TEXT" (1.0.23, 2026-11-16) ─────────────
       The restore test used to be `(el.textContent || '').trim()`, i.e. any text
       at all vetoed the restore. AliExpress's header logo is the measured case
       (Mike, 2026-11-16, order pages in Brave): `a.pc-header--logoImg--mDbiT4k`
       paints the logo as a background image and carries a screen-reader
       <span>AliExpress</span> inside it — textContent length 10, rendered
       nowhere. The old test read that as "has text", refused to restore, and the
       logo therefore rendered as a photo-negative on every order page, with the
       diagnostic's only finding being exactly this element:
         why=BG-IN-TEXT-EL  paint=bg:ae-pic-a1.aliexpress-media.com  text=10
       Hidden text needs no filter correction, so it must not veto a restore.

       What MUST still veto it is text a human can see. Restoring an element
       double-inverts its whole subtree, so visible ink returns to the site's
       light-theme colour — measured on Ambient Weather's `a.header`: #313236 on
       #000000, contrast 1.64:1, invisible.

       getClientRects() is the only thing that knows about clipping,
       `overflow:hidden`, `clip-path`, `clip:rect(0 0 0 0)` and negative
       `text-indent`, so decide from rendered geometry rather than by pattern
       matching the sr-only recipe of the week. Thresholds: a rect must be at
       least 4x4 CSS px AND intersect the element's own border box. */
    function showsText(el) {
      const own = el.getBoundingClientRect();
      if (own.width < 1 || own.height < 1) return false;
      let walker;
      try { walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null); }
      catch (e) { return !!(el.textContent || '').trim(); }        // be conservative
      const range = document.createRange();

      function alphaZero(colour) {
        const m = /rgba?\(([^)]+)\)/.exec(colour || '');
        if (!m) return false;
        const parts = m[1].split(',');
        return parts.length > 3 && parseFloat(parts[3]) === 0;
      }

      /* Style OR geometry, checked from the text's parent up to `el`. Both are
         needed: an sr-only span sets `clip`/`clip-path`, and 1x1 boxes hide their
         text by CLIPPING it -- but `range.getClientRects()` returns the text's own
         unclipped rects, so `sr-only` (the AliExpress recipe) still measures
         ~78x19 and looks perfectly visible. Caught by scripts/test-showstext.py. */
      function hiddenBy(n, rect) {
        let a = n, guard = 0;
        const area = rect.width * rect.height;
        while (a && a.nodeType === 1 && guard++ < 40) {
          let cs;
          try { cs = getComputedStyle(a); } catch (e) { break; }
          if (cs.visibility === 'hidden' || cs.opacity === '0' ||
              parseFloat(cs.fontSize) < 1) return true;
          /* Local alpha test, NOT parseColor(): that lives inside
             startSurfaceNormaliser, a SIBLING closure, so referring to it here
             threw ReferenceError on every text node -- which the conservative
             catch below turned into "has text", i.e. the fix silently did
             nothing on the very page it was written for. scripts/test-logo-a11y.py
             (real engine, real Chrome) is what caught it; the unit harness could
             not, because it evaluates both functions in one page scope. */
          if (alphaZero(cs.color)) return true;
          const clips = /hidden|clip|auto|scroll/.test(cs.overflowX) ||
                        /hidden|clip|auto|scroll/.test(cs.overflowY) ||
                        (cs.clip && cs.clip !== 'auto') ||
                        (cs.clipPath && cs.clipPath !== 'none');
          if (clips && area > 0) {
            const b = a.getBoundingClientRect();
            const ow = Math.max(0, Math.min(b.right, rect.right) - Math.max(b.left, rect.left));
            const oh = Math.max(0, Math.min(b.bottom, rect.bottom) - Math.max(b.top, rect.top));
            if ((ow * oh) / area < 0.25) return true;   // text is mostly outside the box that clips it
          }
          if (a === el) break;
          a = a.parentElement;
        }
        return false;
      }

      let n = walker.nextNode();
      while (n) {
        const s = n.nodeValue;
        if (s && s.trim() && n.parentElement) {
          try {
            range.selectNodeContents(n);
            const rects = range.getClientRects();
            for (let i = 0; i < rects.length; i++) {
              const r = rects[i];
              if (r.width < 4 || r.height < 4) continue;
              if (r.right <= own.left || r.left >= own.right ||
                  r.bottom <= own.top || r.top >= own.bottom) continue;
              if (hiddenBy(n.parentElement, r)) continue;
              return true;
            }
          } catch (e) {
            /* Conservative, but never silent: a throw here once meant "assume
               visible" and quietly disabled the whole fix. */
            try { console.warn('[DarkMode] showsText could not measure; assuming text is visible:', e && e.message); } catch (_) {}
            return true;
          }
        }
        n = walker.nextNode();
      }
      return false;
    }
    /* Exposed so scripts/diag-images.js and the test harness can ask the engine's
       own question instead of re-deriving it. */
    try { window.__crShowsText = showsText; } catch (e) {}
    try { window.__crIsVectorArt = isVectorArt; } catch (e) {}
    try { window.__crInkLum = inkLumOf; } catch (e) {}

    /* ── A PLATE'S TONE IS A MEASUREMENT, NOT A GUESS (1.2.0) ─────────────────
       Mike, 2026-11-30: newtonpaisley.com's article footer "looks inverted to
       lite and the text is white thus low contrast". Measured: the footer is a
       natively DARK region — #0f8979 paint under an OPAQUE 2000x1200 tumbled-
       fabric background-image (meanL 0.305, coverage 1.0) with #f2f2f2 ink
       (contrast 3.85:1) — sitting inside a light page. Two independent refusals
       kept it in the wrong state:

         * `showsText` vetoes every restore of an element carrying visible text.
           That is right for a PHOTO behind text (the Ambient Weather case above),
           and wrong for a plate that was dark to begin with, where the page
           filter is precisely what destroys the contrast.
         * tuner.js capped the element's background-COLOR, which this image
           covers completely — so it dimmed a fill nobody can see and scored the
           label ink against it (L 0.159), writing near-BLACK ink that the invert
           then rendered near-WHITE (measured #f4f7fa) on the inverted, now
           LIGHT, plate: 1.31:1 in place of the site's own 3.85:1.

       The fix is to publish the plate's measured tone so the ink engine stops
       guessing, and to keep a dark plate dark when its ink was designed for it.
       The ink guard is what keeps this safe: restoring an element whose ink is
       DARK still loses (that is the Ambient Weather failure), so a restore here
       requires light ink — a region legitimately designed light-on-dark. */
    const BGMEAN_ATTR = 'data-cr-bgmean';   // measured mean luminance of the plate
    const BGCOV_ATTR = 'data-cr-bgcov';     // opaque fraction of the 16x16 sample
    const ISLAND_MAXL = 0.40;               // plate dark enough to have been designed dark
    const ISLAND_INK_MINL = 0.55;           // ...with ink light enough to have been designed for it

    /* Proper relative luminance (the shared `lum()` above is a bare average,
       fine for the normaliser's thresholds, too coarse to decide AA contrast). */
    function relLum(c) {
      const f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    }
    /* parseColor() lives inside startSurfaceNormaliser(), a DIFFERENT closure —
       calling it from here threw ReferenceError, which the helper's own try/catch
       turned into "ink luminance 0" and the island silently never engaged. Local
       parser, same shape: [r, g, b, a]. */
    function parseCssColour(s) {
      const m = String(s).match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
      if (!m) return null;
      return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    }

    /* OUR OWN PAINT MUST NOT BE MISTAKEN FOR THE SITE'S INK (1.2.0). The label
       pass writes inline `!important` colour and the tone pass tags elements for
       a stylesheet rule, so by the time this decision runs `getComputedStyle`
       may be reporting a colour WE chose — measured: the first attempt read our
       own rgb(11,8,5) on the newtonpaisley footer and concluded "dark ink", so
       the island never engaged. Strip our inline style and our tone tag for one
       synchronous read, then put both back byte-for-byte. */
    function authoredInk(t) {
      const savedStyle = t.getAttribute('style');
      const savedTone = t.getAttribute('data-dm-tone');
      const ours = t.hasAttribute('data-dm-label') || savedTone !== null ||
        (savedStyle && /-webkit-text-fill-color/.test(savedStyle));
      if (!ours) {
        try { return parseCssColour(getComputedStyle(t).color); } catch (e) { return null; }
      }
      let c = null;
      try {
        t.removeAttribute('style');
        t.removeAttribute('data-dm-tone');
        c = parseCssColour(getComputedStyle(t).color);
      } catch (e) { c = null; }
      try {
        if (savedStyle !== null) t.setAttribute('style', savedStyle);
        if (savedTone !== null) t.setAttribute('data-dm-tone', savedTone);
      } catch (e) {}
      return c;
    }

    /* The ink this region was DESIGNED with. `color` inherits, so the dominant
       text owner answers the question directly; the brightest owner is taken
       because one dark caption must not veto the "light-on-dark" reading. */
    function inkLumOf(el) {
      let best = 0, n = 0;
      try {
        const kids = el.querySelectorAll('*');
        for (let i = 0; i < kids.length && i < 400; i++) {
          const t = kids[i];
          if (t.children.length || !String(t.textContent || '').trim()) continue;
          const tcs = getComputedStyle(t);
          if (tcs.visibility === 'hidden' || tcs.display === 'none') continue;
          const c = authoredInk(t);
          if (!c || c[3] < 0.2) continue;
          const l = relLum(c);
          if (l > best) best = l;
          if (++n >= 12) break;
        }
        if (!n) {
          const c = authoredInk(el);
          if (c && c[3] >= 0.2) best = relLum(c);
        }
      } catch (e) { return 0; }
      return best;
    }

    /* DOES THE INK SIT ON ITS OWN OPAQUE PLATE? (1.3.10)
       `if (hadText) return` used to veto a restore outright, because
       double-inverting a subtree returns its ink to the site's LIGHT-theme
       colour — correct when that ink floats directly on the photo, invisible
       when it has a plate of its own to invert with it.

       Measured on aliexpress.us/p/shoppingcart (Mike, 2026-12-11): the cart
       thumbnail is `div.cart-product-img`, 120x120, background-size: contain,
       no-repeat, painting the product photo as a background-image — and the page
       renders its stock badge as `div.cart-product-img-tip` INSIDE that same
       element: "Only 1 left", white ink on an opaque rgb(106,106,106) plate,
       120x24. So showsText() returned true and the restore was vetoed. Rows with
       no badge were restored, rows with a badge stayed film negatives — a mixed
       result that reads as a selector bug and is not. Instrumented: those
       elements were measured (data-cr-bgmean 0.70-0.82) with spread 0.95-1.00,
       distinct 36-61, i.e. wouldRestore = true, and then returned at the veto.

       When the ink has its own opaque plate the plate inverts too:
       rgb(106,106,106) -> rgb(149,149,149), white -> black. Contrast survives and
       the badge stays readable on the restored photo. So the veto now asks
       whether the ink is plated instead of whether any text exists. Ink with no
       plate within four hops is still a hard veto — that is the Ambient Weather
       case (#313236 ink on #000000, contrast 1.64:1) that the veto was built for. */
    function inkOnOwnPlate(el) {
      try {
        const kids = el.querySelectorAll('*');
        let seen = 0;
        for (let i = 0; i < kids.length && i < 400 && seen < 12; i++) {
          const t = kids[i];
          if (t.children.length || !String(t.textContent || '').trim()) continue;
          const tcs = getComputedStyle(t);
          if (tcs.visibility === 'hidden' || tcs.display === 'none') continue;
          seen++;
          let n = t, plated = false;
          for (let hop = 0; hop < 4 && n && n !== el; hop++) {
            let c = null;
            try { c = parseCssColour(getComputedStyle(n).backgroundColor); } catch (e) { c = null; }
            if (c && c[3] >= 0.5) { plated = true; break; }
            n = n.parentElement;
          }
          if (!plated) return false;      // ink straight on the photo
        }
        return seen > 0;                  // no ink we could locate -> keep the veto
      } catch (e) { return false; }
    }

    function pass() {
      if (!isDark()) return;
      const els = document.querySelectorAll('*');
      let started = 0;
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (MEDIA_TAGS_BG.test(el.tagName)) continue;
        if (el.dataset.crBgphoto) continue;                 // already handled
        /* An image that FAILED to measure used to leave no marker, so every
           later pass counted it as new work and spent budget on it again. With a
           60-per-pass cap that starves the queue permanently: 60 unmeasurable
           backgrounds above an element means that element is never measured, on
           any pass, ever. Mark the attempt so the budget only ever moves
           forward. */
        if (el.dataset.crBgskip) continue;                  // measured, unmeasurable
        const box = el.getBoundingClientRect();
        /* Two-tier floor (1.0.24). 10,000 px² stays the bar for anything we
           cannot judge by content, but a real product thumbnail is 80x80
           (6,400) and ordering pages paint it as a background-image: AliExpress
           order rows measured a photographic 67x63 fitting that rendered BLUE
           (the complement of brass) because the floor skipped it. Small
           backgrounds are now allowed when the sample looks photographic —
           see `photo` in imageColourfulness.

           Lowered 2,500 -> 100 (1.3.1). 2,500 is a 50x50 box and a BigCommerce
           option SWATCH is 20x20 = 400 px², so the floor did not merely
           mis-classify those chips — it `continue`d before measuring them, which
           is why lowering the content thresholds alone changed nothing at all.
           The same page also paints a 10x10 `/10w/` variant of the identical
           control, and 102 of those sit in a horizontally scrolled list.

           The floor is now only a "too small to carry a legible picture" cost
           bound, because the content tests have become strong enough to carry
           the decision themselves (`pattern` needs 20 colour buckets across 4
           hue relationships; a glyph or a plate cannot reach that). A floor is a
           proxy for a measurement — now that the measurement exists, the proxy
           should be as small as it can honestly be.

           64, not 100: the 10x10 swatch variant lays out at a FRACTIONAL size,
           so its measured area is 99.x, and a floor of exactly 100 skipped it
           for the sake of half a pixel. Never place a threshold on a value the
           layout engine produces non-integers for. */
        if (box.width * box.height < 64) continue;          // sprites/icons
        let cs, bi;
        try { cs = getComputedStyle(el); bi = cs.backgroundImage; } catch (e) { continue; }
        if (!bi || bi === 'none' || bi.indexOf('url(') === -1) continue;
        if (/gradient/.test(bi)) continue;                  // not individually restorable
        if (isVectorArt(bi)) continue;                      // gauge/dial/logo: let it invert
        /* A nested marker would be inverted twice and come back inverted. */
        if (el.parentElement && el.parentElement.closest('[data-cr-bgphoto="1"]')) continue;
        const m = /url\(["']?([^"')]+)["']?\)/.exec(bi);
        if (!m) continue;
        /* MEASURE EVERY PLATE, INCLUDING THE ONES WE WILL NOT RESTORE (1.2.0).
           tuner.js decides its ink against the element's background-COLOR, which
           is a fill nobody can see whenever an opaque image covers the box. That
           is how the newtonpaisley footer got near-WHITE ink scored against an
           invisible L 0.159 paint. Publishing the measured tone (cached per URL,
           capped per pass) is what lets the ink engine stop guessing. */
        if (!el.hasAttribute(BGMEAN_ATTR)) {
          if (started >= 60) continue;
          started++;
        }
        const hadText = showsText(el);
        const repeats = cs.backgroundRepeat !== 'no-repeat';
        const autoSize = cs.backgroundSize === 'auto';
        (function (node, url, hadText, repeats, autoSize, box) {
          imageColourfulness(url).then(function (st) {
            if (!st) {                                      // unmeasurable -> warn, stay inverted
              /* Leave a marker: see the crBgskip guard in pass(). */
              try { node.dataset.crBgskip = '1'; } catch (e) {}
              return;
            }
            try {
              node.setAttribute(BGMEAN_ATTR, st.meanL.toFixed(3));
              node.setAttribute(BGCOV_ATTR, st.coverage.toFixed(3));
            } catch (e) { return; }
            if (node.dataset.crBgphoto) return;
            if (!isDark()) return;
            try { if (getComputedStyle(node).backgroundImage === 'none') return; } catch (e) { return; }

            /* (1) DARK ISLAND (1.2.0). A plate that was DARK, carrying ink that
               was designed for it, is the one case where the page filter is what
               DESTROYS contrast rather than what fixes it: inverting it turns a
               dark footer into a light band under light ink. Keeping it native
               also restores the site's own ink/plate contrast, which the label
               engine had overwritten with the wrong polarity. The light-ink
               requirement is what keeps the Ambient Weather lesson intact — a
               restore whose ink is dark still loses. */
            if (hadText && st.coverage >= 0.9 && st.meanL <= ISLAND_MAXL) {
              const inkL = inkLumOf(node);
              if (inkL >= ISLAND_INK_MINL) {
                node.dataset.crBgphoto = '1';
                node.dataset.dmIsland = '1';
                /* The marker changes INVERT PARITY for the whole subtree, so any
                   ink or fill already painted inside it is now wrong — and the
                   label pass writes inline !important, which a re-sweep alone
                   does not remove. Undo the inline paint first, then re-decide. */
                try { if (window.__dmUnpaint) window.__dmUnpaint(); } catch (e) {}
                try { if (window.__dmResweep) window.__dmResweep(); } catch (e) {}
                return;
              }
            }

            /* (2) the original photo / wordmark rules, unchanged — and they still
               refuse an element whose visible text has NO plate of its own to
               ride the invert with (see inkOnOwnPlate above; 1.3.10). */
            if (hadText && !inkOnOwnPlate(node)) return;
            if (repeats && autoSize) return;                // decorative tile/plate
            /* Three ways to earn a restore, and the sat-only rule that used to
               be the whole test still covers the large case it was written for:
                 photo      colourful raster of any size  (product shots)
                 pattern    opaque richly-coloured tile      (fabric/wallpaper)
                 lightArt   cut-out light artwork         (wordmarks, logos)
                 sat>=0.12  the original large-element test, unchanged
               Anything else -- a flat plate, a dark glyph, an opaque disc -- is
               UI furniture and inverting it is what the page filter is for. */
            const big = box.width * box.height >= 10000;
            if (!st.photo && !st.pattern && !st.lightArt &&
                !(big && st.sat >= 0.12)) return;
            node.dataset.crBgphoto = '1';
          });
        })(el, m[1], hadText, repeats, autoSize, box);
      }
    }

    function schedule() {
      if (armed) return;
      armed = true;
      setTimeout(function () { armed = false; try { pass(); } catch (e) {} }, 450);
    }

    try {
      window.addEventListener('load', schedule);
      const mo = new MutationObserver(schedule);
      mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
      [300, 1200, 2500, 5000, 9000, 15000, 22000, 30000].forEach(function (t) { setTimeout(schedule, t); });
      schedule();
    } catch (e) {}
  }

  /* ── INK-ON-PAPER IMAGES KEEP THE PAGE'S POLARITY (1.3.4) ─────────────────
     content.css re-inverts every <img> so photographs are not film negatives,
     and that is right for a photograph and wrong for ARTWORK PAINTED AS A
     BITMAP. Pages from the 2005-2015 era render their equations as PNGs of
     black type on white paper; restored to true colour they sit in a darkened
     page as glaring white slabs. Worse is the cut-out kind: gm.png on the
     Cornell arbitrage page is a binomial tree at 90% transparency whose opaque
     remainder is dark, so true colour leaves invisible black type on black.

     For a measured ink-art image the parity is set to net invert 1 — the page
     filter alone — by cancelling our own re-invert. White paper becomes a dark
     plate with light type; dark glyphs on transparency become light. The
     equation then reads in the same polarity as the page around it.

     Classification comes from imageColourfulness()'s inkArt flag, which is a
     measurement of the image itself, not its filename, size or alt text. Only
     the FILTER engine is marked: under cr-repaint there is no page filter to
     ride, and the marker's CSS is gated on html.cr-dark, so marking there would
     be a claim nothing acts on. */
  function startInkArtFix() {
    if (inkArtStarted.done || ENGINE !== 'filter') return;
    inkArtStarted.done = true;
    let armed = false;

    function pass() {
      if (!isDark()) return;
      const imgs = document.images;
      let budget = 40;                       // per pass, like the bg pass
      for (let i = 0; i < imgs.length; i++) {
        const im = imgs[i];
        if (im.getAttribute('data-cr-inkart') || im.getAttribute('data-cr-inkart-skip')) continue;
        /* Inside a restored background photo the subtree is already back at true
           colour, so the marker would change nothing — and the marker is a
           parity claim, so it must not be made where it has no effect. */
        if (im.parentElement && im.parentElement.closest('[data-cr-bgphoto="1"]')) continue;
        /* An <img> with no intrinsic size has not loaded: `naturalWidth` is 0 and
           measuring it would burn budget on nothing. A later pass sees it.
           (Deferred images below the fold are the normal case, which is why the
           ladder is long.) */
        if (!im.naturalWidth || !im.naturalHeight) continue;
        if (im.naturalWidth * im.naturalHeight < 16) continue;   // a 1x1 spacer
        const src = im.currentSrc || im.src || '';
        if (!src || src.slice(0, 5) === 'data:') continue;
        if (budget <= 0) break;
        budget--;
        (function (node, url) {
          imageColourfulness(url).then(function (st) {
            if (!st) { try { node.setAttribute('data-cr-inkart-skip', '1'); } catch (e) {} return; }
            if (!st.inkArt) return;
            try { node.setAttribute('data-cr-inkart', '1'); } catch (e) {}
            /* THE PHOTO DIMMER PINS ITS FILTER INLINE (1.3.4). tuner.js writes
               `invert(1) brightness(0.82) !important` straight onto the element,
               and a stylesheet !important can never beat an inline one — so the
               parity rule in content.css would be silently dead on exactly the
               images this pass exists for (every one of them is large enough for
               the dimmer: measured 470x16 through 499x16 all carried it). Clear
               its claim and re-sweep, which makes dimPhotos() skip the image
               (it refuses ink-art now) and hand the parity back to CSS. */
            try { node.removeAttribute('data-dm-imgdim'); } catch (e) {}
            try { if (window.__dmResweep) window.__dmResweep(); } catch (e) {}
          });
        })(im, src);
      }
    }

    function schedule() {
      if (armed) return;
      armed = true;
      setTimeout(function () { armed = false; try { pass(); } catch (e) {} }, 400);
    }

    try {
      window.addEventListener('load', schedule);
      /* childList only: `style` mutations fire constantly on the pages that need
         this, and a marker we have already made is never invalidated by one. */
      const mo = new MutationObserver(schedule);
      mo.observe(document.documentElement, { childList: true, subtree: true });
      [300, 1200, 2500, 5000, 9000, 15000, 22000, 30000].forEach(function (t) { setTimeout(schedule, t); });
      schedule();
    } catch (e) {}
  }

  /* Repaint sites: we supply the darkness, so lift ink page-wide. */
  function startSurfaceRepaint() {
    if (repaintStarted.done) return;
    repaintStarted.done = true;
    const conf = {
      rootSel: 'body',
      gate: function () { return isDark(); },
      fallbackSurf: 'rgb(28,31,38)',
      fallbackInk: 'rgb(232,234,240)',
      globalInk: true,
      tiles: true
    };
    /* Publish the surface so the brightness cap can paint IT instead of a grey
       (1.3.1). Measured on the wardrobe app: item cells and the dock panels are
       white, so the cap dimmed them to rgb(149,149,149) — and once they are mid
       grey the ink engine is right to choose black on a 7.01:1 plate, so text
       that should be cyan stays black, and the repainter (which only claims
       fills at lum >= 0.75) walks past the grey slab it should have owned. The
       fix is not for the cap to stand down — that gives two writers and has
       livelocked this page three times — but for it to write THIS colour. */
    try { window.__crRepaintSurf = conf.fallbackSurf; } catch (e) {}
    window.__crRepaintFix = startSurfaceNormaliser(conf);
  }

  /* Is the page ALREADY dark (native dark theme, browser auto-dark, or another
     extension's full invert)?  Inverting a dark page would fake the original
     light look, so nothing may darken it.

     TWO HOLES FIXED 2026-11-27, both found by auto-dark becoming the default:
     they were survivable while every darkening was a deliberate click, and they
     are not survivable now that every unseen site goes through here.

     (1) `color-scheme: light dark` was not recognised. That is how a modern
         site says "I have a dark theme, use it if the reader prefers dark", and
         under a dark OS preference it renders dark. Reading only an exact
         "dark" reported it as light. example.com is exactly this shape
         (html{color-scheme:light dark;background:light-dark(#eee,#222)}) and it
         measured as light while rendering white-on-#222.
     (2) Our own forced root background (`html.cr-dark{background:#fff}` in
         content.css) is what the invert paints the canvas from — it is NOT the
         page's colour. Reading it as "light" made the guard that backs out of a
         natively-dark page unable to fire, because <html> always measured white
         once we had applied. It is now inconclusive, and an ink sample decides. */
  /* ── THE PLATE IS WHEREVER THE SITE PAINTED IT (1.3.2) ─────────────────────
     toneNatural() asks <body> then <html> for a background colour and, when
     neither answers, jumps straight to the ink sample. That assumes a site
     paints its canvas on the root. The AliExpress item page does not: measured
     2026-12-05, <body> AND <html> both compute `rgba(0, 0, 0, 0)` while a
     descendant div paints #f2f2f2. The ink fallback then answered for the whole
     page from the elements that carry their own pale ink — promo banners, price
     chips, "sold out" badges — and returned mean 0.599-0.636 over 49-54 owners:
     "light ink, therefore a dark theme", on a page whose canvas is plainly
     white. That single wrong answer is what the 1200 ms guard acted on.

     So ask the question where a painter would look. Sample points across the
     viewport and take the FIRST OPAQUE FILL painting each one, then let the
     VOTES decide: a page can carry a dark hero and a white canvas, and the
     canvas is the answer. Two abstentions matter and both are deliberate:
       * a photo — an <img>/<video>/<canvas> at that point, or a plate painting
         a background-image. A photograph's brightness says nothing about the
         theme, and guessing from one is how a white product shot turns into
         "this page is light" on a dark shop;
       * our own tuner panel, which is UI we painted.
     `document.documentElement` is skipped rather than voted on: while we are
     applied its background is OUR forced #fff, not the page's.
     Fewer than 4 decided points is not evidence, so it abstains ('unknown') and
     the ink fallback still gets its say on a page that genuinely paints nothing. */
  function plateSample() {
    const abstain = function () { return { tone: 'unknown', light: 0, dark: 0, decided: 0, textShare: 0 }; };
    const de = document.documentElement;
    if (!de || typeof document.elementsFromPoint !== 'function') return abstain();
    const w = window.innerWidth || 0, h = window.innerHeight || 0;
    if (w < 80 || h < 80) return abstain();
    const parts = function (col) {
      const m = String(col || '').match(/[\d.]+/g);
      if (!m || m.length < 3) return null;
      return { r: +m[0], g: +m[1], b: +m[2], a: m.length > 3 ? +m[3] : 1 };
    };
    const lumOf = function (c) { return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255; };
    /* OUR OWN PAINT IS NOT THE SITE'S PLATE (1.3.2) — the same rule 1.2.0 learned
       for ink. tuner.js's brightness cap writes `background-color: … !important`
       inline on surfaces it dims and remembers the authored inline value in
       data-dm-capbg, so `getComputedStyle` reports OUR fill. Measured on the
       fixture: a card authored #1b1e24 read back as rgb(104,106,110) — mid-grey,
       i.e. no vote at all, which is how a natively-dark page slipped through the
       guard and stayed inverted. Strip our declaration for one SYNCHRONOUS read
       (style recalc, no paint), then put the inline style back byte for byte. */
    function siteFill(el, cs) {
      if (!el.hasAttribute('data-dm-capbg')) return cs.backgroundColor;
      const saved = el.getAttribute('style');
      try {
        el.style.removeProperty('background-color');
        return getComputedStyle(el).backgroundColor;
      } catch (e) { return cs.backgroundColor; }
      finally { try { if (saved !== null) el.setAttribute('style', saved); } catch (e) {} }
    }
    let light = 0, dark = 0;
    /* WHICH ELEMENTS CAST THE LIGHT VOTES (1.3.4). The tone alone cannot tell a
       dark site with a white modal from a 2008 page that paints a dark FRAME
       around a white table, and those two must be answered differently. What
       separates them is who the reader is reading: keep the painters and ask,
       afterwards, how much of the page's text sits inside them. */
    const winners = [];
    const COLS = 5, ROWS = 4;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = Math.round(w * ((c + 1) / (COLS + 1)));
        const y = Math.round(h * ((r + 1) / (ROWS + 1)));
        let stack = null;
        try { stack = document.elementsFromPoint(x, y); } catch (e) { continue; }
        if (!stack || !stack.length) continue;
        for (let i = 0; i < stack.length; i++) {
          const el = stack[i];
          if (el === de) break;                                  // our forced #fff
          if (MEDIA_TAGS.test(el.tagName)) break;                 // a photo: abstain
          if (el.id === 'dm-tuner-root' || (el.closest && el.closest('#dm-tuner-root'))) continue;  // our UI: look underneath
          let cs;
          try { cs = getComputedStyle(el); } catch (e) { break; }
          if (cs.backgroundImage && cs.backgroundImage !== 'none') break;   // a photo plate
          const bg = parts(siteFill(el, cs));
          if (!bg || bg.a < 0.5) continue;                        // see through it
          const l = lumOf(bg);
          if (l >= 0.55) { light++; winners.push(el); }
          else if (l <= 0.28) dark++;
          break;                                                  // opaque mid-grey: no vote
        }
      }
    }
    const decided = light + dark;
    let tone = 'unknown';
    if (decided >= 4) {
      if (light >= decided * 0.6) tone = 'light';
      else if (dark >= decided * 0.6) tone = 'dark';
    }
    /* `textShare` is only meaningful for a light reading, and it is the one
       expensive thing here (innerText forces layout), so it is computed only
       when there is a light plate to ask about. Element.innerText is the right
       measure because it is exactly the text a human can see: display:none and
       unrendered subtrees contribute nothing. Ancestor/descendant pairs are
       collapsed first, or one big table cell counted twice would inflate the
       share past 1 and answer a question nobody asked. */
    let textShare = 0;
    if (tone === 'light' && winners.length) {
      try {
        const uniq = [];
        for (let i = 0; i < winners.length; i++) {
          const el = winners[i];
          let dupe = false;
          for (let k = 0; k < uniq.length; k++) {
            const u = uniq[k];
            if (u === el || u.contains(el) || el.contains(u)) { dupe = true; break; }
          }
          if (!dupe) uniq.push(el);
        }
        const chars = function (s) { return String(s || '').replace(/\s+/g, '').length; };
        const docLen = chars(document.body && document.body.innerText);
        let plateLen = 0;
        for (let i = 0; i < uniq.length; i++) plateLen += chars(uniq[i].innerText);
        if (docLen > 0) textShare = Math.min(1, plateLen / docLen);
      } catch (e) { textShare = 0; }
    }
    return { tone: tone, light: light, dark: dark, decided: decided, textShare: textShare };
  }

  /* Memoised, but ONLY a decided answer is cached. 'unknown' is exactly what a
     page measures while it is still painting, and handing that stale answer to
     the guard 1.2 s later is how the dark-theme fixture kept its invert: measured
     2026-12-05, plateTone() ran at DOMContentLoaded+150 ms (nothing painted yet,
     'unknown' cached for 1.5 s), the load+1200 ms guard re-read the cache and got
     'unknown', and a page that plainly ships a dark theme stayed inverted. An
     abstention is cheap to re-derive and is the one answer most likely to change,
     so it is never cached. */
  let plateCache = { at: 0, tone: 'unknown', ev: null };
  /* The full evidence — tone, the vote counts and the text share — is what
     toneNatural() needs to arbitrate against a dark root/body. `plateTone()`
     stays as the string-only face of it, because that is what the popup path and
     scripts/probe-plate-points.js read. */
  function plateEvidenceCached() {
    const now = Date.now();
    if (plateCache.ev && now - plateCache.at < 1500) return plateCache.ev;
    const ev = plateSample();
    plateCache = { at: now, tone: ev.tone, ev: ev.tone === 'unknown' ? null : ev };
    return ev;
  }
  function plateTone() { return plateEvidenceCached().tone; }
  function plateToneCached() { return plateEvidenceCached().tone; }

  function toneNatural(ignoreFilter) {
    try {
      const st = getComputedStyle(document.documentElement);
      if (!ignoreFilter) {
        const f = st.filter || '';
        if (/invert\s*\(\s*(?:1|100%)/.test(f)) return 'dark';   // another ext inverted
      }
      const cs = String(st.colorScheme || '').toLowerCase();
      let prefersDark = false;
      try {
        prefersDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
      } catch (e) {}
      if (cs === 'dark' || (/(^|\s)dark(\s|$)/.test(cs) && prefersDark)) return 'dark';
      if (cs === 'light') return 'light';
      /* ── THE ROOT/BODY FILL IS A VERDICT ABOUT THE FRAME, NOT THE PAGE (1.3.4)
         It used to return here, and that is how an entire reading surface stayed
         white. pi.math.cornell.edu/~mec/Summer2008/spulido/arbitrage.html is the
         measured case: a 2008 table layout whose <body> is #333 (lum 0.200, so
         "dark") and whose single content cell is 723 x 3117 px of white. "dark"
         sent the page to ink-only mode, so nothing was repainted and the article
         kept every pixel of its original glare while the palette was applied to
         text sitting on plates the engine had decided not to look at.

         A site that paints a dark FRAME around a light reading plate is a light
         page with dark furniture, and the reading plate is where a painter would
         look — the same rule 1.3.2 already applies when nothing paints the root.
         So the frame's answer is kept, not returned, and the plate gets to
         outrank it in ONE direction only: dark frame -> light plate.

         `textShare` is what keeps this from hijacking a genuinely dark page that
         happens to be showing a white dialog: a dark site's modal carries a
         small fraction of the page's text, while a reading plate carries most of
         it (measured 1.00 on the Cornell page). The light direction is NOT
         overridden in the other direction — a white root with a dark content
         plate is a dark hero or a dark card body, and calling that page dark
         would invert a light site. */
      let frame = null;
      for (let i = 0; i < 2; i++) {
        const el = i === 0 ? document.body : document.documentElement;
        if (!el) continue;
        const bg = getComputedStyle(el).backgroundColor;
        if (!bg || bg === 'transparent') continue;
        const m = bg.match(/[\d.]+/g);
        if (!m) continue;
        const r = +m[0], g = +m[1], b = +m[2], a = m.length > 3 ? +m[3] : 1;
        if (a < 0.5) continue;
        const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        if (lum <= 0.28) { frame = 'dark'; break; }
        if (lum >= 0.55) {
          if (i === 1 && isDark()) break;   // our own #fff, not the page's
          frame = 'light'; break;
        }
        break; // opaque mid-grey — inconclusive
      }
      /* THE PLATE SAMPLE (1.3.2), before the ink fallback: a site that paints its
         canvas on a descendant is far more common than one that paints nothing,
         and ink is the weaker evidence of the two. */
      const plateEv = plateEvidenceCached();
      const plate = plateEv.tone;
      if (frame === 'light') return 'light';
      if (frame === 'dark') {
        const plateCarriesReading = plate === 'light' && plateEv.decided >= 6 &&
          plateEv.light >= plateEv.decided * 0.7 && plateEv.textShare >= 0.5;
        return plateCarriesReading ? 'light' : 'dark';
      }
      if (plate === 'light' || plate === 'dark') return plate;
      /* INK FALLBACK: white type on an unpainted canvas is a dark theme with no
         declaration. Sample the SITE's own ink (elements we have already painted
         carry our tone attribute, so their colour is ours and is skipped).

         Only INK counts (1.3.2). A <script>/<style> owns a text node and computes
         a colour, so the old test happily averaged JavaScript source into the
         page's tone; an element with no rendered box at all (display:none, an
         unrendered <template>) contributed its colour too. Both are opinions
         about markup, not about the page a human is looking at. */
      const body = document.body;
      if (body) {
        let sum = 0, n = 0;
        const els = Array.prototype.slice.call(body.querySelectorAll('*'), 0, 4000);
        for (let i = 0; i < els.length && n < 300; i++) {
          const el = els[i];
          if (el.nodeType !== 1 || el.id === 'dm-tuner-root' || el.hasAttribute('data-dm-tone')) continue;
          if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE|HEAD|META|LINK)$/.test(el.tagName)) continue;
          let owns = false;
          for (let k = el.firstChild; k; k = k.nextSibling) {
            if (k.nodeType === 3 && k.nodeValue && k.nodeValue.trim()) { owns = true; break; }
          }
          if (!owns) continue;
          let rects = null;
          try { rects = el.getClientRects(); } catch (e) { continue; }
          if (!rects || !rects.length) continue;                  // paints nothing
          let c = null;
          try { c = getComputedStyle(el); } catch (e) { continue; }
          if (c.visibility === 'hidden') continue;
          const m2 = String(c.webkitTextFillColor || c.color || '').match(/[\d.]+/g);
          if (!m2 || m2.length < 3) continue;
          const a2 = m2.length > 3 ? +m2[3] : 1;
          if (a2 < 0.3) continue;
          sum += (0.2126 * +m2[0] + 0.7152 * +m2[1] + 0.0722 * +m2[2]) / 255;
          n++;
        }
        if (n >= 8) {
          const mean = sum / n;
          if (mean >= 0.55) return 'dark';
          if (mean <= 0.45) return 'light';
        }
      }
      return 'unknown';
    } catch (e) { return 'unknown'; }
  }

  /* tell the background which toolbar icon to show for this tab */
  function report() {
    try { chrome.runtime.sendMessage({ type: 'dmHostState', host: HOST, dark: isDark() }); } catch (e) {}
  }

  /* ── WHEN IS A PAGE DARKENED? (1.1.0, 2026-11-27) ─────────────────────────
     Two independent reasons, and the second one is new:

       darkHosts[HOST]      the user remembered this site       → always dark
       dmAuto !== false     the master switch                   → dark by default

     Mike: "I'd also like it to consider the possibility of automatically going
     Dark Mode to previously unseen sites by default (violating our claim that it
     does nothing until asked)". So the claim changes and so does the default:
     dmAuto is ON unless it is explicitly false.

     dmLightHosts[HOST] is what keeps that usable — the popup switches the
     current site off for good and auto-dark never touches it again. An explicit
     darkHosts entry wins over an exclusion (asked for more specifically), and
     the DENY list above wins over both.

     `autoApplied` is the one bit the guards need: "dark because we guessed",
     so a page that turns out to have its own dark theme can be handed back
     without touching a darkening the user asked for. `manualTouch` marks a
     by-hand toggle and freezes every automatic decision for that tab. */
  let autoOn = true, lightHosts = {}, remembered = false;
  let autoApplied = false, manualTouch = false;
  try {
    chrome.storage.sync.get(['darkHosts', 'dmAuto', 'dmLightHosts'], (got) => {
      remembered = !!(mapEntry(got.darkHosts, HOST) || (got.darkHosts || {})['*']);
      autoOn = got.dmAuto !== false;
      lightHosts = got.dmLightHosts || {};
      if (remembered || (autoOn && !mapEntry(lightHosts, HOST))) { apply(); report(); autoApplied = !remembered; }
    });
  } catch (e) { /* storage unavailable (chrome:// etc.) — stay inert */ }

  /* if a remembered light site turns out to be natively dark once styled
     (site shipped a dark theme, or the browser auto-darkens), our remembered
     inversion would fake light — back out after load instead.

     EXCEPT on the repaint engine (1.0.8). There WE are the source of darkness,
     so toneNatural() measures "dark" precisely because our own canvas is
     working, and backing out would undo the feature. Observed exactly that on
     the wardrobe app: class applied, 287 surfaces repainted, then this guard
     stripped cr-repaint 1200 ms after load and left a half-dark page — dark
     panels on a light-blue body with light text. A guard cannot distinguish
     "natively dark" from "darkened by us" by measuring the result, so on
     repaint hosts it must not run at all.

     AND IT MUST NEVER UNDO AN EXPLICIT ASK (1.3.2). This is the bug behind
     Mike's 2026-12-05 report — "I have to enable it on every page" — measured on
     aliexpress.us/item/…: cr-dark applied at 737 ms, toneNatural(true) answered
     'dark' (see the plate sampler below for why the ink sample lied), and at
     6079 ms the class was gone: load + 1200 ms, exactly this timer. `remembered`
     was TRUE — aliexpress.us is in darkHosts — so the extension was stripping a
     darkening the user had asked for, on every page, and the next page began
     light again. The comment above the DOMContentLoaded guard already promises
     "a darkening the USER asked for is never undone here"; this guard simply
     never implemented that. autoApplied is the bit that means "dark because we
     guessed", and `autoApplied` is false for a remembered host and for any
     by-hand toggle. */
  try {
    if (ENGINE !== 'repaint') {
      window.addEventListener('load', function () {
        setTimeout(function () {
          if (!autoApplied || manualTouch) return;      // our guess only, never his call
          if (isDark() && toneNatural(true) === 'dark') { handBackToNative(); report(); autoApplied = false; }
        }, 1200);
      });
      /* AUTO-DARK NEEDS A SECOND OPINION, EARLIER (1.1.0). Applying at
         document_start is what makes the darkening flash-free, but on a page
         that ships its own dark theme that means up to a second of the wrong
         look before the guard above fires. DOMContentLoaded is the earliest
         moment <body> exists with the site's stylesheet normally applied, so a
         guess (autoApplied) is re-asked there and handed back at once. A
         darkening the USER asked for is never undone here. */
      document.addEventListener('DOMContentLoaded', function () {
        if (!autoApplied || manualTouch) return;
        setTimeout(function () {
          if (autoApplied && isDark() && toneNatural(true) === 'dark') {
            handBackToNative(); report(); autoApplied = false;
          }
        }, 150);
      });
    }
  } catch (e) {}

  /* settings changed while this tab is open. Never auto-revert a manual darken —
     that state is the user's call — and never fight a by-hand toggle. */
  try {
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'sync') return;
      if (ch.darkHosts) remembered = !!(mapEntry(ch.darkHosts.newValue, HOST) || (ch.darkHosts.newValue || {})['*']);
      if (ch.dmAuto) autoOn = ch.dmAuto.newValue !== false;
      if (ch.dmLightHosts) lightHosts = ch.dmLightHosts.newValue || {};
      if (!ch.darkHosts && !ch.dmAuto && !ch.dmLightHosts) return;
      if (manualTouch) return;
      const want = remembered || (autoOn && !mapEntry(lightHosts, HOST));
      if (want && !isDark() && toneNatural() !== 'dark') { apply(); report(); autoApplied = !remembered; }
      else if (!want && isDark() && autoApplied) { revert(); report(); autoApplied = false; }
    });
  } catch (e) {}

  /* popup asks */
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'dmGetState') {
      sendResponse({
        dark: isDark(), host: HOST, v: VERSION, tone: toneNatural(),
        auto: autoOn, excluded: !!mapEntry(lightHosts, HOST), remembered: remembered,
        autoApplied: autoApplied, ink: isInked()
      });
    }
    else if (msg.type === 'dmSetDark') {
      if (msg.dark && !msg.force && !isDark() && toneNatural() === 'dark') {
        sendResponse({ dark: false, alreadyDark: true, tone: 'dark' });   // don't flip dark→light-ish
      } else {
        manualTouch = true; autoApplied = false;
        (msg.dark ? apply : revert)(); report(); sendResponse({ dark: isDark() });
      }
    }
    else if (msg.type === 'dmToggle') {
      if (!isDark() && toneNatural() === 'dark') {
        sendResponse({ dark: false, alreadyDark: true, tone: 'dark' });
      } else {
        manualTouch = true; autoApplied = false;
        isDark() ? revert() : apply(); report(); sendResponse({ dark: isDark() });
      }
    }
    else sendResponse({});
    return false;
  });

  /* expose for popup debugging / tests */
  window.__darkMode = {
    apply, revert, isDark, tone: toneNatural, host: HOST, version: VERSION,
    /* the plate question on its own, for scripts/probe-plate-points.js: a probe
       that re-implements a measurement can only ever agree with itself.
       `plateEv` is the same measurement WITH its evidence (vote counts and the
       share of the page's text sitting on the light plate), which is what
       toneNatural() arbitrates on. */
    plate: plateTone,
    plateEv: plateEvidenceCached,
    auto: () => autoOn, lightHosts: () => lightHosts, remembered: () => remembered,
    autoApplied: () => autoApplied
  };
})();
