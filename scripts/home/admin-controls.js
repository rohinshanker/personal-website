(() => {
  const STORAGE_KEY = "personalSiteAdminControlsV1";
  const RESET_PENDING_KEY = "personalSiteAdminControlsResetPendingV1";
  const RANDOM_EVENT_VALUE = "__random__";
  const SEQUENCE_EVENT_VALUE = "__sequence__";
  const STATE_VERSION = 1;
  const SEQUENCE_LENGTH = 24;
  const MAX_SEED_NAMES = 50;
  const MAX_BINDING_INTERVAL = 999;
  const MAX_BINDING_LIMIT = 999;

  const DEFAULT_STATE = Object.freeze({
    version: STATE_VERSION,
    activeTab: "run",
    countdown: 3,
    hideBeforeTrigger: true,
    showCountdown: true,
    bindings: Object.freeze([]),
    sequenceSeed: "promo-001",
    seedNames: Object.freeze(["promo-001"]),
    sequence: Object.freeze([]),
    sequenceCursor: 0,
    frequency: 15,
    duration: 30,
    intensity: "medium",
    shotList: Object.freeze([]),
    cueCursor: -1,
    guide: "off",
    safeArea: false,
    audio: true,
    visualEffects: true,
    privacy: false,
    promoRandomMode: false,
    pauseNatural: true,
  });

  const TAB_VALUES = new Set(["run", "events", "bindings", "capture"]);
  const COUNTDOWN_VALUES = new Set([0, 3, 5, 10]);
  const FREQUENCY_VALUES = new Set([5, 15, 30, 60]);
  const DURATION_VALUES = new Set([15, 30, 60, 120]);
  const INTENSITY_VALUES = new Set(["low", "medium", "high"]);
  const GUIDE_VALUES = new Set(["off", "vertical", "square", "landscape"]);
  const EVENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,95}$/;
  const TARGET_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_.:-]{0,159}$/;
  const APP_TARGET_PATTERN = /^app:([a-z0-9][a-z0-9-]{0,63}):(desktop|taskbar|other-\d{1,2})$/;
  const NAMED_TARGET_PATTERN = /^named:([a-z0-9][a-z0-9:-]{0,159})$/;
  const ACTION_TARGET_PATTERN = /^action:([a-f0-9]{8}):(\d{1,2})$/;
  const GITHUB_TARGET_PATTERN = /^github:(\d{1,2})$/;
  const EVENT_PREVIEW_STYLESHEETS = Object.freeze([
    "style.css?v=html-semantics-20260927",
    "styles/home/base.css?v=site-settings-20261221",
    "styles/home/random-events.css?v=site-settings-20261221",
  ]);
  const EVENT_PREVIEW_STAGE_STYLES = `
  :host {
    contain: layout paint size;
    display: block;
    height: 100%;
    width: 100%;
  }

  .admin-event-preview-stage {
    background: var(--bg-image) center / cover no-repeat #008080;
    height: 100%;
    overflow: hidden;
    position: relative;
    width: 100%;
  }

  .admin-event-preview-empty {
    align-items: center;
    color: #fff;
    display: flex;
    height: 100%;
    justify-content: center;
    margin: 0;
    padding: 12px;
    text-align: center;
    text-shadow: 1px 1px #000;
  }

  [data-admin-event-preview-window] {
    bottom: auto !important;
    margin: 0 !important;
    max-height: none !important;
    max-width: none !important;
    position: absolute !important;
    right: auto !important;
    transform-origin: top left !important;
    translate: none !important;
    z-index: 1 !important;
  }
`;

  const cloneDefaults = () => ({
    ...DEFAULT_STATE,
    bindings: [],
    seedNames: [...DEFAULT_STATE.seedNames],
    sequence: [],
    shotList: [],
  });

  const cleanText = (value, maximum = 160) =>
    String(value || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, maximum);

  const normalizeSeedNames = (value) => {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    return value
      .map((seedName) => cleanText(seedName, 64))
      .filter((seedName) => {
        if (!seedName || seen.has(seedName)) return false;
        seen.add(seedName);
        return true;
      })
      .slice(0, MAX_SEED_NAMES);
  };

  const normalizeTargetKey = (value) => {
    const key = String(value || "");
    if (key === "start") return key;
    if (key.startsWith("id:") && TARGET_ID_PATTERN.test(key.slice(3))) return key;
    if (APP_TARGET_PATTERN.test(key)) return key;
    if (NAMED_TARGET_PATTERN.test(key)) return key;
    if (ACTION_TARGET_PATTERN.test(key)) return key;
    if (GITHUB_TARGET_PATTERN.test(key)) return key;
    return "";
  };

  const normalizeEventChoice = (value) => {
    const eventId = String(value || "");
    if (eventId === RANDOM_EVENT_VALUE || eventId === SEQUENCE_EVENT_VALUE) {
      return eventId;
    }
    return EVENT_ID_PATTERN.test(eventId) ? eventId : "";
  };

  const boundedCount = (value, min, max, fallback) => {
    const number = Number(value);
    if (!Number.isInteger(number)) return fallback;
    return Math.min(max, Math.max(min, number));
  };

  /**
   * A seed fires its event on every `interval`-th click of its target and at
   * most `limit` times (`null` is unlimited). `clicks` and `fires` are its
   * progress; a seed whose fires reached its limit is spent and stays listed.
   * Legacy records carry `mode`: "repeat" became every click without a limit,
   * anything else the old one-shot (every click, once).
   */
  const normalizeBinding = (value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const target = normalizeTargetKey(value.target);
    const eventId = normalizeEventChoice(value.eventId);
    if (!target || !eventId) return null;
    const legacyRepeat = value.mode === "repeat";
    const interval = boundedCount(value.interval, 1, MAX_BINDING_INTERVAL, 1);
    let limit;
    if ("limit" in value) {
      limit = value.limit === null ? null : boundedCount(value.limit, 1, MAX_BINDING_LIMIT, 1);
    } else {
      limit = legacyRepeat ? null : 1;
    }
    const fires = boundedCount(value.fires, 0, limit ?? Number.MAX_SAFE_INTEGER, 0);
    const clicks = boundedCount(value.clicks, 0, Number.MAX_SAFE_INTEGER, 0);
    return {
      target,
      label: cleanText(value.label, 96) || "Site control",
      eventId,
      interval,
      limit,
      clicks,
      fires,
    };
  };

  const isBindingSpent = (binding) => binding.limit !== null && binding.fires >= binding.limit;

  /**
   * Counts one activation of a seeded control. The event fires on every
   * multiple of the interval; only a fire uses up the limit. A spent seed
   * neither counts nor fires.
   */
  const recordBindingActivation = (binding) => {
    if (isBindingSpent(binding)) return { binding, counted: false, fired: false };
    const clicks = binding.clicks + 1;
    const fired = clicks % binding.interval === 0;
    return {
      binding: { ...binding, clicks, fires: binding.fires + (fired ? 1 : 0) },
      counted: true,
      fired,
    };
  };

  /** Re-arms a seed: progress returns to zero and the full limit is available again. */
  const rearmBinding = (binding) => ({ ...binding, clicks: 0, fires: 0 });

  /** Short rule text, e.g. "every 3 clicks, 2 of 5 left" or "every click, unlimited". */
  const describeBindingRule = (binding) => {
    const cadence = binding.interval === 1 ? "every click" : `every ${binding.interval} clicks`;
    if (binding.limit === null) return `${cadence}, unlimited`;
    if (isBindingSpent(binding)) return `${cadence}, spent (0 of ${binding.limit} left)`;
    return `${cadence}, ${binding.limit - binding.fires} of ${binding.limit} left`;
  };

  const normalizeCue = (value) => {
    if (typeof value === "string") {
      const label = cleanText(value, 180);
      return label ? { label, eventId: "" } : null;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const label = cleanText(value.label, 180);
    if (!label) return null;
    const eventId = value.eventId ? normalizeEventChoice(value.eventId) : "";
    return { label, eventId };
  };

  const normalizeState = (value) => {
    const normalized = cloneDefaults();
    if (!value || typeof value !== "object" || Array.isArray(value)) return normalized;
    if (value.version !== STATE_VERSION) return normalized;

    if (TAB_VALUES.has(value.activeTab)) normalized.activeTab = value.activeTab;
    const countdown = Number(value.countdown);
    if (COUNTDOWN_VALUES.has(countdown)) normalized.countdown = countdown;
    normalized.hideBeforeTrigger = value.hideBeforeTrigger !== false;
    normalized.showCountdown = value.showCountdown !== false;
    normalized.bindings = Array.isArray(value.bindings)
      ? value.bindings.map(normalizeBinding).filter(Boolean).slice(0, 100)
      : [];
    normalized.sequenceSeed = cleanText(value.sequenceSeed, 64) || DEFAULT_STATE.sequenceSeed;
    normalized.seedNames = Array.isArray(value.seedNames)
      ? normalizeSeedNames(value.seedNames)
      : [normalized.sequenceSeed];
    normalized.sequence = Array.isArray(value.sequence)
      ? value.sequence
          .map((eventId) => String(eventId || ""))
          .filter((eventId) => EVENT_ID_PATTERN.test(eventId))
          .slice(0, 100)
      : [];
    const cursor = Number(value.sequenceCursor);
    normalized.sequenceCursor = Number.isInteger(cursor) && cursor >= 0 ? cursor : 0;
    const frequency = Number(value.frequency);
    if (FREQUENCY_VALUES.has(frequency)) normalized.frequency = frequency;
    const duration = Number(value.duration);
    if (DURATION_VALUES.has(duration)) normalized.duration = duration;
    if (INTENSITY_VALUES.has(value.intensity)) normalized.intensity = value.intensity;
    normalized.shotList = Array.isArray(value.shotList)
      ? value.shotList.map(normalizeCue).filter(Boolean).slice(0, 100)
      : [];
    const cueCursor = Number(value.cueCursor);
    normalized.cueCursor = Number.isInteger(cueCursor) ? cueCursor : -1;
    if (GUIDE_VALUES.has(value.guide)) normalized.guide = value.guide;
    normalized.safeArea = value.safeArea === true;
    normalized.audio = value.audio !== false;
    normalized.visualEffects = value.visualEffects !== false;
    normalized.privacy = value.privacy === true;
    normalized.promoRandomMode = value.promoRandomMode === true;
    normalized.pauseNatural = value.pauseNatural !== false;
    return normalized;
  };

  const hashString = (value) => {
    let hash = 2166136261;
    for (const character of String(value)) {
      hash ^= character.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  };

  const createSeededSequence = (seed, eventIds, length = SEQUENCE_LENGTH) => {
    const choices = Array.from(
      new Set(
        (Array.isArray(eventIds) ? eventIds : []).map((eventId) =>
          String(eventId && typeof eventId === "object" ? eventId.id || "" : eventId || ""),
        ),
      ),
    )
      .filter((eventId) => EVENT_ID_PATTERN.test(eventId))
      .sort();
    if (!choices.length) return [];

    let randomState = hashString(cleanText(seed, 64) || DEFAULT_STATE.sequenceSeed) || 1;
    const random = () => {
      randomState += 0x6d2b79f5;
      let value = randomState;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
    const safeLength = Math.max(1, Math.min(100, Math.floor(Number(length) || SEQUENCE_LENGTH)));
    const sequence = [];
    for (let index = 0; index < safeLength; index += 1) {
      let choiceIndex = Math.floor(random() * choices.length);
      if (
        choices.length > 1 &&
        sequence.length &&
        choices[choiceIndex] === sequence[sequence.length - 1]
      ) {
        choiceIndex =
          (choiceIndex + 1 + Math.floor(random() * (choices.length - 1))) % choices.length;
      }
      sequence.push(choices[choiceIndex]);
    }
    return sequence;
  };

  const create = ({ runtime, storage, resetStorage, wasResetReload, doc, browserWindow } = {}) => {
    const orchestrator = runtime || window.rohinAdminOrchestrator;
    const pageWindow = browserWindow || window;
    const documentRef = doc || pageWindow.document;
    const localStateStorage = storage || pageWindow.localStorage;
    const transientStorage = resetStorage || pageWindow.sessionStorage;
    const adminWindow = documentRef.getElementById("admin-controls-window");
    if (!orchestrator || !adminWindow) return null;

    const byId = (id) => documentRef.getElementById(id);
    const controls = {
      body: byId("admin-controls-body"),
      status: byId("admin-controls-status"),
      seedCount: byId("admin-seed-count"),
      countdown: byId("admin-countdown"),
      hideBeforeTrigger: byId("admin-hide-before-trigger"),
      showCountdown: byId("admin-show-countdown"),
      startTake: byId("admin-start-take"),
      stopTake: byId("admin-stop-take"),
      resetScene: byId("admin-reset-scene"),
      eventSearch: byId("admin-event-search"),
      eventKind: byId("admin-event-kind"),
      eventList: byId("admin-event-list"),
      eventPreview: byId("admin-event-preview"),
      triggerNow: byId("admin-trigger-now"),
      runSequenceNext: byId("admin-run-sequence-next"),
      addCue: byId("admin-add-cue"),
      targetSearch: byId("admin-target-search"),
      bindingTarget: byId("admin-binding-target"),
      pickTarget: byId("admin-pick-target"),
      bindingEvent: byId("admin-binding-event"),
      bindingInterval: byId("admin-binding-interval"),
      bindingLimit: byId("admin-binding-limit"),
      bindingUnlimited: byId("admin-binding-unlimited"),
      saveBinding: byId("admin-save-binding"),
      clearBindings: byId("admin-clear-bindings"),
      resetBindings: byId("admin-reset-bindings"),
      bindingList: byId("admin-binding-list"),
      sequenceSeed: byId("admin-sequence-seed"),
      seedPicker: byId("admin-seed-picker"),
      seedMenu: byId("admin-seed-menu"),
      seedList: byId("admin-seed-list"),
      generateSequence: byId("admin-generate-sequence"),
      replaySequence: byId("admin-replay-sequence"),
      sequencePreview: byId("admin-sequence-preview"),
      frequency: byId("admin-frequency"),
      duration: byId("admin-duration"),
      intensity: byId("admin-intensity"),
      shotList: byId("admin-shot-list"),
      cueCurrent: byId("admin-cue-current"),
      cuePrev: byId("admin-cue-prev"),
      cueNext: byId("admin-cue-next"),
      showCue: byId("admin-show-cue"),
      guide: byId("admin-guide"),
      safeArea: byId("admin-safe-area"),
      audio: byId("admin-audio"),
      visualEffects: byId("admin-vfx"),
      privacy: byId("admin-privacy"),
      promoRandomMode: byId("admin-promo-random-mode"),
      pauseNatural: byId("admin-pause-natural"),
      clearData: byId("admin-clear-data"),
      countdownOverlay: byId("admin-countdown-overlay"),
      cueOverlay: byId("admin-cue-overlay"),
      guideOverlay: byId("admin-safe-area-guide"),
      announcer: byId("admin-controls-announcer"),
    };

    let state = cloneDefaults();
    try {
      state = normalizeState(JSON.parse(localStateStorage.getItem(STORAGE_KEY) || "null"));
    } catch (error) {
      state = cloneDefaults();
    }

    let resetReload = wasResetReload === true;
    if (typeof wasResetReload !== "boolean") {
      try {
        resetReload = transientStorage.getItem(RESET_PENDING_KEY) === "1";
        if (resetReload) transientStorage.removeItem(RESET_PENDING_KEY);
      } catch (error) {
        resetReload = false;
      }
    }

    const rawEvents = Array.isArray(orchestrator.listEvents?.()) ? orchestrator.listEvents() : [];
    const events = rawEvents
      .map((eventDefinition) => ({
        id: String(eventDefinition?.id || ""),
        label: cleanText(eventDefinition?.label, 180),
        kind: eventDefinition?.kind === "interactive" ? "interactive" : "noninteractive",
      }))
      .filter(
        (eventDefinition) =>
          EVENT_ID_PATTERN.test(eventDefinition.id) && Boolean(eventDefinition.label),
      );
    const eventById = new Map(
      events.map((eventDefinition) => [eventDefinition.id, eventDefinition]),
    );
    const mediaMuteState = new Map();
    const privacyState = new Map();
    const seededIndicatorState = new Map();
    const stableControlLabels = new WeakMap();
    let targetChoices = [];
    let selectedTargetKey = "";
    let focusReturn = null;
    let wasOpen = false;
    let pickingTarget = false;
    let countdownTimer = null;
    let countdownResolve = null;
    let takeInterval = null;
    let takeStopTimer = null;
    let takeActive = false;
    let takeBeatActive = false;
    let takeGeneration = 0;
    let cueOverlayTimer = null;
    let seedIndicatorFrame = null;
    let unsubscribeContentObservation = null;
    let eventPreviewCleanup = null;

    const persist = () => {
      try {
        localStateStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        return true;
      } catch (error) {
        return false;
      }
    };

    const announce = (message) => {
      const text = cleanText(message, 220);
      if (controls.status) controls.status.textContent = text || "Ready · Local only";
      if (controls.announcer) {
        controls.announcer.textContent = "";
        pageWindow.requestAnimationFrame(() => {
          controls.announcer.textContent = text;
        });
      }
    };

    const eventLabel = (eventId) => {
      if (eventId === RANDOM_EVENT_VALUE) return "Random event";
      if (eventId === SEQUENCE_EVENT_VALUE) return "Next sequence cue";
      return eventById.get(eventId)?.label || eventId || "Unknown event";
    };

    const isAdminOpen = () =>
      !adminWindow.classList.contains("is-hidden") &&
      !adminWindow.classList.contains("is-closing") &&
      adminWindow.getAttribute("aria-hidden") !== "true";

    const updatePauseState = () => {
      documentRef.body.classList.toggle("is-admin-controls-open", isAdminOpen());
    };

    const option = (value, label) => {
      const item = documentRef.createElement("option");
      item.value = value;
      item.textContent = label;
      return item;
    };

    const isSeedMenuOpen = () => Boolean(controls.seedMenu && !controls.seedMenu.hidden);

    const closeSeedMenu = ({ focus = false } = {}) => {
      if (!controls.seedMenu || !controls.sequenceSeed) return;
      if (focus) controls.sequenceSeed.focus({ preventScroll: true });
      controls.seedMenu.hidden = true;
      controls.sequenceSeed.setAttribute("aria-expanded", "false");
    };

    const renderSeedNames = () => {
      if (!controls.seedList) return;
      if (!state.seedNames.length) {
        const empty = documentRef.createElement("li");
        empty.className = "admin-empty-state";
        empty.textContent = "No saved seed names.";
        controls.seedList.replaceChildren(empty);
        return;
      }
      controls.seedList.replaceChildren(
        ...state.seedNames.map((seedName, index) => {
          const item = documentRef.createElement("li");
          item.className = "admin-seed-option";
          const select = documentRef.createElement("button");
          select.type = "button";
          select.className = "admin-seed-choice";
          select.textContent = seedName;
          select.setAttribute("data-admin-select-seed", String(index));
          select.setAttribute("aria-label", `Use saved seed ${seedName}`);
          const remove = documentRef.createElement("button");
          remove.type = "button";
          remove.className = "admin-seed-delete";
          remove.textContent = "Delete";
          remove.setAttribute("data-admin-delete-seed", String(index));
          remove.setAttribute("aria-label", `Delete saved seed ${seedName}`);
          item.append(select, remove);
          return item;
        }),
      );
    };

    const openSeedMenu = ({ focusFirst = false } = {}) => {
      if (!controls.seedMenu || !controls.sequenceSeed || !isAdminOpen()) return;
      renderSeedNames();
      controls.seedMenu.hidden = false;
      controls.sequenceSeed.setAttribute("aria-expanded", "true");
      if (focusFirst) {
        controls.seedList.querySelector("[data-admin-select-seed]")?.focus({
          preventScroll: true,
        });
      }
    };

    const rememberSeedName = (seedName) => {
      const normalizedName = cleanText(seedName, 64);
      if (!normalizedName) return;
      state.seedNames = [
        normalizedName,
        ...state.seedNames.filter((candidate) => candidate !== normalizedName),
      ].slice(0, MAX_SEED_NAMES);
      renderSeedNames();
    };

    const formatControlLabel = (element) => {
      if (stableControlLabels.has(element)) return stableControlLabels.get(element);
      const explicit = cleanText(
        element.getAttribute("aria-label") || element.getAttribute("title") || element.textContent,
        96,
      );
      const appId = element.getAttribute("data-app");
      const windowName = element
        .closest(".window")
        ?.querySelector(":scope > .title-bar .title-bar-text")?.textContent;
      let label = explicit || "Site control";
      if (appId) {
        const location = element.classList.contains("desktop-icon")
          ? "Desktop"
          : element.classList.contains("taskbar-icon")
            ? "Dock"
            : "App control";
        label = `${explicit || `Open ${appId}`} (${location})`;
      } else if (windowName && explicit) label = `${cleanText(windowName, 48)} — ${explicit}`;
      stableControlLabels.set(element, label);
      return label;
    };

    const actionFingerprint = (element) => {
      const pieces = [
        element.tagName,
        element.getAttribute("data-close"),
        element.getAttribute("data-game-stats-open"),
        element.getAttribute("data-game-stats-refresh"),
        element.getAttribute("name"),
        element.getAttribute("type"),
        formatControlLabel(element),
      ];
      return hashString(pieces.join("|")).toString(16).padStart(8, "0");
    };

    const eligibleTargets = () =>
      Array.from(documentRef.querySelectorAll("button, a[href]")).filter(
        (element) =>
          !element.closest("#admin-controls-window, #admin-controls-stand-in-window") &&
          !element.closest("#admin-countdown-overlay") &&
          element.getAttribute("data-app") !== "admin-controls" &&
          !element.hasAttribute("data-admin-seed-description"),
      );

    const descriptorForTarget = (element) => {
      if (!(element instanceof pageWindow.Element)) return "";
      const control = element.closest("button, a[href]");
      if (!control || control.closest("#admin-controls-window, #admin-controls-stand-in-window")) {
        return "";
      }
      if (control.id && TARGET_ID_PATTERN.test(control.id)) return `id:${control.id}`;
      if (control.matches(".start-button")) return "start";

      const namedTarget = control.getAttribute("data-admin-target");
      if (namedTarget && NAMED_TARGET_PATTERN.test(`named:${namedTarget}`)) {
        return `named:${namedTarget}`;
      }

      const appId = control.getAttribute("data-app");
      if (appId && EVENT_ID_PATTERN.test(appId)) {
        if (control.classList.contains("desktop-icon")) return `app:${appId}:desktop`;
        if (control.classList.contains("taskbar-icon")) return `app:${appId}:taskbar`;
        const peers = eligibleTargets().filter(
          (candidate) =>
            candidate.getAttribute("data-app") === appId &&
            !candidate.classList.contains("desktop-icon") &&
            !candidate.classList.contains("taskbar-icon"),
        );
        const index = peers.indexOf(control);
        if (index >= 0 && index < 100) return `app:${appId}:other-${index}`;
      }

      if (control.hasAttribute("data-github-shortcut")) {
        const peers = eligibleTargets().filter((candidate) =>
          candidate.hasAttribute("data-github-shortcut"),
        );
        const index = peers.indexOf(control);
        if (index >= 0 && index < 100) return `github:${index}`;
      }

      const fingerprint = actionFingerprint(control);
      const peers = eligibleTargets().filter(
        (candidate) => actionFingerprint(candidate) === fingerprint,
      );
      const index = peers.indexOf(control);
      return index >= 0 && index < 100 ? `action:${fingerprint}:${index}` : "";
    };

    const resolveTarget = (key) => {
      const normalizedKey = normalizeTargetKey(key);
      if (!normalizedKey) return null;
      if (normalizedKey === "start") return documentRef.querySelector(".start-button");
      if (normalizedKey.startsWith("id:")) {
        const element = documentRef.getElementById(normalizedKey.slice(3));
        return element?.matches("button, a[href]") && !element.closest("#admin-controls-window")
          ? element
          : null;
      }

      const appMatch = normalizedKey.match(APP_TARGET_PATTERN);
      if (appMatch) {
        const [, appId, location] = appMatch;
        const candidates = eligibleTargets().filter(
          (candidate) => candidate.getAttribute("data-app") === appId,
        );
        if (location === "desktop") {
          return (
            candidates.find((candidate) => candidate.classList.contains("desktop-icon")) || null
          );
        }
        if (location === "taskbar") {
          return (
            candidates.find((candidate) => candidate.classList.contains("taskbar-icon")) || null
          );
        }
        return (
          candidates.filter(
            (candidate) =>
              !candidate.classList.contains("desktop-icon") &&
              !candidate.classList.contains("taskbar-icon"),
          )[Number(location.slice("other-".length))] || null
        );
      }

      const namedMatch = normalizedKey.match(NAMED_TARGET_PATTERN);
      if (namedMatch) {
        return (
          eligibleTargets().find(
            (candidate) => candidate.getAttribute("data-admin-target") === namedMatch[1],
          ) || null
        );
      }

      const githubMatch = normalizedKey.match(GITHUB_TARGET_PATTERN);
      if (githubMatch) {
        return (
          eligibleTargets().filter((candidate) => candidate.hasAttribute("data-github-shortcut"))[
            Number(githubMatch[1])
          ] || null
        );
      }

      const actionMatch = normalizedKey.match(ACTION_TARGET_PATTERN);
      if (actionMatch) {
        return (
          eligibleTargets().filter((candidate) => actionFingerprint(candidate) === actionMatch[1])[
            Number(actionMatch[2])
          ] || null
        );
      }
      return null;
    };

    const collectTargetChoices = () => {
      const seen = new Set();
      targetChoices = eligibleTargets()
        .map((element) => ({
          element,
          key: descriptorForTarget(element),
          label: formatControlLabel(element),
        }))
        .filter((target) => {
          if (!target.key || seen.has(target.key)) return false;
          seen.add(target.key);
          return true;
        })
        .sort((left, right) => left.label.localeCompare(right.label));
    };

    const removeSeedIndicator = (element, record) => {
      element.removeAttribute("data-admin-seeded");
      element.removeAttribute("data-admin-seed-state");
      element
        .querySelectorAll(":scope > .admin-seed-badge, :scope > [data-admin-seed-description]")
        .forEach((indicator) => {
          indicator.remove();
        });
      if (record.describedBy === null) element.removeAttribute("aria-describedby");
      else element.setAttribute("aria-describedby", record.describedBy);
      if (record.addedPosition && element.style.position === "relative") {
        if (record.inlinePosition) {
          element.style.setProperty(
            "position",
            record.inlinePosition,
            record.inlinePositionPriority,
          );
        } else {
          element.style.removeProperty("position");
        }
      }
      seededIndicatorState.delete(element);
    };

    const clearSeedIndicators = () => {
      [...seededIndicatorState.entries()].forEach(([element, record]) => {
        removeSeedIndicator(element, record);
      });
    };

    const updateSeedIndicators = () => {
      if (!isAdminOpen()) {
        clearSeedIndicators();
        return;
      }
      const desired = new Map();
      state.bindings.forEach((binding) => {
        const element = resolveTarget(binding.target);
        if (element && !desired.has(element)) desired.set(element, binding);
      });
      [...seededIndicatorState.entries()].forEach(([element, record]) => {
        const binding = desired.get(element);
        if (
          binding &&
          binding.eventId === record.eventId &&
          describeBindingRule(binding) === record.rule &&
          binding.target === record.target &&
          element.isConnected
        ) {
          desired.delete(element);
          return;
        }
        removeSeedIndicator(element, record);
      });
      desired.forEach((binding, element) => {
        const descriptionId = `admin-seed-description-${hashString(binding.target).toString(16)}`;
        const spent = isBindingSpent(binding);
        const rule = describeBindingRule(binding);
        const badge = documentRef.createElement("span");
        badge.className = spent ? "admin-seed-badge is-spent" : "admin-seed-badge";
        badge.setAttribute("aria-hidden", "true");
        const description = documentRef.createElement("span");
        description.className = "admin-visually-hidden";
        description.id = descriptionId;
        description.setAttribute("data-admin-seed-description", "");
        description.textContent = spent
          ? `Seed spent: ${eventLabel(binding.eventId)} already fired ${binding.limit} of ${binding.limit} times. Reset Seeds re-arms it.`
          : `Seeded with ${eventLabel(binding.eventId)}; ${rule}.`;
        const describedBy = element.getAttribute("aria-describedby");
        const addedPosition = pageWindow.getComputedStyle(element).position === "static";
        const inlinePosition = element.style.getPropertyValue("position");
        const inlinePositionPriority = element.style.getPropertyPriority("position");
        if (addedPosition) element.style.setProperty("position", "relative");
        seededIndicatorState.set(element, {
          addedPosition,
          describedBy,
          eventId: binding.eventId,
          inlinePosition,
          inlinePositionPriority,
          rule,
          target: binding.target,
        });
        element.setAttribute("data-admin-seeded", binding.eventId);
        element.setAttribute("data-admin-seed-state", spent ? "spent" : "armed");
        element.setAttribute(
          "aria-describedby",
          [describedBy, descriptionId].filter(Boolean).join(" "),
        );
        element.append(badge, description);
      });
    };

    const renderEventPreview = () => {
      if (!controls.eventPreview) return;
      if (!isAdminOpen() || state.activeTab !== "events") return;
      if (eventPreviewCleanup) eventPreviewCleanup();
      eventPreviewCleanup = null;

      const eventId = controls.eventList?.value || "";
      const eventDefinition = eventById.get(eventId);
      const eventLabelText =
        eventId === RANDOM_EVENT_VALUE ? "Random" : eventDefinition?.label || "No event selected";
      controls.eventPreview.setAttribute("aria-label", `First window preview: ${eventLabelText}`);

      const shadow =
        controls.eventPreview.shadowRoot || controls.eventPreview.attachShadow({ mode: "open" });
      let stage = shadow.querySelector(".admin-event-preview-stage");
      if (!stage) {
        EVENT_PREVIEW_STYLESHEETS.forEach((href) => {
          const link = documentRef.createElement("link");
          link.rel = "stylesheet";
          link.href = new URL(href, documentRef.baseURI).href;
          shadow.append(link);
        });
        const stageStyles = documentRef.createElement("style");
        stageStyles.textContent = EVENT_PREVIEW_STAGE_STYLES;
        stage = documentRef.createElement("div");
        stage.className = "admin-event-preview-stage";
        stage.setAttribute("aria-hidden", "true");
        shadow.append(stageStyles, stage);
      }
      syncPreviewMotion();
      stage.replaceChildren();

      const previewWindow =
        typeof orchestrator.createEventPreview === "function"
          ? orchestrator.createEventPreview(eventId)
          : null;
      if (!(previewWindow instanceof pageWindow.Element)) {
        const empty = documentRef.createElement("p");
        empty.className = "admin-event-preview-empty";
        empty.textContent =
          eventId === RANDOM_EVENT_VALUE
            ? "An eligible event is chosen when Random is triggered."
            : eventId
              ? "This event does not have a window preview."
              : "Choose an event to preview its first window.";
        stage.append(empty);
        return;
      }

      previewWindow.inert = true;
      previewWindow.setAttribute("inert", "");
      stage.append(previewWindow);

      const fitPreview = () => {
        previewWindow.style.setProperty("left", "0px", "important");
        previewWindow.style.setProperty("top", "0px", "important");
        previewWindow.style.setProperty("transform", "none", "important");
        const naturalBounds = previewWindow.getBoundingClientRect();
        const availableWidth = Math.max(1, stage.clientWidth - 16);
        const availableHeight = Math.max(1, stage.clientHeight - 16);
        const naturalWidth = Math.max(1, naturalBounds.width);
        const naturalHeight = Math.max(1, naturalBounds.height);
        const scale = Math.min(1, availableWidth / naturalWidth, availableHeight / naturalHeight);
        previewWindow.style.setProperty(
          "left",
          `${Math.max(8, (stage.clientWidth - naturalWidth * scale) / 2)}px`,
          "important",
        );
        previewWindow.style.setProperty(
          "top",
          `${Math.max(8, (stage.clientHeight - naturalHeight * scale) / 2)}px`,
          "important",
        );
        previewWindow.style.setProperty("transform", `scale(${scale})`, "important");
      };

      const resizeObserver =
        typeof pageWindow.ResizeObserver === "function"
          ? new pageWindow.ResizeObserver(fitPreview)
          : null;
      resizeObserver?.observe(stage);
      resizeObserver?.observe(previewWindow);
      shadow.addEventListener("load", fitPreview, true);
      pageWindow.requestAnimationFrame(fitPreview);
      eventPreviewCleanup = () => {
        resizeObserver?.disconnect();
        shadow.removeEventListener("load", fitPreview, true);
      };
    };

    const renderEventList = () => {
      if (!controls.eventList) return;
      const selected = controls.eventList.value;
      const search = cleanText(controls.eventSearch?.value, 96).toLocaleLowerCase();
      const kind = controls.eventKind?.value || "all";
      const randomChoice = {
        id: RANDOM_EVENT_VALUE,
        label: "Random",
        kind: "all",
      };
      const filtered = [randomChoice, ...events].filter(
        (eventDefinition) =>
          (!search || eventDefinition.label.toLocaleLowerCase().includes(search)) &&
          (kind === "all" ||
            (eventDefinition.id !== RANDOM_EVENT_VALUE && eventDefinition.kind === kind)),
      );
      controls.eventList.replaceChildren(
        ...filtered.map((eventDefinition) => option(eventDefinition.id, eventDefinition.label)),
      );
      if (filtered.some((eventDefinition) => eventDefinition.id === selected)) {
        controls.eventList.value = selected;
      } else {
        controls.eventList.value = filtered[0]?.id || "";
      }
      controls.triggerNow.disabled = !filtered.length;
      controls.addCue.disabled = !filtered.length;
      renderEventPreview();
    };

    const renderBindingEvents = () => {
      if (!controls.bindingEvent) return;
      const selected = normalizeEventChoice(controls.bindingEvent.value) || RANDOM_EVENT_VALUE;
      controls.bindingEvent.replaceChildren(
        option(RANDOM_EVENT_VALUE, "Random eligible event"),
        option(SEQUENCE_EVENT_VALUE, "Next deterministic sequence cue"),
        ...events.map((eventDefinition) => option(eventDefinition.id, eventDefinition.label)),
      );
      controls.bindingEvent.value = Array.from(controls.bindingEvent.options).some(
        (item) => item.value === selected,
      )
        ? selected
        : RANDOM_EVENT_VALUE;
    };

    const renderTargetChoices = () => {
      if (!controls.bindingTarget) return;
      collectTargetChoices();
      const search = cleanText(controls.targetSearch?.value, 96).toLocaleLowerCase();
      const filtered = targetChoices.filter(
        (target) => !search || target.label.toLocaleLowerCase().includes(search),
      );
      const emptyOption = option("", filtered.length ? "Choose a control" : "No matching controls");
      controls.bindingTarget.replaceChildren(
        emptyOption,
        ...filtered.map((target) => option(target.key, target.label)),
      );
      if (filtered.some((target) => target.key === selectedTargetKey)) {
        controls.bindingTarget.value = selectedTargetKey;
      } else {
        selectedTargetKey = "";
      }
    };

    const renderBindings = () => {
      if (!controls.bindingList) return;
      controls.seedCount.textContent = String(state.bindings.length);
      if (controls.resetBindings) {
        controls.resetBindings.disabled = !state.bindings.some(
          (binding) => binding.clicks > 0 || binding.fires > 0,
        );
      }
      if (!state.bindings.length) {
        const empty = documentRef.createElement("li");
        empty.className = "admin-empty-state";
        empty.textContent = "No controls are seeded.";
        controls.bindingList.replaceChildren(empty);
        updateSeedIndicators();
        return;
      }
      controls.bindingList.replaceChildren(
        ...state.bindings.map((binding, index) => {
          const spent = isBindingSpent(binding);
          const item = documentRef.createElement("li");
          item.className = spent ? "admin-binding is-spent" : "admin-binding";
          item.setAttribute("data-admin-binding-state", spent ? "spent" : "armed");
          const text = documentRef.createElement("span");
          text.className = "admin-binding-text";
          const name = documentRef.createElement("span");
          name.className = "admin-binding-name";
          name.textContent = `${binding.label} → ${eventLabel(binding.eventId)}`;
          const rule = documentRef.createElement("span");
          rule.className = "admin-binding-rule";
          rule.textContent = describeBindingRule(binding);
          text.append(name, rule);
          const remove = documentRef.createElement("button");
          remove.type = "button";
          remove.textContent = "Remove";
          remove.setAttribute("data-admin-remove-binding", String(index));
          remove.setAttribute("aria-label", `Remove seed from ${binding.label}`);
          item.append(text, remove);
          return item;
        }),
      );
      updateSeedIndicators();
    };

    const renderSequence = () => {
      if (!controls.sequencePreview) return;
      if (!state.sequence.length) {
        const empty = documentRef.createElement("li");
        empty.className = "admin-empty-state";
        empty.textContent = "Generate a sequence to preview its cues.";
        controls.sequencePreview.replaceChildren(empty);
        return;
      }
      controls.sequencePreview.replaceChildren(
        ...state.sequence.map((eventId, index) => {
          const item = documentRef.createElement("li");
          const isCurrent = index === state.sequenceCursor % state.sequence.length;
          item.textContent = `${eventLabel(eventId)}${isCurrent ? " · NEXT" : ""}`;
          if (isCurrent) item.setAttribute("aria-current", "step");
          return item;
        }),
      );
    };

    const cueAtCursor = () =>
      state.cueCursor >= 0 && state.cueCursor < state.shotList.length
        ? state.shotList[state.cueCursor]
        : null;

    const renderShotList = () => {
      if (!controls.shotList) return;
      if (!state.shotList.length) {
        const empty = documentRef.createElement("li");
        empty.className = "admin-empty-state";
        empty.textContent = "No cues have been added.";
        controls.shotList.replaceChildren(empty);
      } else {
        controls.shotList.replaceChildren(
          ...state.shotList.map((cue, index) => {
            const item = documentRef.createElement("li");
            if (index === state.cueCursor) item.setAttribute("aria-current", "step");
            const text = documentRef.createElement("span");
            text.textContent = `${cue.label} `;
            const remove = documentRef.createElement("button");
            remove.type = "button";
            remove.textContent = "Remove";
            remove.setAttribute("data-admin-remove-cue", String(index));
            remove.setAttribute("aria-label", `Remove cue ${index + 1}: ${cue.label}`);
            item.append(text, remove);
            return item;
          }),
        );
      }
      const currentCue = cueAtCursor();
      controls.cueCurrent.textContent = currentCue
        ? `Cue ${state.cueCursor + 1}/${state.shotList.length}: ${currentCue.label}`
        : "No cue selected";
      controls.cuePrev.disabled = !state.shotList.length;
      controls.cueNext.disabled = !state.shotList.length;
      controls.showCue.disabled = !currentCue;
    };

    const activateTab = (tabName, { focus = false, save = true } = {}) => {
      if (!TAB_VALUES.has(tabName)) return;
      if (tabName !== "capture") closeSeedMenu();
      state.activeTab = tabName;
      documentRef.querySelectorAll("[data-admin-tab]").forEach((tab) => {
        const active = tab.getAttribute("data-admin-tab") === tabName;
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
        if (active && focus) tab.focus({ preventScroll: true });
      });
      documentRef.querySelectorAll("[data-admin-panel]").forEach((panel) => {
        panel.hidden = panel.getAttribute("data-admin-panel") !== tabName;
      });
      if (tabName === "events" && isAdminOpen()) renderEventPreview();
      if (tabName === "bindings") renderTargetChoices();
      if (save) persist();
    };

    const syncGuide = () => {
      const visible = state.guide !== "off";
      controls.guideOverlay.hidden = !visible;
      controls.guideOverlay.setAttribute("aria-hidden", String(!visible));
      controls.guideOverlay.dataset.guide = state.guide;
      documentRef.body.classList.toggle("is-admin-safe-area-enabled", state.safeArea);
    };

    const muteMediaElement = (media) => {
      if (!(media instanceof pageWindow.HTMLMediaElement)) return;
      if (!mediaMuteState.has(media)) mediaMuteState.set(media, media.muted);
      media.muted = true;
    };

    const syncAudio = () => {
      documentRef.body.classList.toggle("is-admin-audio-off", !state.audio);
      if (!state.audio) {
        documentRef.querySelectorAll("audio, video").forEach(muteMediaElement);
        return;
      }
      mediaMuteState.forEach((wasMuted, media) => {
        if (media.isConnected) media.muted = wasMuted;
      });
      mediaMuteState.clear();
    };

    const privacyFixtureFor = (element) => {
      if (element.matches(".socials-username")) return "@promo_creator";
      if (element.matches(".game-stats-player-name-text")) return "Demo Player";
      if (element.matches(".game-progress-profile-name, #cr-player-name")) return "Demo Player";
      if (element.matches(".life-counter-name")) return "Player";
      if (element.matches("#game-profile-name, #administrator-username")) return "Demo Player";
      return "Demo Data";
    };

    const applyPrivacyFixtures = () => {
      const privateText = documentRef.querySelectorAll(
        ".socials-username, .game-stats-player-name-text, .game-progress-profile-name, #cr-player-name",
      );
      const privateInputs = documentRef.querySelectorAll(
        ".life-counter-name, #game-profile-name, #administrator-username",
      );
      if (state.privacy) {
        privateText.forEach((element) => {
          if (!privacyState.has(element)) {
            privacyState.set(element, {
              kind: "text",
              privateMarker: element.getAttribute("data-admin-private"),
              fixture: element.getAttribute("data-admin-privacy-fixture"),
            });
          }
          const fixture = privacyFixtureFor(element);
          element.setAttribute("data-admin-private", "");
          element.setAttribute("data-admin-privacy-fixture", fixture);
        });
        privateInputs.forEach((element) => {
          const host = element.parentElement;
          if (!host) return;
          if (!privacyState.has(element)) {
            privacyState.set(element, {
              kind: "input",
              host,
              inputMarker: element.getAttribute("data-admin-private-input"),
              hostHadClass: host.classList.contains("admin-privacy-input-host"),
              hostFixture: host.getAttribute("data-admin-privacy-input-fixture"),
            });
          }
          const fixture = privacyFixtureFor(element);
          element.setAttribute("data-admin-private-input", "");
          host.classList.add("admin-privacy-input-host");
          host.setAttribute("data-admin-privacy-input-fixture", fixture);
          host.style.setProperty("--admin-privacy-input-left", `${element.offsetLeft + 3}px`);
          host.style.setProperty("--admin-privacy-input-top", `${element.offsetTop + 3}px`);
          host.style.setProperty(
            "--admin-privacy-input-width",
            `${Math.max(0, element.offsetWidth - 6)}px`,
          );
          host.style.setProperty(
            "--admin-privacy-input-height",
            `${Math.max(0, element.offsetHeight - 6)}px`,
          );
        });
        return;
      }
      privacyState.forEach((record, element) => {
        if (element.isConnected) {
          if (record.kind === "input") {
            if (record.inputMarker === null) element.removeAttribute("data-admin-private-input");
            else element.setAttribute("data-admin-private-input", record.inputMarker);
            if (record.host?.isConnected) {
              if (!record.hostHadClass) record.host.classList.remove("admin-privacy-input-host");
              if (record.hostFixture === null) {
                record.host.removeAttribute("data-admin-privacy-input-fixture");
              } else {
                record.host.setAttribute("data-admin-privacy-input-fixture", record.hostFixture);
              }
              [
                "--admin-privacy-input-left",
                "--admin-privacy-input-top",
                "--admin-privacy-input-width",
                "--admin-privacy-input-height",
              ].forEach((property) => {
                record.host.style.removeProperty(property);
              });
            }
          } else {
            if (record.privateMarker === null) element.removeAttribute("data-admin-private");
            else element.setAttribute("data-admin-private", record.privateMarker);
            if (record.fixture === null) element.removeAttribute("data-admin-privacy-fixture");
            else element.setAttribute("data-admin-privacy-fixture", record.fixture);
          }
        }
      });
      privacyState.clear();
    };

    const syncEffects = () => {
      documentRef.body.classList.toggle("is-admin-vfx-off", !state.visualEffects);
      documentRef.body.classList.toggle("is-admin-privacy-mode", state.privacy);
      syncGuide();
      syncAudio();
      applyPrivacyFixtures();
      if (state.privacy || !state.audio) activateContentObservation();
    };

    const syncForm = () => {
      controls.countdown.value = String(state.countdown);
      controls.hideBeforeTrigger.checked = state.hideBeforeTrigger;
      controls.showCountdown.checked = state.showCountdown;
      controls.sequenceSeed.value = state.sequenceSeed;
      renderSeedNames();
      controls.frequency.value = String(state.frequency);
      controls.duration.value = String(state.duration);
      controls.intensity.value = state.intensity;
      controls.guide.value = state.guide;
      controls.safeArea.checked = state.safeArea;
      controls.audio.checked = state.audio;
      controls.visualEffects.checked = state.visualEffects;
      controls.privacy.checked = state.privacy;
      controls.promoRandomMode.checked = state.promoRandomMode;
      controls.pauseNatural.checked = state.pauseNatural;
      controls.startTake.disabled = takeActive || Boolean(countdownTimer);
      controls.stopTake.disabled = !takeActive && !countdownTimer;
      activateTab(state.activeTab, { save: false });
      renderEventList();
      renderBindingEvents();
      renderTargetChoices();
      renderBindings();
      renderSequence();
      renderShotList();
      syncEffects();
    };

    const generateSequence = ({ resetCursor = true, quiet = false } = {}) => {
      const seed = cleanText(controls.sequenceSeed.value, 64) || DEFAULT_STATE.sequenceSeed;
      state.sequenceSeed = seed;
      rememberSeedName(seed);
      state.sequence = createSeededSequence(
        seed,
        events.map((eventDefinition) => eventDefinition.id),
        SEQUENCE_LENGTH,
      );
      if (resetCursor) state.sequenceCursor = 0;
      controls.sequenceSeed.value = seed;
      persist();
      renderSequence();
      if (!quiet) {
        announce(
          state.sequence.length
            ? `Generated ${state.sequence.length} repeatable event cues from “${seed}”.`
            : "No events are available for a sequence.",
        );
      }
      return state.sequence;
    };

    const runEvent = async (eventId, source) => {
      if (!eventById.has(eventId)) {
        const result = { ok: false, message: "That event is no longer available." };
        announce(result.message);
        return result;
      }
      announce(`Starting ${eventLabel(eventId)}…`);
      try {
        const result = await orchestrator.runEvent(eventId, { source });
        announce(result?.message || (result?.ok ? "Event triggered." : "Event could not start."));
        return result || { ok: false, message: "Event could not start." };
      } catch (error) {
        const result = { ok: false, message: `${eventLabel(eventId)} failed to start.` };
        announce(result.message);
        return result;
      }
    };

    const runNextSequence = async (source = "admin-sequence") => {
      const availableIds = new Set(events.map((eventDefinition) => eventDefinition.id));
      state.sequence = state.sequence.filter((eventId) => availableIds.has(eventId));
      if (!state.sequence.length) generateSequence();
      if (!state.sequence.length) {
        return { ok: false, message: "No sequence cues are available." };
      }
      const index = state.sequenceCursor % state.sequence.length;
      const eventId = state.sequence[index];
      state.sequenceCursor = (index + 1) % state.sequence.length;
      persist();
      renderSequence();
      return runEvent(eventId, source);
    };

    const runEventChoice = async (eventId, source = "admin-controls") => {
      if (eventId === SEQUENCE_EVENT_VALUE) return runNextSequence(source);
      if (eventId === RANDOM_EVENT_VALUE) {
        announce("Choosing a random event…");
        try {
          const result = await orchestrator.runRandomEvent?.({ source });
          const normalizedResult = result || {
            ok: false,
            message: "Random event selection is unavailable.",
          };
          announce(
            normalizedResult.message ||
              (normalizedResult.ok ? "Random event triggered." : "No random event could start."),
          );
          return normalizedResult;
        } catch (error) {
          const result = { ok: false, message: "Random event selection failed." };
          announce(result.message);
          return result;
        }
      }
      return runEvent(eventId, source);
    };

    const hideCountdownOverlay = () => {
      controls.countdownOverlay.hidden = true;
      controls.countdownOverlay.setAttribute("aria-hidden", "true");
      controls.countdownOverlay.textContent = "";
    };

    const cancelCountdown = (message = "Take cancelled.") => {
      if (!countdownTimer) return false;
      pageWindow.clearInterval(countdownTimer);
      countdownTimer = null;
      hideCountdownOverlay();
      const resolve = countdownResolve;
      countdownResolve = null;
      if (resolve) resolve({ ok: false, message });
      syncForm();
      announce(message);
      return true;
    };

    const closeAdminForCapture = () => {
      if (adminWindow.contains(documentRef.activeElement)) {
        documentRef.querySelector('.taskbar-icon[data-app="admin-controls"]')?.focus({
          preventScroll: true,
        });
      }
      orchestrator.closeWindow?.();
    };

    const runWithCountdown = (action, label) => {
      cancelCountdown("");
      if (state.hideBeforeTrigger) closeAdminForCapture();
      const seconds = state.countdown;
      if (!seconds) return Promise.resolve().then(action);

      let remaining = seconds;
      if (state.showCountdown) {
        controls.countdownOverlay.hidden = false;
        controls.countdownOverlay.setAttribute("aria-hidden", "false");
        controls.countdownOverlay.textContent = String(remaining);
      }
      announce(`${label} starts in ${remaining} seconds.`);
      return new Promise((resolve) => {
        countdownResolve = resolve;
        countdownTimer = pageWindow.setInterval(() => {
          remaining -= 1;
          if (remaining > 0) {
            if (state.showCountdown) controls.countdownOverlay.textContent = String(remaining);
            announce(`${label} starts in ${remaining} second${remaining === 1 ? "" : "s"}.`);
            return;
          }
          pageWindow.clearInterval(countdownTimer);
          countdownTimer = null;
          countdownResolve = null;
          hideCountdownOverlay();
          syncForm();
          Promise.resolve()
            .then(action)
            .then(resolve, () => resolve({ ok: false, message: `${label} could not start.` }));
        }, 1000);
        syncForm();
      });
    };

    const intensityCount = () => {
      if (state.intensity === "high") return 3;
      if (state.intensity === "medium") return 2;
      return 1;
    };

    const runTakeBeat = async (generation = takeGeneration) => {
      if (!takeActive || takeBeatActive || generation !== takeGeneration) return;
      takeBeatActive = true;
      try {
        for (
          let index = 0;
          index < intensityCount() && takeActive && generation === takeGeneration;
          index += 1
        ) {
          await runNextSequence("admin-automatic-take");
        }
      } finally {
        if (generation === takeGeneration) takeBeatActive = false;
      }
    };

    const stopTake = (message = "Take stopped.") => {
      const hadActivity = takeActive || Boolean(takeInterval) || Boolean(takeStopTimer);
      takeGeneration += 1;
      takeActive = false;
      takeBeatActive = false;
      if (takeInterval) pageWindow.clearInterval(takeInterval);
      if (takeStopTimer) pageWindow.clearTimeout(takeStopTimer);
      takeInterval = null;
      takeStopTimer = null;
      documentRef.querySelectorAll('[data-app="admin-controls"]').forEach((launcher) => {
        launcher.classList.remove("is-admin-running");
      });
      syncForm();
      if (hadActivity && message) announce(message);
      return hadActivity;
    };

    const beginTake = () => {
      stopTake("");
      takeActive = true;
      const generation = takeGeneration;
      documentRef.querySelectorAll('[data-app="admin-controls"]').forEach((launcher) => {
        launcher.classList.add("is-admin-running");
      });
      syncForm();
      announce(
        `Take running for ${state.duration} seconds · ${state.intensity} intensity · every ${state.frequency} seconds.`,
      );
      void runTakeBeat(generation);
      takeInterval = pageWindow.setInterval(
        () => void runTakeBeat(generation),
        state.frequency * 1000,
      );
      takeStopTimer = pageWindow.setTimeout(
        () => stopTake("Take complete."),
        state.duration * 1000,
      );
      return { ok: true, message: "Take started." };
    };

    const showCurrentCue = () => {
      const cue = cueAtCursor();
      if (!cue) return;
      if (cueOverlayTimer) pageWindow.clearTimeout(cueOverlayTimer);
      controls.cueOverlay.textContent = cue.label;
      controls.cueOverlay.hidden = false;
      controls.cueOverlay.setAttribute("aria-hidden", "false");
      cueOverlayTimer = pageWindow.setTimeout(() => {
        controls.cueOverlay.hidden = true;
        controls.cueOverlay.setAttribute("aria-hidden", "true");
        cueOverlayTimer = null;
      }, 3000);
      announce(`Showing cue: ${cue.label}`);
    };

    const moveCue = (direction) => {
      if (!state.shotList.length) return;
      const start = state.cueCursor < 0 ? (direction > 0 ? -1 : 0) : state.cueCursor;
      state.cueCursor = (start + direction + state.shotList.length) % state.shotList.length;
      persist();
      renderShotList();
    };

    const stopPicking = ({ reopen = false, message = "Target picker cancelled." } = {}) => {
      pickingTarget = false;
      documentRef.body.classList.remove("is-admin-picking-target");
      documentRef
        .querySelectorAll("[data-admin-pickable], [data-admin-pick-hover]")
        .forEach((element) => {
          element.removeAttribute("data-admin-pickable");
          element.removeAttribute("data-admin-pick-hover");
        });
      if (reopen) {
        pageWindow.requestAnimationFrame(() => {
          const launcher =
            focusReturn?.isConnected && focusReturn.getAttribute?.("data-app") === "admin-controls"
              ? focusReturn
              : documentRef.querySelector('.taskbar-icon[data-app="admin-controls"]');
          launcher?.click();
        });
      }
      if (message) announce(message);
    };

    const startPicking = () => {
      controls.targetSearch.value = "";
      collectTargetChoices();
      pickingTarget = true;
      documentRef.body.classList.add("is-admin-picking-target");
      targetChoices.forEach((target) => {
        target.element.setAttribute("data-admin-pickable", "");
      });
      announce("Choose a highlighted control. Press Escape to cancel.");
      closeAdminForCapture();
    };

    const saveBinding = () => {
      const target = normalizeTargetKey(controls.bindingTarget.value || selectedTargetKey);
      const targetChoice = targetChoices.find((choice) => choice.key === target);
      const eventId = normalizeEventChoice(controls.bindingEvent.value);
      if (!target || !targetChoice) {
        announce("Choose a control to seed first.");
        controls.bindingTarget.focus();
        return;
      }
      if (!eventId) {
        announce("Choose an event for this control.");
        controls.bindingEvent.focus();
        return;
      }
      const interval = boundedCount(controls.bindingInterval.value, 1, MAX_BINDING_INTERVAL, 1);
      const limit = controls.bindingUnlimited.checked
        ? null
        : boundedCount(controls.bindingLimit.value, 1, MAX_BINDING_LIMIT, 1);
      controls.bindingInterval.value = String(interval);
      if (limit !== null) controls.bindingLimit.value = String(limit);
      const binding = normalizeBinding({
        target,
        label: targetChoice.label,
        eventId,
        interval,
        limit,
      });
      state.bindings = [
        ...state.bindings.filter((candidate) => candidate.target !== target),
        binding,
      ];
      persist();
      renderBindings();
      announce(
        `Seeded ${binding.label} with ${eventLabel(binding.eventId)}, ${describeBindingRule(binding)}.`,
      );
    };

    const setLaunchersRunning = (running) => {
      documentRef.querySelectorAll('[data-app="admin-controls"]').forEach((launcher) => {
        launcher.classList.toggle("is-admin-running", running);
      });
    };

    documentRef.querySelectorAll('[data-app="admin-controls"]').forEach((launcher) => {
      launcher.addEventListener("click", () => {
        focusReturn = launcher;
      });
    });

    documentRef.querySelectorAll("[data-admin-tab]").forEach((tab) => {
      tab.addEventListener("click", () => {
        activateTab(tab.getAttribute("data-admin-tab"));
      });
      tab.addEventListener("keydown", (event) => {
        const tabs = Array.from(documentRef.querySelectorAll("[data-admin-tab]"));
        const currentIndex = tabs.indexOf(tab);
        let nextIndex = null;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
          nextIndex = (currentIndex + 1) % tabs.length;
        } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
          nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
        } else if (event.key === "Home") {
          nextIndex = 0;
        } else if (event.key === "End") {
          nextIndex = tabs.length - 1;
        }
        if (nextIndex === null) return;
        event.preventDefault();
        activateTab(tabs[nextIndex].getAttribute("data-admin-tab"), { focus: true });
      });
    });

    documentRef.querySelectorAll("[data-admin-go-tab]").forEach((button) => {
      button.addEventListener("click", () => {
        const tabName = button.getAttribute("data-admin-go-tab");
        if (!TAB_VALUES.has(tabName)) return;
        activateTab(tabName, { focus: true });
        announce(`Opened ${tabName === "run" ? "Run" : "Bindings"}.`);
      });
    });

    controls.eventSearch.addEventListener("input", renderEventList);
    controls.eventKind.addEventListener("change", renderEventList);
    controls.eventList.addEventListener("change", renderEventPreview);
    controls.targetSearch.addEventListener("input", renderTargetChoices);
    controls.bindingTarget.addEventListener("change", () => {
      selectedTargetKey = normalizeTargetKey(controls.bindingTarget.value);
    });
    controls.saveBinding.addEventListener("click", saveBinding);
    controls.pickTarget.addEventListener("click", startPicking);
    const syncLimitField = () => {
      controls.bindingLimit.disabled = controls.bindingUnlimited.checked;
    };
    controls.bindingUnlimited.addEventListener("change", syncLimitField);
    syncLimitField();
    controls.resetBindings.addEventListener("click", () => {
      state.bindings = state.bindings.map(rearmBinding);
      persist();
      renderBindings();
      announce("Every seed is re-armed.");
    });
    controls.clearBindings.addEventListener("click", () => {
      state.bindings = [];
      persist();
      renderBindings();
      announce("All control seeds cleared.");
    });
    controls.bindingList.addEventListener("click", (event) => {
      const remove = event.target.closest("[data-admin-remove-binding]");
      if (!remove) return;
      const index = Number(remove.getAttribute("data-admin-remove-binding"));
      if (!Number.isInteger(index) || !state.bindings[index]) return;
      const [removed] = state.bindings.splice(index, 1);
      state.bindings = [...state.bindings];
      persist();
      renderBindings();
      announce(`Removed the seed from ${removed.label}.`);
    });

    controls.triggerNow.addEventListener("click", () => {
      void runEventChoice(controls.eventList.value, "admin-direct-event");
    });
    controls.runSequenceNext.addEventListener("click", () => {
      void runNextSequence("admin-direct-sequence");
    });
    controls.addCue.addEventListener("click", () => {
      const eventId = controls.eventList.value;
      if (eventId !== RANDOM_EVENT_VALUE && !eventById.has(eventId)) return;
      state.shotList = [...state.shotList, { label: eventLabel(eventId), eventId }];
      state.cueCursor = state.shotList.length - 1;
      persist();
      renderShotList();
      announce(`Added ${eventLabel(eventId)} to the shot list.`);
    });

    controls.generateSequence.addEventListener("click", () => generateSequence());
    controls.replaySequence.addEventListener("click", () => {
      if (!state.sequence.length) generateSequence();
      state.sequenceCursor = 0;
      persist();
      renderSequence();
      announce("Sequence rewound to its first cue.");
    });
    controls.shotList.addEventListener("click", (event) => {
      const remove = event.target.closest("[data-admin-remove-cue]");
      if (!remove) return;
      const index = Number(remove.getAttribute("data-admin-remove-cue"));
      if (!Number.isInteger(index) || !state.shotList[index]) return;
      state.shotList.splice(index, 1);
      state.shotList = [...state.shotList];
      if (!state.shotList.length) state.cueCursor = -1;
      else state.cueCursor = Math.min(state.cueCursor, state.shotList.length - 1);
      persist();
      renderShotList();
      announce("Cue removed.");
    });
    controls.cuePrev.addEventListener("click", () => moveCue(-1));
    controls.cueNext.addEventListener("click", () => moveCue(1));
    controls.showCue.addEventListener("click", showCurrentCue);

    documentRef.querySelectorAll("[data-admin-preset]").forEach((button) => {
      button.addEventListener("click", () => {
        const presetId = button.getAttribute("data-admin-preset");
        const label = cleanText(button.textContent, 80) || "Scene";
        void runWithCountdown(async () => {
          const result = await orchestrator.runPreset(presetId, {
            intensity: state.intensity,
            visualEffects: state.visualEffects,
          });
          announce(result?.message || `${label} preset complete.`);
          return result;
        }, label);
      });
    });

    controls.startTake.addEventListener("click", () => {
      setLaunchersRunning(true);
      void runWithCountdown(beginTake, "Automatic take").then((result) => {
        if (!result?.ok && !takeActive) setLaunchersRunning(false);
      });
    });
    controls.stopTake.addEventListener("click", () => {
      const cancelled = cancelCountdown("Take cancelled.");
      stopTake(cancelled ? "" : "Take stopped.");
      setLaunchersRunning(false);
    });
    const prepareBlast = async () => {
      const loaded = await window.homeResources.loadMinesweeperExplosion();
      return loaded ? window.homeMinesweeperExplosion : null;
    };
    byId("admin-ms-force")?.addEventListener("click", async () => {
      const blast = await prepareBlast();
      if (!blast) {
        announce("Minesweeper blast could not load. Try again.");
        return;
      }
      blast.forceNext();
      announce("The next visible Minesweeper loss will explode when effects are enabled.");
    });
    byId("admin-ms-preview")?.addEventListener("click", async () => {
      const blast = await prepareBlast();
      if (!blast) {
        announce("Minesweeper blast could not load. Try again.");
        return;
      }
      const started = blast.preview();
      announce(
        started
          ? "Minesweeper blast preview."
          : "Open Minesweeper and enable visual effects first.",
      );
    });
    controls.resetScene.addEventListener("click", () => {
      cancelCountdown("");
      stopTake("");
      try {
        transientStorage.setItem(RESET_PENDING_KEY, "1");
      } catch (error) {
        announce("Scene reset is unavailable in this browser.");
        return;
      }
      announce("Resetting the scene while keeping local Admin settings…");
      orchestrator.resetScene();
    });

    const persistSelectNumber = (control, property, allowedValues) => {
      control.addEventListener("change", () => {
        const value = Number(control.value);
        if (!allowedValues.has(value)) return;
        state[property] = value;
        persist();
      });
    };
    persistSelectNumber(controls.countdown, "countdown", COUNTDOWN_VALUES);
    persistSelectNumber(controls.frequency, "frequency", FREQUENCY_VALUES);
    persistSelectNumber(controls.duration, "duration", DURATION_VALUES);
    controls.intensity.addEventListener("change", () => {
      if (!INTENSITY_VALUES.has(controls.intensity.value)) return;
      state.intensity = controls.intensity.value;
      persist();
    });
    controls.sequenceSeed.addEventListener("change", () => {
      state.sequenceSeed = cleanText(controls.sequenceSeed.value, 64) || DEFAULT_STATE.sequenceSeed;
      controls.sequenceSeed.value = state.sequenceSeed;
      persist();
    });
    controls.sequenceSeed.addEventListener("focus", () => openSeedMenu());
    controls.sequenceSeed.addEventListener("click", () => openSeedMenu());
    controls.sequenceSeed.addEventListener("input", () => openSeedMenu());
    controls.sequenceSeed.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        openSeedMenu({ focusFirst: true });
        return;
      }
      if (event.key === "Escape" && isSeedMenuOpen()) {
        event.preventDefault();
        event.stopPropagation();
        closeSeedMenu();
      }
    });
    controls.seedList.addEventListener("click", (event) => {
      const select = event.target.closest("[data-admin-select-seed]");
      if (select) {
        const index = Number(select.getAttribute("data-admin-select-seed"));
        const seedName = Number.isInteger(index) ? state.seedNames[index] : "";
        if (!seedName) return;
        controls.sequenceSeed.value = seedName;
        generateSequence();
        controls.sequenceSeed.focus({ preventScroll: true });
        closeSeedMenu();
        return;
      }
      const remove = event.target.closest("[data-admin-delete-seed]");
      if (!remove) return;
      const index = Number(remove.getAttribute("data-admin-delete-seed"));
      if (!Number.isInteger(index) || !state.seedNames[index]) return;
      const [removedSeed] = state.seedNames.splice(index, 1);
      state.seedNames = [...state.seedNames];
      persist();
      renderSeedNames();
      announce(`Deleted saved seed “${removedSeed}”. The current sequence is unchanged.`);
    });
    controls.seedMenu.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeSeedMenu({ focus: true });
    });

    const persistToggle = (control, property, afterChange = null) => {
      control.addEventListener("change", () => {
        state[property] = control.checked;
        persist();
        if (afterChange) afterChange();
      });
    };
    persistToggle(controls.hideBeforeTrigger, "hideBeforeTrigger");
    persistToggle(controls.showCountdown, "showCountdown");
    persistToggle(controls.safeArea, "safeArea", syncGuide);
    persistToggle(controls.audio, "audio", syncAudio);
    persistToggle(controls.visualEffects, "visualEffects", syncEffects);
    persistToggle(controls.privacy, "privacy", syncEffects);
    persistToggle(controls.promoRandomMode, "promoRandomMode", () => {
      announce(
        state.promoRandomMode
          ? "Promo random mode is on. Close Admin and navigate to get more, smaller events."
          : "Promo random mode is off. Natural events use the standard probabilities.",
      );
    });
    persistToggle(controls.pauseNatural, "pauseNatural");
    controls.guide.addEventListener("change", () => {
      if (!GUIDE_VALUES.has(controls.guide.value)) return;
      state.guide = controls.guide.value;
      persist();
      syncGuide();
    });

    controls.clearData.addEventListener("click", () => {
      cancelCountdown("");
      stopTake("");
      clearSeedIndicators();
      try {
        localStateStorage.removeItem(STORAGE_KEY);
      } catch (error) {
        announce("Admin data could not be cleared in this browser.");
        return;
      }
      state = cloneDefaults();
      selectedTargetKey = "";
      syncForm();
      announce("Admin data cleared. Site and game data were not changed.");
    });

    const handleDocumentClick = (event) => {
      const rawTarget =
        event.target instanceof pageWindow.Element ? event.target : event.target?.parentElement;
      if (isSeedMenuOpen() && !rawTarget?.closest("#admin-seed-picker")) {
        closeSeedMenu();
      }
      const control = rawTarget?.closest("button, a[href]");
      if (!control) return null;
      if (control.getAttribute("data-app") === "admin-controls") {
        focusReturn = control;
        return null;
      }
      if (control.closest("#admin-controls-window, #admin-controls-stand-in-window")) {
        return null;
      }

      const targetKey = descriptorForTarget(control);
      if (pickingTarget) {
        event.preventDefault();
        event.stopPropagation();
        const targetChoice = targetChoices.find((choice) => choice.key === targetKey);
        if (!targetChoice) {
          announce("That control cannot be seeded.");
          return { type: "picker-invalid" };
        }
        selectedTargetKey = targetKey;
        stopPicking({ reopen: true, message: `Selected ${targetChoice.label}.` });
        return { type: "picker", target: targetKey };
      }

      const bindingIndex = state.bindings.findIndex((binding) => binding.target === targetKey);
      if (bindingIndex < 0) return null;
      const activation = recordBindingActivation(state.bindings[bindingIndex]);
      // A spent seed is an ordinary control again until Reset Seeds re-arms it.
      if (!activation.counted) return null;
      const binding = activation.binding;
      state.bindings = state.bindings.map((candidate, index) =>
        index === bindingIndex ? binding : candidate,
      );
      persist();
      renderBindings();
      if (!activation.fired) {
        return { type: "seed-count", target: binding.target, clicks: binding.clicks };
      }
      orchestrator.suppressNaturalTriggers?.();
      void runEventChoice(binding.eventId, `admin-seeded-control:${binding.target}`);
      return { type: "seed", target: binding.target, eventId: binding.eventId };
    };

    documentRef.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (event.defaultPrevented) return;
      if (pickingTarget) {
        event.preventDefault();
        event.stopPropagation();
        stopPicking({ reopen: true });
        return;
      }
      if (!isAdminOpen()) return;
      event.preventDefault();
      event.stopPropagation();
      orchestrator.closeWindow?.();
    });

    /**
     * The shared body observer subscription and media playback wrapper attach when the
     * window opens, or earlier when a restored session already asks for privacy
     * fixtures or muted media, and then stay for the rest of the page.
     */
    const activateContentObservation = () => {
      if (unsubscribeContentObservation) return;
      unsubscribeContentObservation = pageWindow.RohinCursorRuntime.subscribeBodyMutations(
        (records) => {
          if (!records.some((record) => record.type === "childList")) return;
          if (state.privacy) applyPrivacyFixtures();
          if (!state.audio) documentRef.querySelectorAll("audio, video").forEach(muteMediaElement);
          if (isAdminOpen() && !seedIndicatorFrame) {
            seedIndicatorFrame = pageWindow.requestAnimationFrame(() => {
              seedIndicatorFrame = null;
              updateSeedIndicators();
            });
          }
        },
      );

      const mediaPrototype = pageWindow.HTMLMediaElement?.prototype;
      const originalMediaPlay = mediaPrototype?.play;
      if (mediaPrototype && typeof originalMediaPlay === "function") {
        mediaPrototype.play = function adminControlledMediaPlay(...args) {
          if (!state.audio) muteMediaElement(this);
          return originalMediaPlay.apply(this, args);
        };
      }
    };

    const syncWindowState = () => {
      const open = isAdminOpen();
      updatePauseState();
      if (open === wasOpen) return;
      wasOpen = open;
      if (open) {
        activateContentObservation();
        renderTargetChoices();
        renderBindings();
        if (state.activeTab === "events") renderEventPreview();
        pageWindow.requestAnimationFrame(() => {
          documentRef.querySelector(`[data-admin-tab="${state.activeTab}"]`)?.focus({
            preventScroll: true,
          });
        });
        return;
      }
      closeSeedMenu();
      clearSeedIndicators();
      if (!pickingTarget && focusReturn?.isConnected) {
        focusReturn.focus({ preventScroll: true });
      }
    };

    const adminObserver = new pageWindow.MutationObserver(syncWindowState);
    adminObserver.observe(adminWindow, {
      attributes: true,
      attributeFilter: ["class", "aria-hidden"],
    });
    pageWindow.addEventListener("resize", () => {
      if (state.privacy) applyPrivacyFixtures();
    });

    const previewMotionQuery = pageWindow.RohinMotionPreference?.query;
    function syncPreviewMotion() {
      controls.eventPreview.shadowRoot
        ?.querySelector(".admin-event-preview-stage")
        ?.setAttribute("data-reduce-motion", previewMotionQuery?.matches ? "yes" : "no");
    }
    previewMotionQuery?.addEventListener("change", syncPreviewMotion);

    pageWindow.addEventListener("pagehide", (event) => {
      if (event.persisted) return;
      previewMotionQuery?.removeEventListener("change", syncPreviewMotion);
      cancelCountdown("");
      stopTake("");
      if (cueOverlayTimer) pageWindow.clearTimeout(cueOverlayTimer);
      if (seedIndicatorFrame) pageWindow.cancelAnimationFrame(seedIndicatorFrame);
      if (eventPreviewCleanup) eventPreviewCleanup();
      adminObserver.disconnect();
      unsubscribeContentObservation?.();
    });

    syncForm();
    syncWindowState();
    if (!state.sequence.length && events.length) generateSequence({ quiet: true });
    controls.status.textContent = "Ready · Local only";
    controls.announcer.textContent = "";

    return Object.freeze({
      getState: () => normalizeState(state),
      handleDocumentClick,
      isPromoRandomModeEnabled: () => state.promoRandomMode,
      shouldPauseNaturalEvents: () =>
        state.pauseNatural &&
        (isAdminOpen() || pickingTarget || Boolean(countdownTimer) || takeActive),
      wasResetReload: () => resetReload,
    });
  };

  const namespace = Object.freeze({
    STORAGE_KEY,
    RESET_PENDING_KEY,
    RANDOM_EVENT_VALUE,
    DEFAULT_STATE,
    normalizeSeedNames,
    normalizeState,
    normalizeBinding,
    isBindingSpent,
    recordBindingActivation,
    rearmBinding,
    describeBindingRule,
    createSeededSequence,
    create,
  });

  window.rohinAdminControls = namespace;

  const mount = () => {
    if (window.rohinAdminControlsController) return;
    window.rohinAdminControlsController = namespace.create({
      runtime: window.rohinAdminOrchestrator,
      wasResetReload: window.homeWindows.wasAdminControlsResetReload(),
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }
})();
