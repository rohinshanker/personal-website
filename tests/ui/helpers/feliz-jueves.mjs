/**
 * Init script that marks the Thursday "Feliz Jueves" window as already shown
 * today, so a spec that pins `Math.random` (which lets the Thursday fallback run
 * on every Calendar open or game win) never gets that window.
 *
 * Register it with `page.addInitScript(markFelizJuevesShownToday)` after any
 * init script that calls `localStorage.clear()`. Init scripts run in
 * registration order in every document, including the same-origin about:blank
 * frames the page creates after load; those documents share the page's storage,
 * so each one's clear must be followed by this script or it wipes the key.
 *
 * The key and date format are those of `maybeShowFelizJueves` in
 * `scripts/home/events/notes.js`. The function is serialized into the page, so
 * it cannot share a constant with this module.
 */
export function markFelizJuevesShownToday() {
  const now = new Date();
  try {
    localStorage.setItem(
      "personalSiteFelizJuevesShownDate",
      [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0"),
      ].join("-"),
    );
  } catch (error) {
    // A context init script also runs on the opaque about:blank each new tab
    // starts at, where reading storage throws; there is nothing to seed there.
    if (error.name !== "SecurityError") throw error;
  }
}
