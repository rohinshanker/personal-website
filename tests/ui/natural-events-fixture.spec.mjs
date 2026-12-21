import { expect, test } from "./deterministic.mjs";

const boot = async (page) => {
  await page.clock.setFixedTime(new Date("2026-12-24T12:00:00"));
  await page.goto("/home.html");
  await page.evaluate(() => {
    Math.random = () => 0;
    const about = document.getElementById("about-window");
    about.classList.add("is-hidden");
    about.classList.remove("is-opening", "is-closing");
  });
};

// Narrow selection, but retain the real activity observer, probability gates,
// scheduling delay, pending set and callback execution.
const triggerProbe = (page) =>
  page.evaluate(() => {
    const runtime = window.homeEventRuntime;
    const original = runtime.randomEventDefinitions.slice();
    window.__naturalProbeRuns = 0;
    runtime.registerRandomEvent({
      id: "fixture-natural-probe",
      probability: 1,
      run: () => {
        window.__naturalProbeRuns += 1;
      },
    });
    const probe = runtime.randomEventDefinitions.at(-1);
    runtime.randomEventDefinitions.splice(0, runtime.randomEventDefinitions.length, probe);
    try {
      const handled = Array.from({ length: 20 }, () =>
        window.homeActivity.notifyActivity("windowOpen", { appId: "about" }),
      );
      return {
        handled: handled.filter(Boolean).length,
        pending: runtime.randomEventPendingDefinitions.size,
      };
    } finally {
      runtime.randomEventDefinitions.splice(0, runtime.randomEventDefinitions.length, ...original);
    }
  });

test("the default fixture pauses repeated natural activity before Admin loads", async ({
  page,
}) => {
  await boot(page);
  expect(await triggerProbe(page)).toEqual({ handled: 0, pending: 0 });
});

test("the default fixture prevents Thursday Calendar fallback", async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    // No eligible candidate: Calendar must reach the real Thursday fallback
    // if the fixture's pause is removed, even with Math.random pinned to zero.
    window.homeEventRuntime.randomEventDefinitions.splice(0);
    window.homeCalendar.openCalendar();
  });
  expect(await page.locator("#feliz-jueves-window").isVisible()).toBe(false);
});

test("the default fixture prevents a natural desktop intro launch", async ({ page }) => {
  await boot(page);
  const states = await page.evaluate(() => {
    const launches = [];
    window.addEventListener("intro-event-state", (event) => launches.push(event.detail.id));
    document.getElementById("about-app-desktop").click();
    return { active: window.IntroEvents.activeId, launches };
  });
  expect(states).toEqual({ active: null, launches: [] });
  await expect(page.locator("#about-window")).toBeVisible();
});

test.describe("explicit event opt-in", () => {
  test.use({ naturalRandomEvents: true });

  test("natural activity schedules and executes through the real scheduler", async ({ page }) => {
    await boot(page);
    expect(await triggerProbe(page)).toEqual({ handled: 1, pending: 1 });
    await expect.poll(() => page.evaluate(() => window.__naturalProbeRuns)).toBe(1);
  });

  test("production forced-Start isolation still holds with natural events enabled", async ({
    page,
  }) => {
    await boot(page);
    const forced = await page.evaluate(() =>
      window.homeEventRuntime.randomEventDefinitions
        .filter((event) => event.forceOnStart)
        .map((event) => event.id),
    );
    expect(forced).toEqual([]);
  });
});
