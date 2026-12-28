/**
 * One motor, one owner. The session turns intentions (run, stop, write, calibrate) into V1 requests
 * and reports what the device confirmed. It decides nothing about safety: the firmware does. It
 * never moves the motor by itself, and a new connection starts with nothing running.
 */
import { Link, LinkError } from './link.mjs';
import { RECORD_STEP_S, faultNames, parameterValue, write } from './messages.mjs';
import { LOOPS, STAGES, neutral, refuseTarget, seconds } from './rules.mjs';

const POLL_MS = 4;
const LEASE_US = 100_000;
/** Silence longer than this means the device is gone; a lost frame or two is not. */
const SILENCE_MS = 1500;
/** A stop is confirmed by what the device reports after it. A motor may need this long to be switched off. */
const CONFIRM_MS = 1500;
const WINDOW_S = 120;
const RUN_SAMPLES_MAX = 200_000;
const JOURNAL_MAX = 600;
const FRAMES_MAX = 120;
const POLLS = new Set(['TELEMETRY_READ', 'SETPOINT', 'CALIBRATE_READ', 'LIFECYCLE_READ', 'FAST_RECORD_READ', 'STATUS_READ', 'PARAM_READ_BATCH']);
export const COLUMNS = ['t', 'velocity', 'position', 'iq', 'iqTarget', 'id', 'idTarget', 'command', 'rotor', 'mode'];

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const refuse = (reason, more = {}) => ({ ok: false, reason, ...more });
const done = (more = {}) => ({ ok: true, ...more });

export class Session {
  /**
   * @param table  the firmware's parameter table (data/parameters.json)
   * @param emit   receives (kind, detail): state, samples, journal, record
   */
  constructor(table, emit) {
    this.table = table;
    this.byName = new Map(table.parameters.map((p) => [p.name, p]));
    this.emit = emit;
    this.generation = 0;
    this.journal = [];
    this.entry = 0;
    this.reset();
  }

  reset() {
    this.ownLease = null;
    this.learned = false;
    Object.assign(this, {
      link: null, pipe: null, phase: 'closed', source: null, device: null, status: null,
      values: {}, stored: null, run: null, hold: null, calibration: null, fault: null, samples: [], fresh: [], frames: [],
      clock: { last: null, turns: 0 }, tables: {}, results: {}, writing: false,
    });
  }

  // ── What anyone may know ───────────────────────────────────────────────────

  view() {
    const s = this.status;
    return {
      phase: this.phase, generation: this.generation, source: this.source, device: this.device,
      status: s && { state: s.state, mode: s.mode, faults: faultNames(s.faults), inhibited: s.inhibited, dirty: this.unsaved(), sensorFresh: s.sensorFresh, physicalApplied: s.physicalApplied, crcErrors: s.crcErrors, droppedFrames: s.droppedFrames, receiveLosses: s.receiveLosses },
      link: this.link && { damaged: this.link.framer.damaged, unanswered: this.link.lost },
      ready: this.readiness(), values: this.values, stored: this.stored, storedKnown: this.stored !== null,
      run: this.run && { since: this.run.targets[0]?.[0] ?? null, id: this.run.id, kind: this.run.kind, mode: this.run.mode, target: this.run.target, phase: this.run.phase, size: this.run.size, loop: this.run.loop },
      calibration: this.calibration, results: this.results, tables: this.tables, fault: this.fault, writing: this.writing,
    };
  }

  /** Whether a restart would lose something. The device also counts the lease this host widened, and values put back. */
  unsaved() {
    if (this.learned) return true;
    if (!this.status?.dirty) return false;
    if (!this.stored) return true;
    return Object.entries(this.stored).some(([name, value]) => value !== this.values[name] && !(name === 'command-lease-us' && this.ownLease !== null));
  }

  /** The page that set the motor moving, as long as it moves. */
  get owner() { return this.run?.owner ?? (this.calibration?.running ? this.calibration.owner : null) ?? null; }

  /** Why the motor cannot run in a mode now; empty when it can. */
  readiness() {
    const v = this.values;
    const blocks = [];
    if (this.phase !== 'open') blocks.push('closed');
    else {
      // The lock belongs to a physical power stage; a virtual motor has none.
      if (this.device.locked && this.source.kind !== 'virtual') blocks.push('locked');
      if (this.status?.state === 'fault') blocks.push('fault');
      if (this.calibration?.running) blocks.push('calibrating');
      if (!v['commutation-valid']) blocks.push('no-commutation');
      else if (v['adc-zero-state'] !== 1) blocks.push('zero-pending');
    }
    const outer = [...blocks, ...(this.phase === 'open' && !(v['velocity-kp'] > 0) ? ['no-speed-gains'] : [])];
    const stiff = [...blocks, ...(this.phase === 'open' && !(v['model-flux'] > 0) ? ['no-flux'] : [])];
    return { current: blocks, velocity: outer, position: outer, impedance: stiff };
  }

