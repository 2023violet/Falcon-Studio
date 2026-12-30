/** The turntable: what was asked, how it turned, and what the uneven part is made of. */
import { TAU, allowed, applyLut, unwrap, windowSpan, windowedSpeed } from '../core/analysis.js';
import { recordPeriod } from '../sim/bench.js';
import { causeName, causeReason } from '../core/causes.js';
import { fill, h, reducedMotion, surface } from '../core/dom.js';
import { suggest } from '../core/plan.js';
import { fit, num, tx } from '../core/text.js';
import { exportCsv, exportEvidence } from '../core/evidence.js';
import { QUESTIONS } from '../data/questions.js';
import { faultText } from '../app.js';
import { orderShape, paintBand, paintError, paintShape, paintSmall, paintTrace, scaleFor, shapeOf } from '../ui/ring.js';
import { drawStrip } from '../ui/strip.js';

const speedText = (v) => `${num(v, Number.isInteger(v) ? 0 : 1)} rad/s`;

/** Groups a sentence into clauses, so it only wraps after a comma. */
function clauses(parts) {
  const list = [[]];
  for (const part of parts.flat(Infinity)) {
    const cut = typeof part === 'string' ? part.search(/[，,]/) : -1;
    if (cut < 0) list.at(-1).push(part);
    else {
      list.at(-1).push(part.slice(0, cut + 1));
      list.push([part.slice(cut + 1)]);
    }
  }
  return list.map((clause) => [h('span', { className: 'clause' }, clause), ' ']);
}

export class Turntable {
  constructor(app) {
    this.app = app;
    this.order = null;
    this.cursor = null;
    this.ask = h('h1', { className: 'ask' });
    this.result = h('div', { className: 'result' });
    this.shelf = h('div', { className: 'shelf' });
    this.ring = h('canvas', { className: 'ring', role: 'img', tabIndex: 0, onpointermove: (e) => this.overRing(e), onpointerleave: () => this.point(null), onkeydown: (e) => this.walk(e) });
    this.readout = h('p', { className: 'readout' });
    this.zoomer = h('div', { className: 'zoomer', role: 'group' });
    this.inside = h('section', { className: 'inside' });
    this.strip = h('canvas', { className: 'strip', role: 'img', onpointermove: (e) => this.overStrip(e), onpointerleave: () => this.point(null) });
    this.node = h('div', { className: 'turntable' },
      h('section', { className: 'side' }, this.ask, this.result, this.shelf),
      h('div', { className: 'stage' }, this.ring, this.readout, this.zoomer),
      this.inside,
      this.strip);
  }

  show() {
    const { app } = this;
    const run = app.current;
    const { state } = app.session;
    this.data = app.source === 'sim' && state === 'running' ? this.partial() : app.source === 'sim' && state === 'fault' ? null : app.analysis(run);
    this.reach = app.session.state === 'running' && app.source === 'sim' ? 1.6 : app.stageReach([run, app.pinned]);
    if (this.data !== this.playing?.data) this.playing = null;
    if (this.cursor !== null && this.cursor >= (this.data?.trace.speed.length ?? 0)) this.cursor = null;
    fill(this.ask, app.source === 'board' ? clauses(this.boardAsk()) : this.simAsk());
    fill(this.result, this.resultPart());
    fill(this.shelf, app.source === 'board' ? this.boardShelf() : this.simShelf());
    fill(this.inside, this.insidePart());
    fill(this.zoomer, this.playButton(), [1, 3].map((z) => h('button', { 'data-key': `zoom-${z}`, 'aria-pressed': String(app.zoom === z), onclick: () => app.setZoom(z) }, z === 1 ? tx('原样', 'True') : tx('偏差放大 3 倍', 'Deviation ×3'))));
    this.zoomer.setAttribute('aria-label', tx('径向比例', 'Radial scale'));
    this.drawShelf();
    this.morph();
  }

  live() {
    if (this.app.session.state !== 'running') return;
    this.data = this.partial();
    this.shown = this.data ? shapeOf(this.data) : null;
    this.draw();
    fill(this.result, this.resultPart());
  }

