/**
 * Waveforms on one time axis. Command and measurement share a lane. How far apart they are has a
 * lane of its own, always at the same scale: grey inside the allowed band, colour outside it.
 * Every point drawn is a raw reading; a gap in the readings stays a gap.
 */
import { h, surface } from '../core/dom.js';
import { spacing } from '../core/step.js';
import { num, plain, tx } from '../core/text.js';

const LEFT = 60;
const TAG = 92;
const EDGE = 28;
const FOOT = 26;
const HEAD = 28;
const SPACE = 14;
/** A row above everything for the words of the vertical marks, where a scope has them. */
const WORDS = 16;
/** The error lane shows this many times the allowance either way; beyond it the picture is cut and says so. */
const REACH = 3;
/** A held picture goes on taking readings up to this many, about ten minutes of them. */
const KEPT_MOST = 120000;
const TEXT = '12px Falcon, "Microsoft YaHei UI", sans-serif';
const STRONG = '600 13px Falcon, "Microsoft YaHei UI", sans-serif';

/** Round limits that hold the data, and the marks between them. */
export function axis(low, high, least, marks = 3) {
  let span = Math.max(high - low, least);
  const middle = (low + high) / 2;
  let a = high - low < least ? middle - span / 2 : low;
  let b = high - low < least ? middle + span / 2 : high;
  a -= span * 0.08;
  b += span * 0.08;
  span = b - a;
  const raw = span / marks;
  const power = 10 ** Math.floor(Math.log10(raw));
  let step;
  let ticks;
  // A scale needs two marks at least; finer steps are tried until it has them.
  for (const m of [10, 5, 2, 1, 0.5, 0.2]) {
    if (ticks?.length >= 2 && m * power < raw) break;
    step = m * power;
    ticks = [];
    for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-6; v += step) ticks.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  }
  return { low: a, high: b, step, ticks };
}

const digitsOf = (step) => Math.max(0, Math.min(4, -Math.floor(Math.log10(step) + 1e-9)));
/** First index whose time is not before t. */
export function from(rows, t) {
  let a = 0;
  let b = rows.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (rows[m][0] < t) a = m + 1; else b = m;
  }
  return a;
}

