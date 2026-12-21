import assert from "node:assert/strict";
import test from "node:test";

import {
  assertStandardDeal,
  attemptCap,
  buildDeal,
  generationNodeBudget,
  homeSource,
  measureGeneration,
  nodeBudget,
  replaySolution,
  seededRandom,
  sourceSection,
} from "./helpers/solitaire-deals.mjs";

const smokeDeal = buildDeal(seededRandom(0));

test("Solitaire creates a complete standard random deal", () => {
  assertStandardDeal(smokeDeal);
  assert.equal(nodeBudget, 12_000);
  assert.equal(generationNodeBudget, 40_000);
  assert.equal(attemptCap, 12);
});

test("a verified Solitaire solution replays through independent rules", () => {
  assert.equal(smokeDeal.verified, true);
  replaySolution(smokeDeal, smokeDeal.solution);
});

test("Solitaire generation is deterministic", () => {
  assert.deepEqual(buildDeal(seededRandom(0)), smokeDeal);
});

test("exhausted Solitaire generation returns a bounded standard fallback", () => {
  const { deal, draws, samples } = measureGeneration(() => 0);
  assertStandardDeal(deal);
  assert.equal(deal.verified, false);
  assert.equal(deal.solution, null);
  assert.ok(draws > 0 && draws <= 12 * 51);
  assert.ok(samples.length > 0);
  for (const { nodes, total } of samples) {
    assert.ok(nodes <= 12_000, "each solver search respects its node budget");
    assert.ok(total <= 40_000, "generation respects its shared node budget");
  }
  // A solver that always rejects without spending nodes reaches the attempt cap.
  const exhausted = measureGeneration(() => 0, { exhaustAttempts: true });
  assert.equal(exhausted.draws, 12 * 51);
  assert.equal(exhausted.deal.verified, false);
});

test("local fallback installs only the generated stock and tableau", () => {
  const newGameSource = sourceSection("const solFinishDeal =", "const solNewGame =");
  assert.match(newGameSource, /const deal = solBuildWinnableDeal\(\);/);
  assert.match(newGameSource, /solState\.stock = deal\.stock;/);
  assert.match(newGameSource, /solState\.tableau = deal\.tableau;/);
  assert.doesNotMatch(newGameSource, /deal\.(solution|verified)/);
});

test("Solitaire rules state the solver check and unlimited redeals", () => {
  assert.match(
    homeSource,
    /Every new deal is a random shuffle that a built-in solver has checked for at least one winning path with draw-one stock and unlimited redeals\./,
  );
  assert.match(homeSource, /You can redeal as often as needed\./);
});
