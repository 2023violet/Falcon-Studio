/** Diagnose: what tripped, what the motor did around that moment, and what was said on the wire. */
import { fill, h } from '../core/dom.js';
import { margins } from '../core/margins.js';
import { getLocale, num, plain, tx } from '../core/text.js';
import { canClear, clockText, HALTS, faultHelp, faultName, refusalText, targetText } from '../core/words.js';
import { from, Scope } from '../ui/scope.js';
import { lanesFor } from './run.js';

const EVENTS = {
  limited: () => tx('真板的限值已写入并读回', 'The limits for a real board are in force'), rehearsing: () => tx('开始演练', 'Rehearsal began'), halted: (e) => tx(`${HALTS[e.why]?.() ?? e.why}，工作台叫停`, `${HALTS[e.why]?.() ?? e.why}: the workbench called a stop`), 'stop-unconfirmed': () => tx('没有确认停下', 'The stop was not confirmed'),
  connected: () => tx('接上设备', 'Connected'), disconnected: () => tx('断开', 'Disconnected'), 'link-lost': () => tx('连接断了', 'Connection lost'), 'no-reply': () => tx('设备没有回答', 'The device did not answer'),
  'proposal-dropped': () => tx('提案作废：它是给上一次连接的', 'Proposal dropped: it was made for the connection before'), lease: (e) => tx(`指令时限放宽到 ${e.us / 1000} ms，方便这台电脑跟上`, `Command lease raised to ${e.us / 1000} ms so the host can keep up`), running: () => tx('输出打开，开始运行', 'Output on, running'), stop: (e) => !e.result ? tx('没有页面看着，已发出停止', 'No page is watching, so a stop was sent') : tx(`发出停止，设备回答 ${e.result}`, `Stop sent, the device answered ${e.result}`),
  ended: () => tx('这次运行结束', 'The run ended'), kept: () => tx('故障前后的波形已存进记录', 'The waveform around the fault was kept in the records'), 'start-refused': (e) => tx(`没能启动：${e.result}`, `Did not start: ${e.result}`), fault: (e) => tx(`故障：${e.faults.map(faultName).join('、')}`, `Fault: ${e.faults.map(faultName).join(', ')}`), 'fault-cleared': () => tx('故障已清除', 'Fault cleared'),
  updating: (e) => tx(`开始换成固件 ${e.to.firmware}（${e.to.build}）`, `Changing to firmware ${e.to.firmware} (${e.to.build})`), updated: (e) => tx(`固件 ${e.to.firmware} 装好了`, `Firmware ${e.to.firmware} is in`), 'update-failed': (e) => tx(`固件没有换成：${refusalText({ reason: e.why })}`, `The firmware was not changed: ${refusalText({ reason: e.why })}`),
  saved: () => tx('参数已保存到设备', 'Parameters saved to the device'), calibrating: () => tx('开始标定', 'Calibration started'), calibrated: () => tx('标定完成', 'Calibration finished'), 'calibration-failed': (e) => tx(`标定没有成功：${e.failure}`, `Calibration failed: ${e.failure}`), proposed: () => tx('收到一份提案', 'A proposal arrived'), 'record-failed': () => tx('记录没有写进硬盘', 'The record could not be written to disk'),
};

/** Where output came on and went off, for any waveform on the device's clock. */
export const marksOf = (app) => app.client.journal.filter((e) => e.t !== null && e.generation === app.client.generation && (e.text === 'running' || e.text === 'stop'))
  .map((e) => ({ t: e.t, text: e.text === 'running' ? tx('开始', 'start') : tx('停止', 'stop') }));

export class Diagnose {
  constructor(app) {
    this.app = app;
    this.filter = 'events';
    this.head = h('div', { className: 'verdict' });
    this.scope = new Scope({ window: 2, colours: () => app.colours, lanes: () => { const at = app.state?.fault?.target ?? app.state?.run?.target; return lanesFor(at?.mode ?? app.state?.status?.mode ?? 'velocity', app.client.columns, at?.mode === 'velocity' ? at.values[0] : 0); } });
    this.log = h('div', { className: 'log' });
    this.node = h('div', { className: 'diagnose' }, this.head, this.scope.node, this.log);
  }

