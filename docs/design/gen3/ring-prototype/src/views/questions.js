/** Questions: each one a grid of settings against speeds, each cell one measured turn. */
import { fill, h, surface } from '../core/dom.js';
import { check, HARD, planSeconds, RIPPLE_STOP_A, suggest, verdict } from '../core/plan.js';
import { fit, num, tx } from '../core/text.js';
import { QUESTIONS } from '../data/questions.js';
import { faultText, refusalText } from '../app.js';
import { paintSmall, reachOf } from '../ui/ring.js';

const HOLD_MS = 900;
const numbers = (text) => text.split(/[\s,，、;；]+/).filter(Boolean).map((t) => Number(t.replace('−', '-')));
const figure = (std, met) => h(met ? 'span' : 'b', {}, fit(std));
const speedName = (v) => num(v, Number.isInteger(v) ? 0 : 1);

export class Questions {
  constructor(app) {
    this.app = app;
    this.node = h('div', { className: 'questions' });
  }

  show() {
    const { app } = this;
    this.paints = [];
    fill(this.node, app.source === 'board' ? QUESTIONS.map((q) => this.answered(q)) : this.bench());
    for (const paint of this.paints) paint();
  }

  live() {
    const { plan } = this.app.session;
    if (!plan) return;
    const count = Object.keys(plan.cells).length;
    if (count === this.count) return;
    this.count = count;
    this.show();
  }

  ring(analysis, reach) {
    const canvas = h('canvas');
    this.paints.push(() => {
      const { ctx, width } = surface(canvas);
      paintSmall(ctx, width, analysis, reach, this.app.colours);
    });
    return canvas;
  }

  // ── Asked of the board ─────────────────────────────────────────────────────

  answered(q) {
    const { app } = this;
    const runs = app.board.runs[q.id];
    const speeds = [...new Set(runs.map((r) => r.speed))].sort((a, b) => a - b);
    const reach = app.reach(runs[0]);
    return h('section', { className: 'question' },
      h('div', { className: 'words' }, h('h1', {}, q.title()), h('p', { className: 'answer' }, q.answer()), h('p', { className: 'aside' }, q.note()),
        h('p', { className: 'aside' }, tx('验收记录在固件仓库的 ', 'Acceptance record in the firmware repository: '), h('code', {}, q.evidence))),
      this.matrix(speeds, q.rows.map((row) => ({
        name: q.rowName(row),
        cells: speeds.map((speed) => {
          const run = app.find(q, row, speed);
          if (!run) return h('span', { 'aria-label': tx('没有记录', 'no record') });
          const a = app.analysis(run);
          return h('button', { 'data-key': run.id, 'aria-label': `${q.rowName(row)}, ${speedName(speed)} rad/s, ${fit(a.figures.std)}`, onclick: () => { app.view = 'turntable'; app.select(run); } }, this.ring(a, reach), figure(a.figures.std, a.round));
        }),
      }))));
  }

  matrix(speeds, rows, measured = true) {
    return h('div', { className: 'matrix', style: `--n:${speeds.length};--cell:min(${speeds.length > 6 ? 96 : 124}px, calc((100vw - var(--taken)) / ${speeds.length} - 5px))` },
      h('div', {}, h('span', {}, 'rad/s'), speeds.map((v) => h('span', {}, speedName(v)))),
      rows.map((r) => h('div', { className: r.best ? 'best' : '' }, h('span', {}, r.name), r.cells)),
      measured && h('p', { className: 'aside' }, tx('圆下的数字是转速标准差，单位 rad/s，粗体的超出允许值。', 'The number under each ring is the speed’s standard deviation in rad/s; bold ones exceed the allowance.')));
  }

  // ── Asked of the simulated motor ───────────────────────────────────────────

  bench() {
    const { app } = this;
    const { session } = app;
    const parts = [];
    if (app.draft) parts.push(this.draft(app.draft));
    if (session.plan) parts.push(this.outcome(session.plan));
    if (!app.draft && !session.moving) parts.push(this.openers());
    return parts;
  }