  changed() { this.emit('state', this.view()); }

  note(kind, text, more = {}) {
    this.entry += 1;
    const entry = { n: this.entry, at: Date.now(), t: this.samples.at(-1)?.[0] ?? null, generation: this.generation, kind, text, ...more };
    this.journal.push(entry);
    if (this.journal.length > JOURNAL_MAX) this.journal.shift();
    this.emit('journal', entry);
  }

  seen(frame) {
    const line = { at: Date.now(), way: frame.way, name: frame.name, sequence: frame.sequence, result: frame.result ?? null, hex: frame.bytes?.toString('hex') ?? '' };
    this.frames.push(line);
    if (this.frames.length > FRAMES_MAX) this.frames.shift();
    // Routine polling would bury everything else; it is kept only in the last frames.
    if (frame.way === 'none') { if (!POLLS.has(frame.name)) this.note('lost', frame.name); }
    else if (!POLLS.has(frame.name)) this.note(frame.way, frame.name, { result: line.result, hex: line.hex });
  }

  // ── Connection ─────────────────────────────────────────────────────────────

  async connect(source, open) {
    if (this.phase !== 'closed' && this.phase !== 'lost') return refuse('already-open');
    this.reset();
    this.generation += 1;
    const { generation } = this;
    this.phase = 'opening';
    this.source = source;
    this.reopen = open;
    this.changed();
    try {
      this.link = new Link((bytes) => this.pipe.write(bytes), (frame) => { if (generation === this.generation) this.seen(frame); });
      this.pipe = open({ data: (chunk) => { if (generation === this.generation) this.link?.feed(chunk); }, closed: () => { if (generation === this.generation) this.dropped(); } });
      const hello = await this.link.call('HELLO');
      if (hello.result !== 'OK') throw new LinkError(hello.result);
      this.device = { firmware: hello.firmware, protocol: hello.protocol, modes: hello.modes, physicalModes: hello.physicalModes, locked: hello.locked, storage: hello.storage, calibration: hello.calibration, parameterTable: hello.parameterTable, known: hello.parameterTable === this.table.fingerprint.toUpperCase().replace('X', 'x') };
      if (!this.device.known) throw new LinkError('unknown-parameter-table');
      this.ingest(await this.link.call('TELEMETRY_READ'));
      await this.readAll();
      // Right after power-up memory equals storage, unless the device says something changed.
      if (!this.status.dirty) this.keepStored();
      await this.readTables();
      this.phase = 'open';
      this.note('event', 'connected', { source: source.id });
      this.changed();
      this.loop(generation);
      return done();
    } catch (error) {
      if (generation !== this.generation) return refuse('closed');
      this.shut('closed');
      this.changed();
      return refuse(error.reason ?? 'no-device', { detail: error.message });
    }
  }

  dropped() {
    if (this.phase === 'closed' || this.phase === 'lost') return;
    const why = this.phase;
    this.endRun('link-lost');
    this.shut(why === 'opening' ? 'closed' : 'lost');
    this.note('event', 'link-lost');
    this.changed();
  }

  shut(phase) {
    this.link?.close();
    this.pipe?.close();
    this.link = null;
    this.pipe = null;
    this.phase = phase;
    this.hold = null;
    this.status = null;
    if (this.calibration?.running) this.calibration = { ...this.calibration, running: false, state: 'FAILED', failure: 'LINK' };
  }

  async disconnect() {
    if (this.phase === 'closed') return done();
    if (this.moving) await this.stop('disconnect');
    this.generation += 1;
    this.shut('closed');
    this.note('event', 'disconnected');
    this.changed();
    return done();
  }

  get moving() { return Boolean(this.run) || Boolean(this.calibration?.running) || this.status?.state === 'running' || this.status?.state === 'ready'; }

