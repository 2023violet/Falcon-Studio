/** The usual time between readings, and from what distance on two of them are no longer joined. */
export function spacing(rows, first = 0, last = rows.length) {
  const steps = [];
  const stride = Math.max(1, Math.floor((last - first) / 200));
  for (let i = first + 1; i < last; i += stride) steps.push(rows[i][0] - rows[i - 1][0]);
  if (!steps.length) return { usual: 0, gap: Infinity };
  const usual = steps.sort((a, b) => a - b)[steps.length >> 1];
  return { usual, gap: usual * 4 };
}

/** Allowed distance between what was asked and what is measured, in the unit of the mode; position in degrees. */
export const BANDS = {
  current: (a) => Math.max(0.02, 0.05 * Math.abs(a)),
  velocity: (w) => Math.max(0.1, 0.05 * Math.abs(w)),
  position: () => 1,
};

/** How near counts as arrived after a step: a twentieth of the step, never finer than the readings can tell. */
const FINEST = { current: 0.02, velocity: 0.1, position: 0.1 };
export const stepBand = (loop, height) => Math.max(FINEST[loop], 0.05 * Math.abs(height));
/** Swings up to here are what a motor does anyway; a step that hardly exceeds them says nothing about its loop. */
export const stepNoise = (loop, from, to) => Math.max(3 * FINEST[loop], 0.02 * Math.max(Math.abs(from), Math.abs(to)));

/** The mean over a time around each point, so that noise is judged as noise and the shape stays. */
function averaged(points, seconds) {
  const { usual } = spacing(points);
  const half = Math.max(1, Math.round(seconds / usual / 2));
  const sums = [0];
  for (const p of points) sums.push(sums.at(-1) + p[1]);
  return points.map((p, i) => { const [a, b] = [Math.max(0, i - half), Math.min(points.length, i + half + 1)]; return [p[0], (sums[b] - sums[a]) / (b - a)]; });
}
const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;
const spread = (list) => { const middle = mean(list); return Math.sqrt(mean(list.map((v) => (v - middle) ** 2))); };

/** The longest time readings are averaged over before a step is judged; a quick step gets a quarter of its rise. */
const CALM_S = 0.005;

/**
 * What one step says about a loop: how fast it gets there, how far past, when it stays, and where.
 * It is judged by the same band the picture shows. What the record cannot tell is null, with the reason.
 * @param points [[t, value], …] of the measured quantity, up to the end of the record
 * @param from   value before the step, @param to value asked for, @param at time of the step
 * @param band   how far from `to` still counts as there
 * @param noise  a swing up to here is not held against the loop
 * @returns null when there are too few points, or the motor was not at `from` when the step came
 */
export function stepFigures(points, { from, to, at, band, noise = 0 }) {
  const height = to - from;
  const known = points.filter((p) => p[1] !== null);
  if (height === 0 || known.filter((p) => p[0] >= at).length < 8) return null;
  const sign = Math.sign(height);
  const goal = Math.abs(height);
  // Turned so that every step goes up from 0.
  const turn = (list) => list.filter((p) => p[0] >= at).map(([t, v]) => [t - at, (v - from) * sign]);
  const cross = (way, level) => {
    const i = way.findIndex((p) => p[1] >= level);
    if (i < 0) return null;
    if (i === 0) return way[0][0];
    const [a, b] = [way[i - 1], way[i]];
    return a[0] + ((level - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
  };
  const riseOf = (way) => { const [low, high] = [cross(way, 0.1 * goal), cross(way, 0.9 * goal)]; return low === null || high === null ? null : high - low; };
  const rough = turn(averaged(known, CALM_S));
  const calm = Math.min(CALM_S, (riseOf(turn(known)) ?? riseOf(rough) ?? Infinity) / 4);
  const way = turn(averaged(known, calm));
  if (way[0][1] > 0.3 * goal) return null;
  const rise = riseOf(way);
  const high = cross(way, 0.9 * goal);

  const values = way.map((p) => p[1]);
  const tail = values.slice(Math.floor(values.length * 0.7));
  const rest = mean(tail);
  const swing = spread(tail);
  const drift = mean(tail.slice(tail.length >> 1)) - mean(tail.slice(0, tail.length >> 1));
  // Still on its way when the record ends: then neither a resting place nor a settling time is known.
  // One that swings about the goal has arrived, wherever in its swing the record happens to end.
  const aside = tail.every((v) => v < goal) || tail.every((v) => v > goal);
  const moving = aside && Math.abs(drift) > band && Math.abs(drift) > 1.5 * swing;
  const swinging = !moving && swing > 0.1 * goal;
  const drowned = swinging && swing <= noise;
  // A motor whose speed is never quite even cannot stay closer than that: arrived is then within its own ripple.
  const near = moving || swinging ? band : Math.max(band, 3 * swing);
  const out = values.findLastIndex((v) => Math.abs(v - goal) > near);
  const stays = !moving && !swinging && high !== null && out < values.length * 0.7;
  const settling = stays ? Math.max(high, way[out + 1][0]) : null;
  const unsettled = stays ? null : moving ? 'moving' : drowned ? 'drowned' : swinging ? 'swinging' : 'away';

  const peak = Math.max(0, ...values.map((v) => v - goal));
  // A hole in the readings before it settled makes the times unsure by that much.
  const after = known.filter((p) => p[0] >= at);
  const { gap } = spacing(after);
  const early = after.filter((p) => settling === null || p[0] - at <= settling + gap);
  const hole = early.reduce((most, p, i) => (i ? Math.max(most, p[0] - early[i - 1][0]) : most), early[0][0] - at);
  return {
    rise: drowned ? null : rise, settling, unsettled, calm,
    /** The band it was judged by, and how much of the step the motion at the end still was. */
    near, ripple: swing / goal,
    overshoot: high === null || drowned ? null : peak, share: high === null || drowned ? null : peak / goal,
    /** The peak is no higher than what the settled motor does anyway: the overshoot is at most this. */
    atMost: stays && peak > 0 && peak < 3 * swing,
    error: moving || swinging ? null : (rest - goal) * sign, hole: hole > gap ? hole : 0,
  };
}