  openers() {
    const { app } = this;
    const { tables } = app.session;
    const offers = [
      [tx('速度环能开到多高？', 'How high can the speed loop go?'), tx('五档带宽，四个转速。一振荡就停。', 'Five bandwidths, four speeds. Stops when it starts to oscillate.'), 'open', true],
      [tx('齿槽补偿能去掉多少起伏？', 'How much does cogging compensation remove?'), tables.cogging ? tx('关和开各测四个转速。', 'Off and on, four speeds each.') : tx('要先到“电机”里学习齿槽表。', 'Learn the cogging table under Motor first.'), 'cogging', Boolean(tables.cogging)],
      [tx('编码器修正在高速下有用吗？', 'Does the encoder correction help at speed?'), tables.encoder ? tx('关和开各测三个高转速。', 'Off and on, three high speeds each.') : tx('要先到“电机”里扫描编码器。', 'Sweep the encoder under Motor first.'), 'encoder', Boolean(tables.encoder)],
    ];
    return h('section', { className: 'question' },
      h('div', { className: 'words' }, h('h1', {}, tx('想弄清什么？', 'What do you want to find out?')), h('p', {}, tx('先写成提案：测哪些设置、哪些转速、到哪里停。你或 Agent 都能写，只有你按住签字，仿真电机才会动。', 'Write it as a plan first: which settings, which speeds, where to stop. You or an agent can write one. The simulated motor only moves once you hold to sign.'))),
      h('div', { className: 'openers' }, offers.map(([title, detail, lead, ready]) => h('button', { 'data-key': `opener-${lead}`, disabled: !ready, onclick: () => app.offer({ question: title, ...suggest(lead, { ...app.config, cogging: lead === 'cogging' ? false : app.config.cogging }) }, 'person') }, title, h('small', {}, detail)))));
  }

  rowName(row, rows) {
    const parts = [];
    if (new Set(rows.map((r) => r.hz)).size > 1 || rows.length === 1) parts.push(`${row.hz} Hz`);
    if (new Set(rows.map((r) => r.cogging)).size > 1) parts.push(row.cogging ? tx('补偿开', 'comp. on') : tx('补偿关', 'comp. off'));
    if (new Set(rows.map((r) => r.encoder)).size > 1) parts.push(row.encoder ? tx('修正开', 'corr. on') : tx('修正关', 'corr. off'));
    return parts.join(' ');
  }

  change(part) {
    this.app.draft = { ...this.app.draft, ...part };
    this.show();
  }

