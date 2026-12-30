/** Records: every run kept on this computer, and what Board1 left behind in December. */
import { analyse } from '../core/analysis.js';
import { strongOrders } from '../core/causes.js';
import { fill, h, surface } from '../core/dom.js';
import { csvOf } from '../core/evidence.js';
import { fit, num, tx } from '../core/text.js';
import { readTrial, readTurn } from '../core/trial.js';
import { clockText, ENDINGS, faultName, MODES, targetText } from '../core/words.js';
import { QUESTIONS } from '../data/questions.js';
import { segments } from '../ui/field.js';
import { paintSmall, reachOf } from '../ui/ring.js';
import { RingPlate } from '../ui/ringplate.js';
import { Scope } from '../ui/scope.js';
import { lanesFor } from './run.js';
import { STEPS } from './calibrate.js';
import { stepLanes } from './tune.js';

const speedName = (v) => num(v, Number.isInteger(v) ? 0 : 1);

export class Records {
  constructor(app) {
    this.app = app;
    this.shelf = 'kept';
    this.list = h('div', { className: 'shelflist' });
    this.detail = h('div', { className: 'detail' });
    this.scope = new Scope({ window: 5, colours: () => app.colours, lanes: () => (this.fine ? stepLanes(this.fine, this.record.parameters) : lanesFor(this.record?.mode ?? 'velocity', this.columns, this.record?.mode === 'velocity' ? this.record.targets.at(-1)?.[1] : 0)) });
    this.ring = new RingPlate(app);
    this.node = h('div', { className: 'records' }, this.list, this.detail);
    this.cache = new WeakMap();
  }

  get columns() { return Object.fromEntries((this.record?.columns ?? this.app.client.start.columns).map((name, i) => [name, i])); }

  enter(id) {
    this.shelf = id ? 'kept' : this.shelf;
    if (id) { this.chosen = id; this.other = null; }
  }

  show() {
    const heads = this.app.client.records;
    this.chosen ??= heads.at(-1)?.id ?? null;
    fill(this.list,
      segments({ prefix: 'shelf', label: tx('哪一批', 'Which set'), value: this.shelf, options: [['kept', tx('这台电脑上的', 'On this computer')], ['board', tx('Board1 实板', 'Board1 bench')]], commit: (id) => { this.shelf = id; this.app.show(); } }),
      this.shelf === 'kept' ? this.kept(heads) : [
        h('p', { className: 'aside' }, tx('Board1 是一块真实驱动板的代号。这里是 2026 年 12 月用它测的 99 条记录，只读。电机是 12 V 供电、不带负载的 2804。', 'Board1 is what one real driver board is called. These 99 records were measured with it in December 2026 and are read only. The motor is a bare 2804 at 12 V, unloaded.')),
        h('ul', { className: 'heads asked' }, QUESTIONS.map((q) => h('li', {}, h('button', { 'data-key': `q-${q.id}`, 'aria-pressed': String(q.id === (this.run?.question ?? QUESTIONS[0].id)), onclick: () => { this.run = this.app.board.runs[q.id].find((r) => r.row === q.start.row && r.speed === q.start.speed); this.app.show(); } }, h('b', {}, q.title()))))),
      ]);
    if (this.shelf === 'kept') { this.sparks(); this.open(); } else this.board();
  }

  title(r) {
    if (r.kind === 'calibration') return tx(`标定：${STEPS[r.loop]?.() ?? r.loop}`, `Calibration: ${STEPS[r.loop]?.() ?? r.loop}`);
    if (r.kind === 'rehearsal') return tx('演练：电机不通电', 'Rehearsal with the motor off');
    if (r.kind === 'fault') return tx('没在运行时出的故障', 'Fault while not running');
    if (r.kind === 'trial') { const m = MODES[r.loop]; const size = `${num(r.size * m.scale, r.loop === 'current' ? 2 : 1)}${m.unit === '°' ? '' : ' '}${m.unit}`; return tx(`试${m.name()}环，跳 ${size}`, `${m.name()} loop trial, ${size} step`); }
    return r.target ? targetText(r.mode, r.target) : tx('没有开始就停了', 'Stopped before it began');
  }

  kept(heads) {
    if (!heads.length) return h('p', {}, tx('还没有记录。每次运行、试动和标定结束后都会自动存在这里。', 'Nothing yet. Every run, trial and calibration is kept here when it ends.'));
    return h('ul', { className: 'heads' }, [...heads].reverse().slice(0, 200).map((r) => h('li', {}, h('button', { 'data-key': `rec-${r.id}`, 'aria-pressed': String(r.id === this.chosen), onclick: () => { this.chosen = r.id; this.other = null; this.app.show(); } },
      h('b', {}, this.title(r)), h('canvas', { 'data-spark': r.id }), h('span', { className: r.faults ? 'hot' : '' }, `${clockText(r.at)}  `, r.faults ? r.faults.map(faultName).join(tx('、', ', ')) : ENDINGS[r.ending]?.() ?? r.ending), null))));
  }

