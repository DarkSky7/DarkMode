# DarkMode 1.3.5 — captions are born tinted, not tinted afterwards

Mike, 2026-12-03:

> YouTube captions flash white before getting tinted cyan. Is there a way to go to
> cyan before the white gets painted?

Yes, and the white was never YouTube's: it was **ours arriving late**.

## Why the flash exists at all

The palette is applied by a sweep (`MutationObserver` → debounce → `sweepTone`),
which can only colour an element **after** it exists. A caption segment is created
and painted inside the same frame the cue starts, so the first frames are the
site's own white and the accent lands a tick later. Every surface handled that way
has this gap; captions are just the one where it is visible, because they appear
and disappear many times a minute.

The cure cannot be "sweep faster" — it is a race that a stylesheet wins and a
sweep loses, by construction.

## The fix: a rule that is in the sheet before any caption exists

`tuner.js` now emits caption rules into the same `#dm-tuner-rules` sheet it
already writes at document_start, derived from the palette:

```
html.cr-dark .ytp-caption-segment, … { color: <complement of palette> !important }
html.cr-ink  .ytp-caption-segment, … { color: <palette itself>       !important }
```

**Two engine variants, and that is the whole trap.** YouTube ships its own dark
theme, so the auto-dark guard hands it back — measured on
`youtube.com/watch?v=jNQXAC9IVRw`, the live class list is `… cr-ink`, i.e. **no
page filter anywhere**. A complement-only rule (the obvious one, mirroring what
`cssText()` does for odd-parity rules) would have painted captions salmon there,
and — worse — been gated on `html.cr-dark`, the class that is *removed* at the
moment of the hand-back, which is exactly the window the flash lives in.

## Verified on the live page (1.3.5, Chromium 140, extension loaded)

A caption segment inserted into the real watch page is styled by exactly the rules
that style a real one at creation:

```
engine class           … cr-ink
segment colour (cr-ink)  rgb(47, 158, 174)   = #2f9eae, the palette, on creation
segment colour (cr-dark) rgb(208, 97, 81)    = complement -> renders #2f9eae
html filter (cr-dark)    invert(1)
A/B: caption rule removed -> rgb(0,0,0)      (the tint came from this rule alone)
```

Timing, measured by polling from navigation:

```
engine class + caption rule in sheet   1306 ms
#movie_player element                  never (this Chromium has no H.264/Widevine)
```

The player mounts *after* the sheet is written in any browser that can play video,
so no caption can predate the rule. (Chromium snapshots cannot mount YouTube's
player at all — that is also why the end-to-end check has to be a stylesheet +
element-contract test here and an eyeball on Mike's Firefox.)

## Not done on purpose

- **Caption background and shadow are untouched.** The cap sweep already handles
  the window; a second writer on those pixels is the 1.1.1 lesson.
- **A custom caption colour chosen in YouTube's own settings is overridden** while
  the accent is on, exactly as the sweep already overrode it. Turning the accent
  off restores YouTube's colour, because the rule is only emitted when
  `accentOn` and the palette parse.
- **Live captions on a page we have inverted *mid-playback*** keep the parity they
  were written for until the next `applyRules()`; the class change from
  `cr-dark` → `cr-ink` triggers `__dmResweep`, which is what re-emits both.
