/** The turn unrolled: the same readings as the ring, laid out over turns. */
import { TAU } from '../core/analysis.js';
import { surface } from '../core/dom.js';
import { num, tx } from '../core/text.js';

const LEFT = 56;
const RIGHT = 12;

export function drawStrip(canvas, a, { reach, colours, cursor }) {
  const { ctx, width, height } = surface(canvas);
  if (width < 80) return null;
  const { speed, angle, time } = a.trace;
  const command = a.command;
  const turnOf = (i) => Math.abs(angle[i] - a.theta[0]) / TAU;
  const total = Math.max(1, a.expectedTurns ?? a.turns);
  const x = (turn) => LEFT + (turn / total) * (width - LEFT - RIGHT);
  const lanes = a.iq ? { speed: [6, height * 0.62], iq: [height * 0.62 + 20, height - 20] } : { speed: [6, height - 20], iq: null };
  const least = speed.reduce((low, v) => Math.min(low, v / command), 1);
  const floor = Math.max(2 - reach, Math.min(0, least));
  const y = (ratio) => {
    const [top, bottom] = lanes.speed;
    const clamped = Math.max(floor, Math.min(reach, ratio));
    return bottom - ((clamped - floor) / (reach - floor)) * (bottom - top);
  };
  ctx.font = '12px Falcon, "Microsoft YaHei UI", sans-serif';
  ctx.textBaseline = 'middle';

  const band = a.limit / Math.abs(command);
  ctx.fillStyle = colours.band;
  ctx.fillRect(LEFT, y(1 + band), width - LEFT - RIGHT, y(1 - band) - y(1 + band));
  ctx.strokeStyle = colours.line;
  ctx.lineWidth = 1;
  for (let t = 0; t <= total + 1e-6; t += total > 12 ? 5 : 1) {
    ctx.beginPath();
    ctx.moveTo(Math.round(x(t)) + 0.5, lanes.speed[0]);
    ctx.lineTo(Math.round(x(t)) + 0.5, height - 18);
    ctx.stroke();
    ctx.fillStyle = colours['ink-3'];
    ctx.textAlign = t === 0 ? 'left' : 'center';
    ctx.fillText(t === 0 ? tx('0 圈', '0 turns') : String(t), x(t), height - 8);
  }

  const beyond = (fast) => {
    const edge = y(fast ? 1 + band : 1 - band);
    ctx.beginPath();
    ctx.moveTo(x(turnOf(0)), edge);
    for (let i = 0; i < speed.length; i += 1) {
      const v = y(speed[i] / command);
      ctx.lineTo(x(turnOf(i)), fast ? Math.min(edge, v) : Math.max(edge, v));
    }
    ctx.lineTo(x(turnOf(speed.length - 1)), edge);
    ctx.fillStyle = fast ? colours.fast : colours.slow;
    ctx.fill();
  };
  if (speed.length) {
    beyond(true);
    beyond(false);
    ctx.beginPath();
    for (let i = 0; i < speed.length; i += 1) ctx[i ? 'lineTo' : 'moveTo'](x(turnOf(i)), y(speed[i] / command));
    ctx.strokeStyle = colours.ink;
    ctx.lineWidth = 1.2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.fillStyle = colours['ink-2'];
  ctx.textAlign = 'right';
  const digits = Math.abs(command) >= 10 ? 0 : 1;
  ctx.fillText(num(command, digits), LEFT - 8, y(1));
  if (lanes.speed[1] - lanes.speed[0] > 56) {
    ctx.fillStyle = colours['ink-3'];
    ctx.fillText(num(command * reach, digits), LEFT - 8, lanes.speed[0] + 6);
    ctx.fillText(num(command * floor, digits), LEFT - 8, lanes.speed[1] - 5);
  }

  if (lanes.iq) {
    const span = Math.max(0.05, ...Array.from(a.iq, Math.abs)) * 1.05;
    const [top, bottom] = lanes.iq;
    const yi = (v) => (top + bottom) / 2 - (v / span) * (bottom - top) / 2;
    ctx.strokeStyle = colours.line;
    ctx.beginPath();
    ctx.moveTo(LEFT, Math.round(yi(0)) + 0.5);
    ctx.lineTo(width - RIGHT, Math.round(yi(0)) + 0.5);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < a.iq.length; i += 1) ctx[i ? 'lineTo' : 'moveTo'](x(Math.abs(a.theta[i] - a.theta[0]) / TAU), yi(a.iq[i]));
    ctx.strokeStyle = colours['ink-2'];
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = colours['ink-3'];
    ctx.textAlign = 'right';
    ctx.fillText('0 A', LEFT - 8, yi(0));
    ctx.textAlign = 'left';
    ctx.fillText(tx(`q 轴电流，上下各 ${num(span * 1000, 0)} mA`, `q current, ±${num(span * 1000, 0)} mA`), LEFT + 6, top - 5);
  }

  if (cursor !== null && cursor < speed.length) {
    const cx = x(turnOf(cursor));
    ctx.strokeStyle = colours.ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, lanes.speed[0]);
    ctx.lineTo(cx, height - 18);
    ctx.stroke();
  }
  return {
    /** Index of the reading under a pointer. */
    pick(px) {
      const turn = ((px - LEFT) / (width - LEFT - RIGHT)) * total;
      let best = 0;
      for (let i = 1; i < speed.length; i += 1) if (Math.abs(turnOf(i) - turn) < Math.abs(turnOf(best) - turn)) best = i;
      return speed.length ? best : null;
    },
    seconds: time,
  };
}
