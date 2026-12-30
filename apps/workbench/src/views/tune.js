/** Tune: change a value, write it, try the same motion again, see what became better. */
import { fill, h } from '../core/dom.js';
import { fit, getLocale, num, plain, tx } from '../core/text.js';
import { readTrial, readTurn } from '../core/trial.js';
import { clash, FIFTH } from '../core/clash.js';
import { DEG, clockText, refusalText, resultText, unitText } from '../core/words.js';
import { englishName, GROUPS, groupOf, NAMES } from '../data/parameter-names.js';
import { choice, field, forget, refusedAt, segments } from '../ui/field.js';
import { RingPlate } from '../ui/ringplate.js';
import { BANDS, stepBand } from '../core/step.js';
import { Scope } from '../ui/scope.js';

/** What follows the step, as far as the device's record reaches: about eight seconds. */
const evenly = (w) => (w >= 1.6 ? tx(' rad/s，再匀速转两圈。', ' rad/s, then turn evenly for two turns.') : w >= 0.8 ? tx(' rad/s，再匀速转一圈多。', ' rad/s, then turn evenly for just over a turn.') : tx(' rad/s。', ' rad/s.'));

/** Of a loop's names the first is the one people turn; the rest wait under “more” until asked for. */
export const LOOPS = {
  current: {
    name: () => tx('电流环', 'Current loop'), names: ['current-bandwidth', 'current-kp-d', 'current-kp-q', 'current-ki-d', 'current-ki-q', 'dead-time-comp', 'current-limit'],
    lane: { unit: 'A', scale: 1, least: 0.1, digits: 3, band: BANDS.current }, gains: ['current-bandwidth', 'current-kp-d', 'current-ki-d'], title: () => tx('d 轴电流', 'd current'),
    terms: () => [
      [tx('d 轴、q 轴电流', 'd and q current'), tx('电机电流分成两份：q 轴的出力，d 轴的几乎不出力。所以用 d 轴试，电机基本不转。', 'The motor current has two parts: q makes the torque, d makes next to none. That is why the trial uses d and the motor hardly turns.')],
      [tx('带宽', 'Bandwidth'), tx('环有多快。大则跟得紧，太大会抖、会叫。', 'How fast the loop is. Higher follows more closely; too high shakes and whines.')],
      [tx('比例、积分', 'Proportional, integral'), tx('比例管“差多少就推多少”，积分管“一直差一点就慢慢补上”。一般改带宽就行，它们会自动算好。', 'Proportional pushes by how far off it is; integral slowly makes up what stays off. Usually the bandwidth is enough: both are derived from it.')],
      [tx('死区补偿', 'Dead-time compensation'), tx('功率管切换时会丢一点电压，这里补回来。', 'Makes up the little voltage lost while the power stage switches.')],
    ],
    say: (cell) => [tx('d 轴电流从 0 跳到 ', 'Step the d current from 0 to '), cell, tx(' A，转子基本不转。', ' A; the rotor hardly turns.')],
  },
  velocity: {
    name: () => tx('速度环', 'Speed loop'), names: ['velocity-bandwidth', 'velocity-kp', 'velocity-ki', 'model-inertia', 'accel', 'decel', 'encoder-lut-enable', 'cogging-enable', 'velocity-limit', 'iq-limit'],
    lane: { unit: 'rad/s', scale: 1, least: 1, digits: 2, band: BANDS.velocity }, gains: ['velocity-bandwidth', 'velocity-kp', 'velocity-ki'], title: () => tx('转速', 'Speed'),
    terms: () => [
      [tx('带宽', 'Bandwidth'), tx('环有多快。大则跟得紧，太大会抖、会叫。', 'How fast the loop is. Higher follows more closely; too high shakes and whines.')],
      [tx('转动惯量', 'Inertia'), tx('转起来有多“沉”。标定第 3 步量出来，带宽靠它算比例和积分。', 'How hard it is to get turning. Calibration step 3 measures it; the gains are derived from it and the bandwidth.')],
      [tx('编码器修正、齿槽补偿', 'Encoder and cogging tables'), tx('前者抵消测角的误差，后者抵消磁铁一格一格的顿挫感。标定第 4、5 步做好后才有用。', 'One cancels the angle sensor’s error, the other the notchy pull of the magnets. They need calibration steps 4 and 5.')],
      [tx('转速上限、电流上限', 'Speed and current limit'), tx('电机最快能转多快、最多能用多大力。', 'How fast it may turn and how hard it may push.')],
    ],
    say: (cell, from, to) => [tx('转速从 ', 'Step the speed from '), from, tx(' 跳到 ', ' to '), cell, evenly(to)],
  },
  position: {
    name: () => tx('位置环', 'Position loop'), names: ['position-kp', 'velocity-bandwidth', 'accel', 'decel', 'velocity-limit', 'iq-limit'],
    lane: { unit: '°', scale: DEG, least: 5, digits: 1, band: BANDS.position }, gains: ['position-kp', 'velocity-bandwidth'], title: () => tx('转过的角度', 'Angle travelled'),
    say: (cell) => [tx('从现在的位置转过 ', 'Move '), cell, tx('° 停住。', '° from here and hold.')],
  },
};
/** Seconds a step can be recorded for; the device keeps 1024 points however long it is. */
const LENGTHS = [0.4, 0.8, 1.5];
const FLAGS = new Set(['encoder-lut-enable', 'cogging-enable', 'cogging-keep-first', 'fet-ntc-enable', 'motor-ntc-enable']);
/**
 * A trial's picture: what was stepped, and the torque current that did it with the limit it had.
 * Its points are [time, value, asked, torque current, speed], the value already in the unit shown.
 */
