# DarkMode 1.3.4 — a dark frame around a light reading plate, and equations that were paper

Mike, 2026-12-03:

> https://pi.math.cornell.edu/~mec/Summer2008/spulido/arbitrage.html is a challenge
> for the DarkMode extension

Measured on that exact URL before anything was changed (read-only CDP probe of a
fresh tab, `scripts/probe-darkmode-live.mjs` + `scripts/probe-plate-votes.js`):

```
html class   : "cr-ink"              <- ink-only mode, no filter, no repaint
html filter  : none
body bg      : rgb(51, 51, 51)       <- the site's own dark FRAME, lum 0.200
content cell : 723 x 3117 px of rgb(255,255,255)      <- the reading plate
plate sample : 14 of 14 decided points LIGHT (share 1.00)
toneNatural(): dark                  <- the single wrong answer
```

Two failures, and the first one hid the second.

## 1. The body was a verdict about the FRAME, and it was final

`toneNatural()` asked `<body>` for a background colour, got `#333`, and returned
`dark` — so the page was handed to ink-only mode. Nothing was repainted and the
article kept every pixel of its glare; the palette was applied to text sitting on
plates the engine had decided not to look at. The plate sampler (1.3.2) already
answers the right question — *what is the reader looking at* — but the body check
returned before it was ever asked.

A 2008 table layout is a light page with dark furniture: a `#333` frame, a yellow
menu strip, and one enormous white content cell. So the frame's answer is now
KEPT, not returned, and the plate gets to outrank it in one direction only:
**dark frame → light plate**.

The guard against hijacking a genuinely dark page that happens to be showing a
white dialog is `textShare`: the share of the page's visible text (`innerText`)
that sits inside the elements painting the light plate. A reading plate carries
most of it (measured **1.00** here); a modal carries a small fraction. The rule
needs light ≥ 70% of ≥ 6 decided points **and** textShare ≥ 0.5. The light
direction is deliberately still not overridable — a white root with a dark content
plate is a dark hero or a dark card body, and calling that page dark would invert
a light site.

## 2. Every equation on the page is a bitmap of black type on white paper

With the page finally inverted the equations were the loudest thing on it: six of
the seven are opaque white plates (meanL 0.88–0.95) and `gm.png` is a binomial
tree at 90% transparency whose opaque remainder is entirely dark. The `<img>` rule
in `content.css` restores every image to TRUE COLOUR — right for a photograph,
wrong for artwork painted as paper. Result: white slabs in a black article, and
one diagram of invisible black labels.

`imageColourfulness()` gained a 64x64 tone histogram and an `inkArt` flag, because
the 16x16 sample that decides *photo vs furniture* scores a line of black type on
white as a PHOTO by its own maths (spread 0.35+, distinct 8+) — exactly backwards
here. Two shapes qualify:

```
PAPER    opaque, meanL >= 0.62, chroma <= 2, paper >= 0.55, mid <= 0.30, ink >= 0.002
CUT-OUT  coverage 0.02-0.85, ink >= 0.50, mid <= 0.15, paper <= 0.10
```

Measured through that maths (`F:/tmp/darkmode-cornell/calibrate.py`), with the
controls that keep it honest:

```
ts1.png  (equation)   paper 0.725  ink 0.001  mid 0.274  -> artwork
sf.png   (equation)   paper 0.875  ink 0.002  mid 0.123  -> artwork
corner.jpg (page curl) paper 0.768 ink 0.217  mid 0.016  -> artwork
greyscale PHOTO        paper 0.099  ink 0.724  mid 0.177  -> photo, left alone
icon8.png (pen/paper)  paper 0.479  ink 0.064  mid 0.457  -> illustration, left alone
colour photo           chroma 19                          -> photo, left alone
```

A marked image gets `filter: none` — cancelling our re-invert so exactly ONE
invert reaches it, the page's own. White paper becomes a dark plate with light
type; dark glyphs on transparency become light; the equation reads in the same
polarity as the page. The pass is filter-engine only: under `cr-repaint` there is
no page filter to ride, so a marker there would be a claim nothing acts on.

### The dimmer had to be told

`tuner.js` pins `invert(1) brightness(0.82) !important` INLINE on every image
large enough to dim, and an inline `!important` outranks any stylesheet rule — so
the new parity rule was silently dead on all eight images. `dimPhotos()` now
refuses an ink-art image and releases its claim; the ink-art pass also drops the
dimmer's marker and re-sweeps, so the handover happens in either order.

## 3. Two invisible words in the Tangent callout

Found by pixel measurement, not by eye (`scripts/element-pixels.mjs`): the bold
terms *arbitrage-free* and *arbitrageur* rendered `#000000` on `#000000` — a
"single-colour region", 0% ink. `#tangent` paints a pale callout image
(`data-cr-bgmean 0.918`, `bgcov 1.000`), but the brightness cap reaches it long
before content.js fetches and measures that plate, so its labels were scored
against a `background-color` no pixel of the box shows — and pinned at written
white, which the invert renders black.

1.2.0 added the guard that refuses to score ink against an unmeasurable plate, but
returning early left the earlier guess standing and tagged as ours. It now
releases those writes on the way out, exactly as the dark-island branch does. The
site's own ink/plate pair is right once the invert flips both together.

## Verified live (1.3.4, Chromium 140 over CDP, `dist/DarkMode-current`)

```
arbitrage.html   cr-dark, invert(1), 221 tone tags
                 8/8 artwork images -> data-cr-inkart="1", filter none
                 #tangent b: fill #000000 ink #3d98a8  6.26:1  AA pass
                 menu bars, banner and the pen/paper illustration left at true colour
example.com      no engine class — color-scheme light dark under a dark OS pref
developer.mozilla.org   no engine class — its own dark theme, not inverted
news.ycombinator.com    cr-dark invert(1) — a light table page still inverts
```

And the guard is now a harness, not a claim — `scripts/tone-guard-verify.mjs`
loads the real extension in a throwaway browser against two local fixtures:

```
PASS  A dark frame + light reading plate -> inverted        class="cr-dark" filter=invert(1)
PASS  B dark page + white modal -> left native (ink only)   class="cr-ink"  filter=none
```

B is the case the plate measurement WANTS to call light — 15 of 20 sample points
sit inside the dialog. Only `textShare` separates them (0.004 against 1.00 in A),
so a widened gate shows up here as a failure rather than on Mike's next dark site.


## Known, left alone on purpose

- **Illustrations with tonal mid content** (`icon8.png`: paper 0.479, mid 0.457)
  stay true colour, so they remain small light rectangles. A greyscale photograph
  and a pencil sketch are not reliably separable by tone, and turning a photograph
  into a negative is the failure this extension exists to avoid.
- **The yellow menu strip inverts to blue** and `menu_grey`-highlighted rows stay
  bright. That is the colour wheel, documented at the top of `content.css`;
  hue-preservation is not this engine.
- **`cr-repaint` hosts get no ink-art handling** (no page filter to ride). The only
  repaint host is the wardrobe app, which has no bitmap equations.
