/** Another firmware for the motor: choose a file, compare, put it in, see what came of it. Part of the connect page. */
import { h } from '../core/dom.js';
import { getLocale, tx } from '../core/text.js';
import { refusalText } from '../core/words.js';
import { englishName, NAMES } from '../data/parameter-names.js';

/** More than the chip has room for. Such a file is not even read. */
const FILE_MAX = 128 * 1024;

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const kind = (locked) => (locked ? tx('锁定版', 'locked') : tx('驱动版', 'drives the motor'));
const setting = (name) => ({ cogging: tx('齿槽表', 'the cogging table'), encoder: tx('编码器修正表', 'the encoder table') })[name] ?? tx(NAMES[name] ?? name, englishName(name));

export class Firmware {
  constructor(app) {
    this.app = app;
    this.file = null;
    this.picker = h('input', { type: 'file', accept: '.bin', hidden: true, 'data-key': 'firmware-file', onchange: () => this.read(this.picker.files[0]) });
  }

  /** Whether the motor asked for last waits for a firmware and can be given one here. */
  get waits() {
    const s = this.app.state;
    return s?.phase === 'closed' && Boolean(s.update?.erased) && s.source?.kind === 'virtual' && s.source.motor !== 'practice';
  }

  /** Brings its part of the page into sight. */
  show() { setTimeout(() => this.app.views.connect.node.querySelector('.firmware')?.scrollIntoView({ block: 'nearest' }), 150); }

  /** Whether its button is the one thing to do on the page. */
  get leads() { return Boolean(this.file?.image) && !this.file.same; }

  async read(file) {
    // The same file can be chosen again after it was built anew.
    this.picker.value = '';
    if (!file) return;
    this.file = { name: file.name };
    this.app.show();
    const reject = (answer) => { this.file = { name: file.name, refused: refusalText(answer) }; this.app.show(); };
    if (file.size > FILE_MAX) { reject({ reason: 'not-firmware' }); return; }
    const image = hex(new Uint8Array(await file.arrayBuffer()));
    const answer = await this.app.client.do('inspect', { image });
    if (!answer.ok) { reject(answer); return; }
    this.file = { name: file.name, image, ...answer, of: this.app.state?.generation };
    this.app.show();
  }

  async install() {
    const { app, file } = this;
    const { source } = app.state;
    app.frame.hush();
    // Only the button that says so puts in an older one.
    const answer = await app.ask('update', { image: file.image, older: file.older, ...(app.open ? {} : { source: { motor: source.motor, event: 'none', after: 20 } }) });
    // After a failure the same file is at hand for another try. The answer can overtake the state it is about.
    const { update } = app.state;
    if (answer.ok || (update && !update.running && !update.failure)) this.file = null;
    if (answer.ok) app.frame.say(tx('固件换好了，电机没有动', 'The firmware is in. The motor has not moved'));
    app.show();
  }

  choose() { return h('button', { 'data-key': 'firmware-choose', disabled: this.app.moving, onclick: () => this.picker.click() }, this.file ? tx('换一个文件', 'Choose another file') : tx('选固件文件', 'Choose a firmware file')); }

  /** What is in now beside what would be put in, and the one button that does it. */
  offer(device) {
    const { app, file } = this;
    if (!file) return h('div', { className: 'row' }, this.choose());
    if (file.refused) return [h('p', { className: 'warn', role: 'alert' }, tx(`${file.name} 不能装：${file.refused}`, `${file.name} cannot be put in. ${file.refused}`)), h('div', { className: 'row' }, this.choose())];
    if (!file.image) return h('p', { className: 'aside' }, tx('正在看这个文件', 'Looking at the file'));
    // It was compared with another connection, which may have been another motor.
    if (device && file.of !== app.state.generation) return [h('p', {}, tx('连接变过了，请再选一次文件。', 'The connection has changed. Choose the file again.')), h('div', { className: 'row' }, this.choose())];
    const line = (name, now, next) => h('tr', {}, h('th', { scope: 'row' }, name), device ? h('td', {}, now) : null, h('td', {}, next));
    return [
      h('table', { className: 'versions' },
        h('thead', {}, h('tr', {}, h('td', {}), device ? h('th', { scope: 'col' }, tx('现在的', 'In it now')) : null, h('th', { scope: 'col' }, file.name))),
        h('tbody', {}, line(tx('版本', 'Version'), device?.firmware, file.firmware), line(tx('构建号', 'Build'), device?.build ?? tx('没有', 'none'), file.build), line(tx('类型', 'Kind'), device && kind(device.locked), kind(file.locked)))),
      file.same ? h('p', {}, refusalText({ reason: 'same-firmware' })) : [
        file.older ? h('p', { className: 'warn' }, tx('这是更旧的版本，新版本里修好的问题会回来。', 'This one is older. Whatever the newer one mended comes back.')) : null,
        h('p', { className: 'aside' }, tx(`${device ? '先把参数和标定备份到这台电脑，再开始装。' : ''}装的时候不能取消；万一中途断了，再装一次就好。`, `${device ? 'Parameters and calibration are first kept on this computer. ' : ''}It cannot be cancelled halfway. Should it break off, it is simply put in again.`))],
      h('div', { className: 'row' },
        file.same ? null : h('button', { className: 'main', 'data-key': 'firmware-install', disabled: app.moving || app.pending.has('update'), onclick: () => this.install() }, file.older ? tx(`换成旧版本 ${file.firmware}`, `Go back to ${file.firmware}`) : tx(`装上 ${file.firmware}`, `Put in ${file.firmware}`)),
        this.choose(),
        h('button', { className: 'quiet', 'data-key': 'firmware-leave', onclick: () => { this.file = null; app.show(); } }, tx('不装了', 'Leave it'))),
    ];
  }