export function stepLanes(step, parameters) {
  const { loop } = step;
  const first = { ...LOOPS[loop].lane, scale: 1, id: 'step', name: LOOPS[loop].title(), band: () => step.band, main: true, fill: true, share: 2.4, col: 1, target: 2, goal: step.to };
  if (loop === 'current') return [first];
  const speed = { id: 'speed', name: tx('转速', 'Speed'), unit: 'rad/s', scale: 1, digits: 1, col: 4, least: 1, share: 1, limit: parameters['velocity-limit'] / (parameters['gear-ratio'] || 1) };
  return [first, ...(loop === 'position' ? [speed] : []), { id: 'iq', name: tx('电流', 'Current'), unit: 'A', scale: 1, digits: 3, col: 3, least: 0.05, share: 1, limit: topCurrent(parameters) }];
}
const topCurrent = (v) => Math.min(v['iq-limit'], v['current-limit']);
/** How long the torque current stood at its limit; while it does, no gain makes the motor faster. */
const saturated = (step, parameters) => { const top = 0.97 * topCurrent(parameters); return step.points.slice(1).reduce((sum, p, i) => sum + (p[0] > 0 && Math.abs(p[3]) >= top ? p[0] - step.points[i][0] : 0), 0); };

export const nameOf = (p) => (getLocale() === 'zh' ? NAMES[p.name] ?? p.name : englishName(p.name));
const ms = (s) => num(s * 1000, s < 0.01 ? 2 : s < 0.1 ? 1 : 0);

export class Tune {
  constructor(app) {
    this.app = app;
    this.tab = 'velocity';
    this.words = '';
    this.data = new Map();
    this.head = h('div', { className: 'tunehead' });
    this.side = h('div', { className: 'gains' });
    this.say = h('div', { className: 'trysay' });
    this.history = h('div', { className: 'history' });
    this.scope = new Scope({ window: 1, colours: () => app.colours, lanes: () => (this.shown ? stepLanes(this.shown.step, this.shown.record.parameters) : []) });
    this.ring = new RingPlate(app);
    this.ringBox = h('div', { className: 'ringbox' }, this.ring.node);
    this.pictures = h('div', { className: 'pictures' }, this.scope.node, this.ringBox);
    this.look = h('div', { className: 'look' }, this.say, this.pictures, this.history);
    this.body = h('div', { className: 'tunebody' }, this.side, this.look);
    this.table = h('div', { className: 'table' });
    this.node = h('div', { className: 'tune' }, this.head, this.body, this.table);
  }

  get loop() { return this.tab === 'all' ? 'velocity' : this.tab; }

  /** What trying once would do now, in a few words. */
  trialText() {
    const { loop, from } = this.app.trial;
    const { name, lane } = LOOPS[loop];
    const size = `${num(this.app.trial[loop] * lane.scale, loop === 'current' ? 2 : 1)}${lane.unit === '°' ? '°' : ` ${lane.unit}`}`;
    if (loop === 'position') return tx(`试一次${name()}：转过 ${size}`, `Try the ${name().toLowerCase()}: move ${size}`);
    return tx(`试一次${name()}：从 ${num(loop === 'velocity' ? from : 0, 0)} 跳到 ${size}`, `Try the ${name().toLowerCase()}: ${num(loop === 'velocity' ? from : 0, 0)} to ${size}`);
  }

  enter(detail) {
    if (detail === 'limits') { this.tab = 'all'; this.words = ''; this.jump = '#group-limits'; }
    else if (detail?.parameter) { this.tab = 'all'; this.words = ''; this.jump = `#param-${detail.parameter}`; }
    // Put where it can be looked at; writing it is left to the person.
    else if (detail?.draft) { this.tab = 'velocity'; this.app.trial.loop = 'velocity'; Object.assign(this.app.draft, detail.draft); this.app.outcome = null; }
    else if (detail === undefined && this.app.state?.proposal?.trial) this.tab = this.app.state.proposal.trial.loop;
    else if (detail === 'trial' || this.tab !== 'all') this.tab = this.app.trial.loop;
  }

