/**
 * Why the device will not take a value: which of its limits it breaks, with the number that would do.
 * The rules are the firmware's (30a0f5f: foc_parameter_table.c, foc_runtime.c foc_runtime_profile_valid and
 * foc_runtime_trip_resolve, foc_board_profile.c, foc_serial.c foc_serial_thermal_sensor_valid). It decides; this only explains.
 */
import { plain, tx } from './text.js';

/** The two loops: the outer one at most a fifth of the inner one. */
export const FIFTH = 5;
/** Limits the table names by another parameter instead of a number. */
const NAMED = { tuning_current_limit: 'current-limit', runtime_iq_limit: 'iq-limit' };
/** [the lower, the higher, whether they may be equal, whether 0 means the rule is off] */
const ORDER = [
  ['rated-current', 'peak-current', true, true], ['current-limit', 'peak-current', true, true], ['iq-limit', 'current-limit', true, false],
  ['velocity-limit', 'max-speed', true, true], ['velocity-limit', 'trip-overspeed', true, true], ['current-limit', 'trip-overcurrent', false, false],
  ['trip-undervoltage', 'trip-overvoltage', false, false], ['fet-derate-temp', 'fet-limit-temp', false, false], ['motor-derate-temp', 'motor-limit-temp', false, false],
];

/**
 * @param p      the parameter's entry in the table
 * @param v      what the device holds
 * @param called (name) => what a person calls that parameter
 * @returns a sentence without its full stop, or null when no rule known here is broken
 */
export function clash(p, asked, v, called) {
  const has = (name) => tx(`“${called(name)}”（现在 ${plain(v[name])}）`, `“${called(name)}” (now ${plain(v[name])})`);
  const [low, high] = [p.min, p.max].map((limit) => (typeof limit === 'number' ? limit : null));
  if (low !== null && asked < low) return tx(`最小是 ${plain(low)}`, `The least is ${plain(low)}`);
  if (high !== null && asked > high) return tx(`最大是 ${plain(high)}`, `The most is ${plain(high)}`);
  // The outer gains are derived from the two bandwidths only once the motor is known.
  if (v['model-inertia'] > 0 && v['model-flux'] > 0) {
    if (p.name === 'velocity-bandwidth' && asked > v['current-bandwidth'] / FIFTH) return tx(`不能超过${has('current-bandwidth')}的五分之一，也就是 ${plain(v['current-bandwidth'] / FIFTH)}`, `It may be at most a fifth of ${has('current-bandwidth')}, which is ${plain(v['current-bandwidth'] / FIFTH)}`);
    if (p.name === 'current-bandwidth' && asked < v['velocity-bandwidth'] * FIFTH) return tx(`不能低于${has('velocity-bandwidth')}的五倍，也就是 ${plain(v['velocity-bandwidth'] * FIFTH)}`, `It may be no less than five times ${has('velocity-bandwidth')}, which is ${plain(v['velocity-bandwidth'] * FIFTH)}`);
  }
  if (NAMED[p.max] && asked > v[NAMED[p.max]]) return tx(`不能大于${has(NAMED[p.max])}`, `It may not be above ${has(NAMED[p.max])}`);
  for (const [lower, higher, equal, off] of ORDER) {
    if (p.name === lower && !(off && !(v[higher] > 0)) && (equal ? asked > v[higher] : asked >= v[higher])) return equal ? tx(`不能大于${has(higher)}`, `It may not be above ${has(higher)}`) : tx(`要小于${has(higher)}`, `It has to be below ${has(higher)}`);
    if (p.name === higher && !(off && !(asked > 0 && v[lower] > 0)) && (equal ? asked < v[lower] : asked <= v[lower])) return equal ? tx(`不能小于${has(lower)}`, `It may not be below ${has(lower)}`) : tx(`要大于${has(lower)}`, `It has to be above ${has(lower)}`);
  }
  return null;
}
