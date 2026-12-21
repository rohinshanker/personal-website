(() => {
  const storageKey = "rohin-os-reduce-motion";
  const deviceQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const normalize = (value) => (value === "yes" || value === "no" ? value : null);
  let choice = null;
  try {
    choice = normalize(window.localStorage.getItem(storageKey));
  } catch {
    // Storage can be blocked; the preference still works for this page.
  }
  const listeners = new Set();
  const matches = () => choice === "yes" || (choice === null && Boolean(deviceQuery?.matches));
  let previous = matches();
  const sync = () => {
    const next = matches();
    document.documentElement.setAttribute("data-reduce-motion", next ? "yes" : "no");
    if (next === previous) return;
    previous = next;
    listeners.forEach((listener) => {
      listener({ type: "change", matches: next });
    });
  };
  const query = Object.freeze({
    get matches() {
      return matches();
    },
    addEventListener(type, listener) {
      if (type === "change") listeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === "change") listeners.delete(listener);
    },
    addListener(listener) {
      listeners.add(listener);
    },
    removeListener(listener) {
      listeners.delete(listener);
    },
  });
  const setChoice = (value) => {
    if (!normalize(value)) throw new TypeError("Motion choice must be yes or no.");
    choice = value;
    try {
      window.localStorage.setItem(storageKey, value);
    } catch {
      /* Page-local choice. */
    }
    sync();
  };
  if (deviceQuery?.addEventListener) deviceQuery.addEventListener("change", sync);
  else deviceQuery?.addListener?.(sync);
  window.addEventListener("storage", (event) => {
    try {
      if (event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    if (event.key !== storageKey && event.key !== null) return;
    choice = normalize(event.newValue);
    sync();
  });
  window.RohinMotionPreference = Object.freeze({
    storageKey,
    query,
    setChoice,
    getChoice: () => choice,
    deviceReducesMotion: () => Boolean(deviceQuery?.matches),
  });
  sync();
})();