  enter() {
    const { fault } = this.app.state ?? {};
    this.frozen = null;
    if (fault) { this.scope.window = 1; this.scope.end = fault.t + 0.25; this.scope.mark = null; } else { this.scope.end = null; this.scope.window = 5; }
  }

  show() {
    const { app } = this;
    const s = app.state;
    const { fault } = s ?? {};
    if (fault && this.scope.live) this.enter();
    if (!fault && this.had) this.enter();
    this.had = Boolean(fault);
    fill(this.head, !app.open ? this.closed() : fault ? this.fault(s, fault) : this.healthy(s));
    fill(this.log, this.messages());
    this.live();
  }

  closed() {
    return [h('h1', {}, tx('接上电机后，这里看保护余量和通信。', 'With a motor connected, this shows the margin to every trip and the messages.')), h('div', { className: 'row' }, h('button', { className: 'main', 'data-key': 'fix', onclick: () => this.app.go('connect') }, tx('去连接', 'Connect')))];
  }

  fault(s, f) {
    const { app } = this;
    const snap = f.snapshot;
    const clears = canClear(s.status.faults);
    const after = app.faults.filter((x) => !f.faults.includes(x));
    return [
      h('h1', { className: 'hot' }, f.faults.map(faultName).join(tx('、', ', '))),
      h('p', { className: 'help' }, faultHelp(f.faults[0])),
      h('dl', { className: 'facts' }, [
        [tx('当时在做', 'It was doing'), f.target ? targetText(f.target.mode, f.target.values) : tx('没有在运行', 'nothing')],
        ...(snap ? [
          [app.values['gear-ratio'] > 1 ? tx('当时转子转速', 'Rotor speed then') : tx('当时转速', 'Speed then'), tx(`${num(snap.speed, 1)} rad/s，指令 ${num(snap.speedRef, 1)}`, `${num(snap.speed, 1)} rad/s, commanded ${num(snap.speedRef, 1)}`)],
          [tx('当时电流', 'Current then'), tx(`q 轴 ${num(snap.iq, 2)} A，单相峰值 ${num(snap.phasePeak, 2)} A`, `q ${num(snap.iq, 2)} A, phase peak ${num(snap.phasePeak, 2)} A`)],
          [tx('当时电压', 'Bus then'), `${num(snap.bus, 1)} V`],
        ] : [[tx('关断快照', 'Trip snapshot'), tx('这类故障固件不保存', 'The firmware keeps none for this kind')]]),
        after.length ? [tx('随后又出现', 'Then also'), after.map(faultName).join(tx('、', ', '))] : [tx('固件代码', 'Firmware code'), f.faults.join(', ')],
      ].map(([name, text]) => [h('dt', {}, name), h('dd', {}, text)])),
      h('div', { className: 'row' },
        clears ? h('button', { className: 'main', 'data-key': 'clear', disabled: app.pending.has('clear'), onclick: () => app.ask('clear') }, tx('清除故障', 'Clear the fault')) : null,
        h('button', { className: clears ? '' : 'main', 'data-key': 'restart', disabled: app.pending.has('restart'), onclick: () => app.ask('restart') }, tx('重启设备', 'Restart the device')),
        f.record ? h('button', { 'data-key': 'evidence', onclick: () => app.go('records', f.record) }, tx('看这次的完整记录', 'See the full record')) : null),
      h('p', { className: 'aside' }, clears ? tx('原因消失后才清得掉。清除后电机不会自己接着转。', 'It clears only once the cause is gone. The motor does not resume by itself.') : tx('这类故障固件不允许清除，只能重启。没保存的参数会丢。', 'The firmware does not let this one be cleared; it takes a restart. Unsaved parameters are lost.')),
    ];
  }

