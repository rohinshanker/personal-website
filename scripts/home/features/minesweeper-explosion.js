/** Presentation only: never reads or writes the game engine or result session. */
(() => {
  const LOSS_CHANCE = 0.33;
  const shouldExplode = (draw, forced = false) => forced || draw < LOSS_CHANCE;
  const selectPiece = (i, index, cols, random) => {
    const dx = Math.abs((i % cols) - (index % cols));
    const dy = Math.abs(Math.floor(i / cols) - Math.floor(index / cols));
    if (Math.max(dx, dy) <= 1) return true;
    const distance = Math.hypot(dx, dy);
    return distance <= 3 && random() < (0.5 * (3.5 - distance)) / 2;
  };
  const stepPiece = (p, bounds, dt) => {
    if (p.rest) return;
    p.vy += 5800 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.angle += p.spin * dt;
    const left = bounds.left + p.radius;
    const right = bounds.right - p.radius;
    const top = bounds.top + p.radius;
    const ground = bounds.bottom - p.radius;
    if (p.x < left || p.x > right) {
      p.x = Math.max(left, Math.min(right, p.x));
      p.vx *= -0.48;
      p.spin *= 0.65;
      p.bounces++;
    }
    if (p.y < top) {
      p.y = top;
      p.vy = Math.abs(p.vy) * 0.4;
      p.bounces++;
    }
    if (p.y > ground) {
      p.y = ground;
      p.vy = -Math.abs(p.vy) * 0.22;
      p.vx *= 0.38;
      p.spin *= 0.32;
      p.bounces++;
      if (Math.abs(p.vy) < 65 && Math.abs(p.vx) < 35) {
        p.rest = true;
        p.vx = 0;
        p.vy = 0;
        p.spin = 0;
      }
    }
  };

  window.homeMinesweeperExplosionMath = Object.freeze({
    LOSS_CHANCE,
    shouldExplode,
    selectPiece,
    stepPiece,
  });
  if (typeof document === "undefined") return;
  const win = document.querySelector('[data-app-window="minesweeper"]');
  const grid = document.getElementById("ms-grid");
  const banner = document.getElementById("ms-lose-banner");
  const counter = document.getElementById("ms-mines");
  const board = grid.closest(".ms-board");
  let releaseScrollLock = () => {};
  let scrollLocked = false;
  const lockScroll = () => {
    if (
      scrollLocked ||
      (board.scrollWidth <= board.clientWidth && board.scrollHeight <= board.clientHeight)
    )
      return;
    const left = board.scrollLeft;
    const top = board.scrollTop;
    const hold = () => {
      board.scrollLeft = left;
      board.scrollTop = top;
    };
    const block = (event) => event.preventDefault();
    const keys = new Set([
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "PageUp",
      "PageDown",
      "Home",
      "End",
      " ",
    ]);
    const keydown = (event) => {
      if (keys.has(event.key)) block(event);
    };
    scrollLocked = true;
    board.classList.add("ms-blast-scroll-locked");
    board.addEventListener("wheel", block, { passive: false });
    board.addEventListener("touchmove", block, { passive: false });
    board.addEventListener("keydown", keydown, true);
    // Scroll steps run before animation-frame callbacks/paint. User gestures are
    // blocked above; focus, find and script scrolling are restored in that step.
    board.addEventListener("scroll", hold);
    releaseScrollLock = () => {
      scrollLocked = false;
      board.classList.remove("ms-blast-scroll-locked");
      board.removeEventListener("wheel", block);
      board.removeEventListener("touchmove", block);
      board.removeEventListener("keydown", keydown, true);
      board.removeEventListener("scroll", hold);
      releaseScrollLock = () => {};
    };
  };
  let originalClipPath = "";
  const originalBannerStyle = banner.getAttribute("style");
  const restoreStyle = (element, style) => {
    if (style === null) element.removeAttribute("style");
    else element.setAttribute("style", style);
  };
  let pieces = [],
    missing = [],
    damagedDigits = [];
  let generation = 0,
    state = "armed",
    forced = false,
    ready = false;
  const layer = document.createElement("div");
  layer.className = "ms-blast-debris";
  layer.setAttribute("aria-hidden", "true");
  let explosionFrames = null;
  const audio = new Audio("assets/random-events/minesweeper/rocket-explosion.mp3");
  audio.preload = "auto";
  audio.dataset.minesweeperExplosionSound = "";
  audio.hidden = true;
  document.body.append(audio);
  audio.load();
  const pendingWaits = new Set();
  const pendingFrames = new Set();
  const stopWork = () => {
    for (const cancel of [...pendingWaits, ...pendingFrames]) cancel();
    audio.pause();
    audio.currentTime = 0;
  };
  const kit = {
    get reducedMotion() {
      return matchMedia("(prefers-reduced-motion: reduce)").matches;
    },
    home: { minesweeper: window.homeMinesweeper },
    random: () => Math.random(),
    between: (a, b) => a + Math.random() * (b - a),
    pick: (items) => items[Math.floor(Math.random() * items.length)],
    spawn: (fn) => {
      void fn();
    },
    wait: (ms) =>
      new Promise((resolve) => {
        const finish = () => {
          clearTimeout(id);
          pendingWaits.delete(finish);
          resolve();
        };
        const id = setTimeout(finish, ms);
        pendingWaits.add(finish);
      }),
    animate: async (node, frames, options) => {
      const animation = node.animate(frames, options);
      await animation.finished.catch(() => {});
    },
    frames: (fn) =>
      new Promise((resolve) => {
        let previous = performance.now(),
          elapsed = 0,
          frame;
        const finish = () => {
          cancelAnimationFrame(frame);
          pendingFrames.delete(finish);
          resolve();
        };
        const tick = (now) => {
          const dt = Math.min(50, now - previous);
          previous = now;
          elapsed += dt;
          if (fn({ dt, elapsed }) === false) finish();
          else frame = requestAnimationFrame(tick);
        };
        pendingFrames.add(finish);
        frame = requestAnimationFrame(tick);
      }),
    displace: {
      bounds: () => ({
        left: 0,
        top: 0,
        right: innerWidth,
        bottom: document.querySelector(".taskbar")?.getBoundingClientRect().top || innerHeight - 40,
      }),
    },
  };
  const mark = (value) => {
    state = value;
    win.dataset.msBlastState = value;
  };
  const fading = new WeakSet();
  const fade = () => {
    const debris = [...layer.children].filter((node) => !fading.has(node));
    debris.forEach((node) => {
      fading.add(node);
    });
    if (kit.reducedMotion) {
      debris.forEach((node) => {
        node.remove();
      });
      if (!layer.childElementCount) layer.remove();
    } else
      kit.spawn(async () => {
        await Promise.all(
          debris.map((node) =>
            kit.animate(node, [{ opacity: 1 }, { opacity: 0 }], { duration: 400 }),
          ),
        );
        debris.forEach((node) => {
          node.remove();
        });
        if (!layer.childElementCount) layer.remove();
      });
  };
  const clearDamage = ({ newGame = false } = {}) => {
    generation++;
    stopWork();
    releaseScrollLock();
    missing.forEach(({ element, style }) => {
      restoreStyle(element, style);
      delete element.dataset.msBlastMissing;
    });
    damagedDigits.forEach(({ element, src, style }) => {
      element.setAttribute("src", src);
      restoreStyle(element, style);
    });
    missing = [];
    damagedDigits = [];
    changeDamagedDigit = null;
    pieces = [];
    win.style.clipPath = originalClipPath;
    // The game owns the banner's class. A new game retires it, and its transition, before
    // the style comes back.
    if (newGame) banner.classList.remove("is-visible");
    banner.getAnimations().forEach((animation) => {
      animation.cancel();
    });
    restoreStyle(banner, originalBannerStyle);
    delete win.dataset.msBlastState;
    state = "armed";
  };
  const cutHoles = () => {
    const outer = win.getBoundingClientRect();
    const sx = outer.width / win.offsetWidth || 1;
    const sy = outer.height / win.offsetHeight || 1;
    let path = `M0 0H${win.offsetWidth}V${win.offsetHeight}H0Z`;
    for (const { element } of missing) {
      const rect = element.getBoundingClientRect();
      const x = (rect.left - outer.left) / sx;
      const y = (rect.top - outer.top) / sy;
      path += `M${x} ${y}h${rect.width / sx}v${rect.height / sy}h-${rect.width / sx}Z`;
    }
    win.style.clipPath = `path(evenodd, "${path}")`;
  };
  const take = (element, origin) => {
    const rect = element.getBoundingClientRect();
    missing.push({ element, style: element.getAttribute("style") });
    element.dataset.msBlastMissing = "true";
    // Keep original cells and their tab order in the engine-owned grid.
    element.style.visibility = "hidden";
    const debris = element.cloneNode(true);
    debris.removeAttribute("id");
    debris.removeAttribute("data-ms-blast-missing");
    debris.removeAttribute("role");
    debris.setAttribute("tabindex", "-1");
    debris.style.cssText = `position:fixed;left:0;top:0;width:${rect.width}px;height:${rect.height}px;min-width:0;min-height:0;margin:0;pointer-events:none;--ms-cell-size:${rect.width}px;`;
    layer.append(debris);
    const dx = rect.left + rect.width / 2 - origin.x;
    const dy = rect.top + rect.height / 2 - origin.y;
    const angle = Math.atan2(dy, dx) + kit.between(-0.5, 0.5);
    const speed = kit.between(1100, 1800);
    return {
      element: debris,
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      radius: Math.hypot(rect.width, rect.height) / 2,
      width: rect.width,
      height: rect.height,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 650,
      angle: 0,
      spin: kit.between(-1300, 1300),
      bounces: 0,
      rest: false,
    };
  };
  const draw = (piece) => {
    piece.element.style.transform = `translate(${piece.x - piece.width / 2}px, ${piece.y - piece.height / 2}px) rotate(${piece.angle}deg)`;
  };
  const simulate = async (token) => {
    let accumulator = 0;
    const step = 1 / 240;
    await kit.frames(({ dt, elapsed }) => {
      if (token !== generation) return false;
      const bounds = kit.displace.bounds();
      accumulator += dt / 1000;
      while (accumulator >= step) {
        accumulator -= step;
        for (const p of pieces) {
          stepPiece(p, bounds, step);
        }
      }
      pieces.forEach(draw);
      // Bounded diagnostic state lets tests sample the real integrator each frame.
      layer.dataset.physics = JSON.stringify({
        elapsed,
        pieces: pieces.map(({ x, y, vx, vy, radius, rest, bounces }) => ({
          x,
          y,
          vx,
          vy,
          radius,
          rest,
          bounces,
        })),
      });
      return !pieces.every((p) => p.rest);
    });
  };
  let changeDamagedDigit = null;
  const flicker = async (token) => {
    while (token === generation && !kit.reducedMotion && visible()) {
      await kit.wait(kit.between(110, 430));
      if (token === generation) changeDamagedDigit?.();
    }
  };
  const blast = async () => {
    if (state !== "armed") reset();
    // Match the shared drag handler: holes use the final, unscaled geometry.
    for (const animation of win.getAnimations()) {
      if (animation.animationName === "retro-window-open") animation.finish();
    }
    originalClipPath = win.style.clipPath;
    const cells = [...grid.querySelectorAll(".ms-cell")];
    const mine = grid.querySelector(".is-blown") || cells[0];
    if (!mine) return;
    document.body.append(layer);
    const token = ++generation;
    if (!document.body.classList.contains("is-admin-audio-off")) {
      try {
        audio.currentTime = 0;
        audio.play()?.catch(() => {});
      } catch {
        // A missing decoder or unavailable media must never delay the picture.
      }
    }
    lockScroll();
    mark("blasting");
    const index = cells.indexOf(mine);
    const cols = Number(grid.getAttribute("aria-colcount"));
    const rect = mine.getBoundingClientRect();
    const origin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const chosen = cells.filter((_cell, i) => selectPiece(i, index, cols, kit.random));
    pieces = chosen.map((cell) => take(cell, origin));
    const digits = [...counter.querySelectorAll("img")];
    const knocked = Math.floor(kit.random() * digits.length);
    pieces.push(take(digits[knocked], origin));
    const glitch = digits[(knocked + 1 + Math.floor(kit.random() * 2)) % digits.length];
    damagedDigits = [
      { element: glitch, src: glitch.getAttribute("src"), style: glitch.getAttribute("style") },
    ];
    const changeDigit = () => {
      const choices = Object.entries(kit.home.minesweeper.msDigitSources).filter(
        ([value, src]) =>
          /^\d$/.test(value) && src !== damagedDigits[0].src && src !== glitch.getAttribute("src"),
      );
      glitch.src = kit.pick(choices)[1];
      glitch.style.opacity = String(kit.between(0.35, 0.8));
    };
    changeDamagedDigit = changeDigit;
    changeDigit();
    if (!kit.reducedMotion) void flicker(token);
    banner.style.visibility = "hidden";
    cutHoles();
    if (!kit.reducedMotion) {
      const flash = document.createElement("canvas");
      flash.width = 200;
      flash.height = 282;
      flash.className = "ms-blast-explosion";
      flash.style.left = `${origin.x}px`;
      flash.style.top = `${origin.y}px`;
      layer.append(flash);
      kit.spawn(async () => {
        const context = flash.getContext("2d");
        await kit.frames(({ elapsed }) => {
          if (token !== generation) return false;
          context.clearRect(0, 0, 200, 282);
          const frame = Math.min(16, Math.floor((elapsed / 680) * 17));
          context.drawImage(explosionFrames, frame * 200, 0, 200, 282, 0, 0, 200, 282);
          return elapsed < 680;
        });
        flash.remove();
      });
      await simulate(token);
    } else {
      pieces.forEach((p) => {
        p.element.remove();
      });
    }
    if (token !== generation) return;
    mark("settled");
  };

  const reset = (options) => {
    if (state === "armed") return;
    clearDamage(options);
    fade();
  };
  const close = () => {
    if (state !== "armed") mark("settled");
    generation++;
    stopWork();
    fade();
  };
  const visible = () =>
    !win.classList.contains("is-hidden") && !win.classList.contains("is-closing");
  const enabled = () => !document.body.classList.contains("is-admin-vfx-off");
  const tryLoss = () => {
    if (!ready || !visible() || !enabled()) return false;
    if (!forced && window.homeEventRuntime?.shouldPauseNaturalRandomEvents()) return false;
    const chosen = shouldExplode(Math.random(), forced);
    forced = false;
    if (!chosen) return false;
    void blast();
    return true;
  };
  const preview = () => {
    if (!ready || !visible() || !enabled()) return false;
    void blast();
    return true;
  };
  const observer = new MutationObserver(() => {
    if (state !== "armed") {
      if (!visible()) close();
      else if (!pendingWaits.size && !kit.reducedMotion) void flicker(generation);
    }
    if (!enabled()) reset();
  });
  observer.observe(win, { attributes: true, attributeFilter: ["class"] });
  observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  new ResizeObserver(() => {
    if (missing.length && visible()) {
      lockScroll();
      cutHoles();
    }
  }).observe(win);
  // A change of the window's scale does not reach the observer above.
  window.addEventListener("resize", () => {
    if (missing.length && visible()) {
      lockScroll();
      cutHoles();
    }
  });
  window.addEventListener("pagehide", () => {
    forced = false;
    reset();
    layer.replaceChildren();
    layer.remove();
  });
  window.homeMinesweeperExplosion = Object.freeze({
    tryLoss,
    preview,
    reset,
    close,
    hasDamage: () => state !== "armed",
    forceNext: () => {
      forced = true;
    },
    prepare: async () => {
      if (ready) return true;
      const image = new Image();
      image.src = "assets/random-events/minesweeper/explosion-frames.png";
      await image.decode();
      explosionFrames = image;
      ready = true;
      return true;
    },
  });
})();
