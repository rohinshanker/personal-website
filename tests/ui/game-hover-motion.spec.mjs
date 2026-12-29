import { expect, test } from "./deterministic.mjs";
import { routeHomeScript } from "./helpers/home-script-routes.mjs";
import {
  openApp,
  openHomeDesktop,
  openSudokuBoard,
  REVIEW_VIEWPORTS,
} from "./helpers/rendered-site.mjs";

for (const viewport of REVIEW_VIEWPORTS) {
  test(`game tooltips stay bounded and cache movement measurements at ${viewport.name}`, async ({
    page,
  }) => {
    await openHomeDesktop(page, viewport);
    await openApp(page, "solitaire");
    await expect(page.locator(".sol-card:not(.is-face-down)").first()).toBeVisible();
    await page.locator(".sol-tableau-col .sol-card:not(.is-face-down)").first().hover();
    await expect(page.locator(".sol-tableau-tooltip.is-visible")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("solitaire-hover.png") });
    await openSudokuBoard(page);
    const results = await page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      const pairs = [
        [
          document.querySelector(".sol-tableau-col .sol-card:not(.is-face-down)"),
          document.querySelector(".sol-tableau-tooltip"),
        ],
        [
          document.querySelector("#sudoku-note-toggle"),
          document.querySelector("#sudoku-note-tooltip"),
        ],
      ];
      const results = [];
      for (const [target, tooltip] of pairs) {
        const move = (x, y) =>
          target.dispatchEvent(
            new PointerEvent("pointermove", {
              bubbles: true,
              clientX: x,
              clientY: y,
              pointerType: "mouse",
            }),
          );
        move(innerWidth - 1, innerHeight - 1);
        await frame();
        await frame();
        let reads = 0;
        const original = tooltip.getBoundingClientRect.bind(tooltip);
        tooltip.getBoundingClientRect = () => {
          reads += 1;
          return original();
        };
        for (let i = 0; i < 20; i += 1) move(innerWidth - i, innerHeight - i);
        const cachedReads = reads;
        tooltip.style.fontSize = "40px";
        await frame();
        await frame();
        // ResizeObserver runs after layout, which can follow the rAF callbacks.
        let rect = original();
        for (
          let attempt = 0;
          attempt < 10 && (rect.right > innerWidth - 3.5 || rect.bottom > innerHeight - 3.5);
          attempt += 1
        ) {
          await frame();
          rect = original();
        }
        results.push({
          cachedReads,
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: innerWidth,
          height: innerHeight,
        });
        tooltip.getBoundingClientRect = original;
        tooltip.style.fontSize = "";
        if (target.id !== "sudoku-note-toggle")
          target.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }));
      }
      return results;
    });
    for (const result of results) {
      expect(result.cachedReads).toBe(0);
      expect(result.left).toBeGreaterThanOrEqual(4);
      expect(result.top).toBeGreaterThanOrEqual(4);
      expect(result.right, JSON.stringify(results)).toBeLessThanOrEqual(result.width - 3.5);
      expect(result.bottom).toBeLessThanOrEqual(result.height - 3.5);
    }
    await page.screenshot({ path: test.info().outputPath("hover.png") });
    await page.locator("#sudoku-note-toggle").dispatchEvent("pointerleave");
    await expect(
      page.locator(".sol-tableau-tooltip.is-visible, .sudoku-key-tooltip.is-visible"),
    ).toHaveCount(0);
  });
}

test("fish translate across the aquarium in both directions with the original motion curve", async ({
  page,
}) => {
  await routeHomeScript(page, "sudoku", (source) =>
    source.replace(/\n\}\)\(\);\s*$/, "\nwindow.__createFish = createSudokuFishElement;\n})();"),
  );
  await openHomeDesktop(page, { width: 1280, height: 800 });
  await openSudokuBoard(page);
  const samples = await page.evaluate(() => {
    const layer = document.querySelector("#sudoku-aquarium-layer");
    const output = [];
    for (const width of [280, 600]) {
      layer.style.width = `${width}px`;
      for (const direction of [1, -1]) {
        const fish = window.__createFish({
          depth: "mid",
          type: "clown",
          top: 50,
          size: 42,
          opacity: 0.5,
          blur: 0,
          saturate: 1,
          duration: 10000,
          delay: 0,
          direction,
        });
        layer.append(fish);
        const animation = fish.getAnimations()[0];
        animation.pause();
        const frames = animation.effect.getKeyframes();
        for (const progress of [0, 0.1, 0.52, 0.88, 1]) {
          animation.currentTime = progress * 10000;
          const style = getComputedStyle(fish);
          const matrix = new DOMMatrixReadOnly(style.transform);
          output.push({
            width,
            direction,
            progress,
            x: matrix.m41,
            scale: Math.abs(matrix.m11),
            opacity: Number(style.opacity),
            left: style.left,
            hasLeftKeyframes: frames.some((frame) => "left" in frame),
          });
          if (progress === 0.52) {
            layer.style.width = `${width + 50}px`;
            output.push({
              ...output.at(-1),
              width: width + 50,
              x: new DOMMatrixReadOnly(getComputedStyle(fish).transform).m41,
            });
            layer.style.width = `${width}px`;
          }
        }
        fish.dispatchEvent(new Event("animationend"));
        if (fish.isConnected) throw new Error("Finished fish was not removed");
      }
    }
    return output;
  });
  for (const sample of samples) {
    const fraction =
      sample.direction === 1 ? -0.22 + 1.44 * sample.progress : 1.22 - 1.44 * sample.progress;
    expect(sample.x).toBeCloseTo(fraction * sample.width, 2);
    expect(sample.left).toBe("0px");
    expect(sample.hasLeftKeyframes).toBe(false);
    if (sample.progress === 0 || sample.progress === 1) expect(sample.opacity).toBe(0);
    else expect(sample.opacity).toBe(0.5);
    if (sample.progress === 0.52) expect(sample.scale).toBeCloseTo(1.02, 4);
  }
});
