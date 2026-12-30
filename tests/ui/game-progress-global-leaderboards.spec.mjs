import { expect, test } from "./deterministic.mjs";
import { breakpointPair, REVIEW_VIEWPORT } from "./helpers/rendered-site.mjs";

const viewports = Object.freeze([
  REVIEW_VIEWPORT.mobile,
  ...breakpointPair("the leaderboard column breakpoint", { below: 639, above: 641, height: 900 }),
  REVIEW_VIEWPORT.tablet,
  REVIEW_VIEWPORT.desktop,
  REVIEW_VIEWPORT.wide,
]);

const games = Object.freeze([
  {
    icon: "assets/app-icons/ico/minesweeper.ico",
    label: "Minesweeper",
    slug: "minesweeper",
  },
  {
    icon: "assets/app-icons/ico/game_solitaire.ico",
    label: "Solitaire",
    slug: "solitaire",
  },
  { icon: "assets/snake-assets/snake-logo.png", label: "Snake", slug: "snake" },
  { icon: "assets/app-icons/ico/calendar2.ico", label: "Sudoku", slug: "sudoku" },
]);

for (const viewport of viewports) {
  test(`Game Progress global leaderboard launchers work at ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      Math.random = () => 0.999999;
    });
    await page.goto("/home.html");
    await page.locator('.taskbar-icon[data-app="game-progress"]').click();

    const app = page.locator("#game-progress-window");
    const panel = app.locator(".game-progress-global-leaderboard-list");
    await expect(app.getByRole("heading", { name: "Global Leaderboards" })).toBeVisible();
    await expect(panel).toBeVisible();
    await expect(panel.locator("button")).toHaveCount(4);
    for (const game of games) {
      const launcher = app.getByRole("button", {
        name: `Open ${game.label} global leaderboard`,
      });
      await expect(launcher).toBeVisible();
      await expect(launcher).toBeEnabled();
      await expect(launcher.locator("img")).toHaveAttribute("src", game.icon);
    }

    const layout = await panel.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const buttons = Array.from(element.querySelectorAll("button"));
      return {
        backgroundColor: getComputedStyle(element).backgroundColor,
        buttonsFit: buttons.every((button) => {
          const buttonRect = button.getBoundingClientRect();
          return (
            buttonRect.left >= rect.left &&
            buttonRect.right <= rect.right &&
            buttonRect.top >= rect.top &&
            buttonRect.bottom <= rect.bottom
          );
        }),
        documentOverflows: document.documentElement.scrollWidth > window.innerWidth,
        panelOverflows: element.scrollWidth > element.clientWidth,
      };
    });
    expect(layout.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(layout.buttonsFit).toBe(true);
    expect(layout.documentOverflows).toBe(false);
    expect(layout.panelOverflows).toBe(false);

    for (const game of games) {
      const launcher = app.getByRole("button", {
        name: `Open ${game.label} global leaderboard`,
      });
      await expect(launcher).toBeVisible();
      await launcher.click();

      const leaderboard = page.locator(`#game-stats-window-${game.slug}`);
      await expect(leaderboard).toBeVisible();
      await expect(leaderboard.locator("[data-game-stats-title]")).toContainText(
        `${game.label} Stats`,
      );
      for (const otherGame of games.filter((candidate) => candidate.slug !== game.slug)) {
        await expect(page.locator(`#game-stats-window-${otherGame.slug}`)).toBeHidden();
      }
      // The window is moved into the viewport a frame after its opening animation
      // ends. A press that spans that move releases off the button and closes nothing.
      await expect
        .poll(() =>
          leaderboard.evaluate(
            (element) =>
              !element.classList.contains("is-opening") &&
              element.dataset.gameStatsViewportClampScheduled !== "true",
          ),
        )
        .toBe(true);
      await leaderboard.locator(`[data-close="game-stats-${game.slug}"]`).click();
      await expect(leaderboard).toBeHidden();
    }

    const minesweeperLauncher = app.getByRole("button", {
      name: "Open Minesweeper global leaderboard",
    });
    await minesweeperLauncher.focus();
    await expect(minesweeperLauncher).toBeFocused();
    await page.keyboard.press("Enter");
    const minesweeperLeaderboard = page.locator("#game-stats-window-minesweeper");
    await expect(minesweeperLeaderboard).toBeVisible();
    await minesweeperLeaderboard.locator('[data-close="game-stats-minesweeper"]').click();
    await expect(minesweeperLeaderboard).toBeHidden();

    await app.locator('.selector-item[data-view="game-progress-minesweeper"]').click();
    await expect(panel).toBeHidden();
  });
}
