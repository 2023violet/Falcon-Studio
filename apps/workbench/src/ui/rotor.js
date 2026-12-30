/** The motor itself, always there: where the rotor points, how fast it goes, how far it is from its target. */
import { css, surface } from '../core/dom.js';

const TAU = 2 * Math.PI;
const UP = -Math.PI / 2;
/** Beyond this the pointer would only flicker between screen refreshes, so the picture shows the turning instead. */
const BLUR = 30;

/**
 * @param angle  rad, null when it was never read; `old` says it is the last one known, not the present
 * @param target rad, only where the motor is asked for an angle; `off` is 'fast', 'slow' or null
 */
export function drawRotor(canvas, { angle, old, speed, target, off, polePairs }) {
  const { ctx, width, height } = surface(canvas);
  if (!width) return;
  const [cx, cy] = [width / 2, height / 2];
  const r = Math.min(cx, cy) - 1;
  const at = (a, k) => [cx + r * k * Math.sin(a), cy - r * k * Math.cos(a)];
  const line = (a, from, to, wide, colour, dash = []) => {
    ctx.beginPath();
    ctx.moveTo(...at(a, from));
    ctx.lineTo(...at(a, to));
    ctx.lineWidth = wide;
    ctx.strokeStyle = colour;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const arc = (k, thick, from, to, colour, back = false) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r * k, UP + from, UP + to, back);
    ctx.lineWidth = r * thick;
    ctx.strokeStyle = colour;
    ctx.stroke();
  };
  const small = r < 50;

  // The scale stands still, like the stator: every 10°, longer every 30°.
  if (!small) for (let i = 0; i < 36; i += 1) line((i / 36) * TAU, i % 3 ? 0.965 : 0.93, 1, i % 9 ? 1 : 2, css(i % 3 ? '--edge' : '--ink-2'));
  else arc(0.96, 0.04, 0, TAU, css('--edge'));
  if (angle === null) return;

  const fast = !old && Math.abs(speed) > BLUR;
  if (polePairs && !fast) for (let i = 0; i < polePairs * 2; i += 1) {
    // Magnets turn with the rotor. Two greys for the two poles, whichever is which.
    const a = angle + (i / (polePairs * 2)) * TAU;
    arc(0.83, 0.1, a + 0.025, a + Math.PI / polePairs - 0.025, css(old ? '--line' : i % 2 ? '--line' : '--edge'));
  } else arc(0.83, 0.1, 0, TAU, css('--line'));

  if (fast) {
    const way = Math.sign(speed);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU;
      ctx.beginPath();
      ctx.moveTo(...at(a - way * 0.07, 0.88));
      ctx.lineTo(...at(a + way * 0.05, 0.83));
      ctx.lineTo(...at(a - way * 0.07, 0.78));
      ctx.lineWidth = 2;
      ctx.strokeStyle = css('--ink');
      ctx.stroke();
    }
  } else {
    // The arc behind the pointer is the way it came in the last tenth of a second.
    const sweep = old ? 0 : speed * 0.1;
    if (Math.abs(sweep) > 0.03) arc(0.71, 0.05, angle - sweep, angle, css('--ink-3'), sweep < 0);
    if (target !== null && off) {
      const gap = Math.max(-TAU * 0.98, Math.min(TAU * 0.98, target - angle));
      arc(0.71, 0.05, angle, angle + gap, css(`--${off}`), gap < 0);
    }
    line(angle, small ? 0.3 : 0.66, 0.92, small ? 3 : 4, css('--ink'), old ? [3, 3] : []);
  }
  if (target !== null) {
    ctx.beginPath();
    ctx.moveTo(...at(target, 0.9));
    ctx.lineTo(...at(target - 0.055, 1));
    ctx.lineTo(...at(target + 0.055, 1));
    ctx.closePath();
    ctx.fillStyle = css('--ink');
    ctx.fill();
  }
}