  show() {
    const { app } = this;
    const count = Object.keys(app.draft).length;
    const s = app.state;
    const free = app.open && !app.moving && !s.writing && s.status.state !== 'fault';
    fill(this.head, h('h1', { className: 'vh' }, tx('调试', 'Tune')),
      segments({ prefix: 'tab', label: tx('看哪个环', 'Which loop'), value: this.tab, options: [...Object.entries(LOOPS).map(([id, l]) => [id, l.name()]), ['all', tx('全部参数', 'All parameters')]], commit: (id) => { this.tab = id; if (id !== 'all') app.trial.loop = id; app.show(); } }),
      h('div', { className: 'row' },
        h('button', { className: count ? 'main' : '', 'data-key': 'write', disabled: !count || !free || app.pending.has('write'), onclick: () => app.write() }, s?.writing ? tx('正在写', 'Writing') : count ? tx(`写入 ${count} 处改动`, `Write ${count} change${count > 1 ? 's' : ''}`) : tx('写入', 'Write')),
        count ? h('button', { className: 'quiet', 'data-key': 'discard', onclick: () => { app.draft = {}; app.outcome = null; forget('p-'); app.show(); } }, tx('放弃改动', 'Discard')) : null,
        !count && app.undoable ? h('button', { className: 'quiet', 'data-key': 'undo-write', disabled: !free || app.pending.has('write'), title: app.written.lines.slice(0, 8).map((l) => `${nameOf(app.byName[l.name])} ${plain(l.now)} → ${plain(l.was)}`).join('\n'), onclick: () => app.undoWrite() }, tx('撤回上次写入', 'Undo the last write')) : null,
        h('button', { 'data-key': 'save', disabled: !free || !s?.status.dirty || app.pending.has('save') || count > 0, title: count ? tx('先写入或放弃改动', 'Write or discard the changes first') : null, onclick: () => app.save() }, tx('保存到设备', 'Save to the device')),
        h('p', { className: count ? 'warn' : 'aside' }, count ? tx('改动还没写入，现在试的是旧参数', 'Not written yet; a trial would use the old values') : !app.open ? tx('没有接上，看不到现在的值', 'Not connected, so present values are unknown') : app.moving ? tx('电机在动时不能写参数', 'Parameters cannot be written while the motor moves') : s.status.dirty ? tx('有改动没保存，重启会丢', 'Changes not saved; a restart loses them') : tx('没有未保存的改动', 'Nothing left to save'))));
    this.body.hidden = this.tab === 'all';
    this.table.hidden = this.tab !== 'all';
    if (this.tab === 'all') this.everything();
    else this.oneLoop(free);
    const old = this.node.querySelector('.proposal');
    const next = this.proposal();
    if (old) old.replaceWith(...(next ? [next] : []));
    else if (next) this.head.after(next);
    if (old && !next) old.remove();
  }

  proposal() {
    const { app } = this;
    const p = app.state?.proposal;
    if (!p) return null;
    const lines = (list) => list.map(([name, value]) => h('li', {}, nameOf(app.byName[name]), ' ', h('s', {}, plain(app.values[name] ?? null) ?? '?'), ' ', h('b', {}, plain(value)), ` ${unitText(app.byName[name].unit)}`));
    const all = Object.entries(p.changes);
    const guards = all.filter(([name]) => ['limits', 'heat'].includes(groupOf(app.byName[name])));
    const plainly = all.filter((line) => !guards.includes(line));
    return h('section', { className: 'proposal' },
      h('div', {}, h('h2', {}, tx('Agent 的提案', 'An agent’s proposal')), h('p', {}, p.reason)),
      h('ul', {}, lines(plainly),
        p.trial ? h('li', {}, tx('然后试一次：', 'Then try: '), LOOPS[p.trial.loop].name(), ` ${num(p.trial.value * LOOPS[p.trial.loop].lane.scale, 2)} ${LOOPS[p.trial.loop].lane.unit}`) : null),
      guards.length ? h('div', { className: 'guards' }, h('p', { className: 'warn' }, tx('它还要改限制和保护，逐项看清楚：', 'It also changes limits and trips. Look at each:')), h('ul', {}, lines(guards))) : null,
      h('div', { className: 'row' }, h('button', { className: 'main', 'data-key': 'take', onclick: () => app.takeProposal() }, tx('放进草稿', 'Take into the draft')), h('button', { 'data-key': 'leave', onclick: () => app.ask('settle', { id: p.id }) }, tx('不用', 'Leave it')),
        h('p', { className: 'aside' }, tx('放进草稿不会写入，也不会让电机动。', 'Taking it writes nothing and moves nothing.'))));
  }

  // ── One parameter, wherever it appears ─────────────────────────────────────

