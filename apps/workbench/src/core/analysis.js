/**
 * What a turn of the rotor says about the motor. Pure functions over raw encoder words.
 *
 * `figures` follows tune_run.py in the firmware repository step for step, so its numbers can be
 * checked against the ones the bench script wrote down for the same record.
 */

export const TAU = Math.PI * 2;
export const COUNTS = 65536;
export const MAX_ORDER = 40;

/** Accumulated angle in rad, positive in the reported direction. */
export function unwrap(codes, direction = -1) {
  const scale = (direction * TAU) / COUNTS;
  const theta = new Float64Array(codes.length);
  let turns = codes[0];
  theta[0] = scale * turns;
  for (let i = 1; i < codes.length; i += 1) {
    let step = codes[i] - codes[i - 1];
    if (step > COUNTS / 2) step -= COUNTS;
    else if (step < -COUNTS / 2) step += COUNTS;
    turns += step;
    theta[i] = scale * turns;
  }
  return theta;
}

/** Encoder words as the board reads them with a table active: foc_encoder_apply_lut(). */
export function applyLut(codes, offsets) {
  if (!offsets) return codes;
  const n = offsets.length;
  const out = new Uint16Array(codes.length);
  for (let i = 0; i < codes.length; i += 1) {
    const scaled = codes[i] * n;
    const index = Math.floor(scaled / COUNTS);
    const left = offsets[index];
    const diff = offsets[(index + 1) % n] - left;
    const step = Math.floor((diff * (scaled - index * COUNTS) + COUNTS / 2) / COUNTS);
    out[i] = (codes[i] + left + step + COUNTS) % COUNTS;
  }
  return out;
}

/** Allowed standard deviation of speed: 5 % of the command, never below 0.1 rad/s. */
export const allowed = (speed) => Math.max(0.1, 0.05 * Math.abs(speed));

/** Samples the speed is read over: a sixth of the seventh order's period, at most 50 ms. */
export function windowSpan(speed, periodS) {
  const windowS = Math.min(0.05, TAU / (7 * Math.abs(speed)) / 6);
  return Math.max(2, roundHalfEven(windowS / periodS));
}

// Python's round(): the bench script sizes its window with it.
function roundHalfEven(x) {
  const f = Math.floor(x);
  if (x - f !== 0.5) return Math.round(x);
  return f % 2 === 0 ? f : f + 1;
}

/** Least-squares slope over every `hop`-th window: speed and the angle it was read at. */
export function windowedSpeed(theta, periodS, span, hop = 1) {
  const middle = span / 2;
  let power = 0;
  for (let i = 0; i <= span; i += 1) power += (i - middle) ** 2;
  const count = Math.max(0, Math.ceil((theta.length - span) / hop));
  const speed = new Float64Array(count);
  const angle = new Float64Array(count);
  const time = new Float64Array(count);
  for (let k = 0; k < count; k += 1) {
    const start = k * hop;
    let sum = 0;
    for (let i = 0; i <= span; i += 1) sum += (i - middle) * theta[start + i];
    speed[k] = sum / (power * periodS);
    const mid = start + middle;
    const lo = Math.floor(mid);
    angle[k] = theta[lo] + (theta[Math.ceil(mid)] - theta[lo]) * (mid - lo);
    time[k] = mid * periodS;
  }
  return { speed, angle, time };
}

export function figures(theta, periodS, command) {
  const { speed } = windowedSpeed(theta, periodS, windowSpan(command, periodS), Math.max(1, Math.floor(windowSpan(command, periodS) / 2)));
  const [offset, mean] = line(theta, periodS);
  let square = 0;
  for (let i = 0; i < theta.length; i += 1) square += (theta[i] - offset - mean * i * periodS) ** 2;
  const forward = Math.sign(command) || 1;
  const standing = speed.reduce((n, v) => n + (v * forward < 0.1 * Math.abs(command) ? 1 : 0), 0);
  return {
    mean,
    std: deviation(speed),
    low: Math.min(...speed),
    high: Math.max(...speed),
    stopped: standing / speed.length,
    rippleRad: Math.sqrt(square / theta.length),
  };
}

export function deviation(values) {
  let mean = 0;
  for (const v of values) mean += v;
  mean /= values.length;
  let square = 0;
  for (const v of values) square += (v - mean) ** 2;
  return Math.sqrt(square / values.length);
}

function line(theta, periodS) {
  const n = theta.length;
  let st = 0, stt = 0, sy = 0, sty = 0;
  for (let i = 0; i < n; i += 1) {
    const t = i * periodS;
    st += t; stt += t * t; sy += theta[i]; sty += t * theta[i];
  }
  const slope = (n * sty - st * sy) / (n * stt - st * st);
  return [(sy - slope * st) / n, slope];
}

