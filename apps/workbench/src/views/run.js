/** Run: one sentence that says what the motor should do, and what it really does beneath it. */
import { fill, h } from '../core/dom.js';
import { num, tx } from '../core/text.js';
import { springSpeed, tripSpeed } from '../core/margins.js';
import { DEG, ENDINGS, MODES, refusalText } from '../core/words.js';
import { marksOf } from './diagnose.js';
import { field, segments } from '../ui/field.js';
import { BANDS } from '../core/step.js';
import { Scope } from '../ui/scope.js';

/**
 * What is worth seeing in a mode, most important first.
 * @param aim the command in force, so a steady speed is not magnified until its noise looks like trouble
 */
export const lanesFor = (mode, c, aim = 0) => {
  const speed = { id: 'velocity', name: tx('转速', 'Speed'), unit: 'rad/s', scale: 1, col: c.velocity, least: Math.max(1, 0.5 * Math.abs(aim)), digits: 2, share: 1 };
  const position = { id: 'position', name: tx('位置', 'Position'), unit: '°', scale: DEG, col: c.position, least: 6, digits: 1, share: 1 };
  const torque = { id: 'iq', name: tx('q 轴电流', 'q current'), unit: 'A', scale: 1, col: c.iq, target: c.iqTarget, least: 0.06, share: 1 };
  // Records from before the mode column hold one mode throughout.
  const main = (lane, band) => {
    const asked = c.mode === undefined ? undefined : (row) => row[c.mode] === mode;
    const first = { ...lane, main: true, share: 2.4, target: c.command, asked, band };
    return [first, { ...first, kind: 'error', main: false, name: tx('误差', 'Error'), unit: mode === 'position' ? tx('灰带是参考范围 ±1°', 'grey: within ±1°') : tx('灰带是参考范围 ±5%', 'grey: within ±5 %'), fixed: 92, digits: lane.digits ?? 3 }];
  };
  if (mode === 'current') return [...main(torque, BANDS.current), speed];
  if (mode === 'velocity') return [...main(speed, BANDS.velocity), torque];
  if (mode === 'position') return [...main(position, BANDS.position), speed, torque];
  return [{ ...position, main: true, share: 2.2 }, speed, torque];
};

const WINDOWS = [1, 2, 5, 10, 30];

export class Run {
  constructor(app) {
    this.app = app;
    this.head = h('div', { className: 'command' });
    this.foot = h('div', { className: 'under' });
    this.scope = new Scope({
      window: 5, colours: () => app.colours, lanes: () => lanesFor(this.mode, app.client.columns, this.mode === 'velocity' ? app.plan.velocity[0] : 0),
      grab: (value, finished) => this.grab(value, finished), moved: () => this.controls(),
    });
    this.node = h('div', { className: 'run' }, this.head, this.scope.node, this.foot);
  }

  get mode() { return this.app.state?.run?.mode ?? this.app.plan.mode; }

  limits() {
    const v = this.app.values;
    return {
      current: Math.min(v['remote-current-cap'] ?? 0, v['current-limit'] ?? 0),
      velocity: Math.min(this.app.bounds?.speed ?? Infinity, (v['velocity-limit'] ?? 0) / (v['gear-ratio'] || 1)),
      position: (v['remote-position-cap'] ?? 0) * DEG,
      impedance: (v['remote-position-cap'] ?? 0) * DEG,
    };
  }

  grab(value, finished) {
    const { app } = this;
    const { mode } = app.plan;
    const most = this.limits()[mode] || Infinity;
    const step = this.scope.grabbed.step / 20;
    const rounded = Math.round(Math.max(-most, Math.min(most, value)) / step) * step;
    const values = [...app.plan[mode]];
    values[mode === 'current' ? 1 : 0] = Number(rounded.toPrecision(6)) / MODES[mode].scale;
    app.aim(values, finished);
    if (finished) app.show();
  }

  show() {
    this.header();
    this.controls();
    this.live();
  }

