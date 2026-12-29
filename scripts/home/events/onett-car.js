/**
 * Onett car: the warning marker, then the black van along the bottom
 * road, knocking real apps loose for the Neko crew. Viewport pixels throughout.
 */
(() => {
  const ART = "assets/random-events/onett/";
  // The van picture in source pixels (build-art.mjs): the body ends 57 rows
  // down and the wheels touch the road on the bottom row.
  const VAN = { width: 140, height: 67, bodyHeight: 57 };
  // The ground shadow from the frame, in source pixels, for the nose-left van.
  const SHADOW = { left: 5, width: 141, top: 59, height: 6 };
  const MARKER_RATIO = 86 / 109;
  // Three 59-frame sweeps, separated by the game's 11-frame dark interval.
  const WARNING_FRAMES = 199;
  const FRAME_MS = 1000 / 59.94;
  const WARNING_MS = WARNING_FRAMES * FRAME_MS;
  const VAN_DELAY_MS = 250;
  const PASS_SPEED = 2000;
  const MAX_HITS = 6;
  const THROW = 170;
  const SHOVE = 52;

  /** An optional entry side for direct tests; ordinary runs choose randomly. */
  let forcedSide = null;
  const engine = { name: "engine", peak: 0.495 };
  let current = null;
  const stop = () => current?.stop();

  const exposed = (element) => {
    const rectangle = element.getBoundingClientRect();
    return element.contains(
      document.elementFromPoint(
        rectangle.x + rectangle.width / 2,
        rectangle.y + rectangle.height / 2,
      ),
    );
  };

  const overlapsBand = (element, top, bottom) => {
    const rectangle = element.getBoundingClientRect();
    return rectangle.top < bottom && rectangle.bottom > top;
  };

  /**
   * The smallest integer scale, at least 2, that lifts the roof to the centre
   * of the lowest exposed icon row; capped at 3, or 2 below 600 px wide.
   */
  const vanScale = (road, lowestRowCentre, viewportWidth) => {
    const cap = viewportWidth >= 600 ? 3 : 2;
    const needed = Math.ceil((road - lowestRowCentre) / VAN.height);
    return Math.min(cap, Math.max(2, needed));
  };

  /** Reserve up to two places for seeded taskbar apps, then fill unused places. */
  const chooseHits = (kit, icons, buttons, direction) => {
    const travelOrder = (first, second) =>
      direction * (first.getBoundingClientRect().left - second.getBoundingClientRect().left);
    const reserved = Math.min(2, buttons.length);
    const chosen = icons.toSorted(travelOrder).slice(0, MAX_HITS - reserved);
    const pool = [...buttons];
    while (chosen.length < MAX_HITS && pool.length) {
      chosen.push(pool.splice(Math.floor(kit.random() * pool.length), 1)[0]);
    }
    return chosen.toSorted(travelOrder);
  };

  const planPass = (kit, side) => {
    const direction = side === "left" ? 1 : -1;
    const groups = kit.displace.candidates();
    const icons = groups.icons.filter(exposed);
    const road = kit.displace.bounds().bottom;
    const lowestRowCentre = Math.max(
      0,
      ...icons.map((element) => {
        const rectangle = element.getBoundingClientRect();
        return rectangle.top + rectangle.height / 2;
      }),
    );
    const viewportWidth = document.documentElement.clientWidth;
    const scale = vanScale(road, lowestRowCentre, viewportWidth);
    const roof = road - VAN.height * scale;
    const buttons = groups.taskbar.filter((element) => {
      if (!element.dataset.app || !exposed(element)) return false;
      const win = kit.home.windows.getAppWindow(element.dataset.app);
      return win && !win.classList.contains("is-closing") && kit.home.windows.isWindowVisible(win);
    });
    return {
      side,
      direction,
      scale,
      road,
      roof,
      viewportWidth,
      vanWidth: VAN.width * scale,
      hits: chooseHits(
        kit,
        icons.filter((element) => overlapsBand(element, roof, road)),
        buttons,
        direction,
      ),
      windows: groups.windows.filter((element) => overlapsBand(element, roof, road)),
    };
  };

  /** The outermost arrow ends eight pixels from the entry edge. */
  const markerBox = (plan) => {
    const width = Math.round(Math.min(132, Math.max(72, plan.viewportWidth * 0.12)));
    const height = Math.round(width * MARKER_RATIO);
    const edgeInset = width / 2 + (width * 83) / 104 + 8;
    const centreX = plan.side === "left" ? edgeInset : plan.viewportWidth - edgeInset;
    const centreY = plan.roof + (VAN.bodyHeight * plan.scale) / 2;
    return {
      left: Math.round(centreX - width / 2),
      top: Math.round(centreY - height / 2),
      width,
      height,
    };
  };

  const GAME_APPS = new Set(["minesweeper", "solitaire", "sudoku", "snake"]);
  const LOCK_WINDOWS = new Set([
    "fate-window",
    "lancer-battle-window",
    "gears-nest-window",
    "brand-burns-window",
    "toxic-jungle-window",
  ]);
  const hostsGame = (element) =>
    GAME_APPS.has(element.dataset.appWindow) || LOCK_WINDOWS.has(element.id);

  const arrowFrame = (frame) => {
    const sweep = frame % 70;
    return {
      step: sweep < 23 ? 0 : sweep < 47 ? 1 : 2,
      visible:
        frame < WARNING_FRAMES &&
        (sweep < 12 || (sweep >= 23 && sweep < 36) || (sweep >= 47 && sweep < 59)),
    };
  };
  // Frame stalls can compress otherwise correctly scheduled onsets into one second.
  const createArrowLimiter = () => {
    let last = null;
    let onsets = [];
    return (pose, now) => {
      onsets = onsets.filter((time) => time > now - 1000);
      if (!pose.visible) {
        last = null;
        return false;
      }
      if (last !== pose.step) {
        if (onsets.length >= 3) {
          last = null;
          return false;
        }
        onsets.push(now);
      }
      last = pose.step;
      return true;
    };
  };
  const engineDelayFor = (plan, reducedMotion = false) =>
    Math.max(
      0,
      WARNING_MS +
        VAN_DELAY_MS +
        (reducedMotion ? 0 : ((plan.viewportWidth + plan.vanWidth) / PASS_SPEED) * 500) -
        engine.peak * 1000,
    );

  /** Read the same terminal/started states the game controllers use. */
  const activeGame = (element) => {
    switch (element.dataset.appWindow) {
      case "minesweeper":
        // Minesweeper keeps its engine private; these are its rendered state.
        return (
          (Boolean(element.querySelector(".ms-cell.is-revealed")) &&
            !["win", "lose"].includes(element.querySelector("#ms-reset")?.dataset.face)) ||
          Boolean(element.querySelector(".ms-explosion-layer, .ms-blast-layer")) ||
          Boolean(window.homeMinesweeperExplosion?.hasDamage())
        );
      case "solitaire": {
        const state = window.homeSolitaire?.solState;
        return Boolean(state && state.moves > 0 && !state.won);
      }
      case "sudoku": {
        const state = window.homeSudoku?.sudokuState;
        return Boolean(state?.playing && !state.solved);
      }
      case "snake": {
        const state = window.homeSnake?.snakeState;
        return Boolean(state?.hasStarted && !state.gameOver);
      }
      default:
        // The runtime's lock covers interactive event fights, not desktop games.
        return (
          LOCK_WINDOWS.has(element.id) &&
          Boolean(window.homeEventRuntime?.isRandomEventGameplayLockActive())
        );
    }
  };

  const showWarning = async (kit, plan, layer) => {
    const box = markerBox(plan);
    const marker = document.createElement("img");
    marker.className = "oc-marker";
    marker.alt = "";
    marker.src = `${ART}warning-marker.svg`;
    Object.assign(marker.style, {
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
    const arrow = document.createElement("img");
    arrow.className = "oc-arrow";
    arrow.alt = "";
    arrow.src = `${ART}warning-arrow.svg`;
    const unit = box.width / 104;
    Object.assign(arrow.style, {
      top: `${box.top + 24 * unit}px`,
      width: `${22 * unit}px`,
      height: `${24 * unit}px`,
      transform: plan.side === "left" ? "scaleX(-1)" : "none",
    });
    const pose = (step) => {
      arrow.dataset.step = String(step);
      arrow.style.left = `${
        plan.side === "left"
          ? box.left - (27 + step * 28) * unit
          : box.left + box.width + (5 + step * 28) * unit
      }px`;
    };
    pose(0);
    layer.append(marker, arrow);
    layer.dataset.phase = "warning";

    kit.playSound(`${ART}horn.wav`, { volume: 0.35 });
    if (kit.reducedMotion) {
      await kit.wait(WARNING_MS);
    } else {
      // Keep the game's safe real-time rate even at accelerated review speeds.
      const mayShow = createArrowLimiter();
      mayShow(arrowFrame(0), performance.now());
      await kit.frames(({ elapsed }) => {
        const frame = Math.floor(Math.max(0, elapsed) / Math.max(1, kit.speed) / FRAME_MS);
        const next = arrowFrame(frame);
        pose(next.step);
        arrow.style.visibility = mayShow(next, performance.now()) ? "visible" : "hidden";
        return frame < WARNING_FRAMES;
      });
    }
    marker.remove();
    arrow.remove();
  };

  const drawVan = (plan) => {
    const van = document.createElement("div");
    van.className = "oc-van";
    const { scale } = plan;
    Object.assign(van.style, {
      top: `${plan.roof}px`,
      width: `${VAN.width * scale}px`,
      height: `${VAN.height * scale}px`,
    });
    const shadow = document.createElement("div");
    shadow.className = "oc-shadow";
    const shadowLeft = plan.direction === -1 ? SHADOW.left : VAN.width - SHADOW.left - SHADOW.width;
    Object.assign(shadow.style, {
      left: `${shadowLeft * scale}px`,
      top: `${SHADOW.top * scale}px`,
      width: `${SHADOW.width * scale}px`,
      height: `${SHADOW.height * scale}px`,
    });
    const picture = document.createElement("img");
    picture.alt = "";
    picture.src = `${ART}van-nose-${plan.direction === 1 ? "right" : "left"}.png`;
    van.append(shadow, picture);
    return { van, picture };
  };

  const knockElement = (kit, plan, element, handles) => {
    // The visitor may close a window between the warning and the impact.
    if (hostsGame(element) || !kit.displace.canTake(element).ok) return Promise.resolve();
    const handle = kit.displace.take(element);
    handles.push(handle);
    const slot = handle.home();
    if (handle.kind === "window") {
      return handle.moveTo({ x: slot.left + plan.direction * SHOVE, y: slot.top, rotate: 0 });
    }
    return handle.fall({
      x: slot.left + plan.direction * THROW,
      rotate: plan.direction * 8,
      onTaskbar: false,
      underWindows: true,
      onImpact: (x, y, index) => {
        if (index === 0) kit.spawn(() => kit.fx.dust(x, y));
      },
    });
  };

  const crossLane = async (kit, plan, layer) => {
    const { van, picture } = drawVan(plan);
    // Decode first so the van never crosses as an empty box.
    if (!kit.reducedMotion) await picture.decode();
    if (kit.isStopped()) return [];
    await kit.wait(VAN_DELAY_MS);
    layer.dataset.phase = "pass";
    const start = plan.direction === 1 ? -plan.vanWidth : plan.viewportWidth;
    // Placed before it is attached, so no frame shows it at the layer's corner.
    van.style.left = `${start}px`;
    if (!kit.reducedMotion) layer.append(van);
    const handles = [];
    const pending = [];
    const struck = new Set();
    const targets = [...plan.hits, ...plan.windows];
    const distance = plan.viewportWidth + plan.vanWidth;
    await kit.frames(({ elapsed }) => {
      // A first frame's timestamp can predate the loop, making `elapsed` negative.
      const travelled = kit.reducedMotion
        ? distance
        : Math.min(distance, (Math.max(0, elapsed) * PASS_SPEED) / 1000);
      const x = Math.round(start + plan.direction * travelled);
      van.style.left = `${x}px`;
      for (const element of targets) {
        if (struck.has(element)) continue;
        // Mark it missed for this pass: the visitor owns its trajectory, and
        // measuring a live drag would force layout on every animation frame.
        if (element.closest(".is-window-dragging, .is-manual-resizing")) {
          struck.add(element);
          continue;
        }
        const rectangle = element.getBoundingClientRect();
        const reached =
          plan.direction === 1 ? x + plan.vanWidth >= rectangle.left : x <= rectangle.right;
        if (!reached) continue;
        struck.add(element);
        // Collect rejections at once, including Stop during the pass.
        pending.push(
          knockElement(kit, plan, element, handles).then(
            () => null,
            (error) => error,
          ),
        );
      }
      return travelled < distance;
    });
    van.remove();
    const failed = (await Promise.all(pending)).find(Boolean);
    if (failed) throw failed;
    return handles;
  };

  const repair = async (kit, handles, layer) => {
    layer.dataset.phase = "rest";
    await kit.wait(2000);
    layer.dataset.phase = "repair";
    await kit.crew.dispatch(handles);
    // Let the last footprints and put-down dust finish before ending the event.
    await kit.wait(1800);
  };

  const describeHit = (element) =>
    `${element.classList.contains("desktop-icon") ? "icon" : "taskbar"}:${element.dataset.app || element.getAttribute("aria-label") || element.textContent.trim() || element.id}`;

  const scene = async (kit) => {
    const side = forcedSide ?? (kit.random() < 0.5 ? "left" : "right");
    forcedSide = null;
    const layer = kit.layer("oc-scene");
    // Keep the approved overlay except for live game windows, which may move
    // or change state at any point during the run.
    kit.spawn(() =>
      kit.frames(() => {
        const games = [
          ...document.querySelectorAll("[data-app-window], .random-event-window"),
        ].filter((element) => kit.home.windows.isWindowVisible(element) && activeGame(element));
        for (const handle of kit.displace.handles()) {
          if (games.includes(handle.element) && !handle.isReleased()) handle.release();
        }
        if (games.length) {
          const rectangles = games.map((element) => element.getBoundingClientRect());
          const rectanglePath = ({ left, top, right, bottom }) =>
            `M${left} ${top}H${right}V${bottom}H${left}Z`;
          const outer = rectanglePath({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
          // Each live game is an even-odd hole in the overlay.
          // Split overlapping windows into disjoint strips so even-odd fill
          // never paints their intersection back in.
          const edges = [...new Set(rectangles.flatMap((r) => [r.left, r.right]))].sort(
            (a, b) => a - b,
          );
          const holes = [];
          for (let i = 0; i < edges.length - 1; i += 1) {
            const left = edges[i];
            const right = edges[i + 1];
            const spans = rectangles
              .filter((r) => r.left < right && r.right > left)
              .map((r) => [r.top, r.bottom])
              .sort((a, b) => a[0] - b[0]);
            const merged = [];
            for (const [top, bottom] of spans) {
              const last = merged.at(-1);
              if (last && top <= last[1]) last[1] = Math.max(last[1], bottom);
              else merged.push([top, bottom]);
            }
            for (const [top, bottom] of merged)
              holes.push(`M${left} ${top}V${bottom}H${right}V${top}Z`);
          }
          layer.style.clipPath = `path(evenodd, "${outer}${holes.join("")}")`;
        } else {
          layer.style.removeProperty("clip-path");
        }
        return layer.dataset.phase !== "over";
      }),
    );
    const plan = planPass(kit, side);
    Object.assign(layer.dataset, {
      side,
      scale: String(plan.scale),
      road: String(plan.road),
      roof: String(plan.roof),
      hits: plan.hits.map(describeHit).join(","),
    });
    let elapsedMs = 0;
    let ended = false;
    kit.spawn(() =>
      kit.frames(({ dt }) => {
        elapsedMs += dt;
        return !ended;
      }),
    );
    const engineDelay = engineDelayFor(plan, kit.reducedMotion);
    kit.spawn(async () => {
      await kit.wait(engineDelay);
      kit.playSound(`${ART}${engine.name}.mp3`);
    });
    await showWarning(kit, plan, layer);
    const warningMs = elapsedMs;
    const handles = await crossLane(kit, plan, layer);
    await repair(kit, handles, layer);
    ended = true;
    // Report 1x kit time: the warning's real-time floor stretches it above 1x.
    const nominalWarningMs = WARNING_MS;
    layer.dataset.durationMs = String(Math.round(elapsedMs - warningMs + nominalWarningMs));
    layer.replaceChildren();
    layer.dataset.phase = "over";
  };

  const run = async ({ from } = {}) => {
    stop();
    if (!window.homeEventPrompts.canStartOnettCar()) return;
    forcedSide = from === "left" || from === "right" ? from : null;
    const kit = window.homeEventRun.createRun({ car: true });
    current = kit;
    kit.onCleanup(() => {
      if (current === kit) current = null;
    });
    kit.displace = window.homeEventDisplacement.createDisplace(kit, { car: true });
    kit.crew = window.homeEventCarryingCrew.createCrew(kit, { car: true });
    kit.playSound = (src, { volume = 1 } = {}) => {
      if (document.body.classList.contains("is-admin-audio-off")) return;
      const audio = window.homeResources.getOnettAudio(src.split("/").at(-1));
      if (!audio) return;
      audio.currentTime = 0;
      audio.volume = volume;
      audio.hidden = true;
      audio.dataset.onettSound = "";
      kit.onCleanup(() => {
        audio.pause();
        audio.currentTime = 0;
        delete audio.dataset.onettSound;
      });
      try {
        audio.play()?.catch(() => {});
      } catch {}
    };
    try {
      await scene(kit);
    } finally {
      kit.stop();
    }
  };
  window.homeEventOnettCar = Object.freeze({
    run,
    stop,
    isVisible: () => current !== null,
    isStopError: (error) => window.homeEventRun.isStopError(error),
    vanScale,
    markerBox,
    chooseHits,
    activeGame,
    hostsGame,
    arrowFrame,
    createArrowLimiter,
    engineDelayFor,
    describeHit,
    WARNING_MS,
    FRAME_MS,
    WARNING_FRAMES,
    ENGINE_PEAK: engine.peak,
  });
})();
