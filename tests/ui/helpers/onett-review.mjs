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
export const advanceOnettUntil = async (page, predicate, arg, limit = 60000) => {
  for (let elapsed = 0; elapsed < limit; elapsed += 32) {
    const value = await page.evaluate(predicate, arg);
    if (value) return value;
    await page.clock.fastForward(32);
  }
  throw new Error("Onett virtual-time condition did not settle");
};
