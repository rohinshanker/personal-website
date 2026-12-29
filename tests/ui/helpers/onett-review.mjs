import { readFile } from "node:fs/promises";
import { onettBreaks } from "../../helpers/onett-mutations.mjs";
import { replaceOnce } from "./home-script-routes.mjs";

// Dormant in normal runs. Each named fault must make its matching regression fail.
export const installOnettBreak = async (page) => {
  const name = process.env.ONETT_BREAK;

  if (!name) return;
  const edit = onettBreaks[name];
  if (!edit) throw new Error(`Unknown ONETT_BREAK: ${name}`);
  const [file, marker, replacement] = edit;
  const source = await readFile(
    new URL(`../../../scripts/home/${file}.js`, import.meta.url),
    "utf8",
  );
  await page.route(`**/scripts/home/${file}.js?*`, (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: replaceOnce(source, marker, replacement),
    }),
  );
};

// Pause before the event; no timestamp transported from a running clock can go stale.
export const freezeOnettClock = async (page) => {
  await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2030-01-02T00:00:00Z"));
};

const STEP_MS = 32;

/**
 * True while a Web Animation with an end is running. The page clock does not
 * drive those: the shake, a carried icon and a dust grain keep real time.
 */
const hasRealTimeAnimation = () =>
  document
    .getAnimations()
    .some(
      (animation) =>
        animation.playState === "running" &&
        Number.isFinite(animation.effect.getComputedTiming().endTime),
    );

/**
 * Advances the frozen page clock one frame at a time until `predicate` holds.
 *
 * While a finite animation runs, a step takes as long in real time as it
 * advances the clock, so the two finish in the order they would on the live
 * site and `limit` is never spent waiting for an animation the clock cannot
 * move. Between animations the clock runs as fast as the page answers.
 *
 * @param {import("@playwright/test").Page} page
 * @param {(arg: unknown) => unknown} predicate evaluated in the page each step.
 * @param {unknown} [arg] passed to `predicate`.
 * @param {number} [limit] page-clock milliseconds to spend before failing.
 * @returns {Promise<unknown>} the first truthy value `predicate` returns.
 */
export const advanceOnettUntil = async (page, predicate, arg, limit = 60000) => {
  for (let elapsed = 0; elapsed < limit; elapsed += STEP_MS) {
    const value = await page.evaluate(predicate, arg);
    if (value) return value;
    const stepStarted = performance.now();
    await page.clock.fastForward(STEP_MS);
    if (await page.evaluate(hasRealTimeAnimation)) {
      const remaining = STEP_MS - (performance.now() - stepStarted);
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
    }
  }
  throw new Error("Onett virtual-time condition did not settle");
};