  /** The record so far, read the same way a finished one is. */
  partial() {
    const { config, count, codes, iq } = this.app.session.live;
    if (!count) return null;
    const periodS = recordPeriod(config.speed, config.turns) * 4e-4;
    const lut = config.encoder ? this.app.session.tables.encoder.table : null;
    const theta = unwrap(applyLut(codes.subarray(0, count), lut), 1);
    const span = windowSpan(config.speed, periodS);
    if (count <= span + 2) return null;
    return {
      command: config.speed, periodS, theta, span, trace: windowedSpeed(theta, periodS, span), iq: iq.slice(0, count),
      limit: allowed(config.speed), turns: Math.abs(theta[count - 1] - theta[0]) / TAU, expectedTurns: Math.max(config.turns, Math.abs(config.speed) / TAU), partial: true,
    };
  }

  // ── Words ──────────────────────────────────────────────────────────────────

  boardAsk() {
    const { app } = this;
    const { question, run } = app;
    const speeds = this.speeds();
    return question.sentence(run.row, run.speed).map((part) => {
      if (typeof part === 'string') return part;
      const options = part.pick === 'row' ? question.rows.map((r) => [r, question.rowName(r)]) : speeds.map((v) => [String(v), speedText(v)]);
      return h('select', {
        'data-key': `pick-${part.pick}`, 'aria-label': part.pick === 'row' ? question.title() : tx('转速', 'Speed'),
        onchange: (e) => (part.pick === 'row' ? this.jump(e.target.value, run.speed) : this.jump(run.row, Number(e.target.value))),
      }, options.map(([value, name]) => h('option', { value, selected: value === String(part.value), disabled: part.pick === 'row' ? !app.board.runs[question.id].some((r) => r.row === value) : !app.find(question, run.row, Number(value)) }, name)));
    });
  }

  simAsk() {
    const { app } = this;
    const { config, session } = app;
    const locked = session.state !== 'idle';
    const field = (key, name, unit, low, high, step) => [h('input', {
      type: 'number', 'data-key': `set-${key}`, 'aria-label': `${name} ${unit}`, value: config[key], min: low, max: high, step, disabled: locked,
      style: `width:${String(config[key]).length + 0.7}ch`,
      onchange: (e) => {
        const value = Math.max(low, Math.min(high, Number(e.target.value)));
        app.configure({ [key]: Number.isFinite(value) && e.target.value !== '' && !(key === 'speed' && Math.abs(value) < 0.5) ? value : config[key] });
      },
      onwheel: (e) => e.target.blur(),
    }), ` ${unit}`];
    const flip = (key, name, missing) => (session.tables[key]
      ? h('button', { 'data-key': `flip-${key}`, 'aria-pressed': String(config[key]), disabled: locked, onclick: () => app.configure({ [key]: !config[key] }) }, `${name}${config[key] ? tx('开', ' on') : tx('关', ' off')}`)
      : h('button', { 'data-key': `flip-${key}`, disabled: locked, onclick: () => app.go('motor') }, missing));
    const sentence = [
      tx('速度环', 'Speed loop at '), field('hz', tx('速度环带宽', 'Speed-loop bandwidth'), 'Hz', 5, 100, 5), tx('，以', ', turning at '), field('speed', tx('转速', 'Speed'), 'rad/s', -230, 230, 1),
      tx(' 转', ' for '), field('turns', tx('圈数', 'Turns'), tx('圈', 'turns'), 1, 20, 1), tx('，电流不超过', ', at most '), field('current', tx('电流上限', 'Current limit'), 'A', 0.1, 1, 0.1), tx('。', '.'),
    ];
    return [clauses(sentence), h('span', { className: 'flips' },
      flip('cogging', tx('齿槽补偿', 'Cogging comp.'), tx('去学齿槽表', 'Learn cogging first')),
      flip('encoder', tx('编码器修正', 'Encoder corr.'), tx('去扫描编码器', 'Sweep encoder first')))];
  }