export class Scope {
  /**
   * @param options.lanes   () => [{ id, name, unit, scale, col, target, asked, band, least, share, fill, limit, fixed }]
   *   asked(row) says whether the row's command is for this lane; fill colours the error where it happens;
   *   fixed is a height in pixels in place of a share; kind 'error' draws the distance between target and col
   * @param options.colours () => palette
   * @param options.grab    (value in lane units, finished) when the command handle is moved
   * @param options.moved   () when the person pans, zooms or reads, so the page can redraw
   */
  constructor(options) {
    this.options = options;
    this.window = options.window ?? 5;
    this.end = null;
    this.mark = null;
    this.hover = null;
    this.canvas = h('canvas', { className: 'plot', role: 'img' });
    this.handle = h('div', { className: 'handle', role: 'slider', tabIndex: 0, 'data-key': 'handle', hidden: true });
    this.node = h('div', { className: 'scope' }, this.canvas, options.grab ? this.handle : null);
    this.canvas.addEventListener('pointermove', (e) => this.move(e));
    this.canvas.addEventListener('pointerleave', () => { if (!this.pan) { this.hover = null; this.redraw(); } });
    this.canvas.addEventListener('pointerdown', (e) => { this.pan = { x: e.offsetX, end: this.right, far: false }; this.canvas.setPointerCapture(e.pointerId); });
    this.canvas.addEventListener('pointerup', (e) => {
      if (this.pan && !this.pan.far) { this.mark = this.mark === null && this.hover ? this.hover[0] : null; }
      this.pan = null;
      this.move(e);
    });
    this.canvas.addEventListener('dblclick', () => { this.follow(); });
    this.canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(e.deltaY > 0 ? 1.25 : 0.8, e.offsetX); }, { passive: false });
    if (options.grab) this.wireHandle();
    new ResizeObserver(() => this.redraw()).observe(this.canvas);
  }

  get live() { return this.end === null; }
  follow() { this.end = null; this.mark = null; this.options.moved?.(); this.redraw(); }
  hold() { this.end = this.right; this.options.moved?.(); this.redraw(); }

  zoom(factor, x) {
    const old = this.window;
    this.window = Math.min(this.longest ?? 60, Math.max(0.02, old * factor));
    if (!this.live) {
      const share = Math.min(1, Math.max(0, (x - LEFT) / this.wide));
      this.end += (this.window - old) * (1 - share);
    }
    this.options.moved?.();
    this.redraw();
  }

  move(e) {
    if (this.pan && Math.abs(e.offsetX - this.pan.x) > 3) {
      this.pan.far = true;
      this.end = this.pan.end - ((e.offsetX - this.pan.x) / this.wide) * this.window;
      this.options.moved?.();
    }
    if (this.rows?.length && e.offsetX >= LEFT && e.offsetX <= LEFT + this.wide) {
      const t = this.right - this.window + ((e.offsetX - LEFT) / this.wide) * this.window;
      const i = from(this.rows, t);
      const near = [this.rows[i - 1], this.rows[i]].filter(Boolean).sort((a, b) => Math.abs(a[0] - t) - Math.abs(b[0] - t))[0];
      this.hover = Math.abs(near[0] - t) < Math.max(this.gap, this.window / 100) ? near : null;
    } else this.hover = null;
    this.redraw();
  }

  redraw() { if (this.source) this.draw(this.source, this.extra); }

  /**
   * Readings that keep coming are let go of after a minute. While the picture is held, what is in it is
   * kept here, and what comes meanwhile is added, so that looking takes as long as it takes.
   */
  held(rows, stream) {
    // Another connection has another clock: the time looked at does not exist there.
    if (this.kept && stream !== undefined && this.kept.stream !== stream) { this.end = null; this.mark = null; }
    if (this.live || stream === undefined) { this.kept = null; return rows; }
    this.kept ??= { stream, rows: [...rows] };
    const mine = this.kept.rows;
    for (let i = from(rows, mine.at(-1)?.[0] ?? -Infinity); i < rows.length && mine.length < KEPT_MOST; i += 1) if (!(rows[i][0] <= mine.at(-1)?.[0])) mine.push(rows[i]);
    return mine;
  }

  wireHandle() {
    const { handle } = this;
    handle.addEventListener('pointerdown', (e) => {
      if (handle.ariaDisabled === 'true') return;
      this.grip = { y: e.clientY, from: this.target, per: (this.grabbed.high - this.grabbed.low) / this.grabbed.height };
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
      handle.focus();
    });
    handle.addEventListener('pointermove', (e) => { const { grip } = this; if (grip) this.options.grab(grip.from - (e.clientY - grip.y) * grip.per, false); });
    const drop = (e) => { const { grip } = this; this.grip = null; if (grip) this.options.grab(grip.from - (e.clientY - grip.y) * grip.per, true); };
    handle.addEventListener('pointerup', drop);
    handle.addEventListener('pointercancel', () => { this.grip = null; });
    handle.addEventListener('keydown', (e) => {
      const by = { ArrowUp: 1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key];
      if (!by || handle.ariaDisabled === 'true') return;
      e.preventDefault();
      this.options.grab(this.target + by * this.grabbed.step / 5, true);
    });
  }

  /**
   * @param extra { stream: which connection the readings come from, where they keep coming, target: {value, live, text, min, max}, zero: time shown as 0, events: [{t, text, hazard}], ghost: rows, now, read: the reading to print, null when there is no present one }
   */
  draw(source, extra = {}) {
    this.source = source;
    const rows = this.held(source, extra.stream);
    this.rows = rows;
    this.extra = extra;
    const { ctx, width, height } = surface(this.canvas);
    if (width < 160 || height < 80) return;
    const c = this.options.colours();
    this.edge = this.options.grab ? TAG : EDGE;
    this.wide = width - LEFT - this.edge;
    this.right = this.end ?? extra.now ?? rows.at(-1)?.[0] ?? 0;
    const start = this.right - this.window;
    const x = (t) => LEFT + ((t - start) / this.window) * this.wide;
    const first = Math.max(0, from(rows, start) - 1);
    const last = Math.min(rows.length, from(rows, this.right) + 1);
    this.gap = spacing(rows, first, last).gap;
    const lanes = this.options.lanes();
    const shares = lanes.reduce((sum, l) => sum + (l.fixed ? 0 : l.share), 0);
    this.above = extra.events ? WORDS : 0;
    this.captions = [];
    const room = height - this.above - FOOT - SPACE * (lanes.length - 1) - HEAD * lanes.length - lanes.reduce((sum, l) => sum + (l.fixed ?? 0), 0);
    ctx.font = TEXT;
    ctx.textBaseline = 'middle';
    this.time(ctx, { x, start, bottom: height - FOOT, width, zero: extra.zero, c });
    let top = this.above;
    for (const lane of lanes) {
      const box = { top: top + HEAD, height: lane.fixed ?? (room * lane.share) / shares };
      box.bottom = box.top + box.height;
      if (lane.kind === 'error') this.error(ctx, { lane, box, x, rows, first, last, c, extra, width });
      else this.lane(ctx, { lane, box, x, rows, first, last, c, extra, width });
      top = box.bottom + SPACE;
    }
    this.marks(ctx, { x, c, extra, start, height, lanes });
    // Names stand on the marks that cross them, not under them.
    for (const caption of this.captions) caption();
    if (this.options.grab && !extra.target) this.handle.hidden = true;
    const names = lanes.map((l) => l.name).join(tx('、', ', '));
    const label = tx(`波形：${names}`, `Waveforms: ${names}`) + (extra.say ? tx(`。${extra.say}`, `. ${extra.say}`) : '');
    if (this.canvas.ariaLabel !== label) this.canvas.ariaLabel = label;
  }

  /** A lane's name and unit on the left, what it reads on the right. The reading matters more than the unit it repeats. */
  title(ctx, { lane, box, width, c, value }) {
    ctx.textBaseline = 'middle';
    const write = (text, at) => {
      const wide = ctx.measureText(text).width;
      const { fillStyle } = ctx;
      ctx.fillStyle = c.plot;
      ctx.fillRect(ctx.textAlign === 'right' ? at - wide - 2 : at - 2, box.top - 21, wide + 4, 17);
      ctx.fillStyle = fillStyle;
      ctx.fillText(text, at, box.top - 12);
    };
    ctx.textAlign = 'left';
    ctx.fillStyle = c.ink;
    ctx.font = STRONG;
    write(lane.name, LEFT);
    const wide = ctx.measureText(lane.name).width;
    const taken = value ? ctx.measureText(value).width : 0;
    ctx.font = TEXT;
    ctx.fillStyle = c['ink-3'];
    if (LEFT + wide + 7 + ctx.measureText(lane.unit).width + 12 < width - this.edge - taken) write(lane.unit, LEFT + wide + 7);
    if (!value) return;
    ctx.fillStyle = c['ink-2'];
    ctx.font = STRONG;
    ctx.textAlign = 'right';
    write(value, width - this.edge);
    ctx.font = TEXT;
  }

  /** The reading under the pointer; without one the newest, as long as it is the present. */
  shown(rows, extra) { return this.hover ?? (this.live ? (extra.read === undefined ? rows.at(-1) : extra.read) : null); }

  error(ctx, { lane, box, x, rows, first, last, c, extra, width }) {
    const middle = box.top + box.height / 2;
    const one = box.height / 2 / REACH;
    const off = (row) => {
      const [v, asked] = [row[lane.col], row[lane.target]];
      if (v === null || v === undefined || asked === null || asked === undefined || (lane.asked && !lane.asked(row))) return null;
      return ((v - asked) * lane.scale) / lane.band(asked * lane.scale);
    };
    const row = this.shown(rows, extra);
    const now = row ? off(row) : null;
    const allowed = now === null ? null : lane.band(row[lane.target] * lane.scale);
    this.captions.push(() => this.title(ctx, { lane, box, width, c, value: now === null ? null : tx(`${now > 0 ? '+' : ''}${num(now * allowed, lane.digits)}，参考 ±${num(allowed, lane.digits)}`, `${now > 0 ? '+' : ''}${num(now * allowed, lane.digits)}, ±${num(allowed, lane.digits)}`) }));
    ctx.fillStyle = c['ink-3'];
    ctx.textAlign = 'right';
    ctx.fillText('0', LEFT - 9, middle);
    ctx.save();
    ctx.beginPath();
    ctx.rect(LEFT, box.top, this.wide, box.height);
    ctx.clip();
    const parts = [];
    let part = null;
    for (let i = first; i < last; i += 1) {
      const v = off(rows[i]);
      if (v === null) { part = null; continue; }
      if (!part || rows[i][0] - part.at(-1)[0] > this.gap) parts.push(part = []);
      part.push([rows[i][0], v]);
    }
    const area = (from, to, colour) => {
      for (const p of parts) {
        ctx.beginPath();
        p.forEach(([t, v], i) => ctx[i ? 'lineTo' : 'moveTo'](x(t), middle - one * to(v)));
        for (let i = p.length - 1; i >= 0; i -= 1) ctx.lineTo(x(p[i][0]), middle - one * from(p[i][1]));
        ctx.fillStyle = colour;
        ctx.fill();
      }
    };
    // The allowance exists only while something is asked for.
    for (const p of parts) { ctx.fillStyle = c.band; ctx.fillRect(x(p[0][0]), middle - one, x(p.at(-1)[0]) - x(p[0][0]), 2 * one); }
    area(() => 0, (v) => Math.max(-1, Math.min(1, v)), c.edge);
    area(() => 1, (v) => Math.max(1, v), c.fast);
    area(() => -1, (v) => Math.min(-1, v), c.slow);
    ctx.fillStyle = c.rim;
    ctx.fillRect(LEFT, Math.round(middle), this.wide, 1);
    ctx.restore();
    // Where the error leaves the lane it is cut flat, with the size it really had; of sizes that would collide, the largest.
    const cuts = [];
    for (const p of parts) {
      let run = null;
      for (let i = 0; i <= p.length; i += 1) {
        const v = p[i]?.[1] ?? 0;
        if (Math.abs(v) > REACH && (!run || Math.sign(v) === Math.sign(run.most))) {
          run ??= { from: p[i][0], most: v };
          run.to = p[i][0];
          if (Math.abs(v) > Math.abs(run.most)) run.most = v;
        } else if (run) {
          const [a, b] = [Math.max(LEFT, x(run.from)), Math.min(LEFT + this.wide, x(run.to))];
          const y = run.most > 0 ? box.top : box.bottom;
          ctx.fillStyle = c.ink;
          ctx.fillRect(a - 2, y - 1, b - a + 4, 2);
          cuts.push({ a, b, most: run.most });
          run = Math.abs(v) > REACH ? { from: p[i][0], to: p[i][0], most: v } : null;
        }
      }
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = c['ink-2'];
    const written = [];
    for (const { a, b, most } of cuts.sort((m, n) => Math.abs(n.most) - Math.abs(m.most))) {
      const text = tx(`${num(Math.abs(most), 0)} 倍`, `${num(Math.abs(most), 0)}×`);
      const wide = ctx.measureText(text).width;
      const left = b + wide + 8 < LEFT + this.wide ? b + 6 : a - 6 - wide;
      if (written.some((w) => w.up === most > 0 && left < w.left + w.wide + 6 && w.left < left + wide + 6)) continue;
      written.push({ up: most > 0, left, wide });
      ctx.fillText(text, left, most > 0 ? box.top + 7 : box.bottom - 6);
    }
  }

  time(ctx, { x, start, bottom, width, zero, c }) {
    const { ticks, step } = axis(start - (zero ?? this.right) + this.window * 0.074, this.right - (zero ?? this.right) - this.window * 0.074, 1e-6, Math.max(3, this.wide / 130));
    ctx.fillStyle = c['ink-3'];
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    for (const t of ticks) {
      const at = x(t + (zero ?? this.right));
      if (at < LEFT - 1 || at > width - this.edge + 1) continue;
      ctx.beginPath();
      ctx.moveTo(Math.round(at) + 0.5, this.above + HEAD);
      ctx.lineTo(Math.round(at) + 0.5, bottom);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText(t === 0 && zero === undefined && this.live ? tx('现在', 'now') : this.window <= 0.3 ? `${num(t * 1000, digitsOf(step * 1000))} ms` : `${num(t, digitsOf(step))} s`, at, bottom + 15);
    }
  }

  lane(ctx, { lane, box, x, rows, first, last, c, extra, width }) {
    // A command counts only where it was given for this quantity: 5 rad/s is not 5 A and not 5 rad.
    const of = (row, col) => (row[col] === null || row[col] === undefined || (col === lane.target && lane.asked && !lane.asked(row)) ? null : row[col] * lane.scale - (lane.shift ?? 0));
    let low = Infinity;
    let high = -Infinity;
    const see = (v) => { if (v !== null && v !== undefined) { if (v < low) low = v; if (v > high) high = v; } };
    for (let i = first; i < last; i += 1) { see(of(rows[i], lane.col)); if (lane.target) see(of(rows[i], lane.target)); }
    for (const row of extra.ghost ?? []) if (row[0] >= this.right - this.window && row[0] <= this.right) see(of(row, lane.col));
    if (lane.main && extra.target) see(extra.target.value);
    for (const v of lane.see ?? []) see(v);
    if (low > high) { low = -lane.least / 2; high = lane.least / 2; }
    const scale = axis(low, high, lane.least, Math.max(2.6, Math.min(6, box.height / 56)));
    const y = (v) => box.bottom - ((v - scale.low) / (scale.high - scale.low)) * box.height;

    const goal = lane.goal ?? null;
    ctx.fillStyle = c['ink-3'];
    ctx.textAlign = 'right';
    ctx.strokeStyle = c.grid;
    // Marks too close to read keep their line and lose their number.
    const every = Math.ceil(18 / Math.abs(y(scale.step) - y(0)));
    for (const v of scale.ticks) {
      ctx.beginPath();
      ctx.moveTo(LEFT, Math.round(y(v)) + 0.5);
      ctx.lineTo(width - this.edge, Math.round(y(v)) + 0.5);
      ctx.stroke();
      if (Math.round(v / scale.step) % every === 0 && (goal === null || Math.abs(y(v) - y(goal)) > 13)) ctx.fillText(num(v, digitsOf(scale.step)), LEFT - 9, y(v));
    }
    if (goal !== null) {
      ctx.font = STRONG;
      ctx.fillStyle = c.ink;
      ctx.fillText(plain(Number(goal.toFixed(3))), LEFT - 9, y(goal));
      ctx.font = TEXT;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(LEFT, box.top - 1, this.wide, box.height + 2);
    ctx.clip();
    const runs = (col, wanted = () => true) => {
      const parts = [];
      let part = null;
      for (let i = first; i < last; i += 1) {
        const v = of(rows[i], col);
        if (v === null || !wanted(rows[i])) { part = null; continue; }
        if (!part || rows[i][0] - part.at(-1)[0] > this.gap) parts.push(part = []);
        part.push([rows[i][0], v, rows[i]]);
      }
      return parts;
    };
    // A command holds until the next one, so it is drawn as steps. Each corner repeats the reading at that moment.
    const held = (parts) => parts.map((part) => part.flatMap((p, i) => (i && part[i - 1][1] !== p[1] ? [[p[0], part[i - 1][1], p[2]], p] : [p])));
    if (lane.target && lane.band) {
      for (const part of held(runs(lane.target, (row) => extra.planned || of(row, lane.col) !== null))) {
        const band = (v) => lane.band(v + (lane.shift ?? 0));
        const strip = (upper, lower, colour) => {
          ctx.beginPath();
          part.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](x(p[0]), y(upper(p))));
          for (let i = part.length - 1; i >= 0; i -= 1) ctx.lineTo(x(part[i][0]), y(lower(part[i])));
          ctx.fillStyle = colour;
          ctx.fill();
        };
        const value = (p) => of(p[2], lane.col);
        strip((p) => p[1] + band(p[1]), (p) => p[1] - band(p[1]), c.band);
        for (const side of [1, -1]) {
          ctx.beginPath();
          part.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](x(p[0]), y(p[1] + side * band(p[1]))));
          ctx.strokeStyle = c.rim;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        if (!lane.fill || extra.planned) continue;
        strip((p) => Math.max(p[1] + band(p[1]), value(p)), (p) => p[1] + band(p[1]), c.fast);
        strip((p) => p[1] - band(p[1]), (p) => Math.min(p[1] - band(p[1]), value(p)), c.slow);
      }
    }
    const line = (parts, colour, wideness, dash = []) => {
      ctx.beginPath();
      for (const part of parts) part.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](x(p[0]), y(p[1])));
      ctx.setLineDash(dash);
      ctx.strokeStyle = colour;
      ctx.lineWidth = wideness;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.setLineDash([]);
    };
    if (extra.ghost) {
      const keep = [rows, first, last];
      [rows, first, last] = [extra.ghost, Math.max(0, from(extra.ghost, this.right - this.window) - 1), Math.min(extra.ghost.length, from(extra.ghost, this.right) + 1)];
      line(runs(lane.col), c['ink-3'], 1.4, [5, 4]);
      [rows, first, last] = keep;
    }
    if (lane.target) line(held(runs(lane.target)), c['ink-3'], 1);
    if (lane.limit) for (const v of [lane.limit, -lane.limit]) {
      if (v > scale.high || v < scale.low) continue;
      ctx.fillStyle = c.ink;
      ctx.fillRect(LEFT, Math.round(y(v)), this.wide, 1);
      ctx.textAlign = 'right';
      ctx.fillText(tx('上限', 'limit'), LEFT + this.wide - 6, y(v) + (v > 0 ? 9 : -8));
    }
    // Many readings to a pixel would clot into a block, so the line gets thinner.
    const crowded = (last - first) / this.wide > 0.7;
    line(runs(lane.col), c.ink, (lane.main ? 1.8 : 1.3) - (crowded ? 0.6 : 0));
    if (lane.main && extra.target && !extra.target.live) {
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = c['ink-2'];
      ctx.beginPath();
      ctx.moveTo(LEFT + this.wide * 0.72, y(extra.target.value));
      ctx.lineTo(width - this.edge, y(extra.target.value));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    const row = this.shown(rows, extra);
    const value = row ? of(row, lane.col) : null;
    let text = null;
    if (value !== null) {
      const digits = lane.digits ?? 3;
      text = num(value, digits);
      if (this.hover && this.mark !== null) {
        const base = rows[from(rows, this.mark)];
        if (base && of(base, lane.col) !== null) { const change = value - of(base, lane.col); text = `${change >= 0 ? '+' : ''}${num(change, digits)}`; }
      }
      text = `${text} ${lane.unit}`;
    }
    this.captions.push(() => this.title(ctx, { lane, box, width, c, value: text }));
    if (this.hover && value !== null) {
      ctx.beginPath();
      ctx.arc(x(this.hover[0]), y(value), 3.5, 0, 2 * Math.PI);
      ctx.fillStyle = c.ink;
      ctx.fill();
    }
    if (lane.main && this.options.grab && extra.target) {
      const t = extra.target;
      this.target = t.value;
      this.grabbed = { low: scale.low, high: scale.high, height: box.height, step: scale.step };
      const { handle } = this;
      handle.hidden = false;
      handle.style.top = `${Math.max(box.top, Math.min(box.bottom, y(t.value)))}px`;
      handle.style.left = `${width - this.edge}px`;
      handle.textContent = t.text;
      handle.classList.toggle('live', t.live);
      handle.ariaDisabled = String(Boolean(t.disabled));
      handle.ariaLabel = tx('目标值，上下拖动或按上下键', 'Target. Drag, or use the up and down keys');
      handle.ariaValueNow = String(Number(t.value.toFixed(3)));
      handle.ariaValueMin = String(t.min);
      handle.ariaValueMax = String(t.max);
      handle.ariaValueText = t.text;
    }
  }

  marks(ctx, { x, c, extra, start, height }) {
    // Words that would run into each other are left out, the older first; their lines stay.
    const written = [];
    const post = (t, colour, text, dash = []) => {
      if (t < start || t > this.right) return;
      const at = Math.round(x(t)) + 0.5;
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.2;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(at, this.above || HEAD);
      ctx.lineTo(at, height - FOOT);
      ctx.stroke();
      ctx.setLineDash([]);
      if (!text) return;
      ctx.fillStyle = colour;
      const flip = at > LEFT + this.wide - 110;
      ctx.textAlign = flip ? 'right' : 'left';
      const wide = ctx.measureText(text).width;
      const left = flip ? at - 6 - wide : at + 6;
      if (written.some((w) => left < w.right + 6 && w.left < left + wide + 6)) return;
      written.push({ left, right: left + wide });
      ctx.fillText(text, at + (flip ? -6 : 6), this.above ? 8 : HEAD + 8);
    };
    for (const e of (extra.events ?? []).toSorted((a, b) => Boolean(b.hazard) - Boolean(a.hazard) || b.t - a.t)) post(e.t, e.hazard ? c.hazard : c['ink-3'], e.text, e.hazard ? [] : [2, 4]);
    if (this.mark !== null) post(this.mark, c.ink, tx('起点', 'start'));
    if (!this.hover) return;
    post(this.hover[0], c.ink, null);
    const t = this.mark === null ? this.hover[0] - (extra.zero ?? this.right) : this.hover[0] - this.mark;
    const text = `${this.mark === null ? '' : 'Δ '}${num(t, this.window < 1 ? 4 : 3)} s`;
    const at = x(this.hover[0]);
    const wide = ctx.measureText(text).width + 14;
    const left = Math.max(LEFT, Math.min(LEFT + this.wide - wide, at - wide / 2));
    ctx.fillStyle = c.ink;
    ctx.fillRect(left, height - FOOT + 4, wide, 20);
    ctx.fillStyle = c.plate;
    ctx.textAlign = 'center';
    ctx.fillText(text, left + wide / 2, height - FOOT + 15);
  }
}
