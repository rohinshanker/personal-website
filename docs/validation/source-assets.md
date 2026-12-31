# Source Assets and Runtime Files

- Purpose: Keep editable originals available without packaging unused source files into the public site.
- Scope: `docs/assets-src/`, deployed derivatives/fonts, accompanying notices, regeneration references and the Pages package.
- Last verified: 2026-10-18

## Location contract

`docs/assets-src/` preserves originals and working files with their useful directory context. Pages packages only `assets/`, `styles/`, the public routes, `scripts/home/` and the listed root files; it excludes `docs/`. Do not add an archive path to shipped HTML/CSS/JS. An archive file that becomes public needs an intentional runtime asset and updated references.

Keep full-quality modeling media deployed. The live calendar uses `jan.jpg`, `mar-standstill.jpg` and `apr-sonder-lb2.jpg` under `assets/calendar-pics/`; the unused originals were deleted with the owner's per-file approval on 2026-10-18, so no calendar archive exists under `docs/assets-src/`.

## Runtime asset naming

New and renamed files under `assets/` use lowercase kebab-case directory and
file names with lowercase extensions: no spaces, underscores or case-only
differences. Folders and files that predate the 2026-10-18 rename and contain no
spaces keep their names until someone has a reason to touch them, for example
the Windows icon library under `assets/app-icons/ico/`, `assets/minesweeper_assets/`,
the MS Sans Serif web fonts, and the `saturn-LA-*` modeling shoots.
Split run-together words when the meaning is certain from the code that uses the
file (`chinese-new-year.gif`, `fourth-of-july.gif`), and name holiday art after
its occasion rather than an abbreviation (`international-womens-day.gif`).
Modeling photos keep their shoot folder and ordered number (`7.jpg`,
`IMG_0330.jpg`) because the sequence is the useful identity. Proper-noun
folders that the Study Resources explorer shows as names (`Yale/`) keep their
display casing.

