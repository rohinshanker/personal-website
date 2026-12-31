# A_modeling-image-loading__20261224 — Active

- Scope: Image and clip loading on `/modeling/` and in the Home Modeling window, on local branch `modeling/responsive-images` in the worktree `/Users/Rohin/Desktop/coding_stuff/.worktrees/modeling-image-loading`, based on `origin/main` 4151052b.
- Status: active
- Opened: 2026-12-24
- Updated: 2026-12-30
- Current State: The owner reported on 2026-12-24 that on his phone over his current wifi, `/modeling/` photos stay on the hourglass, and the full-screen view shows the photo still under it. Fixed in `66e3e407`: fingerprinted WebP display versions of every photo, preview-first loading on `/modeling/` with only the selected slide upgrading, a viewer that opens on the slide's shown version, and Home's Modeling window on the versions. Live since 2026-12-30, with release run 52890609630 of `de9cd8cd`. Clips and the calendar's nine modeling photos are unchanged. This ticket was written by an agent and has not been reviewed by the owner.
- Verification: `npm test` 1495/1495; `biome ci` clean; `modeling:media:check`, `media:check` and the game integrity check pass, with the game hash unchanged. The full browser suite gave 902 passed and 3 failed: `earthquake` and `solitaire-winnable-deals` passed when rerun alone and do not touch this code, and the new spec's duplicate-fetch assertion was relaxed and passes. Visual baselines 9/9 in Colima. A WebKit 26.5 check at iPhone 13 size showed preview then 960, the viewer with no hourglass, and no original requested. Throttled phone probe at 3 Mbps: the first visible photo's hourglass cleared at 2.7 s, against 18.3 s before. Eight mutations made the new browser spec fail, plus two more for the review fixes. Not verified: a physical iPhone or Android phone.
- Cleanup: The scratch probe, its server and the reviewer agent are already cleaned up. After he has seen the photos load on his phone, delete this ticket and its queue row. The branch `modeling/responsive-images` is archived under `refs/archive/2026-12-30/`; the checkout `/Users/Rohin/Desktop/coding_stuff/.worktrees/modeling-image-loading` still holds it, to be removed by `/Users/Rohin/docs/validation/worktree-removal.md`.

## Cause

Current scheme on `/modeling/` (`modeling/script.js`):

- Every slide renders with `data-src` set to the original file. A carousel activates when it is within half a viewport (`IntersectionObserver`, `rootMargin: 50% 0px`). It then assigns `src` to the current slide and its two neighbours.
- No smaller version of any photo exists. No `srcset`, no derivative and no placeholder: the carousel, the fullscreen viewer and the viewer's next and previous preloads all fetch the original.
- `loadMedia` shows the hourglass and hides it only on the image's `load` event, which fires after the last byte. The hourglass (`.media-loading`) is an opaque white layer over the whole slide, so a partly downloaded photo stays hidden.
- The viewer creates a new `<img>` for the same URL. In the viewer the hourglass is a centred 258×272 box, so the photo shows around it while the shared download continues. That is the "looks loaded but still covered" symptom.
- Clips use `preload="none"`, but `loadMedia` still assigns `src` and calls `load()`, and the hourglass waits for `loadeddata`.
- The Home Modeling window (`scripts/home/features/gallery.js`) also loads originals. After the active shoot, it prewarms the first original of every other shoot.

Weights:

- 203 photos total 273 MB. 155 are under 1 MB, 30 are 1–3 MB, 6 are 3–8 MB and 12 are over 8 MB; the largest is 20.3 MB. All JPEGs are baseline, not progressive.
- The three NHFW shoots that open the page weigh 40–50 MB each. Their photos are 2700×3600 at about 1.8 MB, and up to 4016×4742 at 10.7 MB.
- A phone slot is about 340 CSS px wide.

Probe at 3 Mbps with the cache on: the first visible photo cleared its hourglass after 18.3 s. The second shoot's first photo cleared after 26.3 s, and the third's after 29.8 s. 8.5 MB arrived in 45 s. At 6 Mbps with the cache off, the viewer opened at 12 s showed `naturalWidth 2700` and `complete false` under the hourglass.

## Review

Patch review, 2026-12-24 (same reviewer, two passes). The first pass gave "ship after fixes", with five findings, all fixed:

- the stale `modeling/style.css` token;
- `shown` was committed before the swap loaded, and an upgrade could land after its slide was left;
- a hidden Home gallery could upgrade to the 960 fallback;
- `fetchDecoded` treated a failed decode as success;
- the generated table offers originals, against the "never an original" criterion.

The last one was resolved by keeping those five originals. Each is listed only because its full-width WebP was not smaller: 103–510 KB, 1620 px or less. The criterion now reads "no original unless listed as the photo's largest version". The second pass agreed and found nothing blocking.

