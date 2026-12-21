import { replaceOnce, routeHomeScript } from "./home-script-routes.mjs";

/** Observe the real scheduler and retain only one natural candidate for this test. */
export async function installMotionSchedulerProbe(page) {
  await routeHomeScript(page, "eventRuntime", (source) =>
    replaceOnce(
      source,
      "window.homeEventRuntime = Object.freeze({",
      `const motionProbe = { calls: [], runs: 0 };
window.__motionProbe = {
  triggers: Object.keys(STANDARD_RANDOM_EVENT_PROBABILITIES),
  state: () => ({ calls: motionProbe.calls, runs: motionProbe.runs,
    clicks: generalRandomEventClickCount, idleTimer: randomEventIdleTimer,
    dwellApp: activeAppDwellWindow?.getAttribute("data-app-window") || null,
    dwellTimer: activeAppDwellTimer, dwellStarted: activeAppDwellStartedAt }),
};
window.homeActivation.runAfterHomeReady(() => {
  const original = randomEventDefinitions.splice(0);
  registerRandomEvent({ id: "motion-natural-probe", probability: 1,
    probabilities: { motionNatural: 1 },
    canTrigger: ({ triggerName, detail }) => {
      motionProbe.calls.push({ triggerName, appId: detail.appId || null });
      return triggerName === "motionNatural";
    },
    run: () => { motionProbe.runs += 1; },
  });
  window.__motionProbe.restore = () => randomEventDefinitions.splice(0, randomEventDefinitions.length, ...original);
  Math.random = () => 0;
});
window.homeEventRuntime = Object.freeze({`,
    ),
  );
}

/**
 * Focus came back to the named target, in view, and the taskbar strip never scrolled for it.
 * `target` is "launcher" (a Site Settings launcher) or "start" (the Start button).
 */
export async function expectVisibleFocusReturn(page, expect, target) {
  const state = await page.evaluate(() => {
    const active = document.activeElement;
    const box = active.getBoundingClientRect();
    return {
      target: active.matches('[data-app="cursor"]')
        ? "launcher"
        : active.matches(".start-button")
          ? "start"
          : active.tagName,
      visible:
        box.width > 0 &&
        box.height > 0 &&
        active.contains(
          document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
        ),
      taskbarScroll: document.querySelector(".taskbar-apps").scrollLeft,
    };
  });
  expect(state).toEqual({ target, visible: true, taskbarScroll: 0 });
}