  /** The heartbeat: keep the command alive while running, and read what the motor does. */
  async loop(generation) {
    let slow = 0;
    let heard = performance.now();
    let misses = 0;
    while (generation === this.generation && this.link) {
      const { hold } = this;
      try {
        if (hold) {
          hold.sent ??= performance.now();
          await this.link.call('SETPOINT', write.setpoint(hold.mode, hold.values));
          hold.reached ??= performance.now();
        }
        const asked = performance.now();
        const reply = await this.link.call('TELEMETRY_READ');
        if (generation !== this.generation || !this.link) return;
        heard = performance.now();
        misses = 0;
        this.ingest(reply, asked);
        if (hold && this.clock.pair?.host * 1000 > hold.reached) hold.pair ??= this.clock.pair;
        slow += 1;
        if (this.calibration?.running && slow % 12 === 0) this.watchCalibration(await this.link.call('CALIBRATE_READ'));
        else if (slow % 80 === 0) await this.feelHeat();
        // The current zero is measured by the device itself shortly after power-up.
        else if (slow % 60 === 0 && !this.moving && this.values['commutation-valid'] && this.values['adc-zero-state'] !== 1) {
          await this.readAll();
          this.changed();
        }
      } catch (error) {
        if (generation !== this.generation || !this.link) return;
        // STOP took the command back, or one frame was lost: the next one is due at once. After this computer
        // itself stood still, time alone proves nothing; the device must have been asked in vain as well.
        misses += 1;
        if (error.reason === 'stopped' || misses < 5 || performance.now() - heard < SILENCE_MS) continue;
        this.note('event', 'no-reply', { detail: error.message });
        this.dropped();
        return;
      }
      await wait(POLL_MS);
    }
  }

  /** The heat estimate changes by itself; every other parameter waits for someone to change it. */
  async feelHeat() {
    const p = this.byName.get('i2t-load');
    // Asked once: trying again would hold back the command that keeps the motor alive.
    const reply = await this.link.call('PARAM_READ_BATCH', write.ids([p.id]), 1);
    if (reply.result !== 'OK') return;
    const heat = parameterValue(p.type, reply.raw[0]);
    if (Math.abs(heat - (this.values['i2t-load'] ?? 0)) < 0.002) return;
    this.values['i2t-load'] = heat;
    this.changed();
  }

  /** @param asked when the reading was asked for, so that a STOP is judged only by what came after it */
  ingest(reply, asked = performance.now()) {
    if (reply.result !== 'OK') return;
    const before = this.status;
    this.status = reply;
    this.statusAsked = asked;
    if (reply.sampled) this.sample(reply);
    if (before && (before.state !== reply.state || before.faults !== reply.faults)) {
      if (reply.state === 'fault') this.tripped(reply);
      else if (this.run?.phase === 'stopping' && reply.state === 'disabled' && reply.inhibited) this.endRun(this.run.ending);
      this.changed();
    } else if (this.run?.phase === 'stopping' && reply.state === 'disabled' && reply.inhibited) {
      this.endRun(this.run.ending);
      this.changed();
    }
  }

  sample(s) {
    // The device clock counts microseconds in 32 bits; unfold it within this connection.
    if (this.clock.last !== null && s.sampleUs < this.clock.last && this.clock.last - s.sampleUs > 2 ** 31) this.clock.turns += 1;
    if (s.sampleUs === this.clock.last) return;
    this.clock.last = s.sampleUs;
    const t = (s.sampleUs + this.clock.turns * 2 ** 32) / 1e6;
    // The same moment on both clocks: a virtual motor on a busy computer stalls and then catches up.
    this.clock.pair = { device: t, host: performance.now() / 1000 };
    if (this.samples.length && t <= this.samples.at(-1)[0]) return;
    const live = this.run?.phase === 'running' ? this.run.target : null;
    const command = live && live.mode !== 'impedance' ? live.values.at(live.mode === 'current' ? -1 : 0) : null;
    const known = s.sensorFresh;
    const row = [t, known ? s.velocity : null, known ? s.position : null, s.currentValid ? s.iq : null, s.currentValid ? s.iqTarget : null, s.currentValid ? s.id : null, s.currentValid ? s.idTarget : null, command, known ? s.rotorPosition : null, command === null ? null : live.mode];
    this.samples.push(row);
    this.fresh.push(row);
    if (this.run && this.run.rows.length < RUN_SAMPLES_MAX) this.run.rows.push(row);
    if (this.samples.length % 400 === 0) {
      const first = this.samples.findIndex((r) => r[0] >= t - WINDOW_S);
      if (first > 0) this.samples.splice(0, first);
    }
  }

  /** New samples since the last call, for the screen. */
  takeFresh() {
    const rows = this.fresh;
    this.fresh = [];
    return rows;
  }

  // ── Parameters ─────────────────────────────────────────────────────────────