  header() {
    const { app } = this;
    const { mode } = app.plan;
    const running = app.state?.run?.kind === 'run';
    const blocks = app.open ? [...app.state.ready[mode]] : ['closed'];
    const here = app.now?.[app.client.columns.position] ?? 0;
    if ((mode === 'position' || mode === 'impedance') && Math.abs(here) > app.values['remote-position-cap']) blocks.push('over-position-limit');
    const way = running || app.moving || blocks.length ? null : this.way(mode);
    this.wayKey = way?.key ?? null;
    fill(this.head,
      h('h1', { className: 'vh' }, tx('运行', 'Run')),
      segments({ prefix: 'mode', label: tx('控制方式', 'Control mode'), value: this.mode, options: Object.entries(MODES).map(([id, m]) => [id, m.name()]), disabled: app.moving || Boolean(app.bounds), commit: (id) => app.setMode(id) }),
      h('div', { className: 'say' }, h('p', { className: 'ask' }, this.sentence(mode, running)), h('div', { className: 'under-say' }, this.remark(mode, running, blocks, way))),
      h('div', { className: 'go' }, this.go(running, blocks, way)));
  }

  /**
   * An angle counts every turn since power-up, so "go to 90°" can mean many turns back. Say so
   * before anything moves.
   */
  way(mode) {
    if (mode !== 'position' && mode !== 'impedance') return null;
    const { app } = this;
    const here = app.now?.[app.client.columns.position];
    if (here === null || here === undefined) return null;
    const by = (app.plan[mode][0] - here) * DEG;
    const turns = Math.abs(by) / 360;
    const v = app.values;
    // The position loop is held to the speed limit; a spring is not, and one stretched too far trips the firmware.
    const fastest = mode === 'position' ? Math.min((v['position-kp'] ?? 0) * Math.abs(by) / DEG, v['velocity-limit'] ?? 0) : springSpeed(v, by / DEG, app.plan[mode][2], app.plan[mode][3]);
    const harsh = mode === 'impedance' && (turns > 1 || 1.15 * fastest > tripSpeed(v));
    const near = here * DEG + (((app.plan[mode][0] * DEG - here * DEG + 180) % 360 + 360) % 360) - 180;
    return { by, turns, far: turns > 1, harsh, fastest, near: Math.round(near * 10) / 10, key: `${Math.round(by)}` };
  }

  remark(mode, running, blocks, way) {
    const { app } = this;
    if (running) return h('p', { className: 'aside' }, tx('改数字后按回车，或拖动右边的目标。', 'Type and press Enter, or drag the target on the right.'));
    if (app.state?.run?.kind === 'rehearsal') return h('p', { className: 'aside' }, tx('正在演练 60 秒：持续发送“不要动”的指令，电机不通电。', 'Rehearsing for 60 s: the command not to move is kept alive and the motor stays off.'));
    if (app.moving) return h('p', { className: 'aside' }, tx('电机正忙着别的事。', 'The motor is busy with something else.'));
    if (blocks.length) return h('p', { className: 'warn' }, refusalText({ reason: blocks[0] }), tx('。', '.'));
    if (app.bounds) return [
      app.bounds.locked ? h('p', { className: 'aside' }, tx('固件锁着，按开始会被板子拒绝，电机不会动。', 'The firmware is locked: the board will refuse to start and the motor will not move.'))
        : h('p', { className: 'warn' }, tx('电机会转。板上没有急停，先有人守在 12 V 开关旁。', 'The motor will turn. The board has no emergency stop: somebody must be at the 12 V switch first.')),
      h('p', { className: 'aside' }, tx(`最快 ${app.bounds.speed} rad/s，最长 ${app.bounds.seconds} 秒，不能改。`, `At most ${app.bounds.speed} rad/s for ${app.bounds.seconds} s. This is fixed.`)),
    ];
    const back = way && way.by < 0;
    const distance = way && (way.far ? tx(`${back ? '往回' : '往前'}转 ${num(way.turns, 1)} 圈`, `${num(way.turns, 1)} turns ${back ? 'back' : 'forward'}`) : tx(`${back ? '往回' : '往前'} ${num(Math.abs(way.by), 0)}°`, `${num(Math.abs(way.by), 0)}° ${back ? 'back' : 'forward'}`));
    if (way?.harsh) return h('p', { className: 'warn' }, tx(`要从现在的位置${distance}。弹簧会猛拉过去，转速一过 ${num(tripSpeed(app.values), 0)} rad/s 就自动关断。`, `From here that is ${distance}. The spring will yank it there, and above ${num(tripSpeed(app.values), 0)} rad/s it trips.`));
    if (way?.far) return [
      h('p', { className: 'warn' }, tx(`要从现在的位置${distance}，途中最快可到 ${num(way.fastest, 0)} rad/s。`, `From here that is ${distance}, at up to ${num(way.fastest, 0)} rad/s on the way.`)),
      h('button', { className: 'link', 'data-key': 'near', onclick: () => { const next = [...app.plan[mode]]; next[0] = way.near / DEG; app.aim(next); } }, tx(`改成最近的 ${num(way.near, 1)}°`, `Use the nearest, ${num(way.near, 1)}°`)),
    ];
    const v = app.values;
    return [way ? h('p', { className: 'aside' }, Math.abs(way.by) < 1 ? tx('就在现在的位置。', 'That is where it is now.') : tx(`从现在的位置${distance}。`, `From here, ${distance}.`)) : null, MODES[mode].about ? h('p', { className: 'aside' }, MODES[mode].about()) : null,
      mode === 'current' ? h('p', { className: 'aside' }, tx(`给的是力，不管转速：没有负载时会越转越快，超过 ${num(tripSpeed(v), 0)} rad/s 就自动关断。`, `This sets the push, not the speed: without a load it keeps getting faster, and trips above ${num(tripSpeed(v), 0)} rad/s.`)) : null,
      h('button', { className: 'link', 'data-key': 'limits', onclick: () => app.go('tune', 'limits') }, tx(`上限 ${num(v['velocity-limit'], 0)} rad/s、${num(Math.min(v['current-limit'], v['iq-limit']), 1)} A，去改`, `Limits ${num(v['velocity-limit'], 0)} rad/s and ${num(Math.min(v['current-limit'], v['iq-limit']), 1)} A. Change`))];
  }

