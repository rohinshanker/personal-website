# Scout sprite sheets

Five character sheets from the mobile game Senran no Samurai Kingdom (JPN),
"Characters - Attack on Titan": `armin.png`, `eren.png`, `erwin.png`,
`levi.png`, `mikasa.png`.

- Source: The Spriters Resource, <https://www.spriters-resource.com/mobile/senransamuraikingdom/>.
- Downloaded by the owner on 2026-12-10 and copied here unchanged; only the
  file names were shortened. The art belongs to its rights holders. The owner
  chose to use it for the wall-breach random event and to credit it in the
  Credits window.
- Sheets are 1000 px wide (`erwin.png` 1000 × 460, the others 1000 × 400)
  with loosely gridded frames on a transparent background, facing right.

SHA-256:

```
8fc4060aa69066d4380098c38e6c76cfbdf03d592b6f2fee3be2e633af9768cc  armin.png
c1bb98d5d8cb25d7c4ea00b124330f3dc34efb244e29e660d5b3f62df8a430eb  eren.png
6112738c701c720dd701fc6b1ae4fde1b06e40e94c464fd82edb5468d84b4d48  erwin.png
40fbd317870fe4a3173c7dae29093af7c58f522ae9016445d559797cedce148f  levi.png
e72891edd70799592c1e7c167000e659da4fb1826202e64745b10f5041cc8fc9  mikasa.png
```

## Four additional owner downloads, 2026-12-11

Christa, Annie, Reiner and Hange are from the same game and source link above.
The owner downloaded them and chose them for this local draft, with the same
Credits-window attribution. Source and runtime copies have identical bytes.
No licence grant is inferred. SHA-256:

```
ddc7d950b6c152f0939cceeee3cefc3579a49403db5d69572659fba1e6d4774d  christa.png
fe355932179350d95e4475e3548349f09fe4dca0d4c6efaea77e0e739d0a2d07  annie.png
3a5aef0002be0b95f92557a58cb824cbf9e1250d9913d8fe909724d673a0a995  reiner.png
3c9aa00d89e4cebb9cb67dba40772a529b4777889457b2248f8d52646719136c  hange.png
```

All four use row-three frames 2/3/4/5/7 (one-based) for flight. Christa and
Annie use row-two frames 4/5 for Credits, avoiding their excluded row-one
costumes/Titans. Reiner and Hange use row-one frames 7/8. The new Credits loops
hold each pose 134 ms. Exact measured rectangles and anchors: `scout-art.js`.

## Regeneration

Measured rectangles: `scripts/home/events/scout-art.js`. Run
`node docs/assets-src/random-events/scouts/build-idle-strips.mjs --check`
to compare all nine idle strips against regenerated pixels in local headless
Chromium. Omit `--check` to write the runtime strips.
