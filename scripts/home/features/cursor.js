(() => {
  const { isGameStatsManualRefreshInProgress, isGameStatsSyncBusy } = window.homeGameStats;
  const { isSnakeWindowVisible, snakeState } = window.homeSnake;
  const { isSudokuWindowVisible, sudokuApp } = window.homeSudoku;
  const { isSootSpritesVisible, sootSpritesWindow } = window.homeEventSootSprites;
  const { isMcAfeeWindowVisible, mcAfeeDownloadWindow, isMcAfeeDownloadInProgress } =
    window.homeEventPrompts;
  const { runAfterHomeActivation } = window.homeActivation;

  const initCursorSettingsApp = () => {
    const cursorRuntime = window.RohinCursorRuntime;
    if (!cursorRuntime) throw new Error("The shared cursor runtime did not load.");
    const cursorModeButtons = document.querySelectorAll("[data-cursor-mode]");
    const syncCursorModeButtons = (mode = cursorRuntime.getMode()) => {
      cursorModeButtons.forEach((button) => {
        const isActive = button.getAttribute("data-cursor-mode") === mode;
        button.setAttribute("aria-pressed", String(isActive));
      });
    };

    cursorRuntime.subscribe(syncCursorModeButtons);
    cursorRuntime.start();

    document.querySelectorAll('[data-app="cursor"]').forEach((button) => {
      button.addEventListener("click", () => {
        window.setTimeout(syncCursorModeButtons, 0);
      });
    });

    cursorModeButtons.forEach((button) => {
      button.addEventListener("click", () => {
        cursorRuntime.setMode(button.getAttribute("data-cursor-mode"), {
          persist: true,
        });
      });
    });
  };

  initCursorSettingsApp();

  const motion = window.RohinMotionPreference;
  const motionButtons = document.querySelectorAll("[data-motion-choice]");
  const syncMotionButtons = () => {
    motionButtons.forEach((button) => {
      button.setAttribute(
        "aria-pressed",
        String((button.dataset.motionChoice === "yes") === motion.query.matches),
      );
    });
  };
  motion.query.addEventListener("change", syncMotionButtons);
  motionButtons.forEach((button) => {
    button.addEventListener("click", () => motion.setChoice(button.dataset.motionChoice));
  });
  syncMotionButtons();

  const noticeKey = "rohin-os-motion-notice-dismissed";
  const dismissNotice = () => {
    try {
      localStorage.setItem(noticeKey, "yes");
    } catch {
      /* Dismiss for this visit. */
    }
  };
  window.homeWindows.registerWindowLifecycle("motion-notice", {
    onClose: dismissNotice,
    onOpened: (win) => win.classList.remove("is-opening"),
  });
  document.getElementById("site-settings-disable-motion").addEventListener("click", () => {
    motion.setChoice("no");
    window.homeWindows.closeAppWindow("motion-notice");
  });
  window.homeActivation.runAfterHomeReady(() => {
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(noticeKey) === "yes";
    } catch {
      /* Show once this visit. */
    }
    if (!dismissed && motion.deviceReducesMotion() && motion.query.matches) {
      const launchers = Array.from(document.querySelectorAll('[data-app="cursor"]'));
      const isVisibleLauncher = (launcher) => {
        const rect = launcher.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          x >= 0 &&
          y >= 0 &&
          x < window.innerWidth &&
          y < window.innerHeight &&
          launcher.contains(document.elementFromPoint(x, y))
        );
      };
      // Where no launcher is in view, Start takes focus: the taskbar is never scrolled for it.
      window.homeWindows.openFocusReturnDialog(
        "motion-notice",
        launchers.find(isVisibleLauncher) || document.querySelector(".start-button"),
      );
    }
  });

  const hasCustomCursorLoadingIndicator = () =>
    Boolean(
      document.body?.classList.contains("is-admin-resources-loading") ||
        (isGameStatsManualRefreshInProgress() && isGameStatsSyncBusy()) ||
        (snakeState.loading && isSnakeWindowVisible()) ||
        (sudokuApp?.classList.contains("is-sudoku-loading") && isSudokuWindowVisible()) ||
        (sootSpritesWindow?.classList.contains("is-loading-sprites") && isSootSpritesVisible()) ||
        (isMcAfeeDownloadInProgress() && isMcAfeeWindowVisible(mcAfeeDownloadWindow)),
    );

  const initCustomCursorLoadingWatcher = () => {
    if (!document.body) return;
    window.RohinCursorRuntime.observeLoading({
      isLoading: hasCustomCursorLoadingIndicator,
      observations: [
        {
          target: document.body,
          classNames: ["is-admin-resources-loading"],
          options: { attributes: true, attributeFilter: ["class"] },
        },
        ...Array.from(
          // Sudoku's outer window is observed once with the game boards below.
          document.querySelectorAll('[data-app-window="snake"], [data-game-stats-window]'),
        )
          .concat(sudokuApp, sootSpritesWindow, mcAfeeDownloadWindow)
          .filter(Boolean)
          .map((target) => ({
            target,
            classNames: [
              "is-hidden",
              "is-closing",
              "is-snake-loading",
              "is-sudoku-loading",
              "is-loading-sprites",
            ],
            options: { attributes: true, attributeFilter: ["class", "aria-hidden", "hidden"] },
          })),
        ...Array.from(document.querySelectorAll("[data-game-stats-refresh], #mcafee-complete")).map(
          (target) => ({
            target,
            options: { attributes: true, attributeFilter: ["disabled", "aria-busy"] },
          }),
        ),
      ],
    });
    const boards = Array.from(document.querySelectorAll("#ms-grid, #sol-board, #sudoku-grid"));
    window.RohinCursorRuntime.observeLoading({
      scoped: true,
      isLoading: () =>
        boards.some(
          (board) =>
            board.getAttribute("aria-busy") === "true" &&
            window.homeWindows.isWindowVisible(board.closest("[data-app-window]")),
        ),
      observations: [...boards.map((board) => board.closest("[data-app-window]")), ...boards]
        .filter(Boolean)
        .map((target) => ({
          target,
          immediate: true,
          classNames: ["is-hidden", "is-closing"],
          options: { attributes: true, attributeFilter: ["aria-busy", "class"] },
        })),
    });
  };

  runAfterHomeActivation(initCustomCursorLoadingWatcher);
})();