  async readAll() {
    const list = this.table.parameters;
    const values = {};
    for (let i = 0; i < list.length; i += 32) {
      const part = list.slice(i, i + 32);
      const reply = await this.link.call('PARAM_READ_BATCH', write.ids(part.map((p) => p.id)));
      if (reply.result === 'OK') part.forEach((p, k) => { values[p.name] = parameterValue(p.type, reply.raw[k]); });
      else for (const p of part) {
        const single = await this.link.call('PARAM_READ', write.offset(p.id));
        values[p.name] = single.result === 'OK' ? single.value : null;
      }
    }
    for (const [name, value] of Object.entries(values)) if (!Number.isFinite(value)) values[name] = null;
    this.values = values;
  }

  keepStored() {
    this.stored = Object.fromEntries(this.table.parameters.filter((p) => p.saved).map((p) => [p.name, this.values[p.name]]));
  }

  async readTables() {
    const whole = async (name, offset = write.offset) => {
      const first = await this.link.call(name, offset(0));
      if (first.result !== 'OK' || !(first.scale > 0 || first.counts > 0)) return null;
      const values = [...first.values];
      while (values.length < first.total) {
        const next = await this.link.call(name, offset(values.length));
        if (next.result !== 'OK' || !next.values.length) return null;
        values.push(...next.values);
      }
      return { scale: first.scale, counts: first.counts, values };
    };
    const cogging = await whole('COGGING_READ');
    const encoder = await whole('ENCODER_LUT_READ');
    const fine = await whole('ENCODER_LUT_READ', write.fineOffset);
    const angles = (table) => table && table.values.map((c) => (c / table.counts) * 2 * Math.PI);
    this.tables = {
      cogging: cogging && cogging.values.map((c) => c * cogging.scale),
      encoder: angles(encoder),
      encoderFine: angles(fine),
    };
  }

  async tune(p, value) {
    const sent = await this.link.call('PARAM_WRITE', write.parameter(p, value));
    if (sent.result === 'APPLIED') return 'APPLIED';
    if (sent.result !== 'ACCEPTED') return sent.result;
    for (let i = 0; i < 200; i += 1) {
      const receipt = await this.link.call('PARAM_READ', write.offset(this.byName.get('tuning-result').id));
      if (receipt.result === 'OK' && receipt.value > 1) return ['', '', 'APPLIED', 'REJECTED', 'CANCELLED'][receipt.value] ?? 'UNKNOWN';
      await wait(2);
    }
    return 'UNKNOWN';
  }

  /** Writes each change, then reads every value back. Each line reports its own outcome. */
  async write(changes) {
    const block = this.idle();
    if (block) return block;
    const list = Object.entries(changes);
    if (!list.length || list.some(([name, value]) => !this.byName.has(name) || this.byName.get(name).access === 'ro' || typeof value !== 'number' || !Number.isFinite(value))) return refuse('bad-value');
    this.writing = true;
    if ('command-lease-us' in changes) this.ownLease = null;
    this.changed();
    try {
      const outcome = [];
      for (const [name, asked] of list) {
        let result;
        try { result = await this.tune(this.byName.get(name), asked); } catch (error) {
          if (!this.link) throw error;
          result = 'UNKNOWN';
        }
        outcome.push({ name, asked, result });
      }
      await this.readAll();
      for (const line of outcome) {
        line.now = this.values[line.name];
        line.ok = line.result === 'APPLIED' && Math.abs(line.now - line.asked) <= Math.abs(line.asked) * 1e-6;
      }
      return { ok: outcome.every((l) => l.ok), reason: outcome.every((l) => l.ok) ? undefined : 'partly', outcome };
    } catch (error) {
      return refuse(error.reason ?? 'unknown', { detail: error.message });
    } finally {
      this.writing = false;
      this.changed();
    }
  }

  async save() {
    const block = this.idle();
    if (block) return block;
    this.writing = true;
    this.changed();
    try {
      return await this.store();
    } catch (error) {
      return refuse(error.reason ?? 'unknown', { detail: error.message });
    } finally {
      this.writing = false;
      this.changed();
    }
  }

  async store() {
    // The wide lease serves this host only; storage gets back what the device had.
    if (this.ownLease !== null && this.values['command-lease-us'] !== this.ownLease) {
      const result = await this.tune(this.byName.get('command-lease-us'), this.ownLease);
      if (result !== 'APPLIED') return refuse('device', { result });
      this.values['command-lease-us'] = this.ownLease;
      this.ownLease = null;
    }
    const reply = await this.link.call('PARAM_SAVE');
    if (reply.result !== 'APPLIED') return refuse('device', { result: reply.result });
    await this.readAll();
    this.keepStored();
    this.learned = false;
    this.note('event', 'saved', { sequence: reply.sequence });
    return done({ sequence: reply.sequence });
  }

