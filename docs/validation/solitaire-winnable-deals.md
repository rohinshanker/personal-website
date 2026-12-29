# Winnable Solitaire Deals

- Purpose: Check verified Solitaire layouts, randomized stock, session prefetch and local fallback.
- Scope: Solitaire deal generation, draw-one unlimited-redeal rules, solver verification, browser interaction, and game-build integrity.
- Last verified: 2026-12-28

The window’s `beforeOpen` hook reserves the opening tableau’s height and starts one deal. A valid issued deal skips the local solver. An unavailable or invalid issuance uses the bounded search below. Reopening preserves the deal. Reset starts another. Incremental
rendering and solve-plan cache contracts are in [shared-game-layer.md](shared-game-layer.md).

## Verified online deals

The offline builder keeps 1,024 distinct rows of seven face-up ranks. Each has
eight suit variants. For each accepted layout, replay the winning line on both
the original stock and a shuffled stock. With draw-one and unlimited redeals,
each required card still reaches the waste. Only the number of draws changes.
Revisit this proof before changing either stock rule.

The Worker excludes the last ten displayed layout IDs across all suit variants
and independently shuffles the 24 stock cards before committing the full board.
The request never runs the solver. Check the saved initial state and its
commitment against the actual issued order. Verify Reset reuses the reserved
session and starts its clock only after the browser installs its cards.

## Local fallback

`solBuildWinnableDeal` Fisher-Yates shuffles all 52 cards, deals standard
1–7-card tableau columns with only each top card face-up, and leaves 24 cards
face-down in the stock. It then asks `solFindWinningMoves` for a legal winning
line. A verified deal has at least one path to all four King-topped
foundations, although a player can still make choices that lose that path.

The perfect-information solver treats the draw-one, unlimited-redeal
stock/waste cycle as an unordered set because every remaining stock card is
reachable. It uses safe automatic foundation moves, prioritized tableau flips,
sound move pruning, canonical visited-state keys, and depth-first search with a
12,000-node cap per attempt. All attempts also consume a shared 40,000-node
generation allowance, so repeated inconclusive searches cannot accumulate
unbounded synchronous work. Foundation-to-tableau moves are deliberately
omitted, so the solver can reject a winnable shuffle but cannot certify an
illegal win.

Generation rejection-samples up to 12 independent shuffles, stopping early
when the shared allowance is exhausted. If every bounded search is
inconclusive, the last uniform random deal is returned with `verified: false`
and `solution: null`; the old shaped constructive fallback is not used.

## Verification

Run the source proof and real-control browser replay:

```bash
npm run game-stats:catalog:check
node --test tests/issued-game-catalog.test.mjs tests/game-stats-issued-engines.test.mjs \
  tests/game-replay-session.test.mjs tests/solitaire-winnable-deals.test.mjs
npm run test:slow
npx playwright test tests/ui/solitaire-winnable-deals.spec.mjs
```

The fast Node file covers a representative verified deal, independent replay,
determinism, and bounded fallback. The required slow tier covers constant
random boundaries and all 500 seeded streams. Together they
verify all 52 canonical cards, standard tableau and stock shape, determinism,
diversity, random-looking columns, first-shuffle and capped acceptance floors,
the bounded unverified fallback, and every certified move with an independent
draw-one/redeal rules simulator.

The browser replay computes a seeded production deal and solution in Node,
then wins through public stock, card, tableau, and foundation controls. It
reaches four King-topped foundations and verifies move tracking, Undo, Reset,
the victory overlay, session requests, and the responsive matrix at 375×812,
640×900, 641×900, 768×1024, 1280×800, and 1440×900. The replay move limit
counts every solution move plus every stock draw or redeal and matches that
total against the rendered move counter.

For repository-wide validation, run:

```bash
npm test
npm run test:slow
npm run test:ui
```

## Release Integrity

Rebuild the Worker catalog with `node scripts/build-issued-game-catalog.mjs`
when its inputs change. The game-build digest covers the local solver in
`scripts/home/features/solitaire.js` and the browser session adapter. After any deal or gameplay-rule change, regenerate and
verify the public browser and Worker metadata:

```bash
node scripts/update-game-integrity.mjs
npm run game-stats:integrity:check
node --test tests/game-stats-integrity.test.mjs
```

Deploy the rolling-compatible Worker before publishing the matching static
site, then run the release parity checks in `game-stats-backend.md`.
