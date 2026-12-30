/** Connect: which motor, and what it says about itself. */
import { fill, h } from '../core/dom.js';
import { getLocale, num, plain, tx } from '../core/text.js';
import { clockText, faultName, refusalText } from '../core/words.js';
import { choice, field } from '../ui/field.js';
import { Firmware } from './firmware.js';

export class Connect {
  constructor(app) {
    this.app = app;
    this.node = h('div', { className: 'page connect' });
    this.firmware = new Firmware(app);
  }

  show() {
    const { app } = this;
    const s = app.state;
    const busy = app.pending.has('connect') || s?.phase === 'opening';
    fill(this.node, app.open ? this.connected(s) : s?.phase === 'updating' ? this.firmware.progress(s) : this.choose(s, busy));
  }

  choose(s, busy) {
    const { app } = this;
    const { motors, events, simulator, board } = app.client.start;
    const zh = getLocale() === 'zh';
    const set = (part) => { app.source = { ...app.source, ...part }; app.show(); };
    const last = (id) => app.client.records.findLast((r) => r.source?.motor === id);
    return [
      h('h1', {}, tx('接哪一台？', 'Which motor?')),
      s?.unstopped || (s?.phase === 'lost' && s.source?.kind === 'board') ? h('p', { className: 'warn hot' }, tx('连接断开时没有看到电机停下。它收不到指令，应该已经自己停了；如果还在转，马上断开 12 V。', 'The motor was not seen to stop before the connection ended. Without commands it should have stopped by itself. If it still turns, cut the 12 V now.')) : null,
      s?.phase === 'lost' ? h('p', { className: 'warn' }, tx('刚才的连接断了。工作台不会自动重连，也不会接着转。', 'The last connection broke. The workbench neither reconnects nor resumes by itself.')) : null,
      simulator ? null : h('p', { className: 'warn' }, refusalText({ reason: 'no-simulator' })),
      this.firmware.after(s),
      h('section', { className: 'choices' }, h('h2', {}, tx('虚拟电机', 'Virtual motors')),
        h('p', { className: 'aside' }, tx('跑的是整套板子固件和真实的串口协议，和板子一样会记住保存过的参数。结果不能证明实物。', 'They run the complete board firmware over the real serial protocol and, like a board, remember what was saved. Their results prove nothing about hardware.')),
        h('ul', { className: 'devices' }, motors.map((m, i) => { const seen = last(m.id); const mine = busy && app.source.motor === m.id; return h('li', {},
          h('div', {}, h('b', {}, zh ? m.zh : m.en), h('p', {}, { '2804': tx('参数取自实测的 Board1', 'Modelled on what Board1 measured'), '2804-load': tx('同一台电机，惯量大十三倍', 'The same motor with thirteen times the inertia'), unknown: tx('参数陌生，练习从头标定', 'Nothing is known, to practise calibrating from scratch') }[m.id])),
          h('p', { className: 'aside' }, seen ? tx(`上次记录 ${clockText(seen.at)}`, `Last record ${clockText(seen.at)}`) : tx('还没有记录', 'No records yet')),
          h('button', { className: i || this.firmware.waits ? '' : 'main', 'data-key': `connect-${m.id}`, 'aria-label': tx(`接上 ${m.zh}`, `Connect ${m.en}`), disabled: busy || !simulator, onclick: () => { app.source = { ...app.source, motor: m.id }; app.connect(); } }, mine ? tx('正在接', 'Connecting') : tx('接上', 'Connect'))); })),
        h('p', { className: 'drill' }, tx('演练故障：', 'Practice fault: '), choice({ key: 'event', label: tx('演练哪种故障', 'Which fault to practise'), value: app.source.event, disabled: busy, options: events.map((e) => [e.id, e.id === 'none' ? tx('不演练', 'none') : zh ? e.zh : e.en]), commit: (event) => set({ event }) }),
          app.source.event === 'none' ? null : [tx('，接上 ', ', '), field({ key: 'after', label: tx('接上几秒后发生', 'Seconds after connecting'), value: app.source.after, min: 1, max: 600, disabled: busy, commit: (after) => set({ after }) }), tx(' 秒后发生', ' s after connecting')])),
      h('section', { className: 'choices' }, h('h2', {}, tx('真实电机', 'Real motors')),
        h('p', { className: 'aside' }, tx('只能低速转几秒，标定、改参数和保存都关着。接上时会核对板子和记下的是否一致。', 'A real motor may only turn slowly for a few seconds; calibrating, changing and saving parameters are shut off. On connecting, the board is compared with what was noted about it.')),
        h('ul', { className: 'devices' },
          board ? this.item({ key: 'board1', name: `Board1，${board}`, about: tx('真的板子和电机', 'The real board and motor'), side: tx('接上不会让它动', 'Connecting does not move it'), busy, off: busy, source: { motor: 'board1' }, main: true }) : null,
          this.item({ key: 'practice-locked', name: tx('练习：固件锁着的板子', 'Practice: a board with locked firmware'), about: tx('虚拟电机，按真板的规矩来，先做这个', 'A virtual motor treated as a real board. Do this one first'), side: tx('用的是“2804 空转子”，要先标定过', 'Uses the bare 2804, which must be calibrated'), busy, off: busy || !simulator, source: { motor: 'practice', locked: true } }),
          this.item({ key: 'practice', name: tx('练习：能转的板子', 'Practice: a board that can turn'), about: tx('同一台虚拟电机，会转', 'The same virtual motor, which turns'), side: '', busy, off: busy || !simulator, source: { motor: 'practice', locked: false } })),
        board ? null : h('p', { className: 'aside' }, tx('真的板子不会自己出现在这里：要在启动工作台时写明它的串口。', 'A real board never shows up here by itself: its serial port is named when the workbench is started.'))),
    ];
  }

