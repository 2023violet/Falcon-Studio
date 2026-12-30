/** What never leaves the screen: the motor with its STOP on the left, the six places along the top. */
import { fill, h } from '../core/dom.js';
import { margins } from '../core/margins.js';
import { BANDS } from '../core/step.js';
import { getLocale, num, plain, turned, tx } from '../core/text.js';
import { DEG, faultName } from '../core/words.js';
import { measured, unused } from '../views/calibrate.js';
import { drawRotor } from './rotor.js';

const TYPING = 'input[type="text"], textarea';

export class Frame {
  constructor(app) {
    this.app = app;
    this.rotor = h('canvas', { className: 'rotor', role: 'img' });
    // The one place that says how the output stands; read aloud whenever it changes.
    this.word = h('p', { className: 'word', role: 'status' });
    this.hub = h('p', { className: 'hub' });
    this.figures = h('dl', { className: 'figures' });
    this.room = h('ul', { className: 'room' });
    this.about = h('div', { className: 'about' });
    this.news = h('p', { className: 'news', role: 'status' });
    this.tray = h('div', { className: 'tray' });
    this.stop = h('button', { className: 'stop', 'data-key': 'stop', onclick: () => app.stop() });
    this.motor = h('aside', { className: 'motor' },
      h('p', { className: 'mark' }, h('svg', { viewBox: '0 0 20 20', width: 18, height: 18, 'aria-hidden': 'true' }, h('circle', { cx: 10, cy: 10, r: 7, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6 })), 'Falcon Studio'),
      this.about, h('div', { className: 'dial' }, this.rotor, this.hub), this.word, this.figures, this.room, this.news, this.tray, this.stop);
    this.nav = h('nav');
    this.tools = h('div', { className: 'tools' });
    this.main = h('main', { id: 'main', tabIndex: -1 });
    this.node = h('div', { className: 'frame' }, this.motor, h('header', { className: 'bar' }, this.nav, this.tools), this.main, app.palette.node);
    addEventListener('keydown', (e) => this.key(e), true);
    addEventListener('resize', () => app.show());
  }