  /** A restart is a power cycle: what was not saved is gone. Nothing runs afterwards. */
  async restart() {
    const block = this.idle(true);
    if (block) return block;
    const { source, reopen } = this;
    await this.link.call('REBOOT').catch(() => {});
    this.generation += 1;
    this.shut('closed');
    await wait(120);
    return this.connect(source, reopen);
  }

  idle(faultAllowed = false) {
    if (this.phase !== 'open') return refuse('closed');
    if (this.moving) return refuse('moving');
    if (this.writing) return refuse('writing');
    if (this.status.state === 'fault' && !faultAllowed) return refuse('fault');
    return null;
  }

  // ── Motion ─────────────────────────────────────────────────────────────────

  /** @param still says whether this is still wanted; asked right before every request, for a person may have stopped it */
  async lifecycle(name, payload, wanted, still) {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (!still()) throw new LinkError('stopped');
      const sent = await this.link.call(name, payload);
      if (sent.result === 'BUSY') { await wait(20); continue; }
      if (sent.result !== 'ACCEPTED') return sent.result;
      for (let i = 0; i < 100; i += 1) {
        const r = await this.link.call('LIFECYCLE_READ');
        if (r.result === 'OK' && r.id === sent.id && r.receipt !== 'PENDING' && r.receipt !== 'NONE') {
          if (r.receipt === 'APPLIED') return wanted && r.state !== wanted ? r.state : 'APPLIED';
          if (r.receipt === 'CANCELLED') return r.receipt;
          break;
        }
        await wait(1);
      }
      await wait(4);
    }
    return 'REJECTED';
  }

  /** Prepares a mode with the output still off. */
  async select(mode, still) {
    if (this.status.mode === mode) return 'APPLIED';
    const result = await this.lifecycle('SET_MODE', write.mode(mode), undefined, still);
    if (result === 'APPLIED') this.ingest(await this.link.call('TELEMETRY_READ'));
    return result;
  }

  async start({ mode, values, kind = 'run', loop = null, size = null, from = null, owner = null }) {
    const block = this.idle();
    if (block) return block;
    const blocks = this.readiness()[mode];
    if (!blocks) return refuse('bad-value');
    if (blocks.length) return refuse(blocks[0]);
    const bad = refuseTarget(mode, values, this.values);
    if (bad) return refuse(bad);
    // Its first command is to stay where it is, and that has to be within reach as well.
    if ((mode === 'position' || mode === 'impedance') && Math.abs(this.status.position) > this.values['remote-position-cap']) return refuse('over-position-limit');
    const run = {
      id: `${new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')}-${Math.random().toString(36).slice(2, 6)}`,
      kind, loop, mode, size, from, owner, target: { mode, values }, phase: 'starting', rows: [], targets: [], at: Date.now(), ending: 'stopped', fast: null, edge: null,
    };
    this.run = run;
    this.changed();
    // A stop may come while any of this waits. What follows it would then switch the output on again.
    const still = () => this.run === run && run.phase === 'starting';
    try {
      // A host that repeats its command over a wire needs a longer lease than the 2.5 ms default.
      if (this.values['command-lease-us'] < LEASE_US) {
        const result = await this.tune(this.byName.get('command-lease-us'), LEASE_US);
        if (result !== 'APPLIED') return this.failStart(run, 'device', result);
        // The device marks its memory as changed. Only the host did that, so nobody is asked to save it.
        this.ownLease = this.values['command-lease-us'];
        this.values['command-lease-us'] = LEASE_US;
        this.note('event', 'lease', { us: LEASE_US });
      }
      const chosen = await this.select(mode, still);
      if (chosen !== 'APPLIED') return this.failStart(run, 'device', chosen);
      if (!still()) throw new LinkError('stopped');
      run.parameters = { ...this.values };
      this.hold = { mode, values: neutral(mode, this.status, values) };
      // One command reaches the device before it is armed, so arming never meets an empty lease.
      await this.link.call('SETPOINT', write.setpoint(mode, this.hold.values));
      const armed = await this.lifecycle('ARM', undefined, 'ready', still);
      if (armed !== 'APPLIED') return this.failStart(run, armed === 'NOT_CALIBRATED' ? 'no-commutation' : 'device', armed);
      const started = await this.lifecycle('START', undefined, 'running', still);
      if (started !== 'APPLIED') return this.failStart(run, 'device', started);
      if (!still()) throw new LinkError('stopped');
      run.phase = 'running';
      if (kind === 'run') this.apply(run, values);
      else run.target = { mode, values: this.hold.values };
      this.note('event', 'running', { mode, values });
      this.changed();
      return done({ id: run.id });
    } catch (error) {
      // Stopped on the way: STOP has gone out and closes the run itself.
      if (!still()) return refuse(this.link ? 'stopped' : 'closed');
      return this.failStart(run, error.reason ?? 'unknown', error.message);
    }
  }

  async failStart(run, reason, result) {
    if (this.run !== run || run.phase === 'stopping') return refuse('stopped');
    this.hold = null;
    if (this.link) await this.link.call('STOP').catch(() => {});
    if (this.run === run) this.run = null;
    this.note('event', 'start-refused', { result });
    this.changed();
    return refuse(reason, { result });
  }

  /** A run that is over takes no command any more: what waited for it may still ask. */
  apply(run, values) {
    if (this.run !== run || run.phase !== 'running') return;
    run.target = { mode: run.mode, values };
    this.hold = { mode: run.mode, values };
    run.targets.push([this.samples.at(-1)?.[0] ?? 0, ...values]);
  }

  /** Changes the target of the run in progress. It cannot start one. */
  retarget(values) {
    const { run } = this;
    if (!run || run.phase !== 'running' || run.kind !== 'run') return refuse('not-running');
    const bad = refuseTarget(run.mode, values, this.values);
    if (bad) return refuse(bad);
    this.apply(run, values);
    this.changed();
    return done();
  }

  /**
   * Always allowed, from the moment there is a link. The command stream ends first, so the lease runs
   * out even if STOP is lost. It is confirmed only by what the device reported after answering it.
   */
  async stop(why = 'stopped') {
    if (!this.link) return refuse('closed');
    const { generation } = this;
    this.hold = null;
    if (this.run && this.run.phase !== 'stopping') Object.assign(this.run, { phase: 'stopping', ending: why });
    // One that only waits for the rotor to rest has not reached the device yet.
    if (this.calibration?.running && this.calibration.state === 'WAITING') this.calibration = null;
    this.changed();
    try {
      const reply = await this.link.call('STOP');
      const answered = performance.now();
      this.note('event', 'stop', { why, result: reply.result });
      // One reading can fall between two things the device does on its way down, so three in a row must agree.
      let agreed = 0;
      let last = answered;
      while (generation === this.generation && this.link && performance.now() - answered < CONFIRM_MS) {
        const s = this.status;
        if (this.statusAsked > last) {
          last = this.statusAsked;
          agreed = (s.state === 'disabled' || s.state === 'fault') && s.inhibited && !s.stopping && !this.calibration?.running ? agreed + 1 : 0;
          if (agreed === 3) return done({ confirmed: true });
        }
        await wait(2);
      }
      return refuse('stop-unconfirmed');
    } catch (error) {
      return refuse('stop-unconfirmed', { detail: error.message });
    }
  }

  endRun(why) {
    const { run } = this;
    this.hold = null;
    if (!run) return;
    this.run = null;
    this.note('event', 'ended', { why, id: run.id });
    if (run.rows.length > 1) this.keep({ ...run, ending: why });
  }

  keep(run) {
    this.emit('record', {
      schema: 'falcon.record/1', id: run.id, kind: run.kind, loop: run.loop, mode: run.mode, size: run.size ?? null, from: run.from ?? null, at: run.at, ending: run.ending,
      source: this.source, device: this.device, parameters: run.parameters ?? { ...this.values }, targets: run.targets, truncated: run.rows.length >= RUN_SAMPLES_MAX,
      columns: COLUMNS, rows: run.rows, fast: run.fast, edge: run.edge ?? null, fault: run.fault ?? null, calibration: run.calibration ?? null,
      tables: this.tables,
    });
  }

  async tripped(status) {
    const { run } = this;
    this.hold = null;
    const names = faultNames(status.faults);
    this.note('event', 'fault', { faults: names });
    const { generation } = this;
    const frames = this.frames.slice(-60);
    // Held by itself: a person may clear the fault while its record is still being completed.
    const fault = { at: Date.now(), t: this.samples.at(-1)?.[0] ?? null, faults: names, snapshot: null, run: run?.id ?? null, target: run?.target ?? null };
    this.fault = fault;
    try {
      const snapshot = await this.link.call('FAULT_SNAPSHOT_READ');
      if (snapshot.result === 'OK' && snapshot.valid) fault.snapshot = snapshot;
    } catch { /* The link is gone; the fault is still known. */ }
    await wait(400);
    if (generation !== this.generation) return;
    const t = fault.t ?? 0;
    fault.record = `${run?.id ?? `F${Date.now()}`}`;
    const kept = run ?? { id: fault.record, kind: 'fault', mode: status.mode, at: Date.now(), rows: this.samples.filter((r) => r[0] >= t - 5), targets: [], loop: null, fast: null };
    kept.fault = { ...fault, frames, journal: this.journal.slice(-40) };
    if (this.run === run) this.run = null;
    this.note('event', 'ended', { why: 'fault', id: kept.id });
    this.keep({ ...kept, ending: 'fault' });
    this.changed();
  }

  async clearFault() {
    if (this.phase !== 'open') return refuse('closed');
    if (this.status.state !== 'fault') return refuse('no-fault');
    const reply = await this.link.call('FAULT_CLEAR');
    if (reply.result !== 'ACCEPTED') return refuse('device', { result: reply.result });
    for (let i = 0; i < 60 && this.link; i += 1) {
      await wait(10);
      if (this.status?.state === 'disabled') {
        this.fault = null;
        this.note('event', 'fault-cleared');
        this.changed();
        return done();
      }
    }
    return refuse('still-faulty');
  }

  // ── Trials: one fixed motion, recorded finely enough to judge a loop ───────

  /** @param length how many seconds to record around the step; without it as long as the loop should need */
  async trial({ loop, value, from = 0, length = null, owner = null }) {
    const spec = LOOPS[loop];
    if (!spec || !spec.accepts(value, this.values, from) || (length !== null && !(length >= 0.2 && length <= 1.5))) return refuse('bad-value');
    if (spec.big && !spec.big(value, from)) return refuse('small-step');
    const started = await this.start({ mode: loop, values: spec.values(value, this.status), kind: 'trial', loop, size: value, from: loop === 'velocity' ? from : null, owner });
    if (!started.ok) return started;
    const { run } = this;
    try {
      if (from && loop === 'velocity') this.apply(run, [from]);
      await this.holdFor(run, spec.settle + (from && loop === 'velocity' ? 0.6 : 0));
      const origin = this.status.position;
      const step = () => this.apply(run, spec.values(value, { position: origin }));
      if (loop === 'current') run.fast = await this.fastRecord(run, spec.decimation(), step);
      else run.edge = await this.fastRecord(run, length ? seconds(length) : spec.edge(this.values, value - (from || 0)), step);
      if (loop === 'velocity' && spec.turns(value)) {
        // Then an even turn: how round it runs once the step is over.
        const until = this.samples.at(-1)[0] - run.targets.at(-1)[0];
        if (until < spec.seconds) await this.holdFor(run, spec.seconds - until);
        run.fast = await this.fastRecord(run, spec.decimation(value));
      }
    } catch (error) {
      if (run.phase === 'running') await this.stop('trial-failed');
      return refuse(error.reason ?? 'trial-stopped');
    }
    const off = await this.stop('finished');
    if (!off.ok) return off;
    for (let i = 0; i < 100 && this.run === run; i += 1) await wait(5);
    return done({ id: run.id });
  }

  async holdFor(run, seconds) {
    const until = performance.now() + seconds * 1000;
    while (performance.now() < until) {
      if (this.run !== run || run.phase !== 'running') throw new LinkError('trial-stopped');
      await wait(5);
    }
  }

  /** 1024 samples of the current loop and the raw encoder, taken by the firmware itself. */
  async fastRecord(run, decimation, act) {
    const { pair } = this.clock;
    const asked = performance.now();
    const started = await this.link.call('FAST_RECORD', write.byte(decimation));
    if (started.result !== 'ACCEPTED') throw new LinkError(started.result);
    const began = performance.now();
    // A stretch before the step shows the noise the step has to stand out from.
    await wait(act ? Math.max(20, 16 * decimation * RECORD_STEP_S * 1000) : 5);
    act?.();
    const { hold } = this;
    const deadline = performance.now() + decimation * 1024 * RECORD_STEP_S * 1000 + 2000;
    let first;
    do {
      await this.holdFor(run, 0.03);
      first = await this.link.call('FAST_RECORD_READ', write.offset(0));
      if (performance.now() > deadline) throw new LinkError('record-timeout');
    } while (first.state !== 'COMPLETE');
    const rows = [...first.rows];
    while (rows.length < first.kept) {
      const next = await this.link.call('FAST_RECORD_READ', write.offset(rows.length));
      if (next.result !== 'OK' || !next.rows.length) throw new LinkError('record-incomplete');
      rows.push(...next.rows);
    }
    // The record began between `asked` and `began`, the step between `sent` and `reached`: that bounds when it came.
    // What the device's clock ran ahead or behind meanwhile widens those bounds.
    const known = act && hold?.reached;
    const ahead = known && pair && hold.pair ? (hold.pair.device - pair.device) - (hold.pair.host - pair.host) : 0;
    return { periodS: decimation * RECORD_STEP_S, earliest: known ? (hold.sent - began) / 1000 + Math.min(0, ahead) : null, at: known ? (hold.reached - asked) / 1000 + Math.max(0, ahead) : null, id: rows.map((r) => r[0]), iq: rows.map((r) => r[1]), codes: rows.map((r) => r[2]) };
  }

  // ── Calibration ────────────────────────────────────────────────────────────

  async calibrate(stage, owner = null) {
    const block = this.idle();
    if (block) return block;
    const spec = STAGES[stage];
    if (!spec) return refuse('bad-value');
    const missing = spec.needs(this.values);
    if (missing) return refuse(missing);
    // From here on it counts as moving: STOP, and closing the page, must reach it while it waits.
    const mine = { stage, owner, running: true, state: 'WAITING', failure: 'NONE', startedAt: Date.now(), t: 0, passed: [] };
    this.calibration = mine;
    this.changed();
    const still = () => this.calibration === mine;
    const give = (answer) => { if (still()) { this.calibration = null; this.changed(); } return answer; };
    try {
      if (!await this.settled(still)) return give(refuse(still() ? 'not-still' : 'stopped'));
      const reply = await this.link.call('CALIBRATE_START', write.byte(spec.mask));
      if (reply.result !== 'ACCEPTED') return give(refuse(reply.result === 'BUSY' ? 'busy' : 'device', { result: reply.result }));
      // Stopped while the request was on its way: STOP followed it, and the device reports how it ended.
      this.calibration = { ...mine, state: 'IDLE', startedAt: Date.now(), t: this.samples.at(-1)?.[0] ?? 0 };
      this.note('event', 'calibrating', { stage });
      this.changed();
      return done();
    } catch (error) {
      return give(refuse(error.reason ?? 'unknown', { detail: error.message }));
    }
  }

  /** The firmware refuses to calibrate a turning shaft; wait for it to come to rest. */
  async settled(still) {
    for (let i = 0; i < 200 && this.phase === 'open' && still(); i += 1) {
      const last = this.samples.at(-1)?.[0] ?? 0;
      const angles = this.samples.filter((r) => r[0] > last - 0.5 && r[8] !== null).map((r) => r[8]);
      if (angles.length > 20 && Math.max(...angles) - Math.min(...angles) < 0.02) return true;
      await wait(100);
    }
    return false;
  }

  watchCalibration(reply) {
    const c = this.calibration;
    if (reply.result !== 'OK' || !c?.running || c.state === 'WAITING') return;
    // The first reading can still show the previous run's outcome.
    const over = reply.state === 'DONE' || reply.state === 'FAILED';
    if (over && !c.passed.length && Date.now() - c.startedAt < 400) return;
    if (c.state !== reply.state) {
      this.calibration = { ...c, state: reply.state, failure: reply.failure, failedAt: reply.failedAt, passed: over ? c.passed : [...c.passed, reply.state] };
      this.changed();
    }
    if (over) this.finishCalibration(reply);
  }

  async finishCalibration(view) {
    const c = this.calibration;
    const { generation } = this;
    this.calibration = { ...c, running: false, state: view.state, failure: view.failure, failedAt: view.failedAt };
    this.note('event', view.state === 'DONE' ? 'calibrated' : 'calibration-failed', { stage: c.stage, failure: view.failure });
    try {
      await this.readAll();
      await this.readTables();
    } catch { return; }
    if (generation !== this.generation) return;
    // The device does not mark what a calibration adopted as unsaved, so the host keeps count.
    if (view.state === 'DONE') this.learned = true;
    this.results = { ...this.results, [c.stage]: { at: Date.now(), ok: view.state === 'DONE', view } };
    this.keep({
      id: `${new Date(c.startedAt).toISOString().replace(/[-:]/g, '').replace(/\..*/, '')}-cal`, kind: 'calibration', loop: c.stage, mode: null, at: c.startedAt,
      ending: view.state === 'DONE' ? 'finished' : 'failed', targets: [], rows: this.samples.filter((r) => r[0] >= c.t), fast: null, calibration: view,
    });
    this.changed();
  }
}

