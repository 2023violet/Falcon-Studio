/**
 * The motor's session, which runs in a process of its own (crates/falcon, `falcon host`): there, what
 * keeps a motor turning does not wait for this process or for the page. This is only its other end:
 * it passes requests on, keeps the latest state at hand, and says several times a second that somebody
 * still watches. When it no longer does, the motor is stopped there; when this process ends, too.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const COLUMNS = ['t', 'velocity', 'position', 'iq', 'iqTarget', 'id', 'idTarget', 'command', 'rotor', 'mode'];
const CRATE = fileURLToPath(new URL('../../../crates/falcon/', import.meta.url));
const PROGRAM = `${CRATE}target/release/falcon${process.platform === 'win32' ? '.exe' : ''}`;
const WATCH_MS = 200;
const WINDOW_S = 120;
const JOURNAL_MAX = 600;
const FRAMES_MAX = 120;

/** Brings the program up to date with its source. Returns what went wrong, or null. */
export function build() {
  const cargo = spawnSync('cargo', ['build', '--release', '--locked', '--manifest-path', `${CRATE}Cargo.toml`], { encoding: 'utf8', windowsHide: true });
  if (cargo.error) return existsSync(PROGRAM) ? null : `cargo is needed to build ${PROGRAM}: ${cargo.error.message}`;
  return cargo.status === 0 ? null : cargo.stderr;
}

export class Motor {
  /**
   * @param table  the firmware's parameter table (data/parameters.json)
   * @param emit   receives (kind, detail): state, journal, record
   * @param board  the serial port of the one real board that may be connected, if any
   */
  constructor(table, emit, board = null) {
    this.board = board;
    this.table = table;
    this.emit = emit;
    this.state = null;
    this.samples = [];
    this.fresh = [];
    this.journal = [];
    this.frames = [];
    this.waiting = new Map();
    this.asked = 0;
    this.child = null;
    this.doubt = false;
    // A process that was started anew counts its connections from the beginning; here they go on.
    this.base = 0;
    this.launch();
    this.beat = setInterval(() => this.say({ do: 'watch' }), WATCH_MS);
  }

  launch() {
    const child = spawn(PROGRAM, ['host', ...(this.board ? ['--port', this.board] : [])], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    this.child = child;
    this.gone = new Promise((done) => {
      const end = () => { if (this.child === child) this.ended(); done(); };
      child.once('error', end);
      child.once('close', end);
    });
    child.stdin.on('error', () => {});
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (line) => { if (this.child === child) this.read(line); });
  }

  /** The program is gone, and a virtual motor's power with it. A board switches off by itself when no command comes. */
  ended() {
    this.child = null;
    for (const [, { done }] of this.waiting) done({ ok: false, reason: this.phase === 'updating' ? 'interrupted' : 'closed' });
    this.waiting.clear();
    this.base = this.generation;
    if (!this.state || this.closing) return;
    const was = this.state.phase;
    // Halfway through a firmware: what the device has now is not known, and to be put right the same way.
    const update = was === 'updating' ? { ...this.state.update, running: false, failure: 'interrupted', erased: true } : this.state.update ?? null;
    // The next process knows nothing of this one: that a board was not seen to stop is remembered here.
    this.doubt ||= this.state.unstopped || Boolean(this.state.board && !this.state.board.locked && this.state.moving);
    this.state = { ...this.state, phase: ['closed', 'updating'].includes(was) ? 'closed' : 'lost', update, unstopped: this.doubt, status: null, link: null, run: null, calibration: null, writing: false, moving: false, owner: null, commanded: false, ready: Object.fromEntries(Object.keys(this.state.ready).map((mode) => [mode, ['closed']])) };
    const entry = { n: (this.journal.at(-1)?.n ?? 0) + 1, at: Date.now(), t: this.samples.at(-1)?.[0] ?? null, generation: this.generation, kind: 'event', text: 'link-lost' };
    this.remember(entry);
    this.emit('state', this.view());
  }

  say(line) { if (this.child?.stdin.writable) this.child.stdin.write(`${JSON.stringify(line)}\n`); }

  /** @param owner the page this would set the motor moving for */
  ask(what, args = {}, owner = undefined) {
    if (!this.child) {
      if (!['connect', 'inspect', 'update'].includes(what)) return Promise.resolve({ ok: false, reason: 'closed' });
      this.launch();
    }
    this.asked += 1;
    const id = this.asked;
    return new Promise((done) => {
      this.waiting.set(id, { done, owner });
      this.say({ id, do: what, args });
    });
  }