  resultPart() {
    const { app } = this;
    const { session } = app;
    if (app.source === 'sim') {
      if (session.state === 'fault') {
        return [h('p', { className: 'figure hazard' }, faultText(session.fault)), h('p', {}, tx('输出已关断。清除后要重新运行，不会自动继续。', 'The output is off. Clear the fault, then run again; it will not continue by itself.')), h('button', { className: 'main', 'data-key': 'clear', onclick: () => session.clearFault() }, tx('清除故障', 'Clear fault'))];
      }
      if (session.state === 'running') {
        const total = Math.max(session.live.config.turns, Math.abs(session.live.config.speed) / TAU);
        return [h('p', { className: 'figure' }, session.live.phase === 'settle' ? tx('等转速稳定', 'Settling') : tx(`${num(this.data?.turns ?? 0, 1)} 圈`, `${num(this.data?.turns ?? 0, 1)} turns`)), h('p', {}, session.live.phase === 'settle' ? tx('稳定后才开始记录', 'Recording starts once the speed is steady') : tx(`共记录 ${num(total, 0)} 圈，记满自动停止`, `Records ${num(total, 0)} turns, then stops by itself`))];
      }
      if (session.moving) return h('p', { className: 'figure' }, tx('电机正忙', 'Busy'));
    }
    const go = app.source === 'sim' ? h('button', { className: 'main', 'data-key': 'run', onclick: () => app.startRun() }, tx('运行', 'Run')) : null;
    if (!this.data) return [h('p', {}, tx('还没有仿真记录。改好上面这句话，然后运行。', 'No simulated runs yet. Set the sentence above, then run.')), go];
    const a = this.data;
    const pinned = app.pinned && app.pinned !== app.current ? app.analysis(app.pinned) : null;
    const { config, number } = app.current;
    return [
      config ? h('p', { className: 'aside' }, [number ? tx(`第 ${number} 次运行`, `Run ${number}`) : tx('提案里的一格', 'A cell of the plan'), `${config.hz} Hz`, speedText(config.speed), config.cogging ? tx('齿槽补偿开', 'cogging comp. on') : null, config.encoder ? tx('编码器修正开', 'encoder corr. on') : null].filter(Boolean).join(tx('，', ', '))) : null,
      h('p', { className: 'figure' }, fit(a.figures.std), h('small', {}, ' rad/s')),
      h('p', {}, tx('转速标准差，', 'speed standard deviation. '), a.round ? tx(`在允许的 ${fit(a.limit)} 以内`, `Within the ${fit(a.limit)} allowed`) : a.ratio < 1.1 ? tx(`略超允许的 ${fit(a.limit)}`, `Just over the ${fit(a.limit)} allowed`) : tx(`是允许值 ${fit(a.limit)} 的 ${num(a.ratio, 1)} 倍`, `${num(a.ratio, 1)} times the ${fit(a.limit)} allowed`)),
      a.figures.stopped > 0 ? h('p', { className: 'warn' }, tx(`有 ${Math.round(a.figures.stopped * 100)}% 的时间几乎停住`, `Nearly at a standstill ${Math.round(a.figures.stopped * 100)}% of the time`)) : null,
      a.iqRipple > 0.1 ? h('p', { className: 'warn' }, tx(`电流起伏 ${num(a.iqRipple * 1000, 0)} mA，速度环在振荡`, `q-current ripple ${num(a.iqRipple * 1000, 0)} mA: the speed loop oscillates`)) : null,
      pinned ? h('p', { className: 'versus' }, h('span', { className: 'dash' }), tx(`对照 ${fit(pinned.figures.std)}，${this.compare(a, pinned)}`, `Reference ${fit(pinned.figures.std)}, ${this.compare(a, pinned)}`)) : null,
      h('div', { className: 'row' }, go,
        h('button', { 'data-key': 'pin', 'aria-pressed': String(app.pinned === app.current), onclick: () => app.pin() }, app.pinned === app.current ? tx('取消对照', 'Unpin') : tx('钉为对照', 'Pin as reference')),
        h('details', { className: 'export' }, h('summary', { 'data-key': 'export' }, tx('导出', 'Export')), h('div', {},
          h('button', { onclick: () => exportCsv(app) }, tx('读数 CSV', 'Readings, CSV')), h('button', { onclick: () => exportEvidence(app) }, tx('结论 JSON', 'Findings, JSON'))))),
    ];
  }