  sparks() {
    const { colours, client } = this.app;
    for (const canvas of this.list.querySelectorAll('canvas[data-spark]')) {
      const { spark } = client.records.find((r) => r.id === canvas.dataset.spark);
      const { ctx, width, height } = surface(canvas);
      const flat = spark.filter(Boolean).flat();
      if (flat.length < 4) continue;
      const low = Math.min(...flat);
      const span = Math.max(...flat) - low || 1;
      const y = (v) => height - 2 - ((v - low) / span) * (height - 4);
      ctx.strokeStyle = colours['ink-2'];
      ctx.lineWidth = Math.max(1, width / spark.length);
      spark.forEach((pair, i) => {
        if (!pair) return;
        // Neighbours are joined, so a jump between two stretches shows as a jump.
        const last = spark[i - 1] ?? pair;
        const x = ((i + 0.5) / spark.length) * width;
        ctx.beginPath();
        ctx.moveTo(x, y(Math.min(pair[0], last[1])) + 0.6);
        ctx.lineTo(x, y(Math.max(pair[1], last[0])) - 0.6);
        ctx.stroke();
      });
    }
  }

  async open() {
    const { app } = this;
    const id = this.chosen;
    if (!id) { fill(this.detail); return; }
    const [record, other] = await Promise.all([app.client.record(id), this.other ? app.client.record(this.other) : null]);
    if (this.chosen !== id || this.shelf !== 'kept' || app.view !== 'records') return;
    if (!record) { fill(this.detail, h('p', { className: 'warn' }, tx('这条记录读不出来。', 'This record cannot be read.'))); return; }
    const head = app.client.records.find((r) => r.id === id);
    const t0 = record.rows[0]?.[0] ?? 0;
    const length = (record.rows.at(-1)?.[0] ?? 0) - t0;
    // A trial is over in milliseconds; the firmware's own fast record shows it, the readings barely.
    const step = record.kind === 'trial' && (record.loop === 'current' ? record.fast : record.edge) ? readTrial(record) : null;
    this.fine = step;
    if (this.placed !== id) {
      this.scope.longest = step ? step.points.at(-1)[0] - step.points[0][0] : Math.max(0.05, length * 1.02);
      this.scope.window = step ? step.window + step.lead : this.scope.longest;
      this.scope.end = step ? step.window : t0 + length * 1.01;
      this.scope.mark = null;
      this.placed = id;
    }
    this.record = record;
    const motor = app.client.start.motors.find((m) => m.id === record.source?.motor);
    const same = app.client.records.filter((r) => r.id !== id && r.mode === record.mode && r.kind === record.kind && r.mode && (!step || (r.size === record.size && (r.from ?? 0) === (record.from ?? 0) && (r.edge || record.loop === 'current'))));
    const turn = readTurn(record);
    fill(this.detail,
      h('header', {}, h('h1', {}, this.title(head)),
        h('p', { className: 'aside' }, tx(`${record.source?.kind === 'board' ? 'Board1，真实电机。' : `${motor ? motor.zh : tx('按真板的规矩练习', '')}，虚拟电机，不能证明实物。`}${clockText(record.at)}，${num(length, 1)} 秒，${record.rows.length} 个读数${record.truncated ? '，太长，只留了前面一段' : ''}。`, `${record.source?.kind === 'board' ? 'Board1, a real motor. ' : `${motor ? motor.en : 'Practice for a real board'}, a virtual motor: no evidence about hardware. `}${clockText(record.at)}, ${num(length, 1)} s, ${record.rows.length} readings${record.truncated ? ', cut because it was too long' : ''}.`)),
        record.fault ? h('p', { className: 'warn hot' }, record.fault.faults.map(faultName).join(tx('、', ', ')), tx(`，发生在第 ${num(record.fault.t - t0, 2)} 秒`, ` at ${num(record.fault.t - t0, 2)} s`)) : null,
        h('div', { className: 'row' },
          h('button', { 'data-key': 'csv', onclick: () => app.take(`falcon-${id}.csv`, csvOf(record), 'text/csv') }, tx('导出 CSV', 'Export CSV')),
          h('button', { 'data-key': 'json', onclick: () => app.take(`falcon-${id}.json`, JSON.stringify(record), 'application/json') }, tx('导出完整记录', 'Export the full record')),
          same.length ? h('select', { 'data-key': 'other', 'aria-label': tx('叠上另一次', 'Lay another over it'), onchange: (e) => { this.other = e.target.value || null; app.show(); } }, h('option', { value: '' }, tx('不叠加', 'Nothing laid over')), [...same].reverse().slice(0, 40).map((r) => h('option', { value: r.id, selected: r.id === this.other }, `${this.title(r)}  ${clockText(r.at)}`))) : null,
          this.draftFrom(record))),
      this.scope.node, turn ? h('div', { className: 'ringbox' }, this.ring.node) : null);
    const shift = other ? this.start(record) - this.start(other) : 0;
    if (step) this.scope.draw(step.points, { zero: 0, ghost: other && other.size === record.size && (other.from ?? 0) === (record.from ?? 0) ? readTrial(other)?.points ?? null : null });
    else this.scope.draw(record.rows, { zero: t0, ghost: other ? other.rows.map((r) => [r[0] + shift, ...r.slice(1)]) : null, events: record.fault ? [{ t: record.fault.t, text: tx('关断', 'trip'), hazard: true }] : [] });
    if (turn) this.ring.show(turn);
  }