  sentence(mode, running) {
    const { app } = this;
    const values = app.plan[mode];
    const most = this.limits()[mode];
    const cell = (i, label, scale, low, high) => field({
      key: `aim-${i}`, label, value: Number((values[i] * scale).toPrecision(6)), min: low, max: high, commitOnLeave: !running,
      commit: (v) => { const next = [...values]; next[i] = v / scale; app.aim(next); app.show(); },
    });
    const clause = (...parts) => [h('span', { className: 'clause' }, parts), ' '];
    if (mode === 'current') return clause(tx('输出 ', 'Put out '), cell(1, tx('电流，安', 'Current in ampere'), 1, -most, most), tx(' A 的转矩电流。', ' A of torque current.'));
    if (mode === 'velocity' && app.bounds) return [
      ...clause(tx('以 ', 'Turn at '), cell(0, tx('转速，弧度每秒', 'Speed in radians per second'), 1, -most, most), tx(' rad/s 转 ', ' rad/s for ')),
      ...clause(field({ key: 'seconds', label: tx('转几秒', 'For how many seconds'), value: app.plan.seconds, min: 1, max: app.bounds.seconds, disabled: running, commitOnLeave: !running, commit: (seconds) => { app.plan = { ...app.plan, seconds }; app.show(); } }), tx(' 秒，然后停。', ' s, then stop.'))];
    if (mode === 'velocity') return clause(tx('以 ', 'Turn at a steady '), cell(0, tx('转速，弧度每秒', 'Speed in radians per second'), 1, -most, most), tx(' rad/s 匀速转。', ' rad/s.'));
    if (mode === 'position') return clause(tx('转到 ', 'Go to '), cell(0, tx('角度，度', 'Angle in degrees'), DEG, -most, most), tx('° 停住。', '° and hold.'));
    return [...clause(tx('像弹簧一样停在 ', 'Hold '), cell(0, tx('角度，度', 'Angle in degrees'), DEG, -most, most), tx('°，', '° like a spring,')),
      ...clause(tx('刚度 ', 'stiffness '), cell(2, tx('刚度', 'Stiffness'), 1, 0, 1000), tx(' N·m/rad，', ' N·m/rad,')),
      ...clause(tx('阻尼 ', 'damping '), cell(3, tx('阻尼', 'Damping'), 1, 0, 100), tx(' N·m·s/rad。', ' N·m·s/rad.'))];
  }

