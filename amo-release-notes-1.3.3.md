# DarkMode 1.3.3 — a page with its own dark theme finally gets the palette too

Mike, 2026-12-02:

> Can you also get it working on Google search results pages like
> `google.com/search?q=casimir+effect+negative+energy` where most of the text is
> currently white

Measured on that exact URL before anything was changed (read-only CDP census of
the tab he was looking at):

```
html class   : ""                    <- no engine class of any kind
html filter  : none
body bg      : rgb(34, 36, 42)       <- Google's own dark theme
rendered ink : 63 of 63 visible text elements near-white (L > 0.85)
              0 dark, 0 tinted
toneNatural(): dark
```

So the engine was doing the *correct* thing and the wrong thing at once. Google's
SERP is natively dark, so auto-dark applied at `document_start` and the guard
handed the page straight back — that part is right, and 1.1.1 was spent making it
clean (no leftover inline paint, no inverted photos). But "handed back" meant the
palette sweep, which is gated on an engine class, had nothing to run under. The
page kept the site's own plain white ink and the user's colour was never applied.
"Most of the text is white" was literally true: every text element on the page.

## The fix: a fourth, filter-free mode

`<html class="cr-ink">` — "do not touch the paint, the ink is still ours".

- `content.css` has **no** rules for it and must never gain any. A rule there
  would paint a page we do not own.
- `tuner.js` adds it to `DARK_SCOPE`, so the tone rules apply, and to the
  `sweepTone()` / `coverage()` gates so the sweep actually runs.
- `engineOn()` deliberately does **not** accept it, so `capSurfaces()` never
  runs: the brightness ceiling, the photo dimmer and the surface normaliser all
  stay off. Ink only.
- The two native-dark guards now end with `handBackToNative()`: `revert()` first
  (which restores the inline paint the brightness passes wrote, per the 1.1.1
  lesson, and clears stale tone tags), then the class and a re-sweep.
- `revert()` and `apply()` both remove `cr-ink`, so "off" still means off and a
  real invert always wins over ink-only. Because the rules are scoped to
  `:root:is(…,.cr-ink)`, a page without the class cannot be tinted even by a
  stale `data-dm-tone` attribute.

## The second measurement: a teal wall is not an improvement

With ordinary rule matching, 197 of 197 text elements took the accent — search
links included — and the page read as one flat colour with links no longer
distinguishable from body text (screenshot-checked).

On an **inverted** page the glare rule earns its keep: the plate is black
afterwards, so bright saturated ink really is the loudest thing in view. On a page
that already ships its own dark theme the plate is the *site's*, and its blue
links were chosen for contrast against it. So on `cr-ink` the master palette takes
**neutral ink only** — white and grey — and leaves saturated ink alone. A rule the
user saved on purpose still wins; that is an explicit edit, not a guess.

That left a second gap: Google's ink is `#e6e8f0`, a cool white with 10/255 of
channel spread, i.e. HSL saturation 0.245 — just over the 0.20 neutrality gate. It
fell through the "grey" test, and with the glare path closed the largest block of
text on the page stayed white (measured: 41 near-white elements, zero tint).
`inkIsLightBroad()` treats a spread of ≤ 24/255 as grey on ink-only pages only; the
light-page thresholds are untouched.

Note this is inherent to Google's design, not ours: its AI-Overview citation chips
and suggested searches are styled *white*, so they take the palette; the one
underlined inline link it colours blue stays blue.

## Verified

- `google.com/search?q=casimir+effect+negative+energy` (fresh tab, 1.3.3):
  `cr-ink`, `filter: none`, `body bg rgb(34,36,42)`, **372 tagged**, coverage
  **198 / 198 done, 0 left**, `stillWhite 0`, zero uncaught exceptions in either
  world. Screenshot: body text and headings in the palette, the blue inline link
  still blue, images untouched.
- `python.org` — unchanged engine: `cr-dark`, `filter: invert(1)`.
- `youtube.com` (native dark) — `cr-ink`; thumbnails in true colour, all text
  readable (screenshot-checked).
- `scripts/test-inversion.py`: 18 pass / 5 fail — **the same 18 and the same 5**
  against the untouched `dist/DarkMode-1.3.2` build, so nothing here is new. (The
  five are `no assertions captured` plus the capture/fill-painting cases; they
  predate this release and are on the TODO list.)

## Not changed

Inversion, the palette and its thresholds on light pages, the brightness ceiling,
auto-dark, the per-site switches, and the DENY list. Gmail keeps its own theme and
is still left completely alone — including its ink.

## Release tooling

`scripts/amo-release.py bump` refused to bump `popup.js` since that file started
deriving `VERSION` from `chrome.runtime.getManifest()`; it aborted halfway and left
`manifest.json` at 1.3.3 with `content.js` still at 1.3.2. It now rewrites the
literal wherever one exists and judges success only on the files that carry one.

## Scope note

This is the first upload to AMO since **1.0.21** (2026-11-11) — the API key on the
account had been revoked (`401 Unknown JWT iss`), so everything from 1.0.22 through
1.3.2 is included here. Mike minted a new key on 2026-12-02; `amo-release.py auth`
returns 200 against it.
