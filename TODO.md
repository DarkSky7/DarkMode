# DarkMode — TODO / workstream tracker

## 2026-12-25 — 1.3.11: the article was inside a shadow root

Reported by Mike: "most of the text" on
`aps.org/archives/publications/apsnews/200210/history.cfm` stays white with
DarkMode enabled. Full write-up: `amo-release-notes-1.3.11.md`.

### Done
- [x] **Diagnosed by census, not by reading source**: the light DOM was fine
      (176 elements tagged, H1 cyan); the article body — 13 `<p>`, 5095 chars —
      lives in an open shadow root (`div.shadow-root`) with *zero* elements
      tagged and authored `rgb(0,0,0)` → `rgb(255,255,255)` after the page
      invert. Two structural causes: `querySelectorAll` stops at the shadow
      boundary, and a document stylesheet's `:root:is(.cr-dark…)` prefix matches
      nothing inside a shadow tree.
- [x] **`invertDepth()` hops the shadow boundary** via `getRootNode().host`
      (previously reported parity 0 inside a root, which would have tagged `…e`
      and painted the paragraph backwards).
- [x] **`collectWithShadows()`** — the sweep now walks open roots (depth ≤ 6,
      8000-node cap); **`adoptShadowToneCss()`** re-scopes each tone rule to
      `:host-context(html.cr-dark)` ×4 engine classes and adopts it as a
      constructable stylesheet into every open root; **`refreshShadowRules()`**
      re-adopts on the 600 ms–9 s ladder and after each debounced sweep
      (React attaches the host late); **`clearStaleTones()`** is shadow-aware;
      **`observeShadowRoots()`** observes each root (host mutations don't show
      inside).
- [x] Two wrong turns recorded in the notes: the naive `DARK_SCOPE → "a,b,c"`
      rewrite (bare `:host-context()` alternatives painted the host), and a
      `replaceSync()` rejection swallowed by `catch` — a rejected sheet now
      stamps `data-dm-shadowerr` on `<html>`.
- [x] Verified in Chromium 161 with the extension loaded: 0/13 → 13/13 shadow
      text elements toned; rendered body copy `255,255,255` → `47,158,174`
      (palette); paragraph crop mean ink `43,147,162` on black; adopted sheets
      1 → 2; `data-dm-shadowerr` unset.
- [x] Version bumped in **both** places (`manifest.json`, `content.js`
      `const VERSION`); `scripts/package.py` re-staged and re-synced
      `dist/DarkMode-current`.

### Open
- [ ] **Mike must click ↻ Reload on the DarkMode card** (`brave://extensions`)
      and reload the tab — the content scripts on the live page are still the
      1.3.10 build until then.
- [ ] **Not verified in Firefox/Zen** (no CDP). Constructable stylesheets have
      shipped for media since 1.0.25, so the mechanism is not new there, but it
      is unmeasured for ink.
- [ ] **Closed shadow roots are out of scope** (`attachShadow({mode:'closed'})`),
      as is cross-origin-frame text. No marker/list surfaces them yet.
- [ ] **Not re-measured on another shadow-heavy site** (Reddit's ~370 roots,
      AliExpress components): the sweep now walks into every open root on every
      page, so a same-day pass on those two is worth doing to confirm no
      regression in tag counts.
- [ ] Carried from 1.3.10: retire the duplicate unpacked DarkMode entries in
      Brave (`repo root` + `dist/DarkMode-current`); re-base the stale
      `test-bgphoto.py` / `test-inversion.py` failures.


## 2026-12-11 — 1.3.10: a stock badge was vetoing the photo restore

Reported by Mike: AliExpress shopping-cart product images rendering as film
negatives. Full write-up: `amo-release-notes-1.3.10.md`.

### Done
- [x] **`hadText` veto now asks whether the ink has its own plate**
      (`inkOnOwnPlate()`). The cart thumbnail `div.cart-product-img` (120x120,
      `background-size: contain`, photo as inline `background-image`) contains the
      page's own stock badge `div.cart-product-img-tip` — "Only 1 left", white ink
      on an opaque `rgb(106,106,106)` plate. `showsText()` therefore vetoed the
      restore, so rows *with* a badge stayed negatives while badge-less rows were
      fine. Ink with a plate inverts with its plate, so contrast survives; ink with
      no plate within four hops still vetoes (the Ambient Weather lesson).
