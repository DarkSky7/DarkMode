# DarkMode 1.3.6 — Reddit's comment bodies were one channel-spread unit too coloured

Mike, 2026-12-05:

> Also for DarkMode: all of the discussion text on
> https://www.reddit.com/r/boardgames/comments/1gt5aky/… is still white.

Measured, and it was not "all" — it was **exactly the comment bodies**, and the
reason is a threshold that missed by five units out of 255.

## What the page actually ships

Reddit serves its own dark theme, so the auto-dark guard hands the page back:
`html` measures `theme-beta theme-dark cr-ink`, **no page filter**, and the ink
engine runs in its ink-only mode. Sampled from the live thread in Chromium 140:

```
#t3_1gt5aky-post-rtjson-content   color: rgb(183, 202, 212)   #b7cad4
#t1_lxjqb1g-comment-rtjson-content p  …same
```

414 elements on the page had been tinted (`data-dm-tone`), and **not one comment
paragraph had**. The header, the sidebar, the related-post titles — all accented;
the entire discussion, the reason anyone opened the page, left at Reddit's own
near-white.

## Why the gate refused it

`inkIsLight()` judges "white or grey" by HSL saturation `<= 0.20`. `#b7cad4` is
0.252 — a cool white with a **29/255 channel spread** — so it fails the strict
test by a hair.

There is already a softer test for this exact shape, `inkIsLightBroad()` (1.3.3,
written for Google's SERP ink `#e6e8f0`, saturation 0.245): accept a neutral by
**channel spread** instead of HSL saturation, with `CAST_MAX = 24`. Reddit's body
ink is spread **29**. Five units past the ceiling.

That is the whole bug. A page-wide rule that is right in principle, defeated by
the specific grey one site chose:

```
saturation(#b7cad4) = 0.252   > 0.200   -> fails inkIsLight
spread(#b7cad4)     = 29      > 24      -> fails inkIsLightBroad
```

## The fix

`CAST_MAX` 24 → **32**. Nothing else changed; the strict gate, the glare path and
the light-page behaviour are untouched (both call sites of `inkIsLightBroad` are
gated on `inkOnly`, so an inverted page cannot see this at all).

32 is not a guess — it is the middle of a large empty band. Measured on the same
page, the nearest thing that is *actually a colour* is a pale blue link at spread
88; Reddit's own link blue is spread 176. Anything between body-ink and a real
accent is a hue nobody ships as ink.

## Verified on the live thread (Chromium 140, extension loaded unpacked)

- Before: `toned: 414`, comment bodies `data-dm-tone` absent, `color: rgb(183,202,212)`.
- After: `toned: 441–461`, every visible comment `<p>` carries `data-dm-tone="dmDefInke"` and renders `rgb(47, 158, 174)` (the default ink, `#2f9eae`).
- Links keep their own blue: `a` inside comment bodies render `rgb(100, 142, 252)`, no tone marker.
- Buttons keep their identity: `Log In` stays `rgb(255,255,255)` on `rgb(217,57,0)`.
- Text on a distinct plate is still left alone by the `plateLoud` guard (`Sign Up`: white on `rgb(42,50,54)`, untinted).
- Screenshot-checked: no comment body text left pure white; usernames, badges and the orange Log In button unchanged.

## What this does NOT claim

A single widened constant is not a proof that every natively-dark site is now
fully tinted. It fixes the class "light ink with a mild cast" — the AliExpress
warm grey `#9f9b8d` (spread 18), Google's `#e6e8f0` (10) and now Reddit's
`#b7cad4` (29) are the same species. Ink with a real hue is still left to the
site.