  compare(a, b) {
    const change = a.figures.std / b.figures.std - 1;
    if (a.command !== b.command) return tx('转速不同，不直接比较', 'at another speed, not directly comparable');
    if (Math.abs(change) < 0.02) return tx('基本相同', 'about the same');
    return change < 0 ? tx(`这次小 ${Math.round(-change * 100)}%`, `this is ${Math.round(-change * 100)}% lower`) : tx(`这次大 ${Math.round(change * 100)}%`, `this is ${Math.round(change * 100)}% higher`);
  }

  insidePart() {
    const { app } = this;
    const a = this.data;
    if (!a || a.partial) return h('p', { className: 'hint' }, a ? tx('记满后在这里拆开看起伏从哪来。', 'Once complete, the uneven part is taken apart here.') : null);
    const found = app.diagnosis(app.current);
    const top = found.list[0].swing;
    return [
      h('h2', {}, tx('起伏里有什么', 'What the unevenness is made of')),
      h('ol', { className: 'orders', onpointerleave: () => this.isolate(null) }, found.list.map((o) => h('li', {},
        h('button', { 'data-key': `order-${o.k}`, 'aria-pressed': String(this.held === o.k), title: causeReason(o.cause, o.k, app.known), onpointerenter: () => this.isolate(o), onfocus: () => this.isolate(o), onblur: () => this.isolate(null), onclick: () => { this.held = this.held === o.k ? null : o.k; this.show(); } },
          h('b', {}, tx(`每圈 ${o.k} 次`, `${o.k} per turn`)), h('i', { style: `width:${Math.max(2, (o.swing / top) * 100)}%` }), h('span', {}, `${fit(o.swing)} rad/s`), h('em', {}, causeName(o.cause)))))),
      a.finest < 40 ? h('p', { className: 'aside' }, tx(`每圈只有 ${Math.round(a.trace.speed.length / a.turns)} 个读数，分辨不了每圈 ${a.finest} 次以上的起伏。`, `Only ${Math.round(a.trace.speed.length / a.turns)} readings per turn, so nothing finer than ${a.finest} per turn can be told apart.`)) : null,
      this.advice(found, a),
    ];
  }

  advice(found, a) {
    const { app } = this;
    const board = app.source === 'board';
    const share = Math.round(found.share[found.lead] * 100);
    const plan = (label) => (board ? null : h('button', { 'data-key': 'suggest', onclick: () => app.offer({ question: label, ...suggest(found.lead, app.config) }, 'rule') }, tx('拟一份对比提案', 'Draft a comparison')));
    const see = (id, row, speed, text) => h('button', { 'data-key': 'see', onclick: () => { const q = QUESTIONS.find((x) => x.id === id); app.select(app.find(q, row, speed)); } }, text);
    const box = (text, ...buttons) => h('div', { className: 'advice' }, h('p', {}, text), h('div', { className: 'row' }, buttons));
    if (found.oscillating || app.current.unstable) return box(tx('速度环在振荡。先降带宽，再看其他起伏。', 'The speed loop oscillates. Lower the bandwidth before reading the rest.'), plan(tx('带宽降到多少才稳？', 'How low must the bandwidth go?')));
    if (a.round) return box(tx('这个转速已经够圆。换个转速再看。', 'Round enough at this speed. Try another.'), plan(tx('其他转速也够圆吗？', 'Is it round at other speeds too?')));
    if (found.lead === 'cogging') {
      const text = tx(`${share}% 的起伏跟着齿槽走。提高速度环带宽能压住一部分，齿槽补偿能去掉大部分。`, `${share}% of it follows the cogging. More bandwidth holds some of it down; compensation removes most.`);
      if (board) return app.current.row === 'on' ? box(text) : box(text, see('cogging', 'on', a.command < 0 ? -3 : 3, tx('看补偿后的记录', 'See it compensated')));
      return box(text, app.session.tables.cogging ? null : h('button', { 'data-key': 'to-motor', onclick: () => app.go('motor') }, tx('去学习齿槽表', 'Learn the cogging table')), plan(tx('齿槽补偿能去掉多少？', 'How much does compensation remove?')));
    }
    if (found.lead === 'encoder') {
      const text = tx(`${share}% 的起伏和编码器误差同阶。转速越高，它越明显。`, `${share}% of it is in the encoder error’s orders. It grows with speed.`);
      if (board) return app.current.row === 'cal9b' ? box(text) : box(text, see('encoder', 'cal9b', app.current.question === 'encoder' ? app.current.speed : 180, tx('看修正后的记录', 'See it corrected')));
      return box(text, app.session.tables.encoder ? null : h('button', { 'data-key': 'to-motor', onclick: () => app.go('motor') }, tx('去扫描编码器', 'Sweep the encoder')), plan(tx('编码器修正在高速下有用吗？', 'Does the encoder correction help at speed?')));
    }
    return box(tx('主要起伏对不上已知的表，来源还不清楚。', 'Most of it matches no known table. The cause is open.'), plan(tx('起伏随带宽怎么变？', 'How does it change with bandwidth?')));
  }