  /** @param chief true for the large one, whose number stays where it is when it changes */
  editor(p, chief = false) {
    const { app } = this;
    const now = app.values[p.name];
    const draft = app.draft[p.name];
    const changed = draft !== undefined;
    const disabled = !app.open || p.access === 'ro' || now === undefined;
    const unit = unitText(p.unit);
    if (p.access === 'ro' || disabled) return h('span', { className: 'fixed' }, now === undefined || now === null ? tx('没有读数', 'no reading') : `${plain(now)} ${unit}`);
    if (FLAGS.has(p.name)) return h('button', { className: `flag ${changed ? 'changed' : ''}`, role: 'switch', 'aria-checked': String(Boolean(changed ? draft : now)), 'data-key': `p-${p.name}`, 'aria-label': nameOf(p), onclick: () => app.edit(p.name, (changed ? draft : now) ? 0 : 1) }, (changed ? draft : now) ? tx('开', 'on') : tx('关', 'off'));
    const bound = (v) => (typeof v === 'number' ? v : undefined);
    const typed = field({ key: `p-${p.name}`, label: nameOf(p), value: changed ? draft : now, min: bound(p.min) ?? (p.max === null ? -Infinity : 0), max: bound(p.max), className: changed ? 'changed' : '', commit: (v) => app.edit(p.name, v === null ? null : p.type === 'u32' ? Math.round(v) : Math.fround(v) === now ? now : v) });
    return [changed ? h('button', { className: 'undo', 'data-key': `undo-${p.name}`, title: tx('撤回', 'undo'), 'aria-label': tx(`撤回到 ${plain(now)}`, `Back to ${plain(now)}`), onclick: () => app.edit(p.name, null) }, chief ? tx(`撤回到 ${plain(now)}`, `Back to ${plain(now)}`) : `${plain(now)} →`) : null, typed, h('span', { className: 'unit' }, unit)];
  }

  /** What the number in the box differs from, said only when it differs. */
  standing(p) {
    const { app } = this;
    const { stored } = app.state ?? {};
    const now = app.values[p.name];
    const line = app.outcome?.find((l) => l.name === p.name && !l.ok);
    if (line) return h('small', { className: 'warn' }, line.result === 'APPLIED' ? tx(`写入后又被带宽重新算成了 ${plain(line.now)}`, `Written, then derived again from the bandwidth: ${plain(line.now)}`) : tx(`没有写成：${this.why(p, line)}。设备里仍是 ${plain(line.now)}`, `Not written: ${this.why(p, line)}. The device still holds ${plain(line.now)}`));
    if (stored && p.saved && stored[p.name] !== now && now !== undefined) return h('small', {}, stored[p.name] === null ? tx('没有保存', 'not saved') : tx(`保存的是 ${plain(stored[p.name])}`, `stored: ${plain(stored[p.name])}`));
    return null;
  }

  why(p, line) {
    const { app } = this;
    if (line.result !== 'INVALID_ARGUMENT') return resultText(line.result);
    return clash(p, line.asked, app.values, (name) => nameOf(app.byName[name]))
      // What was written with it has changed since, and may have been what stood in its way.
      ?? (app.outcome.length > 1 ? tx('当时和别的限值冲突，现在看不出冲突了，再写一次试试', 'It was in conflict with another limit then, but no longer seems to be. Write it again') : resultText(line.result));
  }

  // ── One loop ───────────────────────────────────────────────────────────────