  /** A process that is killed can leave half a line behind. */
  read(text) {
    let line;
    try { line = JSON.parse(text); } catch { return; }
    this.hear(line);
  }

  hear(line) {
    if (line.sample) {
      this.samples.push(line.sample);
      this.fresh.push(line.sample);
      if (this.samples.length % 400 === 0) {
        const first = this.samples.findIndex((r) => r[0] >= line.sample[0] - WINDOW_S);
        if (first > 0) this.samples.splice(0, first);
      }
    } else if (line.frame) {
      this.frames.push(line.frame);
      if (this.frames.length > FRAMES_MAX) this.frames.shift();
    } else if (line.state) {
      const generation = this.base + line.state.generation;
      if (generation !== this.generation) Object.assign(this, { samples: [], fresh: [], frames: [] });
      if (line.state.phase === 'open' && line.state.status?.inhibited) this.doubt = false;
      this.state = { ...line.state, generation, unstopped: line.state.unstopped || this.doubt };
      this.emit('state', this.view());
    } else if (line.journal) {
      this.remember({ ...line.journal, n: (this.journal.at(-1)?.n ?? 0) + 1, generation: this.base + line.journal.generation });
    } else if (line.record) {
      this.emit('record', line.record);
    } else if (line.answer) {
      const { answer, ...reply } = line;
      this.waiting.get(answer)?.done(reply);
      this.waiting.delete(answer);
    }
  }

  remember(entry) {
    this.journal.push(entry);
    if (this.journal.length > JOURNAL_MAX) this.journal.shift();
    this.emit('journal', entry);
  }

  // ── What anyone may know ───────────────────────────────────────────────────

  view() { return this.state ?? { phase: 'closed', generation: this.base, values: {}, ready: {}, results: {}, tables: {} }; }
  get generation() { return this.state?.generation ?? this.base; }
  get phase() { return this.view().phase; }
  get status() { return this.state?.status ?? null; }
  get values() { return this.view().values; }
  get run() { return this.state?.run ?? null; }
  get calibration() { return this.state?.calibration ?? null; }
  get results() { return this.view().results; }
  get fault() { return this.state?.fault ?? null; }
  /** Whether a command is being kept alive. */
  get hold() { return this.state?.commanded ? this.run?.target ?? true : null; }

  /** A request on its way to setting it moving counts already: closing the page must reach it. */
  get starting() { return [...this.waiting.values()].find((w) => w.owner !== undefined); }
  /** Whether this page set it moving, or has asked to. */
  movesFor(page) { return this.owner === page || [...this.waiting.values()].some((w) => w.owner === page); }
  get moving() { return Boolean(this.state?.moving) || Boolean(this.starting); }
  get owner() { return this.state?.owner ?? this.starting?.owner ?? null; }

  /** New samples since the last call, for the screen. */
  takeFresh() {
    const rows = this.fresh;
    this.fresh = [];
    return rows;
  }

  note(kind, text, more = {}) { this.say({ do: 'note', args: { text, more } }); }

  // ── What a person may ask for ──────────────────────────────────────────────

  /** @param about what the records say about it  @param motor { simulator, arguments }, { board } or all of them and { locked } (crates/falcon/src/session.rs, To) */
  connect(about, motor) { return this.ask('connect', { about, ...motor }); }
  disconnect() { return this.ask('disconnect'); }
  restart() { return this.ask('restart'); }
  /** @param image the file, as hexadecimal digits */
  inspect(image) { return this.ask('inspect', { image }); }
  /** @param kept the folder for what the device had before  @param motor as for connect, when none is connected */
  update({ image, older, kept, about, ...motor }) { return this.ask('update', { image, older, kept, ...(motor.simulator ? { about, ...motor } : {}) }); }
  /** @param seconds only for a board */
  start({ mode, values, seconds = null, owner = null }) { return this.ask('start', { mode, values, seconds, owner }, owner); }
  rehearse(owner = null) { return this.ask('rehearse', { owner }, owner); }
  retarget(values) { return this.ask('target', { values }); }
  trial({ loop, value, from = 0, length = null, owner = null }) { return this.ask('trial', { loop, value, from, length, owner }, owner); }
  calibrate(stage, owner = null) { return this.ask('calibrate', { stage, owner }, owner); }
  stop(why = 'stopped') { return this.ask('stop', { why }); }
  write(changes) { return this.ask('write', { changes }); }
  save() { return this.ask('save'); }
  clearFault() { return this.ask('clear'); }

  async close() {
    this.closing = true;
    await this.disconnect();
    clearInterval(this.beat);
    this.child?.stdin.end();
    await this.gone;
  }
}