  go(running, blocks, way) {
    const { app } = this;
    if (running) return this.elapsed ??= h('p', { className: 'elapsed' });
    if (app.moving) return null;
    if (blocks.length) {
      const to = blocks[0] === 'closed' ? 'connect' : blocks[0] === 'fault' ? 'diagnose' : blocks[0] === 'zero-pending' ? null : blocks[0] === 'over-position-limit' ? 'connect' : 'calibrate';
      const word = { connect: tx('去连接', 'Connect'), diagnose: tx('去看故障', 'See the fault'), calibrate: tx('去标定', 'Calibrate') }[to];
      return to ? h('button', { className: 'main', 'data-key': 'fix', onclick: () => app.go(to) }, word) : null;
    }
    if (app.bounds?.locked) return [
      h('button', { className: 'main', 'data-key': 'rehearse', disabled: app.pending.has('rehearse'), onclick: () => app.rehearse() }, tx('演练 60 秒', 'Rehearse for 60 s')),
      h('button', { className: 'link', 'data-key': 'start', disabled: app.pending.has('start'), onclick: () => app.start() }, tx('开始，看它拒绝', 'Start, to see it refuse'))];
    if (way?.harsh) return [
      h('button', { className: 'main', 'data-key': 'here', onclick: () => app.holdHere() }, tx('改成现在的位置', 'Hold it where it is')),
      h('button', { className: 'link', 'data-key': 'start', disabled: app.pending.has('start'), onclick: () => app.start() }, way.far ? tx(`仍然开始，转 ${num(way.turns, 1)} 圈`, `Start anyway, ${num(way.turns, 1)} turns`) : tx('仍然开始', 'Start anyway'))];
    return h('button', { className: 'main', 'data-key': 'start', disabled: app.pending.has('start'), onclick: () => app.start() }, way?.far ? tx(`开始，转 ${num(way.turns, 1)} 圈`, `Start, ${num(way.turns, 1)} turns`) : tx('开始', 'Start'));
  }

  controls() {
    const { app, scope } = this;
    const last = app.client.records.at(-1);
    const fresh = last && !app.moving && app.open && Date.now() - last.at - (last.seconds ?? 0) * 1000 < 120000 && ['run', 'rehearsal'].includes(last.kind);
    fill(this.foot,
      h('div', { className: 'segments', role: 'group', 'aria-label': tx('显示多长时间', 'Time shown') }, WINDOWS.map((s) => h('button', { 'data-key': `window-${s}`, 'aria-pressed': String(Math.abs(scope.window - s) < 0.01), onclick: () => { scope.window = s; this.controls(); scope.redraw(); } }, `${s} s`))),
      h('button', { 'data-key': 'hold', 'aria-pressed': String(!scope.live), disabled: !app.client.rows.length, onclick: () => (scope.live ? scope.hold() : scope.follow()) }, scope.live ? tx('定住画面', 'Hold the picture') : tx('回到现在', 'Back to now')),
      scope.live ? null : h('span', { className: 'aside' }, tx('画面定住了，读数仍在记录。', 'The picture is held; readings still come in.')),
      fresh ? h('button', { className: 'quiet last', 'data-key': 'last', onclick: () => app.go('records', last.id) }, tx(`上次 ${num(last.seconds, 1)} 秒，${ENDINGS[last.ending]?.() ?? ''}，已存为记录`, `Last run ${num(last.seconds, 1)} s, ${(ENDINGS[last.ending]?.() ?? '').toLowerCase()}. Kept in records`))
        : h('span', { className: 'aside last' }, matchMedia('(pointer: coarse)').matches ? tx('左右拖动看以前的，点一下量差值', 'Drag to look back, tap to measure from there') : tx('滚轮缩放，拖动平移，点一下定起点量差值', 'Wheel zooms, drag pans, click sets a start to measure from')));
  }

  live() {
    const { app } = this;
    const { mode } = app.plan;
    const { rows } = app.client;
    const since = app.state?.run?.since;
    if (this.elapsed && since && rows.length) { const text = tx(`已运行 ${num(Math.max(0, rows.at(-1)[0] - since), 0)} 秒`, `Running for ${num(Math.max(0, rows.at(-1)[0] - since), 0)} s`); if (this.elapsed.textContent !== text) this.elapsed.textContent = text; }
    // The way to go depends on where the rotor is, and a hand can turn it.
    if (this.wayKey !== undefined && !app.moving && !app.pressed && (this.wayKey ?? null) !== (app.open && !app.state.ready[mode].length ? this.way(mode)?.key ?? null : null)) this.header();
    if (this.empty !== !rows.length) { this.empty = !rows.length; this.scope.node.classList.toggle('empty', this.empty); }
    const m = MODES[mode];
    const index = mode === 'current' ? 1 : 0;
    const running = app.state?.run;
    const same = !running || (running.kind === 'run' && running.mode === mode);
    const most = this.limits()[mode];
    const value = app.plan[mode][index] * m.scale;
    const more = { events: marksOf(app), read: app.read, stream: app.client.generation };
    this.scope.draw(rows, same && app.open ? { ...more, target: { value, live: running?.phase === 'running', text: `${num(value, m.digits)}${m.unit === '°' ? '°' : ''}`, min: -most, max: most } } : more);
  }
}
