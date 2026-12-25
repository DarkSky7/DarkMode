# DarkMode 1.3.7 — the ink was written in `lab()`, which the parser did not know

Mike, 2026-12-05:

> In Brave https://the-playground.fr/en/blog/alternative-meetup-gratuite has a
> lot of white text (DarkMode is only affecting section & topic headers)

Exactly that, and the pattern of *which* text changed is the diagnosis.

## What the page ships

The page is natively dark, so the guard hands it back and the ink engine runs
ink-only: `html` measures `cr-ink dark`, no page filter. Body copy is painted as

```
p { color: lab(85.1236 -0.612259 -3.7138) }
```

— CSS Color 4 `lab()`, which is what Tailwind-style modern palettes emit (Tailwind
v4 emits `oklch()`; same class of value). Measured on the live page:

- all 31 long `<p>` elements: `lab(85.12 -0.61 -3.71)`, **`data-dm-tone` absent on every one**
- 53 other elements toned correctly — the section headings, which that page paints in `rgb()`

So it was never "headers only" as a design choice: the elements with a colour the
tuner could parse were handled, and the ones with a colour it could not were
skipped. `parseRGB()` matched `#rrggbb`, `#rgb` and `rgb()/rgba()` and returned
**null** for everything else; `rendersOf()` treats null as *unmeasurable* and
skips the element. White text, no error, no warning.

## The fix

`parseRGB()` now resolves any colour the engine can paint, through the engine
itself: a 1×1 canvas, `fillStyle = <the string>`, read back one pixel. That is
the only conversion guaranteed to agree with what is actually on screen, it works
for `lab()`, `oklch()`, `lch()`, `hsl()`, `hwb()` and `color()`, and it costs one
`getImageData` per distinct string (memoised, capped at 512).

Two details that matter:

- `fillStyle` **silently ignores** an unparseable assignment, so the context is
  reset to `#000000` before every attempt — otherwise the previous colour would
  be measured and a garbage input would return a plausible wrong answer.
- `#rrggbbaa` / `#rgba` were also unparsed (same bug family, hex alpha). Added.

## Verified on the live page (Chromium 140, extension loaded unpacked)

- Before: `toned: 53`, body `<p>` at `lab(85.12 -0.61 -3.71)`, no marker.
- After: `toned: 163`, every long `<p>` carries `data-dm-tone="dmDefInke"` and renders `rgb(47, 158, 174)` (the palette); headings unchanged at the same palette.
- Canvas conversion for the actual value: `lab(85.1236 -0.612259 -3.7138)` → `rgb(209, 213, 220)`, channel spread 11 — comfortably inside the 1.3.3/1.3.6 "white with a cast" band, which is why the ink path now accepts it.

## Regression checks, same session

- Reddit thread (the 1.3.6 fix): 442 elements toned, comment bodies `rgb(47,158,174)`, links still `rgb(100,142,252)`.
- Google SERP (`cr-ink`): 351 toned, result links still `rgb(153,195,255)`.

## Note on version numbering

1.3.6 was built and synced to Brave's load path but never installed anywhere, so
the first XPI anyone installs contains both fixes: the Reddit comment-ink
threshold (`CAST_MAX` 24 → 32) and this colour-parsing fix.