  // ── The shelf of other runs ────────────────────────────────────────────────

  speeds() {
    const list = this.app.board.runs[this.app.question.id].map((r) => r.speed);
    return [...new Set(list)].sort((a, b) => a - b);
  }

  jump(row, speed) {
    const run = this.app.find(this.app.question, row, speed);
    if (run) this.app.select(run);
  }

  boardShelf() {
    const { app } = this;
    const { question } = app;
    const speeds = this.speeds();
    // Many speeds read better downwards.
    const tall = speeds.length > 8;
    const across = tall ? question.rows : speeds;
    const down = tall ? speeds : question.rows;
    const name = (value, isSpeed) => (isSpeed ? num(value, Number.isInteger(value) ? 0 : 1) : question.rowName(value));
    this.cells = [];
    const grid = h('div', { className: `grid ${tall ? 'tall' : ''}`, role: 'grid', style: `--n:${across.length}`, 'aria-label': question.title(), onkeydown: (e) => this.walkShelf(e, down.length, across.length) },
      h('div', { role: 'row' }, h('span', { role: 'columnheader' }, 'rad/s'), across.map((c) => h('span', { role: 'columnheader' }, name(c, !tall)))),
      down.map((d) => h('div', { role: 'row' }, h('span', { role: 'rowheader' }, name(d, tall)), across.map((c) => {
        const [row, speed] = tall ? [c, d] : [d, c];
        const run = app.find(question, row, speed);
        const cell = h('button', {
          role: 'gridcell', disabled: !run, 'data-key': `cell-${row}-${speed}`, 'aria-selected': String(run === app.run), tabIndex: run === app.run ? 0 : -1,
          'aria-label': run ? `${question.rowName(row)}, ${speedText(speed)}, ${fit(app.analysis(run).figures.std)}` : tx('没有记录', 'no record'),
          onclick: () => app.select(run), onpointerenter: () => run && this.preview(run), onpointerleave: () => this.preview(null),
        }, run ? h('canvas') : null);
        this.cells.push({ cell, run, reach: run && app.reach(run) });
        return cell;
      }))));
    return [h('h2', {}, question.title()), grid];
  }