  oneLoop(free) {
    const { app } = this;
    const { loop } = this;
    const spec = LOOPS[loop];
    // The firmware's own rule (foc_board_profile.c): the speed loop at most a fifth of the current loop.
    const fifth = ((app.draft['current-bandwidth'] ?? app.values['current-bandwidth']) || 0) / FIFTH;
    const known = app.values['model-inertia'] > 0 && app.values['model-flux'] > 0;
    const hint = {
      current: tx('一般只改它，比例和积分会跟着算好。', 'Usually the only one to change; the gains follow from it.'),
      velocity: !known ? tx('做过标定第 3 步“转动惯量”以后，比例和积分才会跟着它算。', 'The gains follow from it only once calibration step 3 has measured the inertia.')
        : tx(`一般只改它，比例、积分和位置环会跟着算好。${fifth ? `最高 ${num(fifth, 0)}\u00a0Hz，是电流环带宽的五分之一。` : ''}`, `Usually the only one to change; the speed and position gains follow from it.${fifth ? ` At most ${num(fifth, 0)}\u00a0Hz, a fifth of the current loop’s.` : ''}`),
      position: tx('多快跟上目标。改速度环带宽时会重新算它。', 'How quickly it follows. Changing the speed bandwidth derives it again.'),
    }[loop];
    const row = (p) => h('li', {}, h('span', { title: p.brief }, nameOf(p)), h('div', {}, this.editor(p)), this.standing(p));
    const [chief, ...rest] = spec.names.map((name) => app.byName[name]);
    // Nothing changed may hide. While all are listed each keeps its place, so none jumps from under the hand.
    const open = this.more ? [] : rest.filter((p) => p.name in app.draft || refusedAt(`p-${p.name}`) || this.standing(p));
    const more = rest.length - open.length;
    fill(this.side, h('ul', {}, h('li', { className: 'chief' }, h('span', { title: chief.brief }, nameOf(chief)), h('div', {}, this.editor(chief, true)), this.standing(chief), h('p', { className: 'aside' }, hint)), open.map(row)),
      more ? h('button', { className: 'link more', 'data-key': 'more', 'aria-expanded': String(Boolean(this.more)), onclick: () => { this.more = !this.more; app.show(); } }, this.more ? tx('收起', 'Show fewer') : tx(`更多参数（${more} 个）`, `${more} more parameters`)) : null,
      this.more ? h('ul', {}, rest.map(row)) : null,
      spec.terms ? h('details', { open: this.explained, ontoggle: (e) => { this.explained = e.target.open; } }, h('summary', { 'data-key': 'terms' }, tx('这些词是什么意思', 'What these words mean')), h('dl', {}, spec.terms().map(([name, text]) => [h('dt', {}, name), h('dd', {}, text)]))) : null);
    const value = app.trial[loop];
    const v = app.values;
    const blocks = app.open ? [...app.state.ready[loop]] : ['closed'];
    const here = app.now?.[app.client.columns.position];
    if (loop === 'position' && here !== null && Math.abs(here + value) > v['remote-position-cap']) blocks.push('over-position-limit');
    const most = { current: Math.min(v['remote-current-cap'] ?? 1, v['current-limit'] ?? 1), velocity: v['velocity-limit'] ?? 12, position: 360 }[loop];
    const cell = field({ key: 'try-value', label: tx('跳多大', 'Size of the step'), value: Number((value * spec.lane.scale).toPrecision(6)), min: loop === 'current' ? 0.02 : -most, max: most, commit: (x) => { app.trial[loop] = x / spec.lane.scale; app.show(); } });
    const drafts = Object.keys(app.draft).length;
    fill(this.say, h('p', { className: 'ask' }, spec.say(cell, loop === 'velocity' ? field({ key: 'try-from', label: tx('从多少开始', 'Starting from'), value: app.trial.from, min: -most, max: most, commit: (x) => { app.trial.from = x; app.show(); } }) : null, Math.abs(value))),
      blocks.length ? h('p', { className: 'warn' }, refusalText({ reason: blocks[0] }), tx('。', '.'))
        : h('div', { className: 'row' }, h('button', { className: drafts ? '' : 'main', 'data-key': 'try', disabled: !free || app.pending.has('trial'), onclick: () => app.tryOnce() }, app.pending.has('trial') ? tx('正在试', 'Trying') : tx('试一次', 'Try it once')),
          loop === 'current' ? null : h('label', { className: 'aside' }, tx('记录 ', 'Record for '), choice({ key: 'try-length', label: tx('记录多长', 'How long to record'), value: String(app.trial.length ?? ''), options: [['', tx('自动', 'automatic')], ...LENGTHS.map((s) => [String(s), tx(`${s} 秒`, `${s} s`)])], commit: (x) => { app.trial.length = x ? Number(x) : null; app.show(); } }))));
    this.compare(loop);
  }

  async compare(loop) {
    const { app } = this;
    const { seen, against } = app.trial;
    const turn = this.comparing = {};
    const heads = app.client.records.filter((r) => r.kind === 'trial' && r.loop === loop && (!app.state?.source || r.source?.id === app.state.source.id) && r.ending === 'finished' && (loop === 'current' ? r.fast : r.edge) && r.gains).slice(-8);
    const now = seen[loop] ?? heads.at(-1)?.id ?? null;
    const base = against[loop] !== now ? against[loop] : null;
    const read = new Map(await Promise.all([...new Set([...heads.map((r) => r.id), now, base])].filter(Boolean).map(async (id) => [id, await this.read(id)])));
    // Reading takes a moment, and what was asked for first can come last: only the latest is drawn.
    if (this.comparing !== turn || this.loop !== loop || this.tab === 'all') return;
    // Steps of one size are judged by one band, the widest any of them needs, or their times would not compare.
    const kin = (r) => `${r.size}/${r.from ?? 0}`;
    const widest = new Map();
    for (const { record, step } of [...read.values()].filter(Boolean)) widest.set(kin(record), Math.max(widest.get(kin(record)) ?? 0, step.band));
    for (const [id, one] of read) {
      const band = one && widest.get(kin(one.record));
      if (one && band > one.step.band) read.set(id, { ...one, step: { ...one.step, band, figures: one.step.judge(band) } });
    }
    const a = read.get(now) ?? null;
    const b = read.get(base) ?? null;
    this.shown = a;
    this.scope.node.classList.toggle('planned', !a);
    this.scope.node.dataset.empty = tx('还没有实测。这是将要给的指令和参考范围，试一次就画上电机的反应。', 'Nothing measured yet. This is the command to come and what is allowed; try it once to see the motor’s answer.');
    this.ringBox.hidden = loop !== 'velocity' || !a?.turn;
    this.pictures.classList.toggle('single', this.ringBox.hidden);
    if (!a) { this.history.replaceChildren(); this.planned(loop); this.drawn = null; return; }
    const key = `${loop}/${now}/${base}`;
    if (this.drawn !== key) {
      this.scope.window = a.step.window + a.step.lead;
      this.scope.longest = a.step.points.at(-1)[0] - a.step.points[0][0];
      this.scope.end = a.step.window;
      this.scope.mark = null;
      this.drawn = key;
    }
    // Steps of another size take another time; laid over each other they would only mislead.
    const alike = b && b.record.size === a.record.size && (b.record.from ?? 0) === (a.record.from ?? 0);
    const f = a.step.figures;
    const say = f && [[tx('上升', 'rise'), f.rise], [tx('稳定', 'settled after'), f.settling]].filter(([, v]) => v !== null).map(([name, v]) => `${name} ${ms(v)} ms`).join(tx('，', ', '));
    this.scope.draw(a.step.points, { zero: 0, ghost: alike ? b.step.points : null, say });
    this.trials(loop, heads, { now, base, a, b, alike, read });
    if (a.turn) this.ring.show(a.turn, alike && b.turn ? b.turn.analysis : null);
  }