  draft(plan) {
    const { app } = this;
    const bad = check(plan);
    const both = (key) => (new Set(plan.rows.map((r) => r[key])).size > 1 ? 'both' : plan.rows[0]?.[key] ? 'on' : 'off');
    const hz = [...new Set(plan.rows.map((r) => r.hz))];
    const compose = (next) => {
      const f = { hz, cogging: both('cogging'), encoder: both('encoder'), ...next };
      const sides = (v) => (v === 'both' ? [false, true] : [v === 'on']);
      this.change({ rows: f.hz.flatMap((one) => sides(f.cogging).flatMap((cogging) => sides(f.encoder).map((encoder) => ({ hz: one, cogging, encoder })))) });
    };
    const text = (key, name, value, onchange) => [h('label', { htmlFor: `plan-${key}` }, name), h('input', { id: `plan-${key}`, type: 'text', 'data-key': `plan-${key}`, value, autocomplete: 'off', onchange: (e) => onchange(e.target.value) })];
    const choose = (key, name) => [h('label', { htmlFor: `plan-${key}` }, name), h('select', { id: `plan-${key}`, 'data-key': `plan-${key}`, onchange: (e) => compose({ [key]: e.target.value }) },
      [['off', tx('关', 'Off')], ['on', tx('开', 'On')], ['both', tx('关和开都测', 'Both')]].map(([v, t]) => h('option', { value: v, selected: both(key) === v }, t)))];
    const author = { agent: tx('Agent 提出，等你决定', 'Proposed by an agent; your decision'), rule: tx('按当前记录的成因拟的', 'Drafted from what the current record shows'), person: null }[plan.author];
    const whole = !bad.length;
    const missing = whole ? app.session.refusal({ cogging: plan.rows.some((r) => r.cogging), encoder: plan.rows.some((r) => r.encoder) }) : null;
    return h('section', { className: 'question' },
      h('div', { className: 'words' },
        h('input', { type: 'text', className: 'plan-title', 'data-key': 'plan-title', 'aria-label': tx('问题', 'Question'), value: plan.question, onchange: (e) => this.change({ question: e.target.value }) }),
        author ? h('p', {}, author) : null,
        h('div', { className: 'plan-fields' },
          text('hz', tx('带宽 Hz', 'Bandwidth, Hz'), hz.join(', '), (v) => compose({ hz: [...new Set(numbers(v))] })),
          text('speeds', tx('转速 rad/s', 'Speeds, rad/s'), plan.speeds.join(', '), (v) => this.change({ speeds: [...new Set(numbers(v))].sort((a, b) => a - b) })),
          choose('cogging', tx('齿槽补偿', 'Cogging comp.')), choose('encoder', tx('编码器修正', 'Encoder corr.')),
          text('turns', tx('每格圈数', 'Turns per cell'), plan.turns, (v) => this.change({ turns: Number(v) })),
          text('current', tx('电流上限 A', 'Current limit, A'), plan.current, (v) => this.change({ current: Number(v) }))),
        whole
          ? h('p', {}, tx(`在实物上要转约 ${num(planSeconds(plan), 0)} 秒，最快 ${speedName(Math.max(...plan.speeds.map(Math.abs)))} rad/s。电流起伏超过 ${RIPPLE_STOP_A * 1000} mA 或触发保护，整个提案立即停下。`, `Would turn a real motor for about ${num(planSeconds(plan), 0)} s, up to ${speedName(Math.max(...plan.speeds.map(Math.abs)))} rad/s. Ends at once if q-current ripple passes ${RIPPLE_STOP_A * 1000} mA or a protection trips.`))
          : h('p', { className: 'bad', role: 'alert' }, bad.map(reasonText).join(tx('；', '; '))),
        missing ? h('p', { className: 'bad' }, refusalText(missing)) : whole ? this.signature() : null,
        h('div', { className: 'row' }, missing?.startsWith('no-') ? h('button', { 'data-key': 'to-motor', onclick: () => app.go('motor') }, tx('去电机里学', 'Go to Motor')) : null, h('button', { 'data-key': 'drop', onclick: () => app.dropDraft() }, tx('不做了', 'Discard')))),
      whole ? this.matrix(plan.speeds, plan.rows.map((row) => ({ name: this.rowName(row, plan.rows), cells: plan.speeds.map(() => h('div', { className: 'slot' }, tx('待测', 'to do'))) })), false) : h('div'));
  }