  item({ key, name, about, side, busy, off, source, main }) {
    const { app } = this;
    const mine = busy && this.asked === key;
    return h('li', {}, h('div', {}, h('b', {}, name), h('p', {}, about)), h('p', { className: 'aside' }, side),
      h('button', { className: main ? 'main' : '', 'data-key': `connect-${key}`, 'aria-label': tx(`接上 ${name}`, `Connect ${name}`), disabled: off, onclick: () => { this.asked = key; app.connect(source); } }, mine ? tx('正在接', 'Connecting') : tx('接上', 'Connect')));
  }

  connected(s) {
    const { app } = this;
    const v = app.values;
    const { device, source, status, link } = s;
    const next = s.ready.velocity[0];
    const lead = this.firmware.leads ? '' : 'main';
    const store = ['', tx('空的', 'empty'), tx('开机时已载入', 'loaded at power-up'), tx('记录损坏，没有使用', 'damaged record, not used'), tx('属于别的配置，没有使用', 'for another configuration, not used'), tx('有数值不合格，没有使用', 'held a refused value, not used'), tx('读写出错', 'read error')][v['store-state']] ?? tx('没有存储', 'no storage');
    const widened = this.app.client.journal.some((e) => e.text === 'lease' && e.generation === this.app.client.generation && e.us === v['command-lease-us']);
    const facts = [
      [tx('固件', 'Firmware'), `${device.firmware}${device.build ? tx(`，构建 ${device.build}`, `, build ${device.build}`) : ''}${source.commit ? tx(`，源码 ${source.commit}${source.uncommitted ? '，带未提交改动' : ''}`, `, source ${source.commit}${source.uncommitted ? ' with uncommitted changes' : ''}`) : ''}`],
      [tx('参数表', 'Parameter table'), tx(`${device.parameterTable}，与工作台一致`, `${device.parameterTable}, same as the workbench’s`)],
      [tx('功率输出', 'Power output'), source.kind === 'virtual' ? app.bounds ? app.bounds.locked ? tx('没有实物，扮成锁着的板子', 'No hardware, playing a locked board') : tx('没有实物，扮成能转的板子', 'No hardware, playing a board that can turn') : tx('没有实物，只驱动虚拟电机', 'No hardware. It drives the virtual motor only') : device.locked ? tx('锁着', 'locked') : tx('可用', 'available')],
      [tx('存储', 'Storage'), store],
      [tx('换相参数', 'Commutation'), v['commutation-valid'] ? tx(`${v['pole-pairs']} 对极，零位 ${num(v['electrical-offset'], 3)} rad`, `${v['pole-pairs']} pole pairs, zero at ${num(v['electrical-offset'], 3)} rad`) : tx('还不知道', 'unknown')],
      [tx('电流零点', 'Current zero'), v['adc-zero-state'] === 1 ? tx('这次开机已测', 'measured since power-up') : v['adc-zero-state'] === 2 ? tx('没测成，设备会再试', 'refused; the device tries again') : tx('还没测', 'not measured yet')],
      [tx('读数', 'Readings'), this.rate()],
      [tx('通信', 'Link'), link.damaged + link.unanswered + status.crcErrors + status.droppedFrames + status.receiveLosses === 0 ? tx('没有丢失和损坏', 'nothing lost or damaged') : tx(`损坏 ${link.damaged + status.crcErrors}，没回答 ${link.unanswered}，设备丢弃 ${status.droppedFrames + status.receiveLosses}`, `${link.damaged + status.crcErrors} damaged, ${link.unanswered} unanswered, ${status.droppedFrames + status.receiveLosses} dropped by the device`)],
      app.bounds && link.commands ? [tx('指令节奏', 'Commands'), tx(`发了 ${link.commands} 条，两条之间最长 ${num(link.longestMs, 1)} ms`, `${link.commands} sent, at most ${num(link.longestMs, 1)} ms apart`)] : null,
      [tx('失联保护', 'If this computer stalls'), tx(`${plain(v['command-lease-us'] / 1000)} ms 收不到指令，电机自动停${(s.stored?.['command-lease-us'] ?? v['command-lease-us']) !== v['command-lease-us'] ? `。设备里存的是 ${plain(s.stored['command-lease-us'] / 1000)} ms${widened ? '，运行时由主机放宽' : ''}` : ''}`, `without a command for ${plain(v['command-lease-us'] / 1000)} ms the motor stops by itself${(s.stored?.['command-lease-us'] ?? v['command-lease-us']) !== v['command-lease-us'] ? `. The device has ${plain(s.stored['command-lease-us'] / 1000)} ms stored${widened ? '; the host widens it to drive the motor' : ''}` : ''}`)],
    ].filter(Boolean);
    return [h('section', {},
      h('h1', {}, status.faults.length ? tx(`接上了，但有故障：${faultName(app.faults[0])}。`, `Connected, with a fault: ${faultName(app.faults[0])}.`) : next ? tx(`接上了，还不能转：${refusalText({ reason: next })}。`, `Connected, but it cannot turn yet. ${refusalText({ reason: next })}.`) : app.bounds?.locked ? tx('接上了。固件锁着，电机动不了，可以演练。', 'Connected. The firmware is locked, so the motor cannot move. You can rehearse.') : tx('接上了，可以运行。', 'Connected and ready to run.')),
      h('div', { className: 'row' },
        status.faults.length ? h('button', { className: lead, 'data-key': 'next', onclick: () => app.go('diagnose') }, tx('去看故障', 'Look at the fault'))
          : next === 'zero-pending' ? null
            : next ? h('button', { className: lead, 'data-key': 'next', onclick: () => app.go('calibrate') }, tx('去标定', 'Calibrate')) : h('button', { className: lead, 'data-key': 'next', onclick: () => app.go('run') }, tx('去运行', 'Run it')),
        app.bounds ? null : h('button', { 'data-key': 'restart', disabled: app.moving || app.pending.has('restart'), onclick: () => app.ask('restart') }, tx('重启设备', 'Restart the device')),
        h('button', { 'data-key': 'disconnect', onclick: () => app.ask('disconnect') }, tx('断开连接', 'Disconnect'))),
      h('dl', { className: 'facts' }, facts.map(([name, text]) => [h('dt', {}, name), h('dd', {}, text)]))),
    source.kind === 'virtual' && !app.bounds ? this.firmware.section(s) : null];
  }

  rate() {
    const rows = this.app.client.rows.slice(-400);
    if (rows.length < 50) return tx('正在计数', 'counting');
    const hz = (rows.length - 1) / (rows.at(-1)[0] - rows[0][0]);
    return tx(`每秒约 ${Math.round(hz / 10) * 10} 次，时间是设备自己的时钟`, `about ${Math.round(hz / 10) * 10} per second, on the device’s own clock`);
  }
}
