/** The rotor ring with its reading: how evenly the motor turns, and what the unevenness is made of. */
import { TAU } from '../core/analysis.js';
import { causeName, causeReason, diagnose } from '../core/causes.js';
import { fill, h, surface } from '../core/dom.js';
import { fit, num, tx } from '../core/text.js';
import { orderShape, paintBand, paintError, paintShape, paintTrace, reachOf, scaleFor, shapeOf } from './ring.js';

export class RingPlate {
  constructor(app) {
    this.app = app;
    this.canvas = h('canvas', { className: 'ring', role: 'img' });
    this.words = h('div', { className: 'ringwords' });
    this.node = h('div', { className: 'ringplate' }, this.canvas, this.words);
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  /** @param turn { analysis, known } @param ghost analysis drawn dashed for comparison @param label heading in place of the speed */
  show(turn, ghost = null, label = null) {
    this.turn = turn;
    this.ghost = ghost;
    const a = turn.analysis;
    const found = diagnose(a, turn.known, 4);
    const top = found.list[0]?.swing ?? 1;
    this.canvas.setAttribute('aria-label', tx(`转一圈的转速，标准差 ${fit(a.figures.std)} rad/s`, `Speed over one turn, standard deviation ${fit(a.figures.std)} rad/s`));
    const speed = num(a.command, Number.isInteger(a.command) ? 0 : 1);
    fill(this.words,
      h('h2', {}, label ?? tx(`以 ${speed} rad/s 匀速转`, `Turning at ${speed} rad/s`)),
      h('p', { className: 'figure' }, fit(a.figures.std), h('small', {}, ' rad/s')),
      h('p', {}, a.round ? tx(`转速标准差，按编码器算，参考 ${fit(a.limit)}`, `standard deviation of speed by the encoder; ${fit(a.limit)} allowed`) : h('b', {}, tx(`转速标准差，按编码器算，超过允许的 ${fit(a.limit)}`, `standard deviation of speed by the encoder, above the ${fit(a.limit)} allowed`))),
      ghost ? h('p', { className: 'versus' }, h('span', { className: 'dash' }), tx(`对照 ${fit(ghost.figures.std)}`, `Reference ${fit(ghost.figures.std)}`)) : null,
      h('ol', { className: 'orders', onpointerleave: () => { this.order = null; this.draw(); } }, found.list.slice(0, this.all ? 4 : 2).map((o) => h('li', {}, h('button', {
        'data-key': `order-${o.k}`, title: causeReason(o.cause, o.k, turn.known), onpointerenter: () => { this.order = o; this.draw(); }, onfocus: () => { this.order = o; this.draw(); }, onblur: () => { this.order = null; this.draw(); },
      }, h('b', {}, tx(`每圈 ${o.k} 次`, `${o.k} per turn`)), h('i', { style: `width:${Math.max(2, (o.swing / top) * 100)}%` }), h('span', {}, fit(o.swing)), h('em', {}, causeName(o.cause)))))),
      found.list.length > 2 ? h('button', { className: 'link', 'data-key': 'orders-all', 'aria-expanded': String(Boolean(this.all)), onclick: () => { this.all = !this.all; this.show(turn, ghost, label); } }, this.all ? tx('只看前两项', 'Only the first two') : tx(`还有 ${found.list.length - 2} 项`, `${found.list.length - 2} more`)) : null);
    this.draw();
  }

  draw() {
    if (!this.turn || !this.canvas.isConnected) return;
    const a = this.turn.analysis;
    const { colours } = this.app;
    const { ctx, width, height } = surface(this.canvas);
    if (width < 40) return;
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(cx, cy) - 4;
    const scale = scaleFor(radius, Math.max(1.25, reachOf([a, this.ghost].filter(Boolean), 4) * 1.02), 1);
    const band = a.limit / Math.abs(a.command);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.fillStyle = colours.plate;
    ctx.fill();
    ctx.save();
    ctx.clip();
    paintBand(ctx, cx, cy, scale, band, colours);
    const shape = shapeOf(a);
    ctx.globalAlpha = this.order ? 0.22 : 1;
    paintError(ctx, cx, cy, shape, scale, band, colours);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = colours.ink;
    ctx.globalAlpha = this.order ? 0.12 : 0.4;
    ctx.lineWidth = 0.8;
    paintTrace(ctx, cx, cy, a, scale);
    ctx.stroke();
    ctx.globalAlpha = this.order ? 0.25 : 1;
    ctx.lineWidth = 1.6;
    paintShape(ctx, cx, cy, shape, scale);
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (this.ghost) {
      paintShape(ctx, cx, cy, shapeOf(this.ghost), scale);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = colours['ink-2'];
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (this.order) {
      paintShape(ctx, cx, cy, orderShape(this.order), scale);
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.strokeStyle = colours.line;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}
