// Faults are served only by an explicitly selected regression run.
export const onettBreaks = {
  origin: [
    "core/resources",
    `audio.src = \`assets/random-events/onett/\${file}\`;`,
    `audio.src = \`http://localhost:\${location.port}/assets/random-events/onett/\${file}\`;`,
  ],

  "document-leak": [
    "events/onett-car",
    "      kit.stop();\n    }\n  };",
    '      kit.stop();\n      document.documentElement.dataset.onettLeak = "leak";\n    }\n  };',
  ],

  "arrow-limit": ["events/onett-car", "if (onsets.length >= 3)", "if (false)"],
  "hit-label": [
    "events/onett-car",
    'element.dataset.app || element.getAttribute("aria-label") || element.textContent.trim() || element.id',
    "element.dataset.app",
  ],
  "style-empty": [
    "events/displacement",
    'const hadStyle = element.hasAttribute("style");',
    "const hadStyle = false;",
  ],

  label: [
    "events/event-run",
    'const label = scene ? "Wall breach" : car ? "Onett car" : "Earthquake";',
    'const label = scene ? "Wall breach" : "Earthquake";',
  ],
  "solitaire-timer": [
    "events/onett-car",
    "const scene = async (kit) => {",
    "const scene = async (kit) => {\n    window.__pauseSolTiming?.();",
  ],
  "sudoku-key": [
    "features/sudoku",
    "const applySudokuDigitToCell = (cell, index, value) => {",
    "const applySudokuDigitToCell = (cell, index, value) => { return;",
  ],
  "sudoku-timer": [
    "features/sudoku",
    "Math.floor((Date.now() - sudokuState.timerStartedAt) / 1000)",
    "0",
  ],
  "snake-key": [
    "features/snake",
    "const direction = SNAKE_KEY_DIRECTIONS[event.key];",
    "const direction = null;",
  ],
  admin: ["admin/orchestrator", "definition.run({", "Boolean({"],
  cold: [
    "core/resources",
    "window.homeResources = Object.freeze({",
    "loadOnettCarResources();\n  window.homeResources = Object.freeze({",
  ],

  "audio-gate": [
    "core/resources",
    "    // Audio is best effort:",
    "    await new Promise(() => {});\n    // Audio is best effort:",
  ],
  "audio-retry": ["core/resources", "if (onettAudio.get(file)?.error)", "if (false)"],
  "game-host": ["events/onett-car", "if (hostsGame(element) ||", "if (activeGame(element) ||"],
  lift: [
    "events/carrying-crew",
    'easing: "ease-out",\n              arc: 18,\n              clamp: false,',
    "arc: 18,",
  ],
  "set-down": [
    "events/carrying-crew",
    'handle.restore({ duration, easing: "ease-out", arc: 22 })',
    "handle.restore({ duration, arc: 22 })",
  ],
  style: ["events/displacement", ' && element.hasAttribute("style")', ""],
  pause: ["events/onett-car", "        audio.pause();", "        // deliberate missing pause"],
  rewind: [
    "events/onett-car",
    "        audio.currentTime = 0;",
    "        // deliberate missing rewind",
  ],
  arrow: ["events/onett-car", "const sweep = frame % 70;", "const sweep = frame % 35;"],
  "arrow-render": [
    "events/onett-car",
    'mayShow(next, performance.now()) ? "visible" : "hidden"',
    'Math.floor(elapsed / 80) % 2 ? "hidden" : "visible"',
  ],
  "reduced-arrow": [
    "events/onett-car",
    "if (kit.reducedMotion) {\n      await kit.wait(WARNING_MS);",
    "if (false) {\n      await kit.wait(WARNING_MS);",
  ],
  "car-pending": ["events/prompts", "    !carBusy() &&", "    true &&"],
  "quake-pending": ["events/prompts", "    !earthquakePending &&", "    true &&"],
  "quake-running": ["events/prompts", "!window.homeEventEarthquake?.isVisible();", "true;"],
  lock: [
    "events/prompts",
    "!window.homeEventRuntime.isRandomEventGameplayLockActive() &&\n    !earthquakePending",
    "true &&\n    !earthquakePending",
  ],
  damage: ["events/onett-car", "Boolean(window.homeMinesweeperExplosion?.hasDamage())", "false"],
  bed: [
    "events/carrying-crew",
    "        bedLease.finish(x, y);",
    "        // deliberate missing finish",
  ],
  "engine-delay": ["events/onett-car", "engine.peak * 1000", "engine.peak * 1000 + 1000"],
  "natural-cleanup": [
    "events/onett-car",
    "      kit.stop();\n    }\n  };",
    "      // deliberate missing cleanup\n    }\n  };",
  ],
  "taskbar-click": [
    "core/windows",
    '      const appId = button.getAttribute("data-app");',
    '      if (button.closest(".taskbar")) return;\n      const appId = button.getAttribute("data-app");',
  ],
  "icon-key": [
    "core/windows",
    '      const appId = button.getAttribute("data-app");',
    '      if (event.detail === 0 && button.matches(".desktop-icon")) return;\n      const appId = button.getAttribute("data-app");',
  ],
  covered: [
    "events/displacement",
    'write("transition", "none");',
    'element.closest(".desktop")?.style.setProperty("z-index", "99999");\n      write("transition", "none");',
  ],
  "taskbar-hit": [
    "events/displacement",
    'write("position", "fixed");',
    'write("pointer-events", "none");\n        write("position", "fixed");',
  ],
};