  /** Two runs are laid over each other from their first command. */
  start(record) { return record.targets[0]?.[0] ?? record.rows[0]?.[0] ?? 0; }

  draftFrom(record) {
    const { app } = this;
    if (!app.open || !record.parameters) return null;
    const differ = app.table.filter((p) => p.saved && p.access !== 'ro' && typeof record.parameters[p.name] === 'number' && record.parameters[p.name] !== app.values[p.name]);
    if (!differ.length || record.source?.motor !== app.state.source?.motor) return null;
    return h('button', { 'data-key': 'back', onclick: () => { for (const p of differ) app.draft[p.name] = record.parameters[p.name]; app.go('tune'); app.views.tune.tab = 'all'; } }, tx(`把当时的 ${differ.length} 处参数放进草稿`, `Put its ${differ.length} differing parameters into the draft`));
  }

  // ── Board1 ─────────────────────────────────────────────────────────────────

  reading(run) {
    if (!this.cache.has(run)) this.cache.set(run, analyse(run));
    return this.cache.get(run);
  }

  /** Dozens of records take a second to work through. Done in slices, so STOP answers at once all the while. */
  async prepare(q, runs) {
    if (this.preparing === q.id) return;
    this.preparing = q.id;
    for (const run of runs) { this.reading(run); await new Promise((next) => setTimeout(next)); if (this.preparing !== q.id) return; }
    this.preparing = null;
    if (this.shelf === 'board' && this.app.view === 'records') this.board();
  }

  board() {
    const { app } = this;
    const { board } = app;
    const share = (a) => `${num((100 * a.figures.std) / Math.abs(a.command), a.figures.std / Math.abs(a.command) < 0.0995 ? 1 : 0)}%`;
    this.known ??= { polePairs: 7, cogging: strongOrders(Float32Array.from(board.cogging.codes, (c) => c * board.cogging.scaleA), 40), encoder: strongOrders(board.luts.cal9b, 16) };
    this.run ??= board.runs[QUESTIONS[0].id].find((r) => r.row === QUESTIONS[0].start.row && r.speed === QUESTIONS[0].start.speed);
    const paints = [];
    const q = QUESTIONS.find((x) => x.id === this.run.question);
    const runs = board.runs[q.id];
    // Until all are worked out the table stands with empty places; the rings share one scale, so they come together.
    const ready = runs.every((r) => this.cache.has(r));
    if (!ready) this.prepare(q, runs);
    this.reading(this.run);
    const speeds = [...new Set(runs.map((r) => r.speed))].sort((a, b) => a - b);
    const reach = ready ? reachOf(runs.filter((r) => !r.unstable).map((r) => this.reading(r))) : 0;
    fill(this.detail,
      h('header', {}, h('h1', {}, q.title()), h('p', { className: 'answer' }, q.answer()), h('p', { className: 'aside' }, ready ? q.note() : tx('正在算这批记录', 'Working through these records'))),
      h('div', { className: 'ringbox' }, this.ring.node),
      h('div', { className: 'matrix', style: `--n:${speeds.length}` }, h('div', {}, h('span', {}, 'rad/s'), speeds.map((v) => h('span', {}, speedName(v)))),
        [...q.rows, ...(q.older ? [null, ...q.older] : [])].map((row) => (row === null ? h('p', { className: 'aside' }, q.olderNote()) : h('div', {}, h('span', {}, q.rowName(row)), speeds.map((speed) => {
          const run = runs.find((r) => r.row === row && r.speed === speed);
          if (!run) return h('span', { 'aria-label': tx('没有记录', 'no record') });
          if (!ready) return h('span', { className: 'wait', 'aria-hidden': 'true' }, h('i'), '…');
          const a = this.reading(run);
          const canvas = h('canvas');
          paints.push(() => { const { ctx, width } = surface(canvas); paintSmall(ctx, width, a, reach, app.colours); });
          return h('button', { 'data-key': run.id, 'aria-pressed': String(run === this.run), 'aria-label': `${q.rowName(row)}, ${speedName(speed)} rad/s, ${share(a)}`, onclick: () => { this.run = run; app.show(); } }, canvas, h(a.round ? 'span' : 'b', {}, share(a), reachOf([a], Infinity) > reach + 1e-6 ? h('small', {}, tx(' 超出', ' beyond')) : null));
        }))))), h('p', { className: 'aside' }, tx('圆下是转速标准差占目标转速的百分比。粗体的超出参考值；标“超出”的，起伏比小圆画得下的还大。', 'Under each ring: the speed’s standard deviation as a share of the speed asked. Bold ones exceed the allowance; “beyond” means the swing is larger than the small ring can show.')));
    for (const paint of paints) paint();
    this.ring.show({ analysis: this.reading(this.run), known: this.known }, null, tx(`${q.rowName(this.run.row)}，${speedName(this.run.speed)} rad/s`, `${q.rowName(this.run.row)}, ${speedName(this.run.speed)} rad/s`));
  }
}