- [x] **Measured, not assumed**: those elements were already being measured
      (`data-cr-bgmean` 0.70–0.82) with `spread` 0.95–1.00 and `distinct` 36–61,
      i.e. `wouldRestore` true, and returned at the veto. Ink-art pass, tile guard
      (`no-repeat`/`contain`) and the 60-per-pass budget (queue = 4, and 0 by 6 s)
      were each excluded by instrumentation.
- [x] **Verified before/after in Chromium 161** at 888 px: 120x120 photos at net
      invert depth 1 went 4/4 → 0/4; the remaining depth-1 elements are the tiled
      120x24 tip strips and ink-on-paper promo strips, inverted on purpose.
      Rendered-vs-source pixel check: rendered = source x 0.71–0.81 (the panel
      cap's trim), never `1 - source`.
- [x] Version bumped in **both** places (`manifest.json`, `content.js`
      `const VERSION`) — the 1.3.5 lesson.

### Open
- [ ] **Not verified in Firefox/Zen** (no CDP). Chromium 161 only.
- [ ] **Measured on a 4-item guest cart**, not Mike's ten-row cart. Same product
      URLs, fault reproduced 4/4, but it is not his session.
- [ ] **Retire the duplicate unpacked entries in Brave** — see the 2026-09-04
      item. Two copies (repo root + `dist/DarkMode-current`) are both loaded; until
      one is removed, a mixed per-image result cannot be attributed to one build.
- [ ] `scripts/test-bgphoto.py` reports **2 failures** and `scripts/test-inversion.py`
      **5** on this tree; they predate this change (`test-inversion.py`'s five are
      already noted under 1.3.3) but should be re-based rather than carried.

## 2026-12-03 — 1.3.4: a dark frame around a light reading plate; equations that were paper

Reported by Mike as a challenge case:
`pi.math.cornell.edu/~mec/Summer2008/spulido/arbitrage.html`. Full write-up:
`amo-release-notes-1.3.4.md`.

### Done
- [x] **`toneNatural()` no longer returns on the body fill.** A `#333` body around
      a 723x3117 white content cell answered `dark` and put the whole page in
      ink-only mode — nothing repainted, every word of the article on glare. The
      frame verdict is now kept and a decisively light plate can outrank it, in
      one direction only, gated by `textShare` (share of the page's visible text
      inside the plate's painters: 1.00 here, small for a modal on a dark site).
- [x] **Ink-on-paper images** (`data-cr-inkart="1"`, `filter: none`): a 64x64 tone
      histogram separates two-tone artwork from a photograph (paper/ink/mid
      fractions). Calibrated against the page's own images plus real colour and
      greyscale photographs; the greyscale photo is the control that must NOT
      flip, and does not.
- [x] **`dimPhotos()` yields the parity** — it pinned `invert(1) brightness()`
      inline `!important` on all eight artwork images, which no stylesheet rule
      can outrank. The ink-art pass clears the dimmer's marker and re-sweeps.
- [x] **`applyLabelFix()` releases a stale guess** when the plate measurement
      arrives late (`#tangent`: bgmean 0.918 / bgcov 1.000, its two bold terms
      pinned at written white → rendered black, 0% ink, invisible).
- [x] **`imageColourfulness()` moved to module scope.** It lived inside
      `startBgPhotoFix()`, so the new pass's call threw `ReferenceError` into the
      helper's own `.catch`, which returns `null` = "unmeasurable". Silent, and it
      looked exactly like a CORS failure for one build.
- [x] **Verified live**: 8/8 artwork images marked, `#tangent b` 6.26:1 AA,
      article dark, equations legible; example.com and MDN still untouched,
      news.ycombinator.com still inverts.

### Open
- [ ] **Illustrations with tonal mid content are left at true colour**
      (`icon8.png` paper 0.479 / mid 0.457 on this page), so they remain small
      light rectangles. Separating a pencil sketch from a greyscale photograph by
      tone alone is not reliable; a negative photograph is the worse failure.
- [ ] **`cr-repaint` hosts have no ink-art path** — no page filter to ride, so
      the marker would be a claim nothing acts on. Only the wardrobe app is on
      that engine and it has no bitmap equations.
- [ ] `scripts/test-inversion.py` still has the 5 pre-existing failures noted
      under 1.3.3 (unchanged by this release; re-check before trusting it).



## 2026-12-02 — 1.3.3: the palette reaches pages that bring their own dark theme

Reported by Mike: *"get it working on Google search results pages … where most of
the text is currently white"* (`google.com/search?q=casimir+effect+negative+energy`).
Full write-up: `amo-release-notes-1.3.3.md`.

### Done
- [x] **`cr-ink`, a fourth engine class with no filter.** A natively-dark page is
      handed back by the auto-dark guard (correct since 1.1.1) — which also left
      the palette sweep with no class to run under, so 63 of 63 visible text
      elements stayed the site's plain white. `handBackToNative()` now reverts,
      then adds `cr-ink` and re-sweeps. `content.css` has no rules for it;
      `engineOn()` still excludes it so the brightness ceiling never runs.
- [x] **Neutral ink only on ink-only pages.** The first pass tinted 197 of 197
      elements — links included — and the SERP read as one flat teal wall
      (screenshot-checked). The glare rule is right on an inverted page and wrong
      on a page whose plate is the site's own; `r.def && inkOnly` now requires
      neutral ink.
- [x] **`inkIsLightBroad()`** — Google's `#e6e8f0` is a cool white (spread 10/255,
      HSL saturation 0.245) that failed the 0.20 neutrality gate, leaving 41
      near-white elements untinted once glare was closed off. A spread ≤ 24/255
      counts as grey, ink-only pages only.
- [x] **Verified live**: `cr-ink`, `filter: none`, 372 tagged, coverage 198/198,
      `stillWhite 0`, no exceptions; `python.org` still `cr-dark`
      `invert(1)`; `youtube.com` native-dark OK with thumbnails unfiltered.
- [x] **`amo-release.py` bump no longer aborts halfway** when `popup.js` (which
      now derives VERSION from the manifest) has no literal to rewrite.
- [x] **AMO credentials restored**: the account key had been revoked
      (`401 Unknown JWT iss`) — every upload since 1.0.21 had been failing.
      New key in `~/.ssh/amo-darkmode.env`; `auth` returns 200.

### Open
- [ ] **`scripts/test-inversion.py` has 5 pre-existing failures**, identical
      against the untouched `dist/DarkMode-1.3.2` build: `no assertions captured`
      plus the capture-seed, fill-painted-tag, (0,4,1)-outrank and
      inheriting-child cases. The "no assertions captured" one probably means a
      fixture page never loaded, which may explain the other four. Not caused by
      1.3.3; fix before trusting that harness again.
- [ ] **Ink-only tinting is global.** Every natively-dark site now gets its
      white/grey ink tinted (YouTube included). If that turns out to be too
      broad, the natural knob is a per-host opt-out reusing `dmLightHosts`, or
      gating ink-only on `darkHosts` (sites the user remembered) rather than
      auto-dark.

## 2026-12-05 — 1.3.7: `lab()` ink was unmeasurable, so the body text stayed white

Reported by Mike: *"the-playground.fr/en/blog/alternative-meetup-gratuite has a lot
of white text (DarkMode is only affecting section & topic headers)."* Full
write-up: `amo-release-notes-1.3.7.md`.

### Done
- [x] **`parseRGB()` resolves CSS Color 4 values** through a 1×1 canvas
      (`fillStyle` → `getImageData`), covering `lab()`, `oklch()`, `lch()`,
      `hsl()`, `hwb()`, `color()`; memoised, capped at 512 distinct strings.
      The page paints body copy `lab(85.12 -0.61 -3.71)` while its headings are
      `rgb()`, so exactly the headings toned — 53 toned, all 31 long `<p>`
      untouched. After: 163 toned, every `<p>` at the palette.
- [x] Context is reset to `#000000` before each `fillStyle` assignment —
      assigning an unparseable colour is silently IGNORED, so without the reset
      the previous colour would be measured.
- [x] `#rrggbbaa` / `#rgba` hex alpha added (same family of miss).
- [x] Regressions re-checked same session: Reddit 442 toned / bodies cyan / links
      `rgb(100,142,252)`; Google SERP 351 toned / links `rgb(153,195,255)`.

### Note
- 1.3.6 (Reddit `CAST_MAX` 24 → 32) was built and synced but never installed, so
  the next XPI carries both fixes.

## 2026-12-05 — 1.3.6: Reddit's comment bodies were five units too coloured

Reported by Mike: *"all of the discussion text on
reddit.com/r/boardgames/comments/1gt5aky/… is still white."* Full write-up:
`amo-release-notes-1.3.6.md`.

### Done
- [x] **`CAST_MAX` 24 -> 32** in `inkIsLightBroad()`. Reddit's dark theme paints
      comment bodies at `#b7cad4` — HSL saturation 0.252 (fails `inkIsLight`'s
      0.20) and channel spread 29 (failed the 1.3.3 broad test's 24). Both gates
      refused the entire discussion while 414 header/sidebar elements were
      accented. Nearest real accent on the page: spread 88 (pale blue link),
      176 (Reddit link blue), so 32 sits in an empty band.
- [x] **Scope is provably narrow**: both `inkIsLightBroad` call sites are gated
      on `inkOnly`, so inverted (`cr-dark`) pages cannot see this change at all.
- [x] **Verified live** (Chromium 140, unpacked): comment `<p>` went from
      `color: rgb(183,202,212)` + no marker to `data-dm-tone="dmDefInke"` /
      `rgb(47,158,174)`; links keep `rgb(100,142,252)`; `Log In` keeps white on
      `rgb(217,57,0)`; `plateLoud` still protects white-on-plate labels.
- [x] Regression spot-check on an ink-only page that is not Reddit (Google SERP,
      `cr-ink`): links stay `rgb(153,195,255)`, tone lands only on neutral ink —
      no teal wall (the 1.3.3 Casimir lesson holds).

### Open
- [ ] **AliExpress "many inverted images along the right side" is UNREPRODUCED.**
      Measured the reported BundleDeals2 URL in a clean Chromium at 1238/1400/1920
      px: 90 of 91 visuals at correct parity; the only odd element is
      `div#subcart` (360x936 right rail) whose background is an invisible
      skeleton placeholder (`S49257254516746fa8350d5497523c9e1j/400x1015.png`,
      1.7 KB of white blocks). Item pages (`/item/3256812819183049.html`) showed
      `#sidecart` + `price-default--bannerTop` + one 220x220 thumb inverted at
      12 s and clean by 14 s — a restore-race signature, not a permanent miss.
      Needs Mike's screenshot to name the mechanism.

## 2026-12-05 — 1.3.2: the whole site, not every page; the tripled invert

Reported by Mike in Chromium on AliExpress: *"I have to enable it on EVERY page …
Also some of the images … are being inverted."* Full write-up:
`amo-release-notes-1.3.2.md`.

### Done
- [x] **A remembered site is no longer handed back by the tone guard.** The
      load+1200 ms guard had no `autoApplied` test, so it reverted a darkening
      the user had asked for; measured on `aliexpress.us/item/…`, `cr-dark`
      applied at 678 ms and was stripped at 6574 ms with `remembered: true`.
- [x] **`plateTone()`** — the canvas is wherever the site painted it. 20 viewport
      points, first opaque fill votes; abstains on photos and on our own tuner
      panel; reads through our own brightness cap (`data-dm-capbg`) the way
      `authoredInk()` reads ink; never caches an abstention.
- [x] **`mapEntry()` site identity** — an entry in `darkHosts` / `dmLightHosts`
      matches its host or any subdomain of it (the rule 1.3.1 gave the repaint
      engine), shared by `content.js` and `popup.js`.
- [x] **`dimPhotos()` parity is measured, not inherited** — the inline
      `invert(1) brightness()` it used to pin could not be cancelled by
      `[data-cr-bgphoto="1"] img{filter:none}`, which is a stylesheet rule and so
      loses to an inline `!important`; the banner slogan sat at net 3. The marker
      now records the parity it wrote for, so a later restore rewrites it.
- [x] **Instruments (kept):** `scripts/cdp-track.mjs` (time series + mid-dark
      census + probe2 in the content-script world + screenshot),
      `probe-bg-negative.js`, `probe-plate-points.js`, `probe-dm-state.js`,
      `probe-testhost.js` (writes and removes ONE throwaway `darkHosts` entry).

### Open
- [ ] **`frame-verify.mjs` case 3 is stale.** `page-not-dark: frame untouched`
      and `frame stays light` fail because the case assumes an extension that
      does nothing until asked; auto-dark has been the default since 1.1.0.
      Reproduced identically against the 1.3.1 build, so it is pre-existing.
      Rewrite the case as "page explicitly excluded via dmLightHosts".
- [ ] **A dark wordmark still inverts to its complement.** AliExpress's
      `a.pc-header--logoImg--mDbiT4k` measures meanL 0.15 (a DARK logo cut out of
      its background, coverage 0.21), so `lightArt` correctly refuses to restore
      it (restoring would put dark ink on a dark page) and the page filter turns
      the brand accent cyan. Inherent to a colour-wheel invert; the alternatives
      are an invisible logo or a hue-rotate, which the user spec forbids.
- [ ] The `div.choice-mind--mask` / `#sidecart` plates (opaque, meanL ≈ 0.99)
      still invert — correct for a white panel, worth a second look only if a
      human says a specific banner reads wrong.

## 2026-11-11 — release automation (ends the manual devhub loop)

- [x] **`scripts/amo-release.py`** — four commands:
      `check` prints every AMO version and says whether the local manifest is
      already published (that is the "Version X already exists" error, without
      opening a browser); `verify` downloads the signed file and compares the
      payload to the build; `install` copies the signed file into every
      Firefox/Zen profile and names the ones locked by a running browser;
      `upload` does upload -> poll validation -> create version -> wait for
      signing -> verify, unattended.
- [ ] **`upload` needs an AMO API key** at `~/.ssh/amo-darkmode.env`
      (`AMO_JWT_ISSUER`, `AMO_JWT_SECRET`); mint it once at
      https://addons.mozilla.org/en-US/developers/addon/api/key/. Until then the
      other three commands already run the loop from this side.
- [x] **AMO re-serializes `manifest.json` while signing** — that, not an ad-hoc
      rebuild, is why the signed file shows `\u2014` where the local build has a
      literal em dash. Proven by comparing 1.0.14 (built before today's changes)
      and 1.0.16: parsed manifests equal, all other files byte-identical.
- [x] Zen honours `xpinstall.signatures.required=false` (community-verified), so
      unsigned sideloading is possible — but it disables signature checking for
      **every** extension in that profile, so AMO stays the default path.

## 2026-11-11 — 1.0.16: the tuner speaks RENDERED colour

Reported by Mike on quantamagazine.org: picked a red, got a **cyan swatch**, and
the heading text stayed white.

### Done
- [x] **Root cause of the mirror.** `content.css` puts `filter: invert(1)` on
      `html.cr-dark`. Two consequences, one cause: (a) every colour a rule wrote
      was inverted on the way out, so cyan intent rendered red; (b) the tuner
      panel is a child of `<html>`, so the page filter painted the panel as
      well — that is why the swatch showed the complement.
- [x] **Rules store intent, write the complement.** `invertDepth(el)` counts
      `invert(1)` in computed filters up the ancestor chain (media and
      `[data-cr-bgphoto]` subtrees carry a second invert and stay at net zero);
      `cssText()` complements per selector, so a restored photo is left alone.
      Intent — not the written value — is what is saved and exported.
- [x] **Panel + hover outline counter-inverted** (`syncUiFilter()`), so the UI
      is true colour and the swatch shows what will actually appear. A new line
      reports the transaction: `page inverted · writes #00ffff to render #ff0000`.
- [x] **Capture seeds the rendered colour**, not the computed one: a `#003366`
      paragraph on an inverted page now seeds `#ffcc99` — what the eye sees.
- [x] **Contrast measured in rendered space** (backdrop complemented when the
      element is under an odd invert) so the printed rgb() matches the screen.
      The ratio itself is invert-invariant, so the warning thresholds are
      unchanged.
- [x] **"This element only" no longer means "every <strong> on the page".**
      Classless, id-less elements fell back to their tag name; on the Quanta
      article `strong` matched 3 and the same fallback would hit dozens.
      `uniqueSelectorFor()` now climbs, testing after every step, taking the
      first path that matches exactly one element, with each ancestor
      contributing its first class (Quanta ships the article twice, mobile +
      desktop, so a purely positional path is not unique). Result on that page:
      `div.post__content > section.outer > div.flex-auto >
      div.post__content__section > div.post__content > h2:nth-of-type(1) >
      strong` → matches 1.
- [x] **Verified — `scripts/test-inversion.py`** (kept in the repo). Real Chrome,
      two mock pages (inverted / plain), 17 assertions + a pixel check:
      intent `#00ffff` → writes `#ff0000` → probe block renders
      `rgb(0, 255, 255)` sampled out of a headless screenshot. Plain page writes
      intent unchanged; even-depth subtree not complemented; panel
      counter-inverted only when the page is. Both the working tree and
      `--target dist/DarkMode-1.0.16` pass, 0 failures.
- [x] `addons-linter` on `dist/DarkMode-1.0.16.xpi`: 0 errors / 0 warnings /
      0 notices.

### Fixed after the Brave report (same version, not yet published)
- [x] **"The tuner could not load on this page" in Brave.** Reloading the
      extension strips content scripts from every open tab; `ensureContent()`
      re-injected `content.js` but NOT `tuner.js`, so the tuner's message
      listener never existed and its button stayed dead while "Darken this
      page" worked. It now injects every script the manifest declares
      (`tuner.js` is idempotent via `window.__dmTunerLoaded`).
- [x] **Popup race.** Clicking Tune before `refresh()` resolved left `tab` null
      and threw inside `askTab` with no visible error; `askTab` now resolves the
      tab itself and returns null cleanly if there is none.
- [x] **Guard so it cannot drift again:** `scripts/package.py` now runs
      `check_injection_parity()` and fails the build if popup.js stops
      mentioning a script the manifest declares. Verified red (removing the
      tuner line → exactly one FAIL naming tuner.js) then green.

### Open
- [ ] **Brave trial on a real site** (unpacked copy already 1.0.16:
      brave://extensions → DarkMode → Reload). Zen is still on signed 1.0.15.
- [ ] **Upload 1.0.16 to AMO** once the trial passes — notes ready in
      `amo-release-notes-1.0.16.md`. Upload `dist/DarkMode-1.0.16.xpi`.
- [ ] Not reproduced from Mike's report: text "stays white". The container case
      was tested and a rule on `.wysiwyg` DOES reach the heading
      (`rgb(26,26,26)` → `rgb(0,255,255)` computed), so if a colour still fails
      to land, capture the panel's info line (which element it picked) and the
      mirror line.
- [ ] Tune a real resistant site (Gmail is DENY-listed by design) and export the
      rules — that export is the starting point for a real palette instead of
      per-element choices.
- [ ] Global theme: flip `tuneRulesGlobal` on by promoting a host's rules; the
      application path already concatenates global + per-host.

## 2026-11-11 — 1.0.15: "tune in place" (point at an element, tune the class)

### Done
- [x] **`tuner.js`** — on-page panel in a shadow root (site CSS cannot touch it,
      no `innerHTML` anywhere: Trusted Types sites reject it).
- [x] **Picker** — hover outline via `elementFromPoint` + bounding rect (never
      computed style: a `display:none` ancestor leaves a descendant reporting
      `display:block`), Esc cancels, clicking the panel never captures itself.
- [x] **"The whole class" scope** — every class the element carries is listed
      with its live element count, sorted by count, so scope is chosen by
      observed blast radius instead of selector syntax. Plus "this element only"
      and a free-text selector.
- [x] **Live tuning** — text colour and background colour, applied through one
      `<style>` with `!important`, re-rendered on every change.
- [x] **Contrast readout against the measured backdrop** — walks ancestors for
      the first opaque background, prints the ratio and flags it:
      dark card `13.7:1 — good`; the same cyan on a light surface
      `1.2:1 — too low` in red. This is the cyan-on-white trap, shown at the
      moment of choosing rather than discovered later.
- [x] **Persistence** — rules as `{sel, color, bg}` under
      `tuneRulesByHost[host]`, with a `tuneRulesGlobal` list applied on every
      host and per-host rules layered last. A global theme is therefore the same
      rule list at wider scope, not a second mechanism. `Copy JSON` exports the
      merged set so proven rules can be baked into `content.css` defaults.
- [x] Popup button `🎯 Tune in place…` (popup closes, panel stays on the page).
- [x] `scripts/package.py` FILES list now includes `tuner.js` — caught by
      verifying the built archive, not by reading the script.
- [x] Verified in **Chrome and Zen** against a mock page: capture → `.hP → 4
      elements`, `#00ffff` applied to all four (`rgb(0,255,255)` computed), rule
      saved to `tuneRulesByHost`, contrast warnings both ways.
- [x] Built `dist/DarkMode-1.0.15.{zip,xpi}` (16 files, `tuner.js` inside both,
      manifest `content_js = [content.js, tuner.js]`), unpacked copies synced.

### Open
- [x] **Zen/Firefox install — done 2026-11-11 via AMO web upload, no API key.**
      `darkmode@landis.cc` was already on AMO (id **3066327**, author DarkSky,
      **listed**, slug **`darkmode-for-resistant-sites`**), so "upload a new
      version" was all that was needed — the API-key blocker in the note below
      was self-inflicted. 1.0.15 is signed and public (file 5239699, created
      2026-11-11T17:42Z). Live payload verified against
      `dist/DarkMode-1.0.15.xpi`: 16/16 entries identical, `META-INF/cose.sig`
      present, `background.scripts`, `tuner.js` 19,880 bytes.
      Installed: **Zen = 1.0.15 signed** (version + signature read back out of
      the profile xpi). Firefox was holding 1.0.7 open (sharing violation) so it
      could not be copied in; it updates itself from AMO.
      **Traps, next time:**
        * Upload `dist/DarkMode-<ver>.xpi`, **never** the `.zip` — the zip is the
          Chromium flavor (`background.service_worker`) and AMO's linter rejects
          it: `MANIFEST_FIELD_UNSUPPORTED`, 1 error, upload blocked.
        * Firefox's *"appears to be corrupt"* means **unsigned**, not damaged.
        * Developer-hub URLs are keyed by **slug**, not GUID:
          `/developers/addon/darkmode/` → "Oops! Not allowed";
          `/developers/addon/darkmode-for-resistant-sites/` → correct.
        * **CORRECTION (same day):** the `\u2014` difference is NOT drift. AMO
          re-serializes `manifest.json` while signing — 1.0.14, built before
          any of today's changes, shows the same escaped dash, and the parsed
          manifests are equal. `scripts/amo-release.py verify` now compares the
          manifest parsed and everything else byte-for-byte, and reports the
          signed file's payload as identical.
- [ ] Tune a real resistant site (Gmail is DENY-listed by design) and export the
      rules — that export is the starting point for a real palette instead of
      per-element choices.
- [ ] Global theme: flip `tuneRulesGlobal` on by promoting a host's rules; the
      application path already concatenates global + per-host.

## 2026-11-05 — 1.0.11–1.0.13: Gmail repair step actually works now

### Done
- [x] **1.0.11 — the real Gmail bug.** The Gmail branch returns early at the
      DENY check, which sits ABOVE `const MEDIA_TAGS`. `const` is hoisted but not
      initialised, so every `fix()` call threw
      `ReferenceError: Cannot access 'MEDIA_TAGS' before initialization` into a
      silent `catch`. The stylesheet half still worked, so Gmail LOOKED handled
      while the measurement-driven normaliser had never repainted one surface
      (measured: 0 `[data-cr-surf]` markers). Fixed by moving every const a
      hoisted function can reach above the early returns, and by logging the
      swallowed exception instead of dropping it.
- [x] 1.0.12 — Gmail scan root `[role=main]` -> `body`: compose panes
      (`DIV.J-M.J-M-ayU`, 71,047 / 63,535 / 24,236 px) live outside the mail
      area and were never examined. `globalInk` stays false, so widening the scan
      does not widen what gets restyled.
- [x] 1.0.13 — `inkScopes`: containers that `content.css` darkens by CSS alone
      carry no marker, so their text was never lifted. The subject line `.hP`
      stayed rgb(31,31,31) on a rgb(17,17,17) panel (1.15:1). Ink scopes now
      include `.nH.a98.iY`, `.nH.btDi4d.rT5Apb`, `.nH.r4`.
- [x] Measured with a compose window open: white surfaces **13 -> 0**, 118 text
      elements, **0 below 3:1**, median 11.0, minimum 3.04 (the user's own accent
      cyan, deliberately untouched).

### Open
- [ ] The one remaining white surface seen on some loads is Google's one-bar
      search `FORM.gb_Rd.gb_4e` (24,812 px²) — it carries `data-cr-surf` but reads
      white, so something re-applies it. Re-check on a fresh load.
- [ ] Restore the tabs that `--restore-last-session` did not bring back (only 15
      of the prior session returned); session files backed up in
      `F:\tmp\msi\brave-session-20261105-final`.
- [ ] Resume/replace the tabs list from `History -> Recently closed`.

## 2026-11-05 — 1.0.10: background-image media no longer stays inverted

### Done
- [x] Invert engine now restores media painted as a CSS `background-image`.
      Fault measured on aliexpress.us by comparing rendered pixels to the image
      file: coupon rgb(1,22,16) vs source rgb(252,252,252); right promo
      rgb(14,19,29) vs rgb(248,248,248) — both exact complements, while all 586
      `<img>` elements were already correct. That is the "some photos are
      inverted" signature.
- [x] Guards: area >= 10,000 px² (icons/sprites keep dark treatment), repeating
      tile at natural size excluded (plates are meant to invert), gradients
      skipped, nested markers skipped, media inside a restored element set back
      to `filter: none` so it is not inverted a third time.
- [x] Verified: 4 elements marked, all `filter: invert(1)`, 0 small elements
      wrongly marked, 1.0.10 on every registered unpacked path.

### Open
- [ ] Pixel A/B for all marked elements. Two clips returned blank white in the
      harness (scrolled content), so only coupon and national-floor have clean
      pixel proof (d(true) 40 / 23 against d(neg) 707 / 326).
- [ ] CSS gradients still stay inverted — light gradient headers are not restored.

## 2026-11-05 — 1.0.9: repaint engine for image-heavy sites + tile plates

### Done
- [x] Second engine (`cr-repaint`): dark canvas + measurement-driven surface
      repaint, no CSS filter at all, media never recoloured. Needed because
      colour-wheel inversion turned a light-blue catalogue into brown and
      filtered all 104 garments.
- [x] Ink legibility by WCAG contrast against the real backdrop (was absolute
      luminance, which passed a saturated blue sitting at 2.89:1).
- [x] Stopped trusting `data-cr-ink` markers for idempotency — the app rewrote
      inline styles, markers survived, elements were skipped forever.
- [x] Only text-owning elements get a colour written (37,732 → 9,670 writes on
      the test page).
- [x] 1.0.9: light flat background-image plates are fetched, decoded, downsampled
      and cleared only when near-uniform AND light — jQuery UI header bars were
      painting opaque cyan over a background we had already darkened.
- [x] `scripts/package.py` now copies each build into every registered unpacked
      path; `scripts/loaded-ext-paths.py` reads them out of Secure Preferences;
      `scripts/verify-release.py` checks archive shape before release.

### Open
- [ ] AMO signing of 1.0.9: upload `dist/DarkMode-1.0.9.xpi`, notes ready in
      `amo-release-notes-1.0.9.md`. `signed/` still holds **1.0.3** — the Zen /
      Firefox distributed copy is three releases behind until this is done.
- [ ] Retire the duplicate unpacked entries in Brave (keep one). Each is a
      separate extension with its own "Always dark on <host>" setting.
- [ ] Delete `D:\Programs\DarkMode\DarkMode` — not registered by any browser.
- [ ] Generalise plate handling beyond flat tiles: CSS gradients are skipped
      entirely, so a light gradient header still stays light.

## 2026-09-04 — Kickoff (v0.1.0)

### Done
- [x] MV3 scaffold: manifest (storage + activeTab), background (allowlist in
      sync storage), content (document_start auto-apply for remembered hosts,
      popup-driven toggle), filter-inversion engine + media reversion
- [x] Popup: Darken/Lighten now + "Always dark on <host>" remember toggle
- [x] Local repo init + README + this tracker

### Next
- [ ] Mike test #1: foxglove.dev — Load unpacked, click icon, verify dark;
      tick "Always dark", reload, verify auto-dark (no flash)
- [ ] Test pass on a normal site (e.g. a news page) — ensure images look
      natural and toggle-back is clean
- [ ] Per-site engine mode (filter vs gentle) if Foxglove needs refinement —
      e.g. if inversion breaks fixed headers badly, add an element-override
      mode keyed per host
- [ ] Icons (16/32/48/128) so the toolbar shows a moon instead of the puzzle
- [ ] Push to `DarkSky7/DarkMode` (remote created; deploy key pending Mike)

### Open questions
- [ ] Should "Darken now" ALSO offer remember in one click (checkbox default)?
      Current: separate explicit opt-in (per the behavior contract).