/** Least-squares fit of y against a constant, a trend and cos/sin of each order of theta. */
export function harmonics(y, theta, wanted) {
  const n = theta.length;
  const size = 2 + 2 * wanted.length;
  const m = Array.from({ length: size }, () => new Float64Array(size + 1));
  const row = new Float64Array(size);
  const half = (n - 1) / 2;
  const fill = (i) => {
    row[0] = 1;
    row[1] = (i - half) / half;
    for (let j = 0; j < wanted.length; j += 1) {
      const a = wanted[j] * theta[i];
      row[2 + 2 * j] = Math.cos(a);
      row[3 + 2 * j] = Math.sin(a);
    }
  };
  for (let i = 0; i < n; i += 1) {
    fill(i);
    const value = y[i] - y[0];
    for (let a = 0; a < size; a += 1) {
      const target = m[a];
      const factor = row[a];
      for (let b = a; b < size; b += 1) target[b] += factor * row[b];
      target[size] += factor * value;
    }
  }
  for (let a = 1; a < size; a += 1) for (let b = 0; b < a; b += 1) m[a][b] = m[b][a];
  const fit = solve(m);
  let square = 0;
  for (let i = 0; i < n; i += 1) {
    fill(i);
    let value = 0;
    for (let a = 0; a < size; a += 1) value += fit[a] * row[a];
    square += (y[i] - y[0] - value) ** 2;
  }
  return {
    trend: fit[1] / half,
    residual: Math.sqrt(square / n),
    list: wanted.map((k, j) => ({ k, c: fit[2 + 2 * j], s: fit[3 + 2 * j] })),
  };
}

const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);

/**
 * Splits the angle error of a steady turn into parts that repeat with the rotor angle.
 * Order k happens k times per turn. `swing` is its share of the speed in rad/s.
 */
export function orders(theta, periodS, wanted = upTo(MAX_ORDER)) {
  const fit = harmonics(theta, theta, wanted);
  const mean = fit.trend / periodS;
  return {
    mean,
    residualRad: fit.residual,
    list: fit.list.map((o) => {
      const amplitude = Math.hypot(o.c, o.s);
      return { ...o, amplitude, swing: o.k * Math.abs(mean) * amplitude };
    }),
  };
}

function solve(m) {
  const n = m.length;
  for (let i = 0; i < n; i += 1) {
    let pivot = i;
    for (let r = i + 1; r < n; r += 1) if (Math.abs(m[r][i]) > Math.abs(m[pivot][i])) pivot = r;
    [m[i], m[pivot]] = [m[pivot], m[i]];
    for (let r = i + 1; r < n; r += 1) {
      const f = m[r][i] / m[i][i];
      if (f) for (let c = i; c <= n; c += 1) m[r][c] -= f * m[i][c];
    }
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i -= 1) {
    let sum = m[i][n];
    for (let c = i + 1; c < n; c += 1) sum -= m[i][c] * x[c];
    x[i] = sum / m[i][i];
  }
  return x;
}

/** Mean speed at each angle of the turn; null where the record never passed. */
export function profile(angle, speed, bins) {
  const sum = new Float64Array(bins);
  const count = new Uint32Array(bins);
  for (let i = 0; i < angle.length; i += 1) {
    const b = Math.floor((((angle[i] % TAU) + TAU) % TAU) / TAU * bins) % bins;
    sum[b] += speed[i];
    count[b] += 1;
  }
  return Array.from(sum, (s, b) => (count[b] ? s / count[b] : null));
}

/**
 * The finest order a record can tell apart. Past half the readings per turn an order folds onto
 * a lower one, so fast records with few readings per turn stop well before that.
 */
export const finestOrder = (readings, turns) => Math.max(1, Math.min(MAX_ORDER, Math.floor((0.4 * readings) / Math.max(turns, 1e-9))));

/** Everything the interface shows about one steady turn. */
export function analyse({ codes, periodS, speed, direction = -1, lut = null, iq = null }) {
  const theta = unwrap(applyLut(codes, lut), direction);
  const span = windowSpan(speed, periodS);
  const trace = windowedSpeed(theta, periodS, span);
  const limit = allowed(speed);
  const numbers = figures(theta, periodS, speed);
  const turns = Math.abs(theta[theta.length - 1] - theta[0]) / TAU;
  const finest = finestOrder(theta.length, turns);
  const split = orders(theta, periodS, upTo(finest));
  return {
    command: speed,
    periodS,
    theta,
    trace,
    span,
    iq,
    turns,
    finest,
    figures: numbers,
    limit,
    ratio: numbers.std / limit,
    round: numbers.std <= limit,
    orders: split.list,
    residualRad: split.residualRad,
    iqRipple: iq ? deviation(iq) : null,
  };
}