  walkShelf(e, rows, columns) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
    if (!step) return;
    e.preventDefault();
    let i = this.cells.findIndex((c) => c.run === this.app.run);
    for (;;) {
      const next = i + step;
      if (next < 0 || next >= rows * columns || (Math.abs(step) === 1 && Math.floor(next / columns) !== Math.floor(i / columns))) return;
      i = next;
      if (this.cells[i].run) break;
    }
    const { row, speed } = this.cells[i].run;
    this.app.select(this.cells[i].run);
    this.shelf.querySelector(`[data-key="cell-${row}-${speed}"]`).focus();
  }

  simShelf() {
    const { app } = this;
    this.cells = [];
    if (!app.session.runs.length) return null;
    const reach = app.reach(app.simRun);
    return [h('h2', {}, tx('这台浏览器里的运行', 'Runs kept in this browser')), h('div', { className: 'pile' }, [...app.session.runs].reverse().map((run) => {
      const cell = h('button', { 'data-key': run.id, 'aria-pressed': String(run === app.simRun), disabled: app.session.moving, onclick: () => app.select(run), onpointerenter: () => this.preview(run), onpointerleave: () => this.preview(null) },
        h('canvas'), h('span', {}, `${run.config.hz} Hz`), h('span', {}, speedText(run.speed)));
      this.cells.push({ cell, run, reach });
      return cell;
    }))];
  }

  drawShelf() {
    for (const { cell, run, reach } of this.cells ?? []) {
      if (!run) continue;
      const { ctx, width } = surface(cell.querySelector('canvas'));
      paintSmall(ctx, width, this.app.analysis(run), reach, this.app.colours);
    }
  }

  // ── The ring ───────────────────────────────────────────────────────────────

  preview(run) {
    this.ghost = run && run !== this.app.current ? run : null;
    this.draw();
  }

  isolate(order) {
    this.order = order;
    this.draw();
  }

  point(index) {
    if (this.cursor === index || this.playing) return;
    this.cursor = index;
    this.draw();
  }

  /** Eases the outline from the last run to this one. The readings themselves only fade in. */
  morph() {
    const target = this.data ? shapeOf(this.data) : null;
    const from = this.shown;
    const wide = this.scaled ?? this.reach;
    const fits = this.reach;
    this.scaled = fits;
    cancelAnimationFrame(this.moving);
    this.shown = target;
    this.fade = 1;
    const comparable = from && target && !this.data.partial && from.every((v, i) => v !== null && target[i] !== null) && from.some((v, i) => v !== target[i]);
    if (!comparable || reducedMotion()) return this.draw();
    const began = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - began) / 320);
      const eased = 1 - (1 - t) ** 3;
      this.shown = target.map((v, i) => from[i] + (v - from[i]) * eased);
      this.reach = wide + (fits - wide) * eased;
      this.fade = Math.max(0, (t - 0.6) / 0.4);
      this.draw();
      if (t < 1) this.moving = requestAnimationFrame(step);
    };
    this.fade = 0;
    this.moving = requestAnimationFrame(step);
  }

  draw() {
    const a = this.data;
    const { colours, zoom } = this.app;
    const { ctx, width, height } = surface(this.ring);
    if (!width) return;
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) / 2 - 22;
    const scale = scaleFor(radius, this.reach, zoom);
    this.geometry = { cx, cy, radius, scale };
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.fillStyle = colours.plate;
    ctx.fill();
    this.graticule(ctx, cx, cy, radius);
    if (!a) {
      this.scaleText(ctx, cx, cy);
      this.strip.getContext('2d').clearRect(0, 0, this.strip.width, this.strip.height);
      this.describe();
      return;
    }
    const band = a.limit / Math.abs(a.command);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.clip();
    paintBand(ctx, cx, cy, scale, band, colours);
    const order = this.order ?? (this.held && !a.partial ? a.orders?.[this.held - 1] ?? null : null);
    ctx.globalAlpha = order ? 0.22 : 1;
    paintError(ctx, cx, cy, this.shown, scale, band, colours);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = colours.ink;
    ctx.globalAlpha = (order ? 0.15 : 0.45) * this.fade;
    ctx.lineWidth = 0.8;
    paintTrace(ctx, cx, cy, a, scale);
    ctx.stroke();
    ctx.globalAlpha = order ? 0.25 : 1;
    ctx.lineWidth = 1.6;
    paintShape(ctx, cx, cy, this.shown, scale);
    ctx.stroke();
    ctx.globalAlpha = 1;
    const other = this.ghost ?? (this.app.pinned !== this.app.current ? this.app.pinned : null);
    if (other && !a.partial) {
      paintShape(ctx, cx, cy, shapeOf(this.app.analysis(other)), scale);
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = colours['ink-2'];
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (order) {
      paintShape(ctx, cx, cy, orderShape(order), scale);
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.restore();
    const at = a.partial ? a.trace.speed.length - 1 : this.cursor;
    if (at !== null) {
      const turn = a.trace.angle[at];
      const r = scale.at(a.trace.speed[at] / a.command);
      ctx.strokeStyle = colours.ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + radius * Math.sin(turn), cy - radius * Math.cos(turn));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + r * Math.sin(turn), cy - r * Math.cos(turn), 4.5, 0, TAU);
      ctx.fillStyle = colours.ink;
      ctx.fill();
      ctx.strokeStyle = colours.plate;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    this.scaleText(ctx, cx, cy);
    this.lookup = drawStrip(this.strip, a, { reach: this.reach, colours, cursor: this.cursor });
    this.describe();
  }

  graticule(ctx, cx, cy, radius) {
    const { colours, zoom } = this.app;
    const { scale } = this.geometry;
    ctx.strokeStyle = colours.line;
    ctx.lineWidth = 1;
    for (let i = 0; i < 72; i += 1) {
      const t = (i / 72) * TAU;
      const inner = radius - (i % 18 === 0 ? 14 : i % 6 === 0 ? 9 : 5);
      ctx.beginPath();
      ctx.moveTo(cx + inner * Math.sin(t), cy - inner * Math.cos(t));
      ctx.lineTo(cx + radius * Math.sin(t), cy - radius * Math.cos(t));
      ctx.stroke();
    }
    ctx.font = '12px Falcon, "Microsoft YaHei UI", sans-serif';
    ctx.fillStyle = colours['ink-3'];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('0°', cx, cy - radius - 11);
    ctx.fillText('180°', cx, cy + radius + 11);
    ctx.textAlign = 'left';
    ctx.fillText('90°', cx + radius + 5, cy);
    ctx.textAlign = 'right';
    ctx.fillText('270°', cx - radius - 5, cy);
    this.ticks = [];
    const command = this.data?.command ?? this.app.config.speed;
    const most = Math.abs(command) * this.reach;
    const raw = (most * (zoom > 1 ? 0.3 : 1)) / 4;
    const ten = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((m) => m * ten).find((s) => s >= raw);
    const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    const at = (ratio, text, bold) => {
      const r = scale.at(ratio);
      if (r < 14 || r > radius - 16) return;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.strokeStyle = bold ? colours['ink-3'] : colours.line;
      ctx.stroke();
      this.ticks.push([text, r, bold]);
    };
    for (let v = step; v <= most; v += step) {
      const r = scale.at(v / Math.abs(command));
      if (Math.abs(r - scale.base) > 18) at(v / Math.abs(command), num(Math.sign(command) * v, digits), false);
    }
    at(1, speedText(command), true);
  }

  /** Written last so the readings never cover the numbers. */
  scaleText(ctx, cx, cy) {
    const { colours } = this.app;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    for (const [text, r, bold] of this.ticks) {
      ctx.font = `${bold ? '600 ' : ''}12px Falcon, "Microsoft YaHei UI", sans-serif`;
      const w = ctx.measureText(text).width + 8;
      const x = cx + r * Math.sin(0.45);
      const y = cy - r * Math.cos(0.45);
      ctx.globalAlpha = 0.86;
      ctx.fillStyle = colours.plate;
      ctx.fillRect(x - w / 2, y - 8, w, 16);
      ctx.globalAlpha = 1;
      ctx.fillStyle = bold ? colours.ink : colours['ink-2'];
      ctx.fillText(text, x, y + 0.5);
    }
  }

  describe() {
    const a = this.data;
    if (!a) {
      this.ring.setAttribute('aria-label', tx('还没有记录', 'No record yet'));
      this.readout.textContent = tx('半径是转速，角度是转子转到哪里。转得均匀就是一个圆。', 'Radius is speed; angle is where the rotor is. An even turn draws a circle.');
      return;
    }
    const at = a.partial ? a.trace.speed.length - 1 : this.cursor;
    if (at !== null) {
      const degrees = (((a.trace.angle[at] / TAU) * 360) % 360 + 360) % 360;
      this.readout.textContent = tx(`转子在 ${num(degrees, 0)}°，转速 ${fit(a.trace.speed[at])} rad/s`, `Rotor at ${num(degrees, 0)}°, speed ${fit(a.trace.speed[at])} rad/s`);
    } else {
      const clipped = Math.max(a.figures.high / a.command, a.figures.low / a.command) > this.reach + 0.01;
      this.readout.textContent = (clipped ? tx('有读数超出盘边，画在边上。', 'Some readings lie beyond the rim and are drawn on it. ') : '') + (this.app.zoom > 1 ? tx('离指令的偏差放大了 3 倍，中心不代表停住。灰带是允许范围，橙色偏快，蓝色偏慢。', 'Distance from the command is enlarged 3 times, so the centre is not standstill. The grey band is allowed, orange is too fast, blue too slow.') : tx('半径是转速，中心是停住。圆线是指令，灰带是允许范围，橙色偏快，蓝色偏慢。', 'Radius is speed and the centre is standstill. The circle is the command, the grey band is allowed, orange is too fast, blue too slow.'));
    }
    if (!a.partial) this.ring.setAttribute('aria-label', tx(`指令 ${speedText(a.command)}，转速在 ${fit(a.figures.low)} 到 ${fit(a.figures.high)} rad/s 之间，记录 ${num(a.turns, 1)} 圈。按左右键沿记录移动`, `Commanded ${speedText(a.command)}; speed between ${fit(a.figures.low)} and ${fit(a.figures.high)} rad/s over ${num(a.turns, 1)} turns. Use the left and right arrow keys to move along the record`));
    this.strip.setAttribute('aria-label', tx('同一段记录按圈展开', 'The same record unrolled over turns'));
  }

  // ── Replay ─────────────────────────────────────────────────────────────────

  /** How many times slower than the record a replay runs, so the eye can follow it. */
  slowness() { return Math.max(1, Math.round(Math.abs(this.data.command) / 6)); }

  playButton() {
    if (!this.data || this.data.partial) return null;
    const slow = this.slowness();
    return h('button', { 'data-key': 'play', 'aria-pressed': String(Boolean(this.playing)), onclick: () => this.play() }, this.playing ? tx('停下重放', 'End replay') : slow > 1 ? tx(`放慢 ${slow} 倍重放`, `Replay ${slow}× slower`) : tx('按原速重放', 'Replay at true speed'));
  }

  play() {
    if (this.playing) {
      this.playing = null;
      this.cursor = null;
      return this.show();
    }
    const data = this.data;
    const mine = { data };
    const slow = this.slowness();
    const { time } = data.trace;
    this.playing = mine;
    this.show();
    let began = null;
    const step = (now) => {
      if (this.playing !== mine || !this.node.isConnected) return;
      began ??= now;
      const at = time[0] + (now - began) / 1000 / slow;
      if (at >= time[time.length - 1]) return this.play();
      let i = this.cursor ?? 0;
      while (time[i + 1] <= at) i += 1;
      this.cursor = i;
      this.draw();
      requestAnimationFrame(step);
    };
    this.cursor = 0;
    requestAnimationFrame(step);
  }

  overRing(e) {
    if (!this.data || this.data.partial || this.playing) return;
    const box = this.ring.getBoundingClientRect();
    const x = e.clientX - box.left - this.geometry.cx;
    const y = e.clientY - box.top - this.geometry.cy;
    if (Math.hypot(x, y) > this.geometry.radius) return this.point(null);
    const angle = (Math.atan2(x, -y) + TAU) % TAU;
    const { angle: angles } = this.data.trace;
    let best = null;
    let least = Infinity;
    // Prefer the turn already under the cursor, so moving round the ring moves smoothly.
    const home = this.cursor ?? 0;
    for (let i = 0; i < angles.length; i += 1) {
      const gap = Math.abs((((angles[i] - angle) % TAU) + TAU + Math.PI) % TAU - Math.PI) + Math.abs(i - home) * 1e-7;
      if (gap < least) { least = gap; best = i; }
    }
    this.point(best);
  }

  overStrip(e) {
    if (!this.data || this.data.partial || !this.lookup) return;
    this.point(this.lookup.pick(e.clientX - this.strip.getBoundingClientRect().left));
  }

  walk(e) {
    const step = { ArrowRight: 1, ArrowLeft: -1, PageDown: 25, PageUp: -25 }[e.key];
    if (e.key === 'Escape') return this.point(null);
    if (!step || !this.data || this.data.partial) return;
    e.preventDefault();
    this.point(Math.max(0, Math.min(this.data.trace.speed.length - 1, (this.cursor ?? -step) + step)));
  }
}
