(() => {
  const { isHomeActivationReady, loadDeferredMedia, runAfterHomeActivation, runAfterHomeReady } =
    window.homeActivation;
  const { appButtons, appWindows, closeButtons, draggableWindows, startButton, taskbar } =
    window.homeDom;
  const { clampNumber, isPageActive } = window.homeUtil;
  const { setPointerHeldItemCursor } = window.homePointerCursor;
  const { notifyActivity } = window.homeActivity;
  const { cancelAdminResourceLoad, loadAdminResources, resourceState } = window.homeResources;

  // Extension points. The window manager knows about windows, not about what
  // lives inside them: a feature registers what should happen to its own window
  // instead of the manager naming every feature. That is what lets each feature
  // script load after the manager it depends on.
  const windowLifecycles = new Map();

  const registerWindowLifecycle = (appId, hooks) => {
    windowLifecycles.set(appId, { ...windowLifecycles.get(appId), ...hooks });
  };

  const windowLifecycle = (appId) => windowLifecycles.get(appId) || {};

  const contentActivators = [];

  const registerContentActivator = (activate) => {
    contentActivators.push(activate);
  };

  const viewportObservers = [];

  const registerViewportObserver = (observer) => {
    viewportObservers.push(observer);
  };

  const activeWindowObservers = [];

  const registerActiveWindowObserver = (observer) => {
    activeWindowObservers.push(observer);
  };

  // A placement owns the windows it positions, so the manager can ask who should
  // place a window rather than testing for one kind of window by name.
  const windowPlacements = [];

  const registerWindowPlacement = (placement) => {
    windowPlacements.push(placement);
  };

  const mediaPauseGuards = [];

  const registerMediaPauseGuard = (guard) => {
    mediaPauseGuards.push(guard);
  };

  const closeAllHooks = [];

  const registerCloseAllHook = (hook) => {
    closeAllHooks.push(hook);
  };

  const windowPlacementFor = (win) =>
    windowPlacements.find((placement) => placement.owns(win)) || null;

  const windowVisualInsets = (win) =>
    windowPlacementFor(win)?.insets?.(win) || { insetX: 0, insetY: 0 };

  const shouldKeepActiveWindowMediaPlaying = (win) => mediaPauseGuards.some((guard) => guard(win));

  const ADMIN_CONTROLS_APP_ID = "admin-controls";

  const ADMIN_CONTROLS_STAND_IN_APP_ID = "admin-controls-stand-in";

  const ADMIN_CONTROLS_STORAGE_KEY = "personalSiteAdminControlsV1";

  const ADMIN_CONTROLS_RESET_PENDING_KEY = "personalSiteAdminControlsResetPendingV1";

  let adminControlsResetReload = null;

  const wasAdminControlsResetReload = () => {
    if (adminControlsResetReload !== null) return adminControlsResetReload;
    try {
      adminControlsResetReload = sessionStorage.getItem(ADMIN_CONTROLS_RESET_PENDING_KEY) === "1";
      if (adminControlsResetReload) {
        sessionStorage.removeItem(ADMIN_CONTROLS_RESET_PENDING_KEY);
      }
    } catch (error) {
      adminControlsResetReload = false;
    }
    return adminControlsResetReload;
  };

  const isAdminControlsAppId = (appId) =>
    appId === ADMIN_CONTROLS_APP_ID || appId === ADMIN_CONTROLS_STAND_IN_APP_ID;

  // Without a live administrator session the launcher opens the stand-in window
  // instead. The session itself answers the check.
  let adminControlsAccessCheck = () => false;

  const hasPersistedAdminControlsBehavior = () => {
    try {
      const state = JSON.parse(localStorage.getItem(ADMIN_CONTROLS_STORAGE_KEY) || "null");
      if (!state || state.version !== 1 || Array.isArray(state)) return false;
      const hasBinding =
        Array.isArray(state.bindings) &&
        state.bindings.some(
          (binding) =>
            binding &&
            typeof binding === "object" &&
            typeof binding.target === "string" &&
            Boolean(binding.target) &&
            typeof binding.eventId === "string" &&
            Boolean(binding.eventId),
        );
      return Boolean(
        state.audio === false ||
          state.visualEffects === false ||
          state.privacy === true ||
          state.promoRandomMode === true ||
          state.safeArea === true ||
          ["vertical", "square", "landscape"].includes(state.guide) ||
          hasBinding,
      );
    } catch (error) {
      return false;
    }
  };

  const restorePersistedAdminControlsBehavior = async () => {
    while (
      adminControlsAccessCheck() &&
      hasPersistedAdminControlsBehavior() &&
      !adminControlsResourcesReady()
    ) {
      try {
        await loadAdminResources();
        return;
      } catch (error) {
        if (error?.code !== "home-resource-load-cancelled") return;
      }
    }
  };

  let adminControlsRestoreScheduled = false;

  const schedulePersistedAdminControlsRestore = () => {
    if (adminControlsRestoreScheduled) return;
    adminControlsRestoreScheduled = true;
    runAfterHomeReady(() => {
      adminControlsRestoreScheduled = false;
      void restorePersistedAdminControlsBehavior();
    });
  };

  const registerAdminControlsAccess = (check) => {
    adminControlsAccessCheck = check;
    schedulePersistedAdminControlsRestore();
  };

  const resolveAdminControlsLaunchAppId = (appId) =>
    appId === ADMIN_CONTROLS_APP_ID && !adminControlsAccessCheck()
      ? ADMIN_CONTROLS_STAND_IN_APP_ID
      : appId;

  let adminControlsLaunchGeneration = 0;

  let adminControlsLaunchPending = false;

  let adminControlsLaunchFocusReturn = null;

  const adminControlsStandInWindow = () => getAppWindow(ADMIN_CONTROLS_STAND_IN_APP_ID);

  const adminControlsStandInMessage = () =>
    document.getElementById("admin-controls-stand-in-message");

  const adminControlsStandInAction = () => document.getElementById("admin-controls-stand-in-ok");

  const configureAdminControlsStandIn = (state = "denied") => {
    const win = adminControlsStandInWindow();
    const message = adminControlsStandInMessage();
    const action = adminControlsStandInAction();
    if (!win || !message || !action) return;
    win.dataset.adminResourceState = state;
    action.disabled = false;
    if (state === "loading") {
      message.textContent = "Loading Admin Controls…";
      action.textContent = "Cancel";
      return;
    }
    if (state === "error") {
      message.textContent = "Admin Controls could not load. Choose Retry to try again.";
      action.textContent = "Retry";
      return;
    }
    message.textContent = "nothing to see here...";
    action.textContent = "OK";
  };

  const setAdminControlsResourceBusy = (isBusy) => {
    adminControlsLaunchPending = isBusy;
    document.body?.classList.toggle("is-admin-resources-loading", isBusy);
  };

  const cancelAdminControlsLaunch = () => {
    if (!adminControlsLaunchPending) return false;
    adminControlsLaunchGeneration += 1;
    cancelAdminResourceLoad();
    setAdminControlsResourceBusy(false);
    configureAdminControlsStandIn("denied");
    return true;
  };

  const adminControlsResourcesReady = () =>
    ["random-event-styles", "admin-styles", "admin-orchestrator", "admin-controls"].every(
      (key) => resourceState(key) === "loaded",
    );

  let topZ = 10;

  /** The next stacking index, so nothing else has to share the counter. */
  const nextWindowZIndex = () => topZ++;

  const currentTopZIndex = () => topZ;

  /** Where focus returns to when a dialog-style window closes. */
  const setWindowFocusReturn = (win, element) => {
    if (win && element) comingSoonFocusReturns.set(win, element);
  };

  let activeWindow = null;

  const getActiveWindow = () => activeWindow;

  let suspendedActiveWindow = null;

  const comingSoonFocusReturns = new WeakMap();

  const expandedWindowState = new WeakMap();

  const FOCUS_RETURN_WINDOW_SELECTOR =
    "[data-coming-soon-window], [data-launch-prompt-window], [data-focus-return-window]";

  const DIALOG_INITIAL_FOCUS_SELECTOR = "[data-dialog-initial-focus], [data-coming-soon-ok]";

  const WINDOW_DIALOG_ROLES = new Set(["dialog", "alertdialog"]);

  let generatedWindowTitleCount = 0;

  /** The window's own title text, ignoring titles of windows nested inside it. */
  const ownWindowTitle = (win) =>
    Array.from(win.querySelectorAll(".title-bar-text")).find(
      (title) => title.closest(".window") === win,
    ) || null;

  /** Keeps an existing title id; otherwise derives one from the window, unique in the document. */
  const ensureWindowTitleId = (win, title) => {
    if (title.id) return title.id;
    const owner = win.id || (win.dataset.appWindow ? `${win.dataset.appWindow}-window` : "");
    let id = owner ? `${owner}-title` : "";
    while (!id || document.getElementById(id)) {
      generatedWindowTitleCount += 1;
      id = `window-title-${generatedWindowTitleCount}`;
    }
    title.id = id;
    return id;
  };

  /**
   * Exposes a top-level window as a non-modal dialog named by its title bar.
   * Explicit non-dialog roles, existing names, and existing `aria-modal` values
   * are kept; nested and untitled windows are left alone. Returns whether the
   * window carries dialog semantics afterwards.
   */
  const applyWindowDialogSemantics = (win) => {
    if (!(win instanceof Element) || win.parentElement?.closest(".window")) return false;
    const role = win.getAttribute("role");
    if (role && !WINDOW_DIALOG_ROLES.has(role)) return false;
    if (!win.hasAttribute("aria-labelledby") && !win.hasAttribute("aria-label")) {
      const title = ownWindowTitle(win);
      if (!title) return false;
      win.setAttribute("aria-labelledby", ensureWindowTitleId(win, title));
    }
    if (!role) win.setAttribute("role", "dialog");
    return true;
  };

  const VIDEO_EDITOR_PATH = "/video-editor/";

  const LAUNCH_PROMPT_POPUP_ERROR =
    "The new tab was blocked. Allow pop-ups for this site, then choose Yes again.";

  /** Yes/No prompts that open a sibling route in a new tab, keyed by their app window id. */
  const NEW_TAB_LAUNCH_PROMPTS = Object.freeze({
    "video-editor": Object.freeze({ path: VIDEO_EDITOR_PATH, source: "video-editor-launcher" }),
  });

  const lockMobileViewportZoom = () => {
    let lastTouchEndAt = 0;
    const blockGesture = (event) => event.preventDefault();
    ["gesturestart", "gesturechange", "gestureend"].forEach((eventName) => {
      document.addEventListener(eventName, blockGesture, { passive: false });
    });
    document.addEventListener(
      "touchmove",
      (event) => {
        if (event.touches && event.touches.length > 1) event.preventDefault();
      },
      { passive: false },
    );
    document.addEventListener(
      "touchend",
      (event) => {
        const target = event.target instanceof Element ? event.target : event.target?.parentElement;
        if (target?.closest("input, textarea, select")) return;
        const now = Date.now();
        if (now - lastTouchEndAt <= 300) event.preventDefault();
        lastTouchEndAt = now;
      },
      { passive: false },
    );
  };

  const activateVisibleContent = (root) => {
    if (!root) return;
    if (!isHomeActivationReady()) {
      runAfterHomeActivation(() => activateVisibleContent(root));
      return;
    }
    if (!contentActivators.length) {
      loadDeferredMedia(root, true);
      return;
    }
    contentActivators.forEach((activate) => {
      activate(root);
    });
  };

  const isWindowVisible = (win) =>
    Boolean(win && !win.classList.contains("is-hidden") && !win.classList.contains("is-closing"));

  const activeWindowKeyHandlers = new Map();

  /** Registers an ordered keyboard handler for one active app window. */
  const registerActiveWindowKeyHandler = (appId, handler) => {
    if (!activeWindowKeyHandlers.has(appId)) activeWindowKeyHandlers.set(appId, []);
    activeWindowKeyHandlers.get(appId).push(handler);
  };

  const dispatchActiveWindowKeydown = (event) => {
    if (event.defaultPrevented || !isPageActive(document)) return;
    const win = getActiveWindow();
    if (!isWindowVisible(win)) return;
    const appId = win.getAttribute("data-app-window");
    const handlers = activeWindowKeyHandlers.get(appId);
    if (!handlers) return;
    for (const handler of handlers) {
      if (handler(event, win) || event.defaultPrevented) break;
    }
  };

  document.addEventListener("keydown", dispatchActiveWindowKeydown);

  const pauseMediaPlayback = (root) => {
    if (!root) return;
    // Event loop artwork replaced an animated GIF, so it keeps running while its
    // window is visible and stops only when the window hides.
    root.querySelectorAll("video:not([data-loop-video]), audio").forEach((media) => {
      media.pause();
    });
  };

  const isVisibleMediaElement = (media) =>
    Boolean(
      media &&
        !media.closest(".viewer-content.is-hidden") &&
        !media.closest('.window[data-media-closing="true"]') &&
        !media.closest(".app-window.is-hidden, .home-window.is-hidden"),
    );

  const playMediaElement = (media) => {
    if (!isHomeActivationReady()) {
      runAfterHomeActivation(() => playMediaElement(media));
      return;
    }
    if (!media || !isVisibleMediaElement(media)) return;
    if (!media.getAttribute("src") && media.dataset.src) {
      media.setAttribute("src", media.dataset.src);
      media.load();
    }
    const playRequest = media.play();
    if (playRequest && typeof playRequest.catch === "function") {
      playRequest.catch(() => {
        // Some browsers block autoplay unless it follows a user gesture.
      });
    }
  };

  const playActiveAutoplayVideos = (root) => {
    if (!root) return;
    const win = root.matches(".window") ? root : root.closest(".window");
    if (win && win.dataset.mediaClosing === "true") return;
    if (win && !isWindowVisible(win)) return;
    root.querySelectorAll("video[data-autoplay-on-active]").forEach(playMediaElement);
  };

  const stopMediaPlayback = (root) => {
    if (!root) return;

    root.querySelectorAll("video, audio").forEach((media) => {
      media.pause();
      if (!media.matches("[data-unload-on-hide]")) return;
      const src = media.getAttribute("src");
      if (src) media.dataset.src = src;
      media.removeAttribute("src");
      media.load();
    });

    root.querySelectorAll("iframe[data-unload-on-hide]").forEach((iframe) => {
      const src = iframe.getAttribute("src");
      if (src) iframe.dataset.src = src;
      iframe.removeAttribute("src");
    });
  };

  const selectWindowTab = (win, viewId) => {
    if (!win) return;
    const selectorButtons = win.querySelectorAll(".selector-item");
    const viewerPanels = win.querySelectorAll(".viewer-content");

    selectorButtons.forEach((button) => {
      button.classList.toggle("is-active", button.getAttribute("data-view") === viewId);
    });

    viewerPanels.forEach((panel) => {
      const isMatch = panel.getAttribute("data-view") === viewId;
      panel.classList.toggle("is-hidden", !isMatch);
      if (!isMatch) stopMediaPlayback(panel);
    });
  };

  /** Use the declared default when the opening view differs from the first dated entry. */
  const resetWindowToFirstTab = (win) => {
    if (!win) return;
    const firstButton =
      win.querySelector(".selector-item[data-default-view]") ??
      win.querySelector(".selector-item[data-view]:not(.selector-item--pinned)");
    if (firstButton) selectWindowTab(win, firstButton.getAttribute("data-view"));
  };

  const restartWindowAnimation = (win, animationClass) => {
    if (!win) return;
    win.classList.remove("is-opening", "is-closing");
    void win.offsetWidth;
    win.classList.add(animationClass);
  };

  const bringWindowToFront = (win) => {
    if (!win || win.classList.contains("is-hidden")) return;
    if (activeWindow && activeWindow !== win) pauseMediaPlayback(activeWindow);
    activeWindow = win;
    suspendedActiveWindow = null;
    win.style.zIndex = String(nextWindowZIndex());
    playActiveAutoplayVideos(win);
    activeWindowObservers.forEach((observer) => {
      observer.onActivate?.(win);
    });
  };

  const activatePointerWindow = (event) => bringWindowToFront(event.currentTarget);

  // A stable listener lets the shell and the event lifecycle bind the same window once.
  const bindWindowActivation = (win) =>
    win.addEventListener("pointerdown", activatePointerWindow, true);

  const isSmallResizableWindow = (win) => {
    if (!win) return false;
    if (
      win.classList.contains("study-window") ||
      win.classList.contains("pdf-window") ||
      win.classList.contains("minesweeper-window") ||
      win.classList.contains("solitaire-window")
    ) {
      return false;
    }

    const rect = win.getBoundingClientRect();
    return rect.width <= 760 && rect.height <= 620;
  };

  const getTaskbarViewportClearance = () => {
    const taskbar = document.querySelector(".taskbar");
    if (!taskbar) return 0;
    const rect = taskbar.getBoundingClientRect();
    if (rect.height <= 0 || rect.bottom <= 0 || rect.top >= window.innerHeight) return 0;
    return Math.max(0, window.innerHeight - rect.top);
  };

  /**
   * How far the opening or closing animation has scaled a window on each axis.
   * Both scale it about its centre, so a length on screen divided by this is
   * that length at rest.
   */
  const readWindowScale = (win) => {
    const { scale } = getComputedStyle(win);
    if (scale === "none") return { scaleX: 1, scaleY: 1 };
    const [scaleX, scaleY = scaleX] = scale.split(" ").map(Number);
    return { scaleX, scaleY };
  };

  /**
   * The rectangle a window fills at rest. Positions are written for that
   * rectangle, so one taken from the scaled outline moves the window by the
   * difference between the two.
   */
  const readWindowRestRect = (win) => {
    const outline = win.getBoundingClientRect();
    const { scaleX, scaleY } = readWindowScale(win);
    const width = outline.width / scaleX;
    const height = outline.height / scaleY;
    return {
      left: outline.left + (outline.width - width) / 2,
      top: outline.top + (outline.height - height) / 2,
      width,
      height,
    };
  };

  const readWindowTitleBarClampGeometry = (win) => {
    const titleBar = win?.querySelector(".title-bar");
    if (!win || !titleBar) return null;

    const rect = win.getBoundingClientRect();
    const titleRect = titleBar.getBoundingClientRect();
    const { scaleX, scaleY } = readWindowScale(win);
    return {
      height: titleRect.height / scaleY,
      offsetX: (titleRect.left - rect.left) / scaleX,
      offsetY: (titleRect.top - rect.top) / scaleY,
      width: titleRect.width / scaleX,
    };
  };

  // Use the same reachable title-bar limits for dragging and viewport changes.
  const titleBarBounds = ({ width, height, offsetX, offsetY }, clearance) => {
    const travel = window.innerWidth - width;
    return {
      minLeft: Math.min(0, travel) - offsetX,
      maxLeft: Math.max(0, travel) - offsetX,
      minTop: -offsetY,
      maxTop: Math.max(0, window.innerHeight - clearance - height) - offsetY,
    };
  };

  const clampWindowTitleBarPosition = (
    win,
    left,
    top,
    geometry = readWindowTitleBarClampGeometry(win),
    clearance = getTaskbarViewportClearance(),
  ) => {
    if (!geometry) return { left, top };
    const { minLeft, maxLeft, minTop, maxTop } = titleBarBounds(geometry, clearance);
    return {
      left: Math.round(clampNumber(left, minLeft, maxLeft)),
      top: Math.round(clampNumber(top, minTop, maxTop)),
    };
  };

  const setWindowTitleBarClampedPosition = (win, left, top, geometry) => {
    const position = clampWindowTitleBarPosition(win, left, top, geometry);
    const { insetX, insetY } = windowVisualInsets(win);
    win.style.left = `${position.left - insetX}px`;
    win.style.top = `${position.top - insetY}px`;
    return position;
  };

  const clampWindowFullyIntoViewport = (win, { padding = 12 } = {}) => {
    if (!win) return null;
    const rect = readWindowRestRect(win);
    const clearance = getTaskbarViewportClearance();
    const availableWidth = Math.max(1, window.innerWidth - padding * 2);
    const availableHeight = Math.max(1, window.innerHeight - clearance - padding * 2);
    const maxLeft = Math.max(padding, window.innerWidth - rect.width - padding);
    const maxTop = Math.max(padding, window.innerHeight - clearance - rect.height - padding);
    const nextLeft =
      rect.width > availableWidth ? padding : Math.round(clampNumber(rect.left, padding, maxLeft));
    const nextTop =
      rect.height > availableHeight ? padding : Math.round(clampNumber(rect.top, padding, maxTop));

    win.classList.remove("app-window--center");
    win.style.translate = "0 0";
    win.style.left = `${nextLeft}px`;
    win.style.top = `${nextTop}px`;
    return { left: nextLeft, top: nextTop };
  };

  // One captured interaction across title bars, resize handles and dividers.
  let activeWindowGesture = null;

  const canStartWindowGesture = (event) =>
    event.isPrimary && event.button === 0 && !activeWindowGesture;

  const startWindowGesture = (win, target, event, { move, render, finish }) => {
    if (!canStartWindowGesture(event)) return false;
    const pointerId = event.pointerId;
    let frameId = 0;
    let pending = false;
    let ended = false;
    let lastX = event.clientX;
    let lastY = event.clientY;
    const flush = () => {
      frameId = 0;
      if (!pending) return;
      pending = false;
      render();
    };
    const update = (pointerEvent) => {
      if (pointerEvent.clientX === lastX && pointerEvent.clientY === lastY) return;
      lastX = pointerEvent.clientX;
      lastY = pointerEvent.clientY;
      move(pointerEvent);
      pending = true;
    };
    const end = (cancelled) => {
      if (ended) return;
      ended = true;
      if (frameId) cancelAnimationFrame(frameId);
      flush();
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onCancel);
      target.removeEventListener("lostpointercapture", onCancel);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      hiddenObserver.disconnect();
      activeWindowGesture = null;
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
      finish(cancelled);
    };
    const onMove = (pointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      if (pointerEvent.pointerType === "mouse" && !(pointerEvent.buttons & 1)) {
        end(true);
        return;
      }
      update(pointerEvent);
      if (pending && !frameId) frameId = requestAnimationFrame(flush);
    };
    const onUp = (pointerEvent) => {
      if (pointerEvent.pointerId !== pointerId) return;
      update(pointerEvent);
      end(false);
    };
    const onCancel = (pointerEvent) => {
      if (pointerEvent.pointerId === pointerId) end(true);
    };
    const onBlur = () => end(true);
    const onVisibility = () => {
      if (document.hidden) end(true);
    };
    const hiddenObserver = new MutationObserver(() => {
      if (!target.isConnected || target.closest("[hidden], .is-hidden, .is-closing")) end(true);
    });
    // Include overlay hosts, but ignore unrelated changes within the desktop.
    for (let node = target; node; node = node.parentElement) {
      hiddenObserver.observe(node, {
        childList: true,
        attributes: true,
        attributeFilter: ["class", "hidden"],
      });
    }
    activeWindowGesture = { win, cancel: onBlur };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onCancel);
    target.addEventListener("lostpointercapture", onCancel);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    try {
      target.setPointerCapture(pointerId);
    } catch (error) {
      // The browser can lose the pointer while a press brings a window forward.
      end(true);
      if (error.name !== "NotFoundError") throw error;
      return false;
    }
    return true;
  };

  const readWindowDragGeometry = (win, placement, rect) => {
    const managedGeometry = placement?.dragGeometry?.(win, rect);
    if (managedGeometry) return managedGeometry;
    const geometry = readWindowTitleBarClampGeometry(win);
    return {
      ...titleBarBounds(geometry, getTaskbarViewportClearance()),
      ...(placement?.insets?.(win) || { insetX: 0, insetY: 0 }),
    };
  };

  const isWindowDragDisabled = (win) => Boolean(win?.hasAttribute("data-no-drag"));

  const syncPortfolioBodyHeight = (body, outerHeight, titleHeight) => {
    if (!body) return;
    const nextHeight = Math.max(180, Math.round(outerHeight - titleHeight - 18));
    body.style.height = `${nextHeight}px`;
    body.style.maxHeight = `${nextHeight}px`;
  };

  const setPortfolioExpandedState = (win, width, height) => {
    if (!win || !win.classList.contains("portfolio-window")) return;
    win.classList.toggle("is-window-expanded", width >= 780 || height >= 560);
  };

  const setPortfolioResponsiveState = (win, width, height) => {
    if (!win || !win.classList.contains("portfolio-window")) return;
    if (!width || !height) {
      const rect = win.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
    }
    if (!width || !height) return;

    win.classList.toggle("is-portfolio-narrow", width < 540);
    win.classList.toggle("is-portfolio-short", height < 360);
    setPortfolioExpandedState(win, width, height);
  };

  // Consume overshoot at a limit so the first pixel back moves the edge.
  const resizeAxis = (size, pointer, min, max) => (nextPointer) => {
    size = clampNumber(size + nextPointer - pointer, min, max);
    pointer = nextPointer;
    return size;
  };

  const initPortfolioCornerResize = () => {
    document.querySelectorAll(".portfolio-window").forEach((win) => {
      win.classList.add("is-corner-resizable");
      // Let the browser hit-test the existing 24px corner, even on touch.
      const handle = document.createElement("span");
      handle.className = "portfolio-resize-handle";
      handle.setAttribute("aria-hidden", "true");
      handle.setAttribute("data-custom-cursor-guard", "");
      win.append(handle);
      handle.addEventListener("pointerenter", () => win.classList.add("is-resize-hover"));
      handle.addEventListener("pointerleave", () => win.classList.remove("is-resize-hover"));
      handle.addEventListener("pointerdown", (event) => {
        if (!canStartWindowGesture(event)) return;
        event.preventDefault();
        expandedWindowState.delete(win);
        const rect = win.getBoundingClientRect();
        const body = win.querySelector(".window-body");
        const titleHeight = win.querySelector(".title-bar")?.offsetHeight ?? 22;
        const minWidth = clampNumber(window.innerWidth - 24, 240, 280);
        const minHeight = clampNumber(window.innerHeight - 96, 180, 220);
        const resizeWidth = resizeAxis(
          rect.width,
          event.clientX,
          minWidth,
          Math.max(minWidth, window.innerWidth - rect.left - 12),
        );
        const resizeHeight = resizeAxis(
          rect.height,
          event.clientY,
          minHeight,
          Math.max(minHeight, window.innerHeight - rect.top - 58),
        );
        let width = rect.width;
        let height = rect.height;

        win.classList.add("is-manual-resizing");
        document.body.classList.add("is-resizing-window");
        startWindowGesture(win, handle, event, {
          move(pointer) {
            width = Math.round(resizeWidth(pointer.clientX));
            height = Math.round(resizeHeight(pointer.clientY));
          },
          render() {
            win.style.width = `${width}px`;
            win.style.height = `${height}px`;
            syncPortfolioBodyHeight(body, height, titleHeight);
            setPortfolioResponsiveState(win, width, height);
          },
          finish() {
            win.classList.remove("is-manual-resizing");
            document.body.classList.remove("is-resizing-window");
          },
        });
      });

      setPortfolioResponsiveState(win);
    });
  };

  const restoreWindowSize = (win) => {
    const saved = expandedWindowState.get(win);
    if (!saved) {
      if (win) {
        win.classList.remove("is-window-expanded");
        setPortfolioResponsiveState(win);
      }
      return;
    }
    const body = win.querySelector(".window-body");

    win.style.width = saved.width;
    win.style.height = saved.height;
    win.style.left = saved.left;
    win.style.top = saved.top;
    win.style.translate = saved.translate;
    win.classList.toggle("app-window--center", saved.centered);

    if (body) {
      body.style.height = saved.bodyHeight;
      body.style.maxHeight = saved.bodyMaxHeight;
    }

    expandedWindowState.delete(win);
    win.classList.remove("is-window-expanded");
    setPortfolioResponsiveState(win);
  };

  const expandSmallWindow = (win) => {
    if (!win || expandedWindowState.has(win) || !isSmallResizableWindow(win)) return;
    const rect = win.getBoundingClientRect();
    const body = win.querySelector(".window-body");
    const titleHeight = win.querySelector(".title-bar")?.offsetHeight ?? 22;
    const maxWidth = Math.max(320, window.innerWidth - 48);
    const maxHeight = Math.max(260, window.innerHeight - 86);
    const nextWidth = Math.round(
      clampNumber(Math.max(rect.width * 2, rect.width + 240), 0, maxWidth),
    );
    const nextHeight = Math.round(
      clampNumber(Math.max(rect.height * 2, rect.height + 180), 0, maxHeight),
    );
    const maxLeft = Math.max(24, window.innerWidth - nextWidth - 24);
    const maxTop = Math.max(16, window.innerHeight - nextHeight - 70);
    const nextLeft = Math.round(clampNumber(rect.left, 24, maxLeft));
    const nextTop = Math.round(clampNumber(rect.top, 16, maxTop));

    expandedWindowState.set(win, {
      width: win.style.width,
      height: win.style.height,
      left: win.style.left,
      top: win.style.top,
      translate: win.style.translate,
      centered: win.classList.contains("app-window--center"),
      bodyHeight: body ? body.style.height : "",
      bodyMaxHeight: body ? body.style.maxHeight : "",
    });

    win.classList.remove("app-window--center");
    win.style.translate = "0 0";
    win.style.left = `${nextLeft}px`;
    win.style.top = `${nextTop}px`;
    win.style.width = `${nextWidth}px`;
    win.style.height = `${nextHeight}px`;

    if (body) {
      if (win.classList.contains("portfolio-window")) {
        syncPortfolioBodyHeight(body, nextHeight, titleHeight);
      } else {
        const nextBodyHeight = Math.max(120, nextHeight - titleHeight - 18);
        body.style.height = `${nextBodyHeight}px`;
        body.style.maxHeight = `${nextBodyHeight}px`;
      }
    }

    setPortfolioResponsiveState(win, nextWidth, nextHeight);
  };

  const getAppWindow = (appId) => document.querySelector(`[data-app-window="${appId}"]`);

  const launchPromptErrorElement = (appId) =>
    getAppWindow(appId)?.querySelector("[data-launch-prompt-error]") || null;

  const resetLaunchPromptError = (appId) => {
    const error = launchPromptErrorElement(appId);
    if (!error) return;
    error.textContent = "";
    error.hidden = true;
  };

  const showLaunchPromptError = (appId) => {
    const error = launchPromptErrorElement(appId);
    if (!error) return;
    error.textContent = LAUNCH_PROMPT_POPUP_ERROR;
    error.hidden = false;
    requestAnimationFrame(() => {
      const win = getAppWindow(appId);
      if (win) windowPlacementFor(win)?.clamp?.(win);
    });
  };

  const openLaunchPromptInNewTab = (appId) => {
    const prompt = NEW_TAB_LAUNCH_PROMPTS[appId];
    if (!prompt) return;
    resetLaunchPromptError(appId);
    let openedWindow = null;
    try {
      openedWindow = window.open(prompt.path, "_blank");
    } catch (error) {
      showLaunchPromptError(appId);
      return;
    }
    if (!openedWindow) {
      showLaunchPromptError(appId);
      return;
    }
    try {
      openedWindow.opener = null;
    } catch (error) {
      openedWindow.close();
      showLaunchPromptError(appId);
      return;
    }
    notifyActivity("newTabLink", { href: prompt.path, source: prompt.source });
    closeAppWindow(appId);
  };

  // An explicit launch placement takes precedence over registered placement owners.
  const setWindowOpen = (appId, open, placement = null) => {
    const win = getAppWindow(appId);
    if (!win) return;

    if (open && NEW_TAB_LAUNCH_PROMPTS[appId]) {
      resetLaunchPromptError(appId);
    }

    if (open && appId === ADMIN_CONTROLS_APP_ID) {
      const resolvedAppId = resolveAdminControlsLaunchAppId(appId);
      if (resolvedAppId !== appId) {
        configureAdminControlsStandIn("denied");
        if (!win.classList.contains("is-hidden")) {
          setWindowOpen(appId, false);
        }
        const standInWindow = getAppWindow(resolvedAppId);
        const activeFocus =
          document.activeElement instanceof HTMLElement && document.activeElement !== document.body
            ? document.activeElement
            : document.querySelector('.taskbar-icon[data-app="admin-controls"]');
        if (standInWindow && activeFocus) {
          comingSoonFocusReturns.set(standInWindow, activeFocus);
        }
        setWindowOpen(resolvedAppId, true);
        requestAnimationFrame(() => {
          getAppWindow(resolvedAppId)
            ?.querySelector(DIALOG_INITIAL_FOCUS_SELECTOR)
            ?.focus({ preventScroll: true });
        });
        return;
      }
      const standInWindow = getAppWindow(ADMIN_CONTROLS_STAND_IN_APP_ID);
      setWindowOpen(ADMIN_CONTROLS_STAND_IN_APP_ID, false);
      if (standInWindow) comingSoonFocusReturns.delete(standInWindow);
    }

    if (open) {
      windowLifecycle(appId).beforeOpen?.(win);
      delete win.dataset.mediaClosing;
      const isVisible =
        !win.classList.contains("is-hidden") && !win.classList.contains("is-closing");

      if (isVisible) {
        bringWindowToFront(win);
        windowLifecycle(appId).onAlreadyOpen?.(win);
        return;
      }

      win.classList.remove("is-hidden");
      if (win.hasAttribute("aria-hidden")) {
        win.setAttribute("aria-hidden", "false");
      }
      resetWindowToFirstTab(win);
      bringWindowToFront(win);

      if (placement) {
        win.classList.remove("app-window--center");
        placement(win);
      } else if (win.hasAttribute("data-random-viewport-position")) {
        win.classList.remove("app-window--center");
        windowPlacementFor(win)?.position?.(win);
      } else if (win.classList.contains("home-window") || appId === "administrator-alert") {
        win.classList.add("app-window--center");
        win.style.left = "";
        win.style.top = "";
        win.style.translate = "";
      } else {
        const paddingX = 24;
        const paddingY = 24;
        const maxLeft = Math.max(paddingX, window.innerWidth - win.offsetWidth - paddingX);
        const maxTop = Math.max(paddingY, window.innerHeight - win.offsetHeight - 90);
        const randomLeft = paddingX + Math.random() * (maxLeft - paddingX);
        const randomTop = paddingY + Math.random() * (maxTop - paddingY);

        win.classList.remove("app-window--center");
        win.style.translate = "0 0";
        win.style.left = `${Math.round(randomLeft)}px`;
        win.style.top = `${Math.round(randomTop)}px`;
      }

      activateVisibleContent(win);
      setPortfolioResponsiveState(win);
      windowLifecycle(appId).onOpen?.(win);
      restartWindowAnimation(win, "is-opening");
      windowLifecycle(appId).onOpened?.(win);
      if (!isAdminControlsAppId(appId)) {
        notifyActivity("windowOpen", { appId });
      }
      if (appId === "clash-royale") window.ClashRoyaleApp?.load(false);
      return;
    }

    if (win.classList.contains("is-hidden")) return;

    if (appId === "clash-royale") window.ClashRoyaleApp?.cancel();

    if (
      win.matches(FOCUS_RETURN_WINDOW_SELECTOR) &&
      document.activeElement instanceof HTMLElement &&
      !win.contains(document.activeElement)
    ) {
      comingSoonFocusReturns.set(win, document.activeElement);
    }
    if (win.hasAttribute("aria-hidden")) {
      win.setAttribute("aria-hidden", "true");
    }

    win.dataset.mediaClosing = "true";
    stopMediaPlayback(win);

    if (activeWindow === win) activeWindow = null;
    if (suspendedActiveWindow === win) suspendedActiveWindow = null;
    activeWindowObservers.forEach((observer) => {
      observer.onWindowClosed?.(win);
    });

    windowLifecycle(appId).onClose?.(win);

    restoreWindowSize(win);
    win.style.zIndex = String(nextWindowZIndex());
    restartWindowAnimation(win, "is-closing");
    stopMediaPlayback(win);
    if (!isAdminControlsAppId(appId)) {
      notifyActivity("windowClose", { appId });
    }
  };

  const toggleWindow = (appId) => {
    const win = getAppWindow(appId);
    if (win) {
      const shouldOpen =
        win.classList.contains("is-hidden") || win.classList.contains("is-closing");
      if (appId === "administrator" && !shouldOpen) {
        closeAppWindow(appId);
        return;
      }
      setWindowOpen(appId, shouldOpen);
      // (Removed temporary Minesweeper open trigger for achievement.)
    }
  };

  const closeAppWindow = (appId) => {
    windowLifecycle(appId).beforeDismiss?.();
    setWindowOpen(appId, false);
    windowLifecycle(appId).afterDismiss?.();
  };

  const closeAllWindows = () => {
    appWindows.forEach((win) => {
      closeAppWindow(win.getAttribute("data-app-window"));
    });
    closeAllHooks.forEach((hook) => {
      hook();
    });
  };

  const focusAdminControls = () => {
    const target = document.querySelector(
      '#admin-controls-window [role="tab"][aria-selected="true"], #admin-controls-window button',
    );
    target?.focus({ preventScroll: true });
  };

  const openLoadedAdminControls = (focusReturn) => {
    if (!adminControlsAccessCheck()) return false;
    const standInWindow = adminControlsStandInWindow();
    if (standInWindow && !standInWindow.classList.contains("is-hidden")) {
      setWindowOpen(ADMIN_CONTROLS_STAND_IN_APP_ID, false);
      comingSoonFocusReturns.delete(standInWindow);
    }
    configureAdminControlsStandIn("denied");
    const adminWindow = getAppWindow(ADMIN_CONTROLS_APP_ID);
    if (adminWindow && focusReturn) comingSoonFocusReturns.set(adminWindow, focusReturn);
    setWindowOpen(ADMIN_CONTROLS_APP_ID, true);
    requestAnimationFrame(focusAdminControls);
    return true;
  };

  const showAdminControlsStandIn = (focusReturn) => {
    const win = adminControlsStandInWindow();
    if (win && focusReturn) comingSoonFocusReturns.set(win, focusReturn);
    setWindowOpen(ADMIN_CONTROLS_STAND_IN_APP_ID, true);
    requestAnimationFrame(() => adminControlsStandInAction()?.focus({ preventScroll: true }));
  };

  const requestAdminControlsLaunch = async (focusReturn) => {
    if (!adminControlsAccessCheck()) {
      configureAdminControlsStandIn("denied");
      showAdminControlsStandIn(focusReturn);
      return;
    }
    if (adminControlsLaunchPending) {
      if (focusReturn) adminControlsLaunchFocusReturn = focusReturn;
      showAdminControlsStandIn(adminControlsLaunchFocusReturn);
      return;
    }
    if (adminControlsResourcesReady()) {
      openLoadedAdminControls(focusReturn);
      return;
    }

    adminControlsLaunchGeneration += 1;
    const generation = adminControlsLaunchGeneration;
    adminControlsLaunchFocusReturn = focusReturn;
    setAdminControlsResourceBusy(true);
    configureAdminControlsStandIn("loading");
    showAdminControlsStandIn(focusReturn);

    try {
      await loadAdminResources();
    } catch (error) {
      if (generation !== adminControlsLaunchGeneration) return;
      setAdminControlsResourceBusy(false);
      configureAdminControlsStandIn("error");
      showAdminControlsStandIn(adminControlsLaunchFocusReturn);
      return;
    }

    if (generation !== adminControlsLaunchGeneration) return;
    setAdminControlsResourceBusy(false);
    if (!adminControlsAccessCheck()) {
      configureAdminControlsStandIn("denied");
      showAdminControlsStandIn(adminControlsLaunchFocusReturn);
      return;
    }
    openLoadedAdminControls(adminControlsLaunchFocusReturn);
  };

  const handleAdminControlsLauncher = (button) => {
    const adminWindow = getAppWindow(ADMIN_CONTROLS_APP_ID);
    if (isWindowVisible(adminWindow)) {
      closeAppWindow(ADMIN_CONTROLS_APP_ID);
      return;
    }
    if (!adminControlsAccessCheck()) {
      configureAdminControlsStandIn("denied");
      const standInWindow = adminControlsStandInWindow();
      if (isWindowVisible(standInWindow)) closeAppWindow(ADMIN_CONTROLS_STAND_IN_APP_ID);
      else showAdminControlsStandIn(button);
      return;
    }
    void requestAdminControlsLaunch(button);
  };

  registerWindowLifecycle(ADMIN_CONTROLS_STAND_IN_APP_ID, {
    beforeDismiss: cancelAdminControlsLaunch,
  });

  window.addEventListener("pagehide", cancelAdminControlsLaunch);

  initPortfolioCornerResize();

  draggableWindows.forEach(applyWindowDialogSemantics);

  appWindows.forEach((win) => {
    win.addEventListener("animationend", (event) => {
      if (event.target !== win) return;
      if (event.animationName === "retro-window-open") {
        win.classList.remove("is-opening");
        return;
      }
      if (event.animationName === "retro-window-close") {
        stopMediaPlayback(win);
        win.classList.remove("is-closing");
        win.classList.add("is-hidden");
        if (win.matches(FOCUS_RETURN_WINDOW_SELECTOR)) {
          const focusTarget = comingSoonFocusReturns.get(win);
          comingSoonFocusReturns.delete(win);
          const activeFocus = document.activeElement;
          if (
            focusTarget?.isConnected &&
            !focusTarget.closest("[inert]") &&
            typeof focusTarget.focus === "function" &&
            (!activeFocus || activeFocus === document.body || win.contains(activeFocus))
          ) {
            focusTarget.focus({ preventScroll: true });
          }
        }
      }
    });
  });

  document.querySelectorAll(".portfolio-window").forEach((windowEl) => {
    const selectorButtons = windowEl.querySelectorAll(".selector-item");
    const selectorPanel = windowEl.querySelector(".selector-panel");
    const divider = windowEl.querySelector(".panel-divider");

    selectorButtons.forEach((button) => {
      button.addEventListener("click", () => {
        const viewId = button.getAttribute("data-view");
        if (!viewId) return;

        selectWindowTab(windowEl, viewId);
        activateVisibleContent(windowEl);
        windowLifecycle(windowEl.getAttribute("data-app-window")).onTabChange?.(windowEl);
      });
    });

    if (divider && selectorPanel) {
      divider.setAttribute("data-custom-cursor-guard", "");
      divider.addEventListener("pointerdown", (event) => {
        if (!canStartWindowGesture(event)) return;
        const body = windowEl.querySelector(".window-body");
        if (!body) return;
        event.preventDefault();
        const bodyRect = body.getBoundingClientRect();
        const startWidth = selectorPanel.getBoundingClientRect().width;
        // Match the selector's 52% CSS limit as well as the viewer's minimum.
        const maxWidth = clampNumber(
          Math.min(bodyRect.width * 0.52, bodyRect.width - 220),
          200,
          420,
        );
        const resizeWidth = resizeAxis(
          startWidth,
          event.clientX,
          Math.min(startWidth, 200),
          maxWidth,
        );
        let width = startWidth;
        windowEl.classList.add("is-manual-resizing");
        document.body.classList.add("is-resizing-panel");
        startWindowGesture(windowEl, divider, event, {
          move(pointer) {
            width = resizeWidth(pointer.clientX);
          },
          render() {
            if (!selectorPanel.classList.contains("is-resized"))
              selectorPanel.classList.add("is-resized");
            selectorPanel.style.width = `${width}px`;
          },
          finish() {
            windowEl.classList.remove("is-manual-resizing");
            document.body.classList.remove("is-resizing-panel");
          },
        });
      });
    }
  });

  // A random event may take a desktop launch to play first. A hold returns true
  // to take it and must then call `open`, which opens the app at most once.
  const launchHolds = [];
  const holdDesktopLaunches = (hold) => {
    launchHolds.push(hold);
  };
  const isClosed = (win) =>
    Boolean(win && (win.classList.contains("is-hidden") || win.classList.contains("is-closing")));
  const launchApp = (button, launchAppId, win, openOnly) => {
    const opensFocusReturnWindow = Boolean(
      win?.matches(FOCUS_RETURN_WINDOW_SELECTOR) && isClosed(win),
    );
    if (opensFocusReturnWindow) {
      comingSoonFocusReturns.set(win, button);
    }
    if (openOnly) setWindowOpen(launchAppId, true);
    else toggleWindow(launchAppId);
    if (opensFocusReturnWindow) {
      requestAnimationFrame(() => {
        win.querySelector(DIALOG_INITIAL_FOCUS_SELECTOR)?.focus({ preventScroll: true });
      });
    }
  };
  const openFocusReturnDialog = (appId, fallbackTarget) => {
    const win = getAppWindow(appId);
    if (!win) return;
    const focusTarget =
      document.activeElement !== document.body ? document.activeElement : fallbackTarget;
    comingSoonFocusReturns.set(win, focusTarget);
    setWindowOpen(appId, true);
    win.querySelector(DIALOG_INITIAL_FOCUS_SELECTOR)?.focus({ preventScroll: true });
  };

  const holdLaunch = (button, launchAppId, win) => {
    if (!button.classList.contains("desktop-icon") || !isClosed(win)) return false;
    let pending = true;
    const open = () => {
      if (!pending) return;
      pending = false;
      launchApp(button, launchAppId, win, true);
    };
    return launchHolds.some((hold) => hold({ appId: launchAppId, icon: button, open }));
  };

  appButtons.forEach((button) => {
    button.addEventListener("click", (event) => {
      const appId = button.getAttribute("data-app");
      if (windowLifecycle(appId).onLaunch?.(event)) return;
      if (appId === ADMIN_CONTROLS_APP_ID) {
        handleAdminControlsLauncher(button);
        return;
      }
      const launchAppId = resolveAdminControlsLaunchAppId(appId);
      const win = getAppWindow(launchAppId);
      if (holdLaunch(button, launchAppId, win)) return;
      launchApp(button, launchAppId, win, false);
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const focusedFocusReturnWindow =
      document.activeElement instanceof Element
        ? document.activeElement.closest(FOCUS_RETURN_WINDOW_SELECTOR)
        : null;
    const openFocusReturnWindow = [
      focusedFocusReturnWindow,
      activeWindow,
      ...document.querySelectorAll(FOCUS_RETURN_WINDOW_SELECTOR),
    ].find(
      (win) =>
        win?.matches(FOCUS_RETURN_WINDOW_SELECTOR) &&
        !win.classList.contains("is-hidden") &&
        !win.classList.contains("is-closing"),
    );
    if (!openFocusReturnWindow) return;
    event.preventDefault();
    event.stopPropagation();
    closeAppWindow(openFocusReturnWindow.getAttribute("data-app-window"));
  });

  document.querySelectorAll("[data-launch-prompt-open]").forEach((button) => {
    button.addEventListener("click", () => {
      const appId = button.closest("[data-app-window]")?.getAttribute("data-app-window");
      if (appId) openLaunchPromptInNewTab(appId);
    });
  });

  if (startButton) {
    startButton.addEventListener("click", () => {
      notifyActivity("startButton");
      closeAllWindows();
    });
  }

  lockMobileViewportZoom();

  document.addEventListener(
    "pointerdown",
    (event) => {
      if (!activeWindow || !isWindowVisible(activeWindow)) return;
      if (activeWindow.contains(event.target)) return;
      if (!shouldKeepActiveWindowMediaPlaying(activeWindow)) {
        pauseMediaPlayback(activeWindow);
      }
      activeWindowObservers.forEach((observer) => {
        observer.onDeactivate?.();
      });
      activeWindow = null;
      suspendedActiveWindow = null;
    },
    { capture: true },
  );

  const pauseActiveWindowMedia = () => {
    if (!activeWindow) return;
    suspendedActiveWindow = activeWindow;
    pauseMediaPlayback(activeWindow);
    activeWindowObservers.forEach((observer) => {
      observer.onDeactivate?.();
    });
    activeWindow = null;
  };

  const restoreSuspendedActiveWindow = () => {
    if (activeWindow || !suspendedActiveWindow || !isPageActive(document)) {
      return;
    }
    if (!isWindowVisible(suspendedActiveWindow)) {
      suspendedActiveWindow = null;
      return;
    }
    activeWindow = suspendedActiveWindow;
    suspendedActiveWindow = null;
    activeWindowObservers.forEach((observer) => {
      observer.onActivate?.(activeWindow);
    });
  };

  window.addEventListener("blur", pauseActiveWindowMedia);

  window.addEventListener("focus", restoreSuspendedActiveWindow);

  const readVisibleWindowTitleBarClamps = () => {
    const clearance = getTaskbarViewportClearance();
    return [...draggableWindows].flatMap((win) => {
      if (
        win.hidden ||
        activeWindowGesture?.win === win ||
        win.classList.contains("is-hidden") ||
        win.classList.contains("app-window--center") ||
        isWindowDragDisabled(win)
      ) {
        return [];
      }
      const rect = readWindowRestRect(win);
      const geometry = readWindowTitleBarClampGeometry(win);
      const position = clampWindowTitleBarPosition(win, rect.left, rect.top, geometry, clearance);
      const { insetX, insetY } = windowVisualInsets(win);
      return [{ win, left: position.left - insetX, top: position.top - insetY }];
    });
  };

  const clampVisibleWindowTitleBars = (clamps = readVisibleWindowTitleBarClamps()) => {
    clamps.forEach(({ win, left, top }) => {
      win.style.left = `${left}px`;
      win.style.top = `${top}px`;
    });
  };

  const readPortfolioWindowSizes = () =>
    [...document.querySelectorAll(".portfolio-window")].map((win) => {
      const rect = readWindowRestRect(win);
      return { win, width: rect.width, height: rect.height };
    });

  let windowResizeFrameId = 0;

  const dispatchWindowResize = () => {
    // A viewport change can replace a horizontal split with a stacked layout.
    if (activeWindowGesture?.win.classList.contains("is-manual-resizing")) {
      activeWindowGesture.cancel();
    }
    viewportObservers.forEach((observer) => {
      observer.onResize?.();
    });
    if (windowResizeFrameId) return;
    windowResizeFrameId = requestAnimationFrame(() => {
      windowResizeFrameId = 0;

      // Collect layout measurements before any resize handler mutates the page.
      const portfolioWindowSizes = readPortfolioWindowSizes();

      portfolioWindowSizes.forEach(({ win, width, height }) => {
        setPortfolioResponsiveState(win, width, height);
      });
      viewportObservers.forEach((observer) => {
        observer.onFrame?.();
      });
      clampVisibleWindowTitleBars(readVisibleWindowTitleBarClamps());
    });
  };

  window.addEventListener("resize", dispatchWindowResize);

  draggableWindows.forEach((win) => {
    bindWindowActivation(win);

    const titleBar = win.querySelector(".title-bar");
    if (!titleBar) return;
    if (isWindowDragDisabled(win)) return;
    const minimizeButton = win.querySelector('.title-bar-controls button[aria-label="Minimize"]');
    const maximizeButton = win.querySelector('.title-bar-controls button[aria-label="Maximize"]');

    if (maximizeButton) {
      maximizeButton.addEventListener("click", (event) => {
        event.preventDefault();
        expandSmallWindow(win);
      });
    }

    if (minimizeButton) {
      minimizeButton.addEventListener("click", (event) => {
        event.preventDefault();
        restoreWindowSize(win);
      });
    }

    titleBar.addEventListener("pointerdown", (event) => {
      if (!canStartWindowGesture(event) || event.target.closest(".title-bar-controls")) return;
      // Finish only the opening scale; independent event transforms stay intact.
      for (const animation of win.getAnimations()) {
        if (animation.animationName === "retro-window-open") animation.finish();
      }
      const rect = win.getBoundingClientRect();
      const placement = windowPlacementFor(win);
      let geometry = readWindowDragGeometry(win, placement, rect);
      let left = rect.left;
      let top = rect.top;
      let lastX = event.clientX;
      let lastY = event.clientY;
      let didDragWindow = false;
      let geometryDirty = false;
      const baseLeft = left - geometry.insetX;
      const baseTop = top - geometry.insetY;
      const invalidateGeometry = () => {
        geometryDirty = true;
      };
      const refreshGeometry = () => {
        if (!geometryDirty || !win.isConnected || win.closest("[hidden], .is-hidden, .is-closing"))
          return;
        geometry = readWindowDragGeometry(win, placement);
        left = clampNumber(left, geometry.minLeft, geometry.maxLeft);
        top = clampNumber(top, geometry.minTop, geometry.maxTop);
        geometryDirty = false;
      };
      const updatePosition = (moveEvent) => {
        refreshGeometry();
        const dx = moveEvent.clientX - lastX;
        const dy = moveEvent.clientY - lastY;
        lastX = moveEvent.clientX;
        lastY = moveEvent.clientY;
        if (!didDragWindow && Math.hypot(lastX - event.clientX, lastY - event.clientY) > 3)
          didDragWindow = true;
        // Discard excess travel at each edge so reversal responds immediately.
        left = clampNumber(left + dx, geometry.minLeft, geometry.maxLeft);
        top = clampNumber(top + dy, geometry.minTop, geometry.maxTop);
      };
      const renderPosition = () => {
        refreshGeometry();
        win.style.translate = `${left - geometry.insetX - baseLeft}px ${top - geometry.insetY - baseTop}px`;
      };
      // Pin the rendered position before removing percentage-based centering.
      win.style.left = `${baseLeft}px`;
      win.style.top = `${baseTop}px`;
      win.classList.remove("app-window--center");
      win.style.translate = "0 0";
      win.classList.add("is-window-dragging");
      setPointerHeldItemCursor("window-drag", true);
      const geometryObserver = new ResizeObserver(invalidateGeometry);
      geometryObserver.observe(win);
      geometryObserver.observe(titleBar);
      if (taskbar) geometryObserver.observe(taskbar);
      const classObserver = new MutationObserver(invalidateGeometry);
      classObserver.observe(win, { attributes: true, attributeFilter: ["class"] });
      window.addEventListener("resize", invalidateGeometry);
      startWindowGesture(win, titleBar, event, {
        move: updatePosition,
        render: renderPosition,
        finish: (cancelled) => {
          geometryObserver.disconnect();
          classObserver.disconnect();
          window.removeEventListener("resize", invalidateGeometry);
          refreshGeometry();
          win.style.left = `${left - geometry.insetX}px`;
          win.style.top = `${top - geometry.insetY}px`;
          win.style.translate = "0 0";
          win.classList.remove("is-window-dragging");
          setPointerHeldItemCursor("window-drag", false);
          if (
            !cancelled &&
            didDragWindow &&
            !isAdminControlsAppId(win.getAttribute("data-app-window"))
          ) {
            notifyActivity("windowDrag", {
              appId: win.getAttribute("data-app-window") || "",
              windowId: win.id || "",
            });
          }
          windowLifecycle(win.getAttribute("data-app-window")).onDragEnd?.(win);
        },
      });
    });
  });

  closeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const appId = button.getAttribute("data-close");
      if (
        appId === ADMIN_CONTROLS_STAND_IN_APP_ID &&
        button === adminControlsStandInAction() &&
        adminControlsStandInWindow()?.dataset.adminResourceState === "error"
      ) {
        void requestAdminControlsLaunch(adminControlsLaunchFocusReturn);
        return;
      }
      closeAppWindow(appId);
    });
  });

  window.homeWindows = Object.freeze({
    bindWindowActivation,
    bringWindowToFront,
    ADMIN_CONTROLS_APP_ID,
    ADMIN_CONTROLS_STAND_IN_APP_ID,
    openFocusReturnDialog,
    DIALOG_INITIAL_FOCUS_SELECTOR,
    activateVisibleContent,
    applyWindowDialogSemantics,
    cancelAdminControlsLaunch,
    clampWindowFullyIntoViewport,
    closeAppWindow,
    currentTopZIndex,
    getActiveWindow,
    getAppWindow,
    holdDesktopLaunches,
    isAdminControlsAppId,
    isVisibleMediaElement,
    isWindowVisible,
    nextWindowZIndex,
    pauseActiveWindowMedia,
    playActiveAutoplayVideos,
    playMediaElement,
    readWindowRestRect,
    registerActiveWindowObserver,
    registerActiveWindowKeyHandler,
    registerAdminControlsAccess,
    registerCloseAllHook,
    registerContentActivator,
    registerMediaPauseGuard,
    registerViewportObserver,
    registerWindowLifecycle,
    registerWindowPlacement,
    restartWindowAnimation,
    restoreSuspendedActiveWindow,
    setWindowFocusReturn,
    setWindowOpen,
    setWindowTitleBarClampedPosition,
    wasAdminControlsResetReload,
  });
})();
