(() => {
  const POINTER_HELD_ITEM_CURSOR_CLASS = "is-holding-pointer-item";

  const pointerHeldItemCursorSources = new Set();

  const setPointerHeldItemCursor = (source, isHeld) => {
    if (!source) return;
    if (isHeld) {
      pointerHeldItemCursorSources.add(source);
    } else {
      pointerHeldItemCursorSources.delete(source);
    }
    document.body?.classList.toggle(
      POINTER_HELD_ITEM_CURSOR_CLASS,
      Array.from(pointerHeldItemCursorSources).some((item) => item !== "window-drag"),
    );
    // Window capture owns its cursor; this flag only guards shared hit testing.
    document.body?.classList.toggle(
      "is-dragging-window",
      pointerHeldItemCursorSources.has("window-drag"),
    );
  };

  window.homePointerCursor = Object.freeze({
    setPointerHeldItemCursor,
  });
})();
