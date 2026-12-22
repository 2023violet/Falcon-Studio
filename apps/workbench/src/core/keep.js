/** What this browser remembers: preferences only. Losing them is never an error. */
const KEY = 'falcon.workbench.prefs';

export function readPrefs() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; }
}
export function writePrefs(prefs) {
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* Private windows refuse; nothing is lost. */ }
}
