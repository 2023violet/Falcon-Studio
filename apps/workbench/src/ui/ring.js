/**
 * The rotor ring. Angle is the rotor's angle, radius is its speed. Turning exactly as
 * commanded draws a circle; a stop reaches the centre. Colour appears only where the speed
 * leaves the allowed band, so a motor that turns well leaves the page without colour.
 */
import { TAU, profile } from '../core/analysis.js';
import { css } from '../core/dom.js';

export const BINS = 360;

/** One radial scale for all runs being compared: `reach` is the largest speed ratio to show. */
export function scaleFor(radius, reach, zoom) {
  const base = (radius * 0.94) / (1 + zoom * (reach - 1));
  return { base, zoom, edge: radius * 0.97, at: (ratio) => Math.max(0, Math.min(radius * 0.97, base * (1 + zoom * (ratio - 1)))) };
}

/** The average turn. Where the rotor passed too fast to leave a reading in a bin, the line runs
    straight to the next one; anything wider than a twelfth of a turn stays empty. */
export function shapeOf(a, bins = BINS) {
  const shape = profile(a.trace.angle, a.trace.speed, bins).map((v) => (v === null ? null : v / a.command));
  const held = shape.flatMap((v, i) => (v === null ? [] : [i]));
  held.forEach((from, n) => {
    const to = held[n + 1] ?? held[0] + bins;
    if (to - from < 2 || to - from > bins / 12) return;
    for (let i = from + 1; i < to; i += 1) shape[i % bins] = shape[from] + ((shape[to % bins] - shape[from]) * (i - from)) / (to - from);
  });
  return shape;
}

/** Largest speed ratio any of these runs reaches, bounded so one failed run cannot flatten the rest. */
export const reachOf = (analyses, most = 2.35) => Math.min(most, Math.max(1.12, ...analyses.map((a) => {
  const forward = a.command > 0 ? a.figures.high : a.figures.low;
  const back = a.command > 0 ? a.figures.low : a.figures.high;
  return Math.max(forward / a.command, 2 - back / a.command);
})));

export function palette() {
  return Object.fromEntries(['plate', 'plot', 'ink', 'ink-2', 'ink-3', 'line', 'edge', 'grid', 'rim', 'band', 'fast', 'slow', 'fast-soft', 'slow-soft', 'hazard'].map((k) => [k, css(`--${k}`)]));
}

const place = (cx, cy, r, turn) => [cx + r * Math.sin(turn), cy - r * Math.cos(turn)];

function loop(ctx, cx, cy, radii) {
  radii.forEach((r, i) => {
    const [x, y] = place(cx, cy, r, ((i + 0.5) / radii.length) * TAU);
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  });
  ctx.closePath();
}

/** The two coloured areas: faster than allowed, slower than allowed. */
export function paintError(ctx, cx, cy, shape, scale, band, colours) {
  const outer = scale.at(1 + band);
  const inner = scale.at(1 - band);
  const area = (radii, edge, colour) => {
    ctx.beginPath();
    loop(ctx, cx, cy, radii);
    loop(ctx, cx, cy, radii.map(() => edge));
    ctx.fillStyle = colour;
    ctx.fill('evenodd');
  };
  area(shape.map((v) => (v === null ? outer : Math.max(outer, scale.at(v)))), outer, colours.fast);
  area(shape.map((v) => (v === null ? inner : Math.min(inner, scale.at(v)))), inner, colours.slow);
}

export function paintBand(ctx, cx, cy, scale, band, colours) {
  ctx.beginPath();
  ctx.arc(cx, cy, scale.at(1 + band), 0, TAU);
  ctx.arc(cx, cy, scale.at(1 - band), 0, TAU, true);
  ctx.fillStyle = colours.band;
  ctx.fill();
}

/** Every reading of every turn, as one line; gaps stay gaps. */
export function paintTrace(ctx, cx, cy, a, scale, from = 0, to = a.trace.speed.length) {
  ctx.beginPath();
  for (let i = from; i < to; i += 1) {
    const [x, y] = place(cx, cy, scale.at(a.trace.speed[i] / a.command), a.trace.angle[i]);
    if (i === from) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
}

export function paintShape(ctx, cx, cy, shape, scale) {
  ctx.beginPath();
  let down = false;
  for (let i = 0; i <= shape.length; i += 1) {
    const v = shape[i % shape.length];
    if (v === null) { down = false; continue; }
    const [x, y] = place(cx, cy, scale.at(v), ((i + 0.5) / shape.length) * TAU);
    if (down) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    down = true;
  }
}

/** The speed one order alone would give, as a ratio to the command. */
export const orderShape = (o, bins = BINS) => Array.from({ length: bins }, (_, i) => {
  const angle = ((i + 0.5) / bins) * TAU;
  return 1 + o.k * (o.s * Math.cos(o.k * angle) - o.c * Math.sin(o.k * angle));
});

/** A small ring for grids: band, colour, shape. */
export function paintSmall(ctx, size, a, reach, colours) {
  const c = size / 2;
  const scale = scaleFor(c, reach, 1);
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, c, 0, TAU);
  ctx.clip();
  const shape = shapeOf(a, 180);
  const band = a.limit / Math.abs(a.command);
  paintBand(ctx, c, c, scale, band, colours);
  paintError(ctx, c, c, shape, scale, band, colours);
  paintShape(ctx, c, c, shape, scale);
  ctx.strokeStyle = colours.ink;
  ctx.lineWidth = size > 60 ? 1.1 : 0.9;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}
