# DarkMode 1.3.10 — a stock badge was vetoing the photo restore

Mike, 2026-12-11:

> Re: DarkMode extension, please try not to invert the images in the AliExpress
> shopping cart.

The images were not being missed by a selector. They were being **measured,
judged restorable, and then refused** — by a text veto that asks "is there ink
here?" when the right question is "is that ink riding on its own plate?".

## What is actually painting the cart thumbnail

`div.cart-product-img`, 120x120, `background-size: contain`, `no-repeat`, with
the product photo as an **inline** `background-image`:

```
background-image: url("https://ae-pic-a1.aliexpress-media.com/kf/S4f806ae7…png_220x220.png_.avif")
```

The background pass handles exactly this case, and it did measure them —
`data-cr-bgmean` 0.70 … 0.82 was written. The classifier's own maths on those
URLs returns spread 0.95–1.00 and distinct 36–61, i.e. **`photo` true,
`wouldRestore` true**.

Then it returned at:

```js
if (hadText) return;          // 1.3.10 and earlier
```

## Why `hadText` was true on a product photo

AliExpress renders its stock badge **inside the same element** that paints the
photo:

```
div.cart-product-img          120x120   background-image = the product photo
└── div.cart-product-img-tip  120x24    "Only 1 left"
                                        ink rgb(255,255,255), own plate rgb(106,106,106)
```

`showsText()` sees that badge and vetoes the restore. So on one page, at the same
size and the same class, rows **with** a badge stayed film negatives and rows
**without** one were restored correctly. That mixed result is what a selector bug
looks like from outside, and it is not one.

Three other candidates were instrumented and **excluded by measurement**:

- not the ink-art pass — these elements never take that path, and its classifier
  returns `inkArt: false` for all of them;
- not the decorative-tile guard — `background-repeat: no-repeat`,
  `background-size: contain`, so it cannot fire;
- not the 60-per-pass measurement budget — the unmeasured-plate queue on this
  page is **4 elements**, and **0 by t = 6 s**, long before any pass runs out.

## The fix

`hadText` was protecting against a real failure: double-inverting a subtree
returns its ink to the site's light-theme colour, which is invisible when that ink
floats directly on the photo (Ambient Weather: `#313236` ink on `#000000`,
contrast 1.64:1). That reasoning holds only when the ink has **no plate of its
own**.

When it does, the plate inverts with it: `rgb(106,106,106)` → `rgb(149,149,149)`,
white → black. Contrast survives and the badge stays readable on the restored
photo.

So the veto now asks that question instead (`inkOnOwnPlate()`): every visible text
owner is traced up to four ancestors for an opaque `background-color`. Any owner
with no plate keeps the hard veto; text we cannot locate also keeps it.

## Verified (Chromium 161, extension loaded, 888 px, 4-item cart)

Same page, same four thumbnails, before and after:

```
                                   before            after
thumbnails at net invert depth 1    14 / 16           4 / 16
120x120 product photos              4 inverted        0 inverted  (depth 2, painted)
remaining inverted                   —                the 120x24 tip strips (tiled, by design)
```

Rendered pixels against each thumbnail's own source image, captured as clipped
screenshots in the same session (mean luminance 0..1):

```
thumb 0   source 0.827   rendered 0.671    = source x 0.81   -> true colour
thumb 2   source 0.789   rendered 0.563    = source x 0.71   -> true colour
thumb 3   source 0.449   rendered 0.360    = source x 0.80   -> true colour
```

The 0.71–0.81 factor is the panel cap's own inset overlay, i.e. the intended
gentle trim — **not** a complement. A negative would have landed at
`1 − source` (0.17, 0.21, 0.55); none does. An independent visual check on
thumb 0 confirms a light grey studio background with natural colours: black
metal, blue cell, red laser beam.

Timing, polled from navigation: still a negative at 2.5 s
(`filter: brightness(0.96)`, the site's own dim rule), restored from **5 s**
onward and stable to 25 s.

## Not claimed

- **Not verified in Firefox/Zen.** No CDP there; this is Chromium 161 only.
- **Four cart rows were measured, not Mike's ten.** They are a guest cart built
  from the same product URLs, which reproduced the fault exactly (4 inverted of 4
  before the fix), but it is not his session.
- **The tile guard, the brightness cap and the site's own `brightness(0.96)` rule
  are untouched.** On a restored plate our `!important` wins, so the cap's inset
  overlay still applies; the product photos keep their trim.
- **Elements still inverted on this page are inverted on purpose**: the header
  logo, the promo/notice strips and the 120x24 badge strips are ink-on-paper
  artwork or tiled plates, not photographs.
- **The duplicate unpacked copies in Brave are untouched** — two DarkMode entries
  are still loaded from the repo root and `dist/DarkMode-current`. That is its own
  TODO item and it should be retired before anyone reads a mixed result as a
  single build's behaviour.
