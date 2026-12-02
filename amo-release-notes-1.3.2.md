# DarkMode 1.3.2 — the whole site, not every page; and the image that was tripled

Mike, 2026-12-05, with a screenshot of an AliExpress cart:

> I am currently using our DarkMode v1.3.1 in Chromium on AliExpress, but I have to
> enable it on EVERY page. I'd prefer it treated the whole site identically. Also some
> of the images on https://www.aliexpress.us/item/3256813439326326.html … are being
> inverted.

Both were measured on the live page before anything was changed, and both had a single
named cause.

## 1. "Enable it on every page" — the guard was undoing an explicit ask

A tracker (`scripts/cdp-track.mjs`) opens the page in its own tab and samples the engine
state every 250 ms. On `aliexpress.us/item/…`:

```
  678ms loading     cls="cr-dark"  filt=invert(1)   toned=58
 ...
 6303ms complete    cls="cr-dark"  filt=invert(1)   toned=378
 6574ms complete    cls=""         filt=none        toned=0     <- gone
```

`cr-dark` was applied at 678 ms and **stripped at 6574 ms** — `load` + 1200 ms, the
"this page is natively dark, hand it back" guard. The extension was darkening the page
correctly and then taking it away again, on every page, so the next page began light.
Asked directly from the content script's own handle on that page:

```
remembered: true     autoApplied: false     tone(true): "dark"
```

`remembered: true` means aliexpress.us is in `darkHosts` — the user had **asked** for
this. The guard had no `autoApplied` test, so it reverted the user's own request. Fixed:
the load guard now runs only for a guess (`autoApplied && !manualTouch`), matching what
the comment above the DOMContentLoaded guard always promised.

### Why the tone reading was wrong in the first place

`toneNatural()` asked `<body>` then `<html>` for a background colour and, when neither
answered, fell back to an ink sample. On this page **both are `rgba(0,0,0,0)`** while a
descendant div paints `#f2f2f2`; the ink sample then answered for the whole page from the
elements carrying their own pale ink (promo banners, price chips, "sold out" badges):

```
ink owners: 49–54      mean luminance: 0.599–0.636      => "light ink, dark theme"
```

on a page whose canvas is white. So a **plate sampler** now asks where a painter would
look: 20 points across the viewport, first opaque fill wins, votes decide, abstaining on
photos (an image says nothing about the theme) and on our own tuner panel. Two details
were learned the hard way:

* **Our own paint is not the site's plate.** tuner.js's brightness cap writes
  `background-color: … !important` inline and remembers the authored value in
  `data-dm-capbg`. A card authored `#1b1e24` read back as `rgb(104,106,110)` — mid-grey,
  no vote — which is how a genuinely dark page slipped through. The plate is now read
  with our declaration stripped for one synchronous read, then put back byte for byte
  (the same rule 1.2.0 established for ink).
* **An abstention must never be cached.** `unknown` is what a page measures while it is
  still painting; caching it for 1.5 s handed the guard a stale "unknown" and a dark
  page kept its invert. Only decided answers are memoised.

## 2. "Some of the images are being inverted" — one image at net invert 3

`img-parity.js` counts the net `invert()` depth up each element's ancestor chain; on an
inverted page every photo should read **2** (page invert + restore). Measured on the
reported URL: **104 of 105 images at net 2, and one at net 3** —

```
img.price-default--bannerSlogan--aLiCN5o   (the "Black Friday" price-banner slogan)
```

net 3 = page invert + the restored banner's counter-invert + a third one. The third came
from `dimPhotos()`: it appended `brightness()` to whatever filter the image computed at
that moment (content.css's own `invert(1)`) and wrote the pair **inline `!important`**.
The banner's container is marked `data-cr-bgphoto="1"` *later*, and that marker's CSS is
`[data-cr-bgphoto="1"] img { filter: none !important }` — which a stylesheet can never
force over an inline `!important`. The image was right for the instant it was written and
wrong from the moment its parent was restored, and nothing re-asked.

`dimPhotos()` now decides parity from the ancestors (`invertDepth(img.parentElement)`),
writes the counter-invert only when that parity is odd, keeps any filter the *site*
authored, and records the parity it wrote for — so a later pass that finds the parent
restored **rewrites** instead of trusting a stale number.

## Verification

* `scripts/cdp-track.mjs` (new): controlled tab, sampled over time, census taken *while
  dark*, content-script tone/plate answer, optional screenshot. Before/after on the
  reported URL: `revertAt 6574 ms` → `revertAt None`; `img parity hist {2:104, 3:1}` →
  `{2:136}`, odd 0. Same on the cart (`{2:287}`) and the search page (`{2:172}`).
* Three fixtures (`light page with pale ink`, `natively dark painted on a descendant`,
  `unpainted canvas`) through the real extension: light stays dark, dark is handed back,
  abstention stays dark.
* Subdomain identity, with a throwaway `localtest.me` entry written and removed again:
  page on `sub.localtest.me` reports `remembered=true, autoApplied=false` and stays dark
  even though `tone=dark`; with the entry removed it reads `remembered=false` and the
  guard hands it back. `darkHosts` key count 37 → 38 → 37.
* `frame-verify.mjs`: 12/14 pass. The 2 failures (`page-not-dark: frame untouched /
  stays light`) are **pre-existing** — reproduced identically against the 1.3.1 build —
  because that case assumes an extension that does nothing until asked, which stopped
  being true when auto-dark became the default in 1.1.0. Harness needs the case
  rewritten, not the engine.
* `test-plate-guard.mjs`: A/B/C all pass.

## Site identity, in general

`darkHosts` / `dmLightHosts` were exact-hostname matches, so `m.`, `us.`, `ar.` and
`us2.` prefixes were different sites with no memory behind them — the same miss 1.3.1
fixed for the repaint engine. One helper (`mapEntry`) now serves both: an entry names a
**site** and matches its own host or any subdomain of it, never the other way round
(`login.example.com` cannot claim `example.co.uk`). `popup.js` uses the same rule so the
checkbox cannot disagree with the page it describes.