  /** On the page of a connected motor. */
  section(s) {
    const { update, device } = s;
    return h('section', { className: 'choices firmware' }, h('h2', {}, tx('换固件', 'Change the firmware')),
      update && !update.failure ? this.result(update) : h('p', { className: 'aside' }, tx('只收锁定版，它在真板上不让电机通电。换固件不会让电机转。', 'It takes locked firmware only, which on a real board never powers the motor. Changing it does not turn the motor.')),
      this.offer(device), this.picker);
  }

  result({ from, to, differs, kept }) {
    const now = tx(`刚换成 ${to.firmware}（构建 ${to.build}）`, `Now ${to.firmware} (build ${to.build})`);
    if (!from) return h('p', { role: 'status' }, `${now}${tx('。装之前没有可比的参数。', '. There was nothing to compare its parameters with.')}`);
    return [h('p', { role: 'status' }, tx(`${now}，原来是 ${from.firmware}。${differs?.length ? '' : '参数和标定逐项比过，和换之前一样。'}`, `${now}, was ${from.firmware}. ${differs?.length ? '' : 'Every parameter and the calibration were compared and are as before.'}`)),
      differs?.length ? h('p', { className: 'warn' }, tx(`有 ${differs.length} 项和换之前不一样：${differs.map((name) => setting(name)).join('、')}。`, `${differs.length} not as before: ${differs.map((name) => setting(name)).join(', ')}.`)) : null,
      h('p', { className: 'aside' }, tx('换之前的备份：', 'Kept from before: '), h('span', { className: 'path' }, kept))];
  }

  /** On the page of motors to choose from: how the last try ended, and another one if the motor needs it. */
  after(s) {
    const { update } = s ?? {};
    if (s?.phase !== 'closed' || !update) return null;
    const motor = this.app.client.start.motors.find((m) => m.id === s.source?.motor);
    const name = motor ? motor[getLocale()] : '';
    if (!update.failure) return h('p', { className: 'warn' }, tx(`${name}：固件换好了，但没有接上。`, `${name}: the firmware is in, but it could not be connected.`));
    const why = refusalText({ reason: update.failure, result: update.detail, detail: update.detail });
    if (!update.erased) return h('p', { className: 'warn' }, tx(`${name}：固件没有换，原来的还在。${why}。`, `${name}: the firmware was not changed; the old one is still there. ${why}.`));
    return h('section', { className: 'choices firmware' },
      h('h2', {}, tx(`${name}：在等一份固件`, `${name}: waiting for a firmware`)),
      h('p', { className: 'warn' }, `${why}${tx('。', '.')}`),
      h('p', {}, tx('它现在不能用，也不会动。装上一份固件就好。', 'It cannot be used and does not move. Put a firmware in and it works again.')),
      update.kept ? h('p', { className: 'aside' }, tx('换之前的备份：', 'Kept from before: '), h('span', { className: 'path' }, update.kept)) : null,
      this.waits ? [this.offer(null), this.picker] : null);
  }

  /** While it goes in. */
  progress({ update }) {
    const { sent, bytes, to } = update;
    const done = bytes ? sent / bytes : 0;
    return h('section', {},
      h('h1', {}, tx(`正在换成 ${to.firmware}`, `Changing to ${to.firmware}`)),
      h('div', { className: 'filling' },
        h('div', { className: 'bar-line', role: 'progressbar', 'aria-label': tx('装固件的进度', 'Progress of the firmware'), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(done * 100)) }, h('i', { style: `width:${done * 100}%` })),
        h('p', {}, !bytes ? tx('正在备份，让设备准备好', 'Keeping a copy and getting the device ready') : sent < bytes ? tx(`已写入 ${Math.floor(done * 100)}%`, `${Math.floor(done * 100)}% written`) : tx('写完了，设备正在核对并重新启动', 'All written. The device checks it and restarts')),
        h('p', { className: 'aside' }, tx('现在不能取消。先别关工作台，也别断电。', 'It cannot be cancelled now. Leave the workbench and the power on.'))));
  }
}