  /** Before the first trial: the step that will be asked for and its allowance, with no measurement in it. */
  planned(loop) {
    const { app } = this;
    const { scale } = LOOPS[loop].lane;
    const to = app.trial[loop] * scale;
    const from = loop === 'velocity' ? app.trial.from : 0;
    const window = { current: 0.02, velocity: 0.4, position: 0.4 }[loop];
    const times = Array.from({ length: 109 }, (_, i) => ((i - 8) / 100) * window);
    this.shown = { step: { loop, to, band: stepBand(loop, to - from) }, record: { parameters: app.values } };
    this.scope.window = 1.08 * window;
    this.scope.longest = this.scope.window;
    this.scope.end = window;
    this.scope.draw(times.map((t) => [t, null, t < 0 ? from : to, null, null]), { zero: 0, planned: true });
  }

  async read(id) {
    if (!this.data.has(id)) {
      const record = await this.app.client.record(id);
      const step = record && (record.fast || record.edge) ? readTrial(record) : null;
      if (!step) return null;
      this.data.set(id, { step, turn: readTurn(record), record });
      if (this.data.size > 30) this.data.delete(this.data.keys().next().value);
    }
    return this.data.get(id);
  }

  /** Every trial of this loop in one table, newest first: what was set, and what came of it. */
  trials(loop, heads, { now, base, a, b, alike, read }) {
    const { app } = this;
    const spec = LOOPS[loop];
    const { unit, scale, digits } = spec.lane;
    const size = (r) => `${r.from ? `${num(r.from, 1)} ${tx('到', 'to')} ` : ''}${num(r.size * scale, loop === 'current' ? 2 : 1)}`;
    const columns = [
      ...spec.gains.map((name) => { const p = app.byName[name]; return [name.includes('-kp') ? 'Kp' : name.includes('-ki') ? 'Ki' : loop === 'position' ? tx('速度环带宽', 'Speed bandwidth') : tx('带宽', 'Bandwidth'), unitText(p.unit), nameOf(p), name.includes('-k') && loop !== 'position' ? 'gain' : '']; }),
      [tx('跳', 'Step'), unit, tx('从多少跳到多少', 'from where to where')],
      [tx('上升', 'Rise'), 'ms', tx('从 10% 到 90%', 'from 10 % to 90 %')],
      [tx('超调', 'Overshoot'), '%', tx('冲过目标多少，按这一跳的大小算。带 < 的是上限：峰值没有超出停稳后的起伏', 'how far past the target, as a share of the step. With < it is an upper limit: the peak stands no higher than the ripple once settled')],
      [tx('稳定', 'Settled'), 'ms', tx('从这时起一直留在图上的灰带里', 'from then on it stays inside the grey band of the picture')],
      [tx('偏差', 'Error'), unit, tx('停稳后平均差多少', 'mean distance once at rest')],
      ...(loop === 'velocity' ? [[tx('匀速起伏', 'Ripple'), 'rad/s', tx('匀速转动时转速的标准差，按编码器算', 'standard deviation of speed while turning evenly, by the encoder')]] : []),
    ];
    const cells = (f) => (f ? [
      f.rise === null ? '—' : ms(f.rise),
      f.overshoot === null ? '—' : `${f.atMost ? '<' : ''}${num(f.share * 100, f.share < 0.1 ? 1 : 0)}`,
      f.settling === null ? '—' : ms(f.settling),
      f.error === null ? '—' : num(f.error, digits),
    ] : ['—', '—', '—', '—']);
    const list = [...heads].reverse();
    const holds = (r) => app.open && spec.gains.every((name) => r.gains[name] === app.values[name]);
    fill(this.history,
      h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, tx('试动', 'Trial')), columns.map(([name, u, hint, sort]) => h('th', { scope: 'col', title: hint, className: sort ?? '' }, name, h('small', {}, u))), h('th', {}))),
        h('tbody', {}, list.map((r, i) => {
          const before = list[i + 1]?.gains;
          const one = read.get(r.id);
          return h('tr', { className: r.id === now ? 'now' : r.id === base ? 'base' : '' },
            h('th', { scope: 'row' }, h('button', { 'data-key': `see-${r.id}`, 'aria-pressed': String(r.id === now), onclick: () => { app.trial.seen[loop] = r.id; app.show(); } }, clockText(r.at))),
            spec.gains.map((name) => h('td', { className: name.includes('-k') && loop !== 'position' ? 'gain' : '' }, h(before && before[name] !== r.gains[name] ? 'b' : 'span', {}, plain(Number(r.gains[name]?.toPrecision(3)))))),
            h('td', {}, size(r)), cells(one?.step.figures).map((text) => h('td', {}, text)),
            loop === 'velocity' ? h('td', {}, one?.turn ? fit(one.turn.analysis.figures.std) : '') : null,
            h('td', { className: 'do' },
              r.id === now ? null : h('button', { className: 'quiet', 'data-key': `base-${r.id}`, 'aria-pressed': String(r.id === base), onclick: () => { app.trial.against[loop] = r.id === base ? null : r.id; app.show(); } }, r.id === base ? h('span', { className: 'dash' }) : null, tx('对照', 'Compare')),
              holds(r) || !app.open ? null : h('button', { className: 'quiet', 'data-key': `back-${r.id}`, title: tx('把当时的增益放进草稿', 'Put its gains into the draft'), onclick: () => { for (const name of spec.gains) if (r.gains[name] !== app.values[name]) app.draft[name] = r.gains[name]; else delete app.draft[name]; app.outcome = null; app.show(); } }, tx('用这组参数', 'Use these'))));
        }))),
      h('div', { className: 'remarks' }, this.remarks(loop, { a, b, alike })));
  }

  remarks(loop, { a, b, alike }) {
    const f = a.step.figures;
    const wide = a.step.band > 1.01 * stepBand(loop, a.step.to - a.step.from);
    const full = loop === 'current' ? 0 : saturated(a.step, a.record.parameters);
    return [
      f ? this.reason(loop, a.step) : h('p', { className: 'warn' }, tx('起跳时电机还不在起点上，这一次算不出结论，请再试一次。', 'The motor was not at the starting value when the step came, so this one gives no figures. Try again.')),
      full > 0.002 ? h('p', { className: 'warn' }, tx(`有 ${ms(full)} ms 电流顶在上限 ${num(topCurrent(a.record.parameters), 2)} A，这段时间调增益不会更快。`, `For ${ms(full)} ms the current stood at its ${num(topCurrent(a.record.parameters), 2)} A limit. No gain makes that part faster.`)) : null,
      f?.hole ? h('p', { className: 'warn' }, tx(`到位途中有 ${num(f.hole * 1000, 0)} ms 没有读数，时间不可靠，请再试一次。`, `No readings for ${num(f.hole * 1000, 0)} ms on the way, so the times are unreliable. Try again.`)) : null,
      b && !alike ? h('p', { className: 'aside' }, tx('两次跳的大小不同，没有叠在一起画。', 'The two steps differ in size, so they are not laid over each other.')) : null,
      b ? this.changes(a.record.parameters, b.record.parameters, LOOPS[loop].gains) : null,
      f && loop !== 'current' ? h('p', { className: 'aside' }, a.step.unsure === null ? tx('时间从电流开始变化算起。', 'Times count from when the current first changes.') : tx(`记录里看不出电流从哪一刻开始变，起点按指令送达的时刻算，稳定时间最多差 ${ms(a.step.unsure)} ms。`, `The record does not show when the current began to change. Counting from when the command arrived, the settling time may be up to ${ms(a.step.unsure)} ms off.`),
        tx(`数值按 ${ms(f.calm)} ms 平均后判断，灰带是 ±${plain(Number(a.step.band.toPrecision(2)))} ${LOOPS[loop].lane.unit}，${wide ? '按停稳后的起伏放宽，跳幅相同的几次用同一条' : '这一跳的 5%'}。`, ` Judged after averaging over ${ms(f.calm)} ms; the grey band is ±${plain(Number(a.step.band.toPrecision(2)))} ${LOOPS[loop].lane.unit}, ${wide ? 'widened to the ripple once settled, and the same for all steps of this size' : '5 % of the step'}.`)) : null,
    ];
  }

  /** Why a figure is missing, and what would bring it. */
  reason(loop, step) {
    const { app } = this;
    const { unsettled } = step.figures;
    if (!unsettled) return null;
    const longer = loop === 'current' ? null : LENGTHS.find((s) => s > step.long * 1.2);
    const text = {
      moving: tx('记录结束时还没停稳，所以没有稳定时间和偏差。', 'Still on its way when the record ended, so there is no settling time and no error.'),
      swinging: tx(`记录最后一段的起伏有这一跳的 ${num(step.figures.ripple * 100, 0)}%，说不出何时停稳。环在振荡：先核对转动惯量，带着负载重做标定第 3 步；惯量没错再把带宽或比例调小。`, `At the end it still swings by ${num(step.figures.ripple * 100, 0)} % of the step, so there is no settling time. The loop oscillates: check the inertia first, by calibration step 3 with the load on; if that is right, lower the bandwidth or the gain.`),
      drowned: tx(`这一跳太小，被电机平时的起伏盖住了（起伏占 ${num(step.figures.ripple * 100, 0)}%），看不出环的快慢和超调。跳大一点再试。`, `This step is too small: the motor’s usual ripple is ${num(step.figures.ripple * 100, 0)} % of it and hides how fast the loop is and how far it overshoots. Try a larger one.`),
      away: tx('到记录结束都没有留在灰带里，偏差是最后一段的平均。', 'It was not within the grey band when the record ended; the error is the mean of its last part.'),
    }[unsettled];
    return h('p', { className: 'warn' }, text, ['moving', 'away'].includes(unsettled) && longer && app.trial.length !== longer ? [' ', h('button', { className: 'quiet', 'data-key': 'longer', onclick: () => { app.trial.length = longer; app.show(); } }, tx(`下次记 ${longer} 秒`, `Record ${longer} s next time`))] : null);
  }

  /** What else differed between the two; the table already shows its own gains. */
  changes(now, then, shown) {
    const { app } = this;
    const list = app.table.filter((p) => p.saved && now[p.name] !== then[p.name]);
    if (!list.length) return h('p', { className: 'aside' }, tx('两次的参数相同。', 'Same parameters both times.'));
    const rest = list.filter((p) => !shown.includes(p.name));
    if (!rest.length) return null;
    return h('p', { className: 'aside' }, tx('两次之间还改了：', 'Also changed in between: '), rest.slice(0, 5).map((p, i) => [i ? tx('；', '; ') : '', `${nameOf(p)} ${plain(then[p.name])} → ${plain(now[p.name])}`]), rest.length > 5 ? tx(` 等 ${rest.length} 处`, ` and ${rest.length - 5} more`) : '', tx('。', '.'));
  }

  // ── Everything ─────────────────────────────────────────────────────────────

  everything() {
    const { app } = this;
    const words = this.words.trim().toLowerCase();
    const hits = app.table.filter((p) => !words || `${NAMES[p.name]} ${p.name} ${p.id} ${p.brief}`.toLowerCase().includes(words));
    const groups = GROUPS.map((g) => ({ ...g, name: getLocale() === 'zh' ? g.zh : g.en, list: hits.filter((p) => groupOf(p) === g.id) })).filter((g) => g.list.length);
    // The lists are made anew each time; whoever reads them stays where they were, unless they look for something else.
    const at = this.found === words ? this.table.querySelector('.lists')?.scrollTop : 0;
    this.found = words;
    fill(this.table,
      h('div', { className: 'index' }, h('input', { type: 'text', 'data-key': 'search', placeholder: tx('名称、编号或用途', 'Name, number or purpose'), 'aria-label': tx('查找参数', 'Find a parameter'), value: this.words, oninput: (e) => { this.words = e.target.value; this.show(); } }),
        h('ul', {}, groups.map((g) => h('li', {}, h('button', { 'data-key': `group-${g.id}`, onclick: () => this.table.querySelector(`#group-${g.id}`).scrollIntoView({ block: 'start' }) }, g.name, h('span', {}, g.list.length)))))),
      h('div', { className: 'lists' }, groups.length ? groups.map((g) => h('section', {}, h('h2', { id: `group-${g.id}` }, g.name), h('ul', { className: 'plist' }, g.list.map((p) => this.line(p))))) : h('p', {}, tx('没有匹配的参数', 'No parameter matches'))));
    if (at) this.table.querySelector('.lists').scrollTop = at;
    if (!this.jump) return;
    const place = this.table.querySelector(this.jump);
    this.jump = null;
    place?.scrollIntoView({ block: place.matches('li') ? 'center' : 'start' });
    place?.querySelector('input, button')?.focus({ preventScroll: true });
  }

  line(p) {
    const limit = (v) => (typeof v === 'number' ? plain(v) : tx('别的限值', 'another limit'));
    return h('li', { id: `param-${p.name}` }, h('span', { title: p.brief }, nameOf(p), h('small', {}, p.name)), h('div', {}, this.editor(p)), h('span', { className: 'range' }, p.access === 'ro' ? tx('只读', 'read only') : `${limit(p.min)} ${tx('到', 'to')} ${limit(p.max)}`), h('span', { className: 'id' }, p.id), this.standing(p));
  }
}
