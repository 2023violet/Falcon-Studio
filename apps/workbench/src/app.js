/** Ties the six places to one motor. What is true comes from the host; what is planned lives here. */
import { installActions } from './core/actions.js';
import { readPrefs, writePrefs } from './core/keep.js';
import { getLocale, setLocale, tx } from './core/text.js';
import { h, fill } from './core/dom.js';
import { DEG, ENDINGS, HALTS, refusalText } from './core/words.js';
import { decode } from './data/recordings.js';
import { Frame } from './ui/frame.js';
import { Palette } from './ui/palette.js';
import { palette } from './ui/ring.js';
import { Calibrate } from './views/calibrate.js';
import { Connect } from './views/connect.js';
import { Diagnose } from './views/diagnose.js';
import { Records } from './views/records.js';
import { Run } from './views/run.js';
import { Tune } from './views/tune.js';

export class App {
  constructor(root, client, recordings, parameters) {
    this.client = client;
    this.table = parameters.parameters;
    this.byName = Object.fromEntries(this.table.map((p) => [p.name, p]));
    this.board = decode(recordings);
    const prefs = readPrefs();
    setLocale(prefs.locale ?? 'zh');
    this.view = 'connect';
    this.source = { motor: '2804', event: 'none', after: 20 };
    this.plan = { mode: 'velocity', current: [0, 0.05], velocity: [5], seconds: 3, position: [90 / DEG], impedance: [0, 0, 0.02, 0.0003, 0] };
    this.draft = {};
    this.trial = { loop: 'velocity', current: 0.3, velocity: 8, position: 90 / DEG, from: 0, length: null, seen: { current: null, velocity: null, position: null }, against: { current: null, velocity: null, position: null } };
    this.pending = new Set();
    this.setTheme(prefs.theme ?? 'auto', false);
    this.views = { connect: new Connect(this), calibrate: new Calibrate(this), run: new Run(this), tune: new Tune(this), diagnose: new Diagnose(this), records: new Records(this) };
    this.barred = h('div', { className: 'page' });
    this.palette = new Palette(this);
    this.frame = new Frame(this);
    root.append(this.frame.node);
    this.actions = installActions(this);
    if (this.state?.phase === 'open') this.view = 'run';
    client.on((kind, detail) => this.heard(kind, detail));
    addEventListener('pointerdown', (e) => { this.pressed = Boolean(e.target.closest?.('button')); }, true);
    // The click comes right after the release; what waited is drawn after that.
    const released = () => setTimeout(() => { this.pressed = false; if (this.owed) { this.owed = false; this.show(); } });
    for (const kind of ['pointerup', 'pointercancel']) addEventListener(kind, released, true);
    addEventListener('blur', released);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.setTheme(this.theme));
    this.draw();
    // Readings that stop coming must stop being shown.
    setInterval(() => { if (!this.now) { this.frame.live(); this.views[this.view].live?.(); } }, 250);
  }

  get state() { return this.client.state; }
  get values() { return this.state?.values ?? {}; }
  get open() { return this.client.host === 'open' && this.state?.phase === 'open'; }
  /** The newest reading, unless it is too old to call present. */
  get now() { return this.open && performance.now() - this.client.heardAt < 400 ? this.client.rows.at(-1) ?? null : null; }
  /** The reading whose numbers are printed: the newest, but changed no faster than an eye can read. */
  get read() {
    const { now } = this;
    if (now && this.readRow && performance.now() - this.readAt < 120 && this.readOf === this.client.generation) return this.readRow;
    this.readAt = performance.now();
    this.readOf = this.client.generation;
    return this.readRow = now;
  }
  /** What a real board is held to; null for a virtual motor that is not treated as one. */
  get bounds() { return this.open ? this.state.board : null; }
  /** What the motor is being asked for; at rest, what this page is about to ask for. */
  get shownMode() { return this.state?.run?.mode ?? (this.view === 'tune' ? this.trial.loop : this.view === 'run' ? this.plan.mode : 'velocity'); }
  /** What tripped first, then whatever followed from it. */
  get faults() { return this.open ? [...new Set([...(this.state.fault?.faults ?? []), ...this.state.status.faults])] : []; }
  /** Whether anything moves or may; when the host falls silent, as it last was. */
  get moving() {
    const s = this.state;
    return s?.phase === 'open' && (Boolean(s.run) || Boolean(s.calibration?.running) || s.status?.state === 'running' || s.status?.state === 'ready');
  }

  // ── What the interface can ask for ─────────────────────────────────────────

  async ask(action, args) {
    if (this.pending.has(action) && action !== 'stop') return { ok: false, reason: 'busy' };
    this.pending.add(action);
    this.show();
    const answer = await this.client.do(action, args);
    this.pending.delete(action);
    if (!answer.ok && answer.reason !== 'partly' && answer.reason !== 'stopped') this.frame.say(refusalText(answer), true);
    this.show();
    return answer;
  }

  go(view, detail) {
    this.view = view;
    this.frame.hush();
    this.views[view].enter?.(detail);
    this.show();
  }

  async connect(source = this.source) {
    const answer = await this.ask('connect', source);
    if (!answer.ok) return;
    this.views.calibrate.traces = {};
    if (this.moving) this.frame.say(tx('已接上。注意：它正在动', 'Connected. Careful: it is moving'), true);
    else this.frame.say(tx('已接上，电机没有动', 'Connected. The motor has not moved'));
  }

  setMode(mode) {
    if (this.moving) return;
    this.plan = { ...this.plan, mode };
    this.show();
  }

  /** Plans a target, or moves the one in force while a run goes on. */
  aim(values, commit = true) {
    const { mode } = this.plan;
    const { run } = this.state ?? {};
    this.plan = { ...this.plan, [mode]: values };
    if (run?.kind === 'run' && run.mode === mode && run.phase === 'running') {
      this.wanted = values;
      if (!this.sending) this.send();
    } else if (commit) this.show();
    this.views.run.live();
  }

  /** One change on its way at a time; only the newest wish follows. */
  async send() {
    this.sending = true;
    while (this.wanted) {
      const values = this.wanted;
      this.wanted = null;
      const answer = await this.client.do('target', { values });
      if (!answer.ok) { this.wanted = null; this.frame.say(refusalText(answer), true); break; }
      await new Promise((done) => setTimeout(done, 40));
    }
    this.sending = false;
    this.show();
  }

  start() { this.frame.hush(); return this.ask('start', { mode: this.plan.mode, values: this.plan[this.plan.mode], ...(this.bounds ? { seconds: this.plan.seconds } : {}) }); }

  rehearse() { this.frame.hush(); return this.ask('rehearse'); }

  async stop() {
    this.wanted = null;
    // Silence is an answer too, and the person must not have to wait for it.
    const doubt = setTimeout(() => this.frame.say(tx('还没有确认停下。不放心就直接断电', 'Not confirmed yet. If in doubt, cut the power'), true), 700);
    const answer = await this.ask('stop');
    clearTimeout(doubt);
    if (answer.reason === 'closed') this.frame.say(tx('连接已经断开，不知道电机停没停。请直接断电', 'The connection is gone and the motor may still be on. Cut the power'), true);
    if (answer.reason === 'host-gone') this.frame.say(tx('停止没有送到电机，请直接断电', 'The stop did not reach the motor. Cut the power'), true);
    if (!answer.ok) return;
    // The answer can overtake the state it is about; the two are shown together.
    for (let i = 0; this.moving && i < 50; i += 1) await new Promise((go) => setTimeout(go, 10));
    if (!this.moving) this.frame.say(tx('设备确认输出已关闭', 'The device confirms the output is off'));
  }

  edit(name, value) {
    if (value === null || value === this.values[name]) delete this.draft[name];
    else this.draft[name] = value;
    this.outcome = null;
    this.show();
  }

  async write() {
    const answer = await this.ask('write', { changes: { ...this.draft } });
    this.outcome = answer.outcome ?? null;
    // A line leaves the draft only when the device read the value back.
    for (const line of answer.outcome ?? []) if (line.ok) delete this.draft[line.name];
    if (answer.ok) this.frame.say(tx('已写入并读回核对，设备正在用。还没有保存', 'Written and read back. The device uses it now, but has not saved it'));
    this.show();
  }

  async save() {
    const answer = await this.ask('save');
    if (answer.ok) this.frame.say(tx('已保存，重启后仍然有效', 'Saved. It will survive a restart'));
  }

  async tryOnce() {
    const { loop } = this.trial;
    this.frame.hush();
    const answer = await this.ask('trial', { loop, value: this.trial[loop], from: loop === 'velocity' ? this.trial.from : 0, length: loop === 'current' ? null : this.trial.length });
    if (!answer.ok) return;
    await this.recorded(answer.id);
    const { seen, against } = this.trial;
    // The trial looked at so far becomes the one to compare with.
    against[loop] = seen[loop] ?? this.client.records.findLast((r) => r.id !== answer.id && r.kind === 'trial' && r.loop === loop && r.ending === 'finished' && r.source?.motor === this.state?.source?.motor)?.id ?? null;
    seen[loop] = answer.id;
    this.show();
  }

  recorded(id) {
    if (this.client.records.some((r) => r.id === id)) return null;
    return new Promise((done) => {
      const listen = (kind, head) => { if (kind === 'record' && head.id === id) { this.client.listeners.delete(listen); done(); } };
      this.client.on(listen);
    });
  }

  takeProposal() {
    const { proposal } = this.state;
    this.draft = { ...this.draft, ...proposal.changes };
    if (proposal.trial) { this.trial.loop = proposal.trial.loop; this.trial[proposal.trial.loop] = proposal.trial.value; }
    this.ask('settle', { id: proposal.id });
    this.go('tune');
  }

  setTheme(theme, redraw = true) {
    this.theme = theme;
    const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    this.colours = palette();
    if (redraw) { this.remember(); this.show(); }
  }

  flipTheme() { this.setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); }

  switchLanguage() {
    setLocale(getLocale() === 'zh' ? 'en' : 'zh');
    this.remember();
    this.show();
  }

  remember() { writePrefs({ theme: this.theme, locale: getLocale() }); }

  // ── Redraw ─────────────────────────────────────────────────────────────────

  heard(kind, detail) {
    if (kind === 'beat') return;
    if (kind === 'state') this.follow(detail);
    if (kind === 'samples') {
      this.frameWait ??= requestAnimationFrame(() => {
        this.frameWait = null;
        this.frame.live();
        this.views[this.view].live?.();
      });
      return;
    }
    if (kind === 'journal' && detail.text === 'halted') this.frame.say(tx(`${HALTS[detail.why]()}，正在停`, `${HALTS[detail.why]()}, stopping`), detail.why !== 'time-up');
    // A record comes once the device has reported its output off, or the connection has ended.
    if (kind === 'record' && detail.ending in HALTS && this.open && !this.state.unstopped) this.frame.say(ENDINGS[detail.ending](), detail.ending !== 'time-up');
    if (kind === 'state' && detail.fault && detail.fault.at !== this.faultSeen) {
      this.faultSeen = detail.fault.at;
      this.views.diagnose.enter();
    }
    this.show();
  }

  /** Keeps what this page plans in step with the motor it is meant for. */
  follow({ generation, run, source, board }) {
    if (board && this.slowFor !== generation) {
      // What was planned for a virtual motor is not what a board begins with.
      this.slowFor = generation;
      this.plan = { ...this.plan, mode: 'velocity', velocity: [3], seconds: 3 };
    }
    if (generation !== this.meant) {
      // Another connection is another motor, or the same one with its memory gone.
      const lost = Object.keys(this.draft).length;
      this.meant = generation;
      this.draft = {};
      this.outcome = null;
      if (lost) this.frame.say(tx(`重新接过，${lost} 处没写入的改动已经丢掉`, `Connected anew: ${lost} unwritten change${lost > 1 ? 's were' : ' was'} dropped`));
    }
    if (source?.id !== this.meantFor) {
      this.meantFor = source?.id;
      this.trial.seen = { current: null, velocity: null, position: null };
      this.trial.against = { current: null, velocity: null, position: null };
    }
    // Another window may have set or moved the target; what is shown and dragged from is the one in force.
    if (run?.kind === 'run' && run.phase !== 'stopping' && !this.sending && !this.wanted && !this.views.run.scope.grip) this.plan = { ...this.plan, mode: run.mode, [run.mode]: [...run.target.values] };
  }

  show() {
    if (this.waiting) return;
    // With the next frame; when the browser holds frames back, without one. What STOP says must not wait for the screen.
    const once = () => { cancelAnimationFrame(frame); clearTimeout(timer); this.waiting = false; this.draw(); };
    this.waiting = true;
    const frame = requestAnimationFrame(once);
    const timer = setTimeout(once, 100);
  }

  draw() {
    // A button under a finger stays the same button until it is let go, or the click would be lost.
    if (this.pressed) { this.owed = true; this.frame.live(); return; }
    if (this.bounds && ['calibrate', 'tune'].includes(this.view)) {
      fill(this.barred, h('h1', {}, tx('真板上不做这一页的事', 'Not with a real board')),
        h('p', {}, tx('现在只允许低速转动。标定、改参数和保存都关着，板子里存的东西不会变。', 'It may only turn slowly for now. Calibrating, changing and saving parameters are shut off, so nothing the board has stored changes.')),
        h('div', { className: 'row' }, h('button', { className: 'main', 'data-key': 'to-run', onclick: () => this.go('run') }, tx('去运行', 'Run it'))));
      this.frame.show(this.barred);
    } else {
      this.frame.show(this.views[this.view].node);
      this.views[this.view].show();
    }
    this.palette.refresh();
    this.frame.live();
  }
}