  key(e) {
    const { app } = this;
    // While something moves, the space bar stops it, wherever the focus is. Numbers contain no spaces.
    // The key that stopped it does nothing else until it is let go.
    if (e.key === ' ' && (app.moving || (this.stopping && e.repeat))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) { this.stopping = true; app.palette.close(); app.stop(); }
      return;
    }
    if (e.key === ' ') this.stopping = false;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.isComposing) {
      e.preventDefault();
      app.palette.open();
    } else if (e.altKey && /^[1-6]$/.test(e.key) && !e.target.matches(TYPING)) {
      e.preventDefault();
      app.go(this.places()[Number(e.key) - 1][0]);
    }
  }

  say(text, urgent = false) {
    // What stands beside it must not say otherwise, not even for one frame.
    this.live();
    this.news.textContent = text;
    this.news.className = urgent ? 'news on warn' : 'news on';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hush(), urgent ? 8000 : 4500);
  }

  /** Old news leaves the page altogether, for ears as well as eyes. */
  hush() { clearTimeout(this.timer); this.news.classList.remove('on'); this.news.textContent = ''; }

  /** Every other place says how it stands, so the row reads as the state of the whole job. */
  places() {
    const { app } = this;
    const s = app.state;
    const v = app.values;
    const { open } = app;
    // Said once, at the first place that needs it.
    const wait = '';
    const steps = Object.values(measured(v, s?.tables)).filter(Boolean).length;
    const idle = unused(v);
    const drafts = Object.keys(app.draft).length;
    const blocks = s?.ready[app.plan.mode] ?? [];
    return [
      ['connect', tx('连接', 'Connect'), app.client.host !== 'open' ? tx('主机没有回应', 'Host not answering') : { open: tx('已接上', 'Connected'), opening: tx('正在接', 'Connecting'), updating: tx('正在换固件', 'Changing firmware'), lost: tx('断开了', 'Lost'), closed: tx('没有接上', 'Not connected') }[s?.phase ?? 'closed'], s?.phase === 'lost'],
      ['calibrate', tx('标定', 'Calibrate'), app.bounds ? tx('真板上不做', 'Not with a board') : !open ? tx('先接上电机', 'Connect first') : s.calibration?.running ? tx('进行中', 'Running') : steps === 0 ? tx('还没做', 'Not done') : steps === 6 ? idle ? tx(`六步都有结果，${idle} 项没在用`, `6 of 6, ${idle} unused`) : tx('六步都有结果', '6 of 6') : tx(`做了 ${steps} 步，共 6 步`, `${steps} of 6`), false],
      ['run', tx('运行', 'Run'), !open ? wait : s.run?.kind === 'run' ? { starting: tx('正在启动', 'Starting'), stopping: tx('正在停', 'Stopping') }[s.run.phase] ?? tx('正在运行', 'Running') : s.run?.kind === 'rehearsal' ? tx('演练中', 'Rehearsing') : s.run ? tx('试动中', 'Trial running') : blocks.length ? { fault: tx('有故障', 'Fault'), calibrating: tx('标定中', 'Calibrating'), 'zero-pending': tx('准备中', 'Getting ready') }[blocks[0]] ?? tx('要先标定', 'Calibrate first') : tx('可以开始', 'Ready'), false],
      ['tune', tx('调试', 'Tune'), app.bounds ? tx('真板上不做', 'Not with a board') : !open ? wait : s.run?.kind === 'trial' ? tx('试动中', 'Trial running') : drafts ? tx(`${drafts} 处没写入`, `${drafts} not written`) : s.status?.dirty ? tx('有改动没保存', 'Changes not saved') : tx('没有未保存的', 'All saved'), false],
      ['diagnose', tx('诊断', 'Diagnose'), !open ? wait : s.status?.faults.length ? faultName(app.faults[0]) : tx('没有故障', 'No fault'), Boolean(open && s.status?.faults.length)],
      ['records', tx('记录', 'Records'), app.client.records.length ? tx(`${app.client.records.length} 次`, `${app.client.records.length} kept`) : tx('还没有', 'None yet'), false],
    ];
  }

  stateWord() {
    const { app } = this;
    const s = app.state;
    if (app.client.host === 'stranger') return [tx('工作台重新启动过，请用新的链接打开', 'The workbench was restarted. Open it with the new link'), true];
    if (app.client.host !== 'open') return [app.moving ? tx('主机没有回应，不知道电机停没停', 'Host not answering. The motor may still be on') : tx('主机没有回应', 'Host not answering'), true];
    if (s.unstopped && s.phase !== 'lost') return [tx('没有确认停下，断开电源', 'Not confirmed off. Cut the power'), true];
    if (!app.open) return [{ opening: tx('正在接', 'Connecting'), updating: tx('正在换固件，电机不通电', 'Changing firmware, motor off'), lost: tx('连接断了，不知道电机停没停', 'Connection lost. The motor may still be on') }[s?.phase] ?? tx('没有接上电机', 'No motor connected'), s?.phase === 'lost'];
    if (s.status.state === 'fault') return [faultName(app.faults[0]), true];
    if (s.calibration?.state === 'WAITING') return [tx('等转子停稳，然后标定', 'Waiting for rest, then calibrating'), false];
    if (s.calibration?.running) return [tx('标定中，会转动', 'Calibrating, it will turn'), false];
    if (s.run?.kind === 'rehearsal') return [tx('演练中，电机不通电', 'Rehearsing with the motor off'), false];
    if (s.run?.phase === 'stopping') return [tx('正在停', 'Stopping'), false];
    if (s.run?.phase === 'starting') return [tx('正在启动', 'Starting'), false];
    if (s.status.state === 'running') return [tx('输出打开', 'Output on'), false];
    return [tx('输出关闭', 'Output off'), false];
  }

  show(view) {
    const { app } = this;
    const s = app.state;
    this.nav.setAttribute('aria-label', tx('工作区', 'Places'));
    fill(this.nav, this.places().map(([id, name, status, hot]) => h('button', { 'data-key': `go-${id}`, 'aria-current': app.view === id ? 'page' : null, className: !app.open && !['connect', 'records'].includes(id) ? 'dim' : '', onclick: () => app.go(id) }, h('b', {}, name), h('small', { className: hot ? 'hot' : '' }, status))));
    const dark = document.documentElement.dataset.theme === 'dark';
    fill(this.tools,
      h('button', { className: 'quiet', 'data-key': 'palette', onclick: () => app.palette.open(), title: 'Ctrl K' }, tx('查找', 'Find')),
      h('button', { className: 'quiet', 'data-key': 'theme', onclick: () => app.flipTheme() }, dark ? tx('换浅色', 'Go light') : tx('换深色', 'Go dark')),
      h('button', { className: 'quiet', 'data-key': 'language', onclick: () => app.switchLanguage(), lang: getLocale() === 'zh' ? 'en' : 'zh-CN' }, getLocale() === 'zh' ? 'English' : '中文'));
    const motor = app.client.start.motors.find((m) => m.id === s?.source?.motor);
    fill(this.about, s?.source && s.phase !== 'closed' ? s.source.kind === 'board' ? [h('p', { className: 'hot' }, tx('真实电机', 'Real motor')), h('p', {}, `Board1，${s.source.port}`)] : [h('p', {}, tx('虚拟电机', 'Virtual motor')), h('p', {}, s.source.motor === 'practice' ? tx('按真板的规矩练习', 'Practice, treated as a real board') : getLocale() === 'zh' ? motor?.zh : motor?.en)] : null);
    const { proposal } = s ?? {};
    fill(this.tray, proposal ? h('button', { className: 'offer', 'data-key': 'offer', onclick: () => app.go('tune') }, tx('Agent 提了一份提案', 'An agent made a proposal')) : null);
    // It can always be pressed while there is a motor: if it cannot get through, it says so.
    this.stop.disabled = !['open', 'opening'].includes(s?.phase);
    this.stop.classList.toggle('hot', app.moving);
    this.word.classList.toggle('on', app.moving);
    fill(this.stop, h('b', {}, tx('停止', 'Stop')), app.moving ? h('small', {}, tx('空格键', 'space bar')) : null);
    if (this.placed !== view) {
      this.main.replaceChildren(view);
      this.main.scrollTop = 0;
      this.placed = view;
    }
    this.motor.setAttribute('aria-label', tx('这台电机', 'This motor'));
    this.printed = null;
  }

  live() {
    const { app } = this;
    const c = app.client.columns;
    const row = app.now;
    const v = app.values;
    const [word, hot] = this.stateWord();
    if (this.word.textContent !== word) { this.word.textContent = word; this.printed = null; }
    this.word.classList.toggle('hot', hot);
    const mode = app.shownMode;
    const angular = mode === 'position' || mode === 'impedance';
    const target = app.state?.run?.target;
    const aim = target && target.mode === mode ? target.values[mode === 'current' ? 1 : 0] : null;
    const position = row?.[c.position] ?? null;
    if (position !== null) this.last = { position, generation: app.client.generation };
    const known = position ?? (app.open && this.last?.generation === app.client.generation ? this.last.position : null);
    const error = mode === 'position' && aim !== null && position !== null ? (position - aim) * DEG : 0;
    drawRotor(this.rotor, {
      angle: known, old: position === null, speed: row?.[c.velocity] ?? 0, target: angular && row ? aim : null,
      off: Math.abs(error) > BANDS.position() ? (error > 0 ? 'fast' : 'slow') : null, polePairs: v['commutation-valid'] ? v['pole-pairs'] : null,
    });
    // The numbers come from one reading, the same one the waveforms print beside their names.
    const { read } = app;
    if (read && read === this.printed) return;
    this.printed = read;
    this.rotor.setAttribute('aria-label', known === null ? tx('转子，角度未知', 'Rotor, angle unknown') : tx(`转子在 ${turned(known * DEG).angle}${position === null ? '，这是最后一次读数' : ''}`, `Rotor at ${turned(known * DEG).angle}${position === null ? ', its last reading' : ''}`));

    const at = (name) => read?.[c[name]] ?? null;
    const none = tx('没有读数', 'no reading');
    const speed = at('velocity') === null ? null : { value: num(at('velocity'), 2), unit: 'rad/s' };
    // With the output off the firmware measures no current; that is not a reading gone missing.
    const amps = at('iq') === null ? (read ? { value: tx('不测', 'off'), unit: '' } : null) : { value: num(at('iq'), 3), unit: 'A' };
    const placed = at('position') === null ? null : turned(at('position') * DEG);
    const angle = placed && { value: placed.angle, unit: placed.turns };
    const main = { current: amps, velocity: speed, position: angle, impedance: angle }[mode];
    const wanted = aim === null ? null : angular ? turned(aim * DEG) : null;
    const goal = aim === null ? '' : `${tx('目标', 'target')} ${wanted ? `${wanted.angle} ${wanted.turns}` : plain(Number(aim.toFixed(3)))}`;
    this.hub.replaceChildren(...(main ? [h(main === amps && at('iq') === null ? 'span' : 'b', {}, main === amps && at('iq') === null ? tx('输出关着，不测电流', 'off, no current read') : main.value), h('span', {}, main.unit), h('small', {}, goal)] : [h('span', {}, app.open ? none : '')]));
    const names = { speed: tx('转速', 'Speed'), angle: tx('位置', 'Position'), amps: tx('电流', 'Current') };
    const first = { current: 'amps', velocity: 'speed', position: 'angle', impedance: 'angle' }[mode];
    const values = { speed, angle, amps };
    const line = (id) => { const seen = values[id]; const own = id === first ? 'own' : ''; return [h('dt', { className: own }, names[id]), h('dd', { className: own }, seen ? [h('b', {}, seen.value), ` ${seen.unit}`] : none)]; };
    // The first is what stands in the rotor; it is shown here only where the rotor is too small to hold it.
    this.figures.replaceChildren(...(app.open ? [first, ...['speed', 'angle', 'amps'].filter((id) => id !== first)].flatMap(line) : []));
    fill(this.room, app.open ? [h('li', { className: 'title' }, tx('一分钟内最高 / 超过就关断', 'Highest in a minute / trips above')), margins(v, app.client.rows, c, row).map((m) => {
      const most = m.peak ?? m.now;
      return h('li', {}, h('span', {}, m.name), h('span', {}, m.off ? m.off : [most === null ? none : h('b', {}, plain(Number(most.toPrecision(3)))), ` / ${plain(Number(m.trip.toPrecision(3)))} ${m.id === 'heat' ? tx('倍', '×') : m.unit}`]),
        m.off ? null : h('span', { className: 'margin', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.min(100, ((m.now ?? 0) / m.trip) * 100)}%` }), most ? h('u', { style: `left:${Math.min(100, (most / m.trip) * 100)}%` }) : null));
    })] : null);
  }
}