  /** How close the last minute came to each trip. */
  healthy() {
    const { app } = this;
    const size = (value) => (value === null ? tx('没有读数', 'no reading') : plain(Number(value.toPrecision(3))));
    return [
      h('h1', {}, tx('没有故障。', 'No fault.')),
      h('table', { className: 'trips' },
        h('thead', {}, h('tr', {}, ['', tx('一分钟内最高', 'Highest in a minute'), tx('超过就关断', 'Trips above'), ''].map((name) => h('th', { scope: 'col' }, name)))),
        h('tbody', {}, margins(app.values, app.client.rows, app.client.columns, app.now).map((m) => h('tr', {}, h('th', { scope: 'row' }, m.name), h('td', {}, m.off ? m.off : h('b', {}, size(m.peak ?? m.now))), h('td', {}, size(m.trip)), h('td', {}, m.unit))))),
    ];
  }

  messages() {
    const { app } = this;
    const all = app.client.journal;
    const list = all.filter((e) => (this.filter === 'events' ? e.kind === 'event' || e.kind === 'lost' : e.kind !== 'event')).slice(-120).reverse();
    return [
      h('div', { className: 'row' }, h('div', { className: 'segments', role: 'group', 'aria-label': tx('看什么', 'Show') }, [['events', tx('发生过什么', 'What happened')], ['wire', tx('通信报文', 'Messages')]].map(([id, name]) => h('button', { 'data-key': `log-${id}`, 'aria-pressed': String(this.filter === id), onclick: () => { this.filter = id; app.show(); } }, name))),
        h('button', { className: 'quiet', 'data-key': 'export-log', disabled: !all.length, onclick: () => this.exportLog() }, tx('导出诊断包', 'Export for diagnosis'))),
      list.length ? h('ol', { className: this.filter }, list.map((e) => h('li', { 'data-t': e.t ?? '', className: e.text === 'fault' || e.kind === 'lost' ? 'hot' : '' },
        h('time', {}, clockText(e.at)), e.kind === 'event' ? h('span', {}, EVENTS[e.text]?.(e) ?? e.text) : [h('span', {}, e.kind === 'out' ? tx('发出', 'sent') : e.kind === 'in' ? tx('收到', 'received') : tx('没有回答', 'no answer')), h('span', {}, e.text), h('span', {}, e.result ?? ''), h('code', { title: e.hex }, e.hex ?? '')]))) : h('p', { className: 'aside' }, tx('还没有内容', 'Nothing yet')),
      this.filter === 'wire' ? h('p', { className: 'aside' }, tx('重复的读数和心跳不列在这里。故障前最后 60 帧会原样存进记录。', 'Repeated readings and heartbeats are left out. The last 60 frames before a fault go into its record as they were.')) : null,
    ];
  }

  async exportLog() {
    const { app } = this;
    const { journal, frames } = await (await fetch('/api/journal')).json();
    const { proposal, ...state } = app.state;
    app.take(`falcon-diagnosis-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}.json`, JSON.stringify({
      schema: 'falcon.diagnosis/1', source: state.source?.kind === 'virtual' ? 'Virtual motor. Not evidence about hardware.' : 'device', language: getLocale(), state, journal, frames,
      columns: app.client.start.columns, rows: app.client.rows.slice(-4000),
    }, null, 1), 'application/json');
  }

  live() {
    const { app } = this;
    // Its numbers are the ones on the left, and change with them.
    if (app.read !== this.counted && !app.state?.fault && this.head.querySelector('.trips')) { this.counted = app.read; fill(this.head, this.healthy()); }
    const { rows } = app.client;
    const { fault } = app.state ?? {};
    // While a fault stands, its moment stays in view even as readings go on.
    if (fault?.t && !this.frozen && rows.length && rows.at(-1)[0] > fault.t + 1.5) this.frozen = rows.slice(from(rows, fault.t - 12), from(rows, fault.t + 1.5));
    if (!fault) this.frozen = null;
    const shown = this.frozen ?? rows;
    this.scope.node.classList.toggle('empty', !shown.length);
    this.scope.node.dataset.empty = tx('接上电机后这里显示波形', 'Waveforms appear once a motor is connected');
    const events = marksOf(app);
    if (fault?.t) events.push({ t: fault.t, text: tx('关断', 'trip'), hazard: true });
    this.scope.draw(shown, { events, read: app.read, ...(fault?.t ? { zero: fault.t } : { stream: app.client.generation }) });
  }
}
