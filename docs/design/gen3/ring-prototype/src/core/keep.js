/** What this browser remembers: preferences and simulated runs. Losing it is never an error. */

const PREFS = 'falcon.workbench.prefs';
const RUNS = 'falcon.workbench.runs';

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export const readPrefs = () => read(PREFS) ?? {};
export const writePrefs = (prefs) => write(PREFS, prefs);

export const saveRuns = (session) => write(RUNS, {
  next: session.next,
  runs: session.runs.map((r) => ({ ...r, codes: Array.from(r.codes), iq: Array.from(r.iq, (v) => Math.round(v * 1e4) / 1e4) })),
});

export function loadRuns() {
  const kept = read(RUNS);
  if (!Array.isArray(kept?.runs) || !Number.isInteger(kept.next)) return null;
  const whole = kept.runs.filter((r) => r?.codes?.length === 1024 && r.iq?.length === 1024 && r.config);
  return { next: kept.next, runs: whole.map((r) => ({ ...r, codes: Uint16Array.from(r.codes), iq: Float32Array.from(r.iq) })) };
}
