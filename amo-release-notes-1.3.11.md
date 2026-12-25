# DarkMode 1.3.11 — the article was inside a shadow root, so nothing we wrote could reach it

Mike, 2026-12-25:

> Somehow most of the text in
> https://www.aps.org/archives/publications/apsnews/200210/history.cfm
> stays white with DarkMode enabled.

It was not a threshold and not a colour syntax. The page's whole article body is
served **inside an open shadow root**, and two separate boundaries made it
untouchable:

## What the page actually does

`aps.org/archives/publications/apsnews/200210/history.cfm` puts the article in a
web component: `div.shadow-root`. Measured on the live tab (Brave, 2026-12-25):

```
shadow host  DIV.shadow-root   shadow textContent 6275 chars
inside:      13 <p>            body copy, 5095 chars
             authored ink  rgb(0,0,0)  -> under html{filter:invert(1)}  =>  rgb(255,255,255)
             data-dm-tone on those <p> elements:  NONE (0 of 13)
```

Meanwhile the light DOM was behaving perfectly: 176 tagged elements, the H1 and
the breadcrumb rendering the palette's cyan. That is why the page looked "mostly"
white — the only text left white was the article itself.

## Two reasons a sweep could never see it

1. **`document.querySelectorAll('*')` stops at the shadow boundary.** The sweep
   (`sweepTone`) walked from `document.body` and never entered the tree, so the
   paragraphs were never measured, never tagged.
2. **A document stylesheet cannot match inside a shadow tree anyway.** The tone
   rules are keyed on `:root:is(.cr-dark,.cr-frame-dark,.cr-repaint,.cr-ink)`,
   and `:root` matches nothing inside a shadow root — so even a tagged element
   would have had no rule to match.

`content.js` already solved the same boundary for media (`SHADOW_MEDIA_CSS`,
`:host-context(html.cr-dark)` → adopt as a constructable stylesheet). The ink
rules are the same shape, so the fix is the same shape.

## The fix (tuner.js)

- **`invertDepth()` hops the boundary.** The walk ended at `parentElement === null`
  inside a shadow tree and reported parity 0 for ink that is really at depth 1
  (the page's `html.cr-dark` invert). Without this the sweep would have tagged
  `…e` instead of `…o` and repainted the paragraph the wrong way — the mirror of
  the bug. Now: `getRootNode().host` is the next ancestor.
- **The sweep pierces open roots** (`collectWithShadows`, bounded depth 6 /
  8000 nodes) so shadow text is measured and tagged like any other ink.
- **The tone CSS is re-scoped and adopted into every open root**
  (`shadowScopeCss` + `adoptShadowToneCss`): each tone rule's `:root:is(…)` prefix
  is rewritten to `:host-context(html.cr-dark)` (all four engine classes) and the
  sheet is adopted into each root. Tone rules only — a saved selector rule was
  authored for the light DOM.
- **Adoption rides the re-check ladder** (`refreshShadowRules()` on the 600 ms …
  9 s timers and after every debounced sweep), because React attaches
  `div.shadow-root` well after the first `applyRules()`.
- **`clearStaleTones()` is shadow-aware**, so a rule change or an engine toggle
  retracts shadow tags the same way it retracts light-DOM ones.
- **Shadow roots get their own `MutationObserver`** (`observeShadowRoots`): a
  mutation inside a shadow tree does not surface on the host, so late-rendered
  component text would otherwise never be re-examined.

Two wrong turns worth recording, both caught by measuring rather than reading:

- The first `DARK_SCOPE → "a,b,c"` rewrite produced
  `:host-context(html.cr-dark), …, :host-context(html.cr-ink) [data-dm-tone=…]`
  — the first three alternatives bare, so they painted the HOST. Fixed by
  repeating the prefix per alternative.
- `replaceSync()` refused that sheet and the `catch` swallowed it, so the first
  build "adopted" nothing and the page was unchanged. A failed `replaceSync` now
  writes `data-dm-shadowerr` on `<html>`, so this class of silent refusal is
  visible next time.

## Verified (Chromium 161, extension loaded, cold profile)

| | before | after |
|---|---|---|
| shadow `<p>` tagged `data-dm-tone` | 0 / 13 | 10 / 10 text-bearing `<p>` (+ the `<b>`/`<i>` of the Further Reading lines) |
| body copy computed colour | `rgb(0,0,0)` | `rgb(208,97,81)` (complement) |
| body copy **rendered** | `rgb(255,255,255)` | `rgb(47,158,174)` — the palette |
| paragraph crop, mean ink pixel | `255,255,255` | `43,147,162` on `0,0,0` |
| adopted sheets in the root | 1 (media only) | 2 (media + tone) |
| `data-dm-shadowerr` | — | unset |

`removed: nothing`. Engine choice, parity and the photo restore are untouched.

## Not claimed

- **Closed shadow roots stay unreachable** (by design). `attachShadow({mode:'closed'})`
  text is out of scope for this release, and so is anything in a cross-origin frame.
- **Measured on aps.org only.** Shadow text is structural, not site-specific, but
  no other shadow-heavy site was re-measured for this build.
- **Firefox / Zen not verified** (no CDP); the constructable-stylesheet path is
  the same one content.js has shipped since 1.0.25.
- **Not a general "component framework" fix**: elements inside a root are judged
  only when the root is open and the host is not a dark island.

## Reload

Unpacked in Brave/Chromium: `brave://extensions` → the **DarkMode** card → the
**↻ Reload** icon, then reload the tab. (A plain tab refresh does not re-read
content scripts.) Version to expect after reload: **1.3.11** in the card and in
`data-dm-ver` on the page.