A rename moves the file with `git mv` (a case-only change goes through a
temporary name on macOS), keeps its blob hash, and updates every reference
form together: raw and `%20`-encoded paths, relative CSS `url()`s, regex-escaped
paths in tests, names that code assembles (the cursor runtime's
`LEGACY_CURSOR_NAMES`, the media optimizer's `SOURCES`, `data-loop-video` keys),
and the cache token of every changed served file (bump `scripts/home/core/resources.js`
and regenerate the game-build token when it changes). The archive under
`docs/assets-src/` keeps its original names.

## Regeneration inputs

| Preserved source | Deployed output |
| --- | --- |
| `docs/assets-src/bio-pic.jpeg` | `assets/optimized/bio-pic-720.jpg` |
| `docs/assets-src/background.jpg` | `assets/optimized/background-2200.jpg`. The owner compared a 1600 px / 49 KB WebP against this 352 KB JPEG on real Home renders and chose to keep the JPEG (2026-10-18); do not re-propose a smaller or lossier background without a new owner request. |
| `docs/assets-src/mountain-and-sky.png` (1536×1024 Red Star OS wallpaper) | `assets/mountain-and-sky.png` (2304×1024), built by `docs/assets-src/widen-mountain-and-sky.py` (`--check` verifies the deployed pixels). Sky and rays stay pixel-identical, the flat sky is mirror-tiled to the right and only the mountain band is stretched sideways with nearest-neighbour, so 6 px blocks become 9 px. The owner chose this width over a taller band and an added foreground ridge, which looked sharper than the original (2026-11-14). The loader frames it `left bottom / cover`. |
| `docs/assets-src/creative-work/matrix-v1-screensaver/matrix-default.gif` | `assets/creative-work/matrix-v1-screensaver/matrix-default.webp` at 480×270. The 50 frames loop every five seconds. |
| `docs/assets-src/creative-work/lp-photo.png` | `assets/optimized/lp-photo-1600.jpg` |
| `docs/assets-src/minesweeper_assets/YOU-LOSE.png` | `assets/optimized/minesweeper-you-lose-640.png` |
| `docs/assets-src/random-events/wikipedia/wikipedia-logo-v2.svg` | `assets/random-events/wikipedia/wikipedia-logo-48.png` and `wikipedia-logo-96.png`, the alert's icon at one and two device pixels. CC BY-SA 3.0: keep the Credits entry that carries the attribution in that folder's `SOURCE.md`. |
| `docs/assets-src/random-events/onett/melee-onett-black-van-frame.jpg`, `melee-onett-warning-marker-frame.jpg` and `melee-onett-warning-arrow-1.png` to `-3.png` | `assets/random-events/onett/van-nose-left.png`, `van-nose-right.png`, `warning-marker.svg` and `warning-arrow.svg`, written by that folder's `build-art.mjs`, which also synthesises `horn.wav` (`--check` compares the deployed files). Game pictures owned by Nintendo and HAL Laboratory with no licence, chosen by the owner: keep the Credits entries described in that folder's `SOURCE.md`. |
| `docs/assets-src/random-events/onett/brawl-onett-stage-sounds-source.webm` | `assets/random-events/onett/engine.mp3`, cut and levelled by that folder's `build-sound.mjs` (`--check` compares the encoded bytes). A game recording with no licence, chosen by the owner: keep its Credits entry. |
| `docs/assets-src/random-events/scouts/` nine character sheets (`annie`, `armin`, `christa`, `eren`, `erwin`, `hange`, `levi`, `mikasa`, `reiner`) | Byte-identical copies under `assets/random-events/scouts/`, drawn by the wall-breach scene from the rectangles in `scripts/home/events/scout-art.js`, and nine `-idle.png` strips for the Credits window, written by that folder's `build-idle-strips.mjs` (`--check` compares the deployed pixels in local headless Chromium). Game sprites from Senran no Samurai Kingdom with no licence, downloaded and chosen by the owner: keep the nine Credits entries described in that folder's `SOURCE.md`. |
| `docs/assets-src/modeling-icons/saturn-icon.png` and `saturn-icon-clear.png` | `assets/optimized/saturn-icon-96.png`; preserve its deployed transparency/crop when selecting a source variant. |
| `docs/assets-src/solitaire-cards/*.aseprite` | Editable card artwork; deployed card files retain their existing paths. |
| `docs/assets-src/fonts/src/ms-sans-serif/` | `assets/fonts/converted/ms_sans_serif.woff` and `.woff2` |
| `docs/assets-src/fonts/src/ms-sans-serif-bold/` | `assets/fonts/converted/ms_sans_serif_bold.woff` and `.woff2` |
| `docs/assets-src/fonts/src/digital-7/digital-7.ttf` | Byte-identical `assets/fonts/converted/digital-7/digital-7.ttf` |
| `docs/assets-src/random-events/minesweeper/roblox-rocket-explosion-source.webm` | `assets/random-events/minesweeper/rocket-explosion.mp3`, trimmed and levelled by the `ffmpeg` command in that folder's `SOURCE.md`. |

Preserve output dimensions, orientation, transparency and visible appearance when regenerating. Review a real render before replacing an output. `scripts/optimize-media.mjs` separately owns its explicit animated-media manifest and does not regenerate these still images/fonts.

Keep each font family's original readme/license files in the source archive and accompanying runtime notices in `assets/fonts/converted/<family>/`. The Digital-7 runtime font uses the preserved bytes directly. Its CSS URL belongs in `styles/home/base.css`; update Home and entry-prewarm cache tokens together when that stylesheet changes. Upstream `style.css` and the existing MS Sans Serif WOFF paths stay intact.

`.gitattributes` preserves archived/runtime font bytes without line-ending conversion. Only the two copies of the upstream Digital-7 notice are exempt from whitespace checking because their original CRLF/spacing is retained; authored source checks remain unchanged.

## Validation

Before preserving/renaming a source, check exact paths, basenames, encoded URLs, dynamic manifests and non-shipped regeneration dependencies:

```bash
node docs/validation/assets/audit-assets.mjs . > /tmp/source-assets-audit.json
node --test tests/asset-references.test.mjs tests/optimized-media-references.test.mjs tests/entry-point-cache-tokens.test.mjs
npm run media:check
npm run app-icons:check
npm run study-resources:check
```

Compare every moved file's SHA-256 before/after; preserve all bytes and notices. Verify an actual Pages package contains required runtime assets and excludes `docs/assets-src/`. Load the real Home route with enforced request/runtime diagnostics after a runtime path change, and confirm Digital-7 resolves and renders. Run relevant browser/visual gates for changed appearance; do not replace baselines for a preservation-only move.