  signature() {
    const { app } = this;
    const label = h('span', {}, tx('按住签字，仿真电机开始转', 'Hold to sign and start the simulated motor'));
    const button = h('button', { className: 'hold', 'data-key': 'sign', disabled: app.session.state !== 'idle' }, label);
    let timer = 0;
    const down = () => {
      if (timer || button.disabled) return;
      button.classList.add('down');
      timer = setTimeout(() => { timer = 0; button.classList.remove('down'); app.sign(); }, HOLD_MS);
    };
    const up = () => {
      clearTimeout(timer);
      timer = 0;
      button.classList.remove('down');
    };
    button.addEventListener('pointerdown', (e) => { if (e.button === 0) down(); });
    for (const kind of ['pointerup', 'pointerleave', 'pointercancel', 'blur', 'keyup']) button.addEventListener(kind, up);
    button.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); down(); }
    });
    return button;
  }

  outcome(plan) {
    const { app } = this;
    const analyses = Object.values(plan.cells).filter((c) => c.analysis);
    const reach = analyses.length ? reachOf(analyses.filter((c) => c.iqRipple <= RIPPLE_STOP_A).map((c) => c.analysis)) : 1.5;
    const { best } = verdict(plan);
    const total = plan.rows.length * plan.speeds.length;
    const done = Object.keys(plan.cells).length;
    const stopped = { STOP: tx('你停下了它。', 'You stopped it.'), RIPPLE: tx('速度环开始振荡，提案在这里停下。', 'The speed loop began to oscillate, so the plan ended here.') }[plan.stopped] ?? (plan.stopped ? `${faultText(plan.stopped)}。` : '');
    const words = plan.status === 'running'
      ? tx(`已测 ${done} 格，共 ${total} 格。`, `${done} of ${total} cells measured.`)
      : [stopped, done < total ? tx(`测了 ${done} 格，其余 ${total - done} 格没有数据。`, ` ${done} cells measured; the other ${total - done} have no data.`) : ''].join('');
    return h('section', { className: 'question' },
      h('div', { className: 'words' }, h('h1', {}, plan.question),
        best && plan.status !== 'running' ? h('p', { className: 'answer' }, best.met === plan.speeds.length
          ? tx(`“${this.rowName(best.row, plan.rows)}”最好，每个转速都在允许范围内。`, `“${this.rowName(best.row, plan.rows)}” does best and is within the allowance at every speed.`)
          : tx(`“${this.rowName(best.row, plan.rows)}”最好，${plan.speeds.length} 个转速里有 ${best.met} 个在允许范围内。`, `“${this.rowName(best.row, plan.rows)}” does best: within the allowance at ${best.met} of ${plan.speeds.length} speeds.`)) : null,
        words ? h('p', { role: 'status' }, words) : null,
        h('p', { className: 'aside' }, tx('仿真结果，不能当作实物的证据。', 'Simulated. Not evidence about a physical motor.')),
        best && plan.status !== 'running' ? h('div', { className: 'row' }, h('button', { 'data-key': 'use', onclick: () => { app.view = 'turntable'; app.configure({ ...best.row, current: plan.current }); } }, tx('把这组设置带到转台', 'Take these settings to the turntable'))) : null),
      this.matrix(plan.speeds, plan.rows.map((row, r) => ({
        name: this.rowName(row, plan.rows), best: best?.row === row,
        cells: plan.speeds.map((v) => {
          const cell = plan.cells[`${r}/${v}`];
          if (cell?.analysis) return h('button', { 'data-key': `cell-${r}-${v}`, disabled: app.session.moving, onclick: () => { app.view = 'turntable'; app.select(cell.record); } }, this.ring(cell.analysis, reach), figure(cell.std, cell.analysis.round));
          return h('div', { className: `slot ${cell?.fault ? 'fault' : ''}` }, cell?.fault ? tx('已关断', 'tripped') : plan.status === 'running' ? tx('待测', 'to do') : tx('未测', 'not run'));
        }),
      }))));
  }
}

const reasonText = (reason) => ({
  question: tx('写下要弄清的问题', 'State the question'),
  rows: tx('带宽要在 5 到 100 Hz 之间', 'Bandwidth must be 5 to 100 Hz'),
  speeds: tx(`转速大小要在 0.5 到 ${HARD.speed} rad/s 之间`, `Speeds must be 0.5 to ${HARD.speed} rad/s either way`),
  turns: tx('圈数要在 1 到 20 之间', 'Turns must be 1 to 20'),
  current: tx(`电流上限要在 0.1 到 ${HARD.current} A 之间`, `Current limit must be 0.1 to ${HARD.current} A`),
  cells: tx(`最多 ${HARD.cells} 格`, `At most ${HARD.cells} cells`),
  seconds: tx(`总时间不能超过 ${HARD.seconds} 秒`, `At most ${HARD.seconds} s in total`),
}[reason] ?? reason);