Design review: a read-only Codex reviewer (Paseo agent `58bf227d`, gpt-6-astra at xhigh) reviewed the draft on 2026-12-24 and left the tree unchanged. Verdict: proceed after tightening eight points. All of them are adopted below:

- stale-completion tokens;
- a fixed viewer box;
- every Home Modeling preload moving to the derivatives;
- an encoder-free check with output hashes and recipe;
- fingerprinted names;
- clips left out of this change;
- normalised names with collisions rejected;
- realistic fixtures plus WebKit.

## Design (revised after review)

### Derivatives

- `scripts/build-modeling-media.mjs` (`npm run modeling:media`, local only; it needs cwebp).
  - For every photo in the shared shoot data, it writes WebP files with `cwebp -q 78 -m 6 -metadata icc -resize <w> 0`. Widths are 480, 960, 1600 and 2400 below the source width, plus the source width itself when that is 2400 or less.
  - When the full-width re-encode is not smaller than the original, the original is listed as the largest choice instead.
  - Output names are normalised to lowercase kebab-case and carry an 8-digit fingerprint of their own bytes: `assets/optimized/modeling/<folder>/<stem>-<w>-<hash>.webp`. Name collisions fail the build. Unchanged sources are not re-encoded.
- `assets/optimized/modeling/manifest.json` records the recipe (version, flags, widths, encoder version). For each source it records the hash, bytes and size; for each output, the file, width, height, hash and bytes.
- The generated `scripts/home/modeling-media-data.js` (`window.rohinModelingMediaData`) holds only each source's size and its width-to-URL list. It is produced deterministically from the manifest.
- `npm run modeling:media:check` (release `verify` job) uses no encoder and no platform tools. It checks:
  - every published photo has an entry, with a matching source hash;
  - the expected width set is derived independently from the source width;
  - every output exists, with a matching hash and byte count, and a width and height read from its WebP header;
  - the recipe is current, there are no orphans, and the data file matches the manifest;
  - no source carries an EXIF orientation other than upright.
- Originals stay deployed unchanged and remain the download control's target. Clips are unchanged.

### Choosing a size

`scripts/home/modeling-media.js` publishes `window.rohinModelingMedia`. It is hand-written and stays outside the game build hash.

- `lookup(source)` returns the entry, or null.
- `preview(entry)` returns the smallest variant.
- `choose(entry, boxWidth, boxHeight, devicePixelRatio)` returns the smallest variant at least as wide as the photo will be drawn, times `min(devicePixelRatio, 2)`, otherwise the largest. The drawn width is `min(boxWidth, boxHeight × width / height)`, never above the source width. A zero or invalid box returns the 960-or-nearest variant.

### Route

- A photo's `src` starts as the preview, and the hourglass hides when the preview loads. The slide records the loaded URL and width.
- Only the selected slide upgrades: its chosen variant loads in a detached `Image` and is decoded, then replaces the slide's `src`. Neighbours keep their preview until selected.
- Load order is the selected slide first, then next, then previous.
- Every load carries a token for its slot. A completion, error or swap whose token is no longer current does nothing.
- If the upgrade fails, the preview stays and no notice appears. If the preview fails, the slide falls back once to the original with the hourglass. If both fail, the existing notice appears.
- Viewer: it opens on the slide's last loaded URL with no hourglass, then upgrades for the stage size. If nothing has loaded yet, it shows the preview with the hourglass. It now has a failure notice.
- The viewer image carries the original's `width` and `height` attributes, and the CSS no longer forces `auto` sizes. Its box stays the same through the upgrade, and a photo is still never enlarged beyond its natural size.
- Next and previous preloads fetch previews only. A source with no entry behaves exactly as today.

### Home Modeling window

Home's gallery displays, preloads (`queueGallerySuccessors` and its refresher) and prewarms the variant chosen for its scroll box. It never loads originals, and keeps its order and cancellation. A resize of the box upgrades the shown photo silently and never downgrades it.

### Tests

- Node: the check passes on the repository and fails on each kind of corruption; `choose` cases; data and helper load order, plus cache-token parity on Home, the entry warm-up list and `/modeling/`.
- Browser (`tests/ui/modeling-image-loading.spec.mjs`, with real derivative files and originals stubbed):
  - no original photo is requested;
  - with the upgrade held, the hourglass is gone and the preview shows;
  - the viewer opened mid-upgrade has no hourglass, and its box is the same before and after the upgrade;
  - rapid navigation with out-of-order replies ends on the right photo;
  - upgrade failure, preview fallback and total failure;
  - downloads still point at originals;
  - Home requests no original photo.
- Existing specs updated as they break. A WebKit run and the throttled probe come before and after the change.
