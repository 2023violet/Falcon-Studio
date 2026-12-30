/**
 * A proposal is what an agent can hand in: parameter changes, or one trial, with its reason. It
 * changes nothing. A person looks at it, takes it into their own draft or puts it aside.
 */
import { LOOPS } from './rules.mjs';

/** What the firmware calls these bounds, and the parameter to hold a proposal to. The device has the last word. */
const LIMITS = { runtime_iq_limit: 'iq-limit', tuning_current_limit: 'current-limit', current_ceiling: 'trip-overcurrent' };

export function proposalOf(input, table, values) {
  const { reason, changes, trial } = input;
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 600) return { ok: false, reason: 'needs-a-reason' };
  const lines = changes === undefined ? [] : Object.entries(changes ?? {});
  for (const [name, value] of lines) {
    const p = table.parameters.find((q) => q.name === name);
    if (!p || p.access === 'ro') return { ok: false, reason: 'not-writable', parameter: name };
    // Some limits are other parameters of this device.
    const within = (bound, sign) => { const b = typeof bound === 'string' ? values[LIMITS[bound]] : bound; return typeof b !== 'number' || (typeof bound === 'string' && !(b > 0)) || sign * value <= sign * b; };
    if (typeof value !== 'number' || !Number.isFinite(value) || !within(p.max, 1) || !within(p.min, -1)) return { ok: false, reason: 'out-of-range', parameter: name };
  }
  if (trial !== undefined && !(trial && Object.hasOwn(LOOPS, trial.loop) && LOOPS[trial.loop].accepts(trial.value, values))) return { ok: false, reason: 'trial-not-allowed' };
  if (!lines.length && !trial) return { ok: false, reason: 'empty' };
  return { ok: true, proposal: { reason: reason.trim(), changes: Object.fromEntries(lines), trial: trial ? { loop: trial.loop, value: trial.value } : null } };
}
