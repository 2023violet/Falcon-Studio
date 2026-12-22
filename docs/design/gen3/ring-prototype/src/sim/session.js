/**
 * Owns the simulated device: its state, its memory and its stored settings. The interface
 * asks; this decides. Everything that moves the motor is refused unless the device is idle.
 */
import { analyse } from '../core/analysis.js';
import { RIPPLE_STOP_A } from '../core/plan.js';
import { finish, learnCogging, learnEncoder, run } from './bench.js';
import { gainsFor } from './plant.js';

export const DEFAULTS = Object.freeze({ hz: 60, current: 0.6, speed: 3, turns: 2, cogging: false, encoder: false });
const TRIPS = Object.freeze({ overspeed: 280, overcurrent: 1.5, divergenceS: 0.3 });
const PERIOD_S = 4e-4;
const KEEP = 24;

export class SimSession {
  constructor(flaws, { changed = () => {}, saved = null } = {}) {
    this.flaws = flaws;
    this.changed = changed;
    this.state = 'idle'; // idle | running | learning | plan | fault
    this.fault = null;
    this.tables = { cogging: null, encoder: null };
    this.stored = { ...DEFAULTS, tables: { cogging: null, encoder: null } };
    this.runs = saved?.runs ?? [];
    this.next = saved?.next ?? 1;
    this.live = null;
    this.job = null;
    this.plan = null;
  }

  get moving() { return this.state === 'running' || this.state === 'learning' || this.state === 'plan'; }

  settings({ hz, current, cogging, encoder }) {
    return {
      ...gainsFor(hz), limit: current,
      coggingTable: cogging ? this.tables.cogging?.table : null,
      encoderTable: encoder ? this.tables.encoder?.table : null,
    };
  }

  /** Why these settings cannot run now, or null. */
  refusal(config) {
    if (this.state === 'fault') return 'fault';
    if (this.moving) return 'moving';
    if (config?.cogging && !this.tables.cogging) return 'no-cogging';
    if (config?.encoder && !this.tables.encoder) return 'no-encoder';
    return null;
  }

  #generator(config, chunk) {
    return run({
      flaws: this.flaws, speed: config.speed, turns: config.turns, settings: this.settings(config), trips: TRIPS,
      seed: this.next * 97 + Math.round(config.hz * 13 + config.speed * 7), chunk,
    });
  }

  #record(config, result, planId = null) {
    const record = {
      id: `sim/${this.next}`, number: this.next, origin: 'sim', planId, at: Date.now(),
      config: { ...config }, speed: config.speed, periodS: result.every * PERIOD_S, direction: 1,
      codes: result.codes, iq: result.iq,
      lut: config.encoder ? Array.from(this.tables.encoder.table) : null,
    };
    this.next += 1;
    this.runs = [...this.runs, record].slice(-KEEP);
    return record;
  }

  start(config) {
    const refusal = this.refusal(config);
    if (refusal) return refusal;
    this.state = 'running';
    this.job = { kind: 'run', config: { ...config }, steps: this.#generator(config, 10), pace: 1 };
    this.live = { config: { ...config }, count: 0, phase: 'settle' };
    this.changed('state');
    return null;
  }

  learn(kind) {
    const refusal = this.refusal();
    if (refusal) return refusal;
    this.state = 'learning';
    const encoderTable = this.tables.encoder?.table ?? null;
    this.job = { kind, steps: kind === 'cogging' ? learnCogging({ flaws: this.flaws, encoderTable }) : learnEncoder({ flaws: this.flaws }) };
    this.live = { learning: kind, progress: 0 };
    this.changed('state');
    return null;
  }

  /** Runs a signed plan cell by cell. `signature` is the moment a person finished the hold. */
  execute(plan, signature) {
    if (!signature) return 'unsigned';
    const needs = { cogging: plan.rows.some((r) => r.cogging), encoder: plan.rows.some((r) => r.encoder) };
    const refusal = this.refusal(needs);
    if (refusal) return refusal;
    this.state = 'plan';
    this.plan = { ...plan, status: 'running', signedAt: signature, cells: {} };
    this.job = { kind: 'plan', queue: plan.rows.flatMap((row, r) => plan.speeds.map((speed) => ({ key: `${r}/${speed}`, config: { ...row, current: plan.current, turns: plan.turns, speed } }))), steps: null };
    this.live = { plan: true };
    this.changed('state');
    return null;
  }

  /** Advances the job by real time. Runs play at bench speed; learning and plans run faster. */
  advance(milliseconds) {
    if (!this.job) return;
    if (this.job.kind === 'run') this.#advanceRun(milliseconds);
    else if (this.job.kind === 'plan') this.#advancePlan();
    else this.#advanceLearning();
  }

  #advanceRun(milliseconds) {
    this.job.owed = Math.min(200, (this.job.owed ?? 0) + milliseconds * this.job.pace);
    while (this.job.owed >= 4) {
      this.job.owed -= 4;
      const { value, done } = this.job.steps.next();
      if (done) {
        const { config } = this.job;
        if (value.fault) return this.#trip(value.fault);
        const record = this.#record(config, value);
        this.#rest();
        return this.changed('run', record);
      }
      this.live = { ...this.live, ...value };
    }
    this.changed('live');
  }

  #advanceLearning() {
    const { value, done } = this.job.steps.next();
    if (!done) {
      this.live = { ...this.live, ...value };
      return this.changed('live');
    }
    this.tables = { ...this.tables, [this.job.kind]: value };
    const { kind } = this.job;
    this.#rest();
    this.changed('learned', kind);
  }

  #advancePlan() {
    const cell = this.job.queue.shift();
    if (!cell) {
      this.plan = { ...this.plan, status: 'done' };
      this.#rest();
      return this.changed('plan');
    }
    const result = finish(this.#generator(cell.config, 4000));
    const cells = { ...this.plan.cells };
    if (result.fault) {
      cells[cell.key] = { speed: cell.config.speed, fault: result.fault };
      this.plan = { ...this.plan, cells, status: 'stopped', stopped: result.fault };
      return this.#trip(result.fault);
    }
    const record = { codes: result.codes, iq: result.iq, periodS: result.every * PERIOD_S, speed: cell.config.speed, direction: 1, config: cell.config, origin: 'sim', lut: cell.config.encoder ? Array.from(this.tables.encoder.table) : null, id: `plan/${this.plan.id}/${cell.key}` };
    const analysis = analyse(record);
    cells[cell.key] = { speed: cell.config.speed, std: analysis.figures.std, iqRipple: analysis.iqRipple, record, analysis };
    this.plan = { ...this.plan, cells };
    if (analysis.iqRipple > RIPPLE_STOP_A) {
      this.plan = { ...this.plan, status: 'stopped', stopped: 'RIPPLE' };
      this.#rest();
      return this.changed('plan');
    }
    this.changed('live');
  }

  #trip(fault) {
    this.fault = fault;
    this.#rest('fault');
    this.changed('state');
  }

  #rest(state = 'idle') {
    this.state = state;
    this.job = null;
    this.live = null;
  }

  /** Always accepted. Whatever was moving ends; nothing resumes by itself. */
  stop() {
    if (this.state === 'plan') this.plan = { ...this.plan, status: 'stopped', stopped: 'STOP' };
    if (this.moving) this.#rest();
    this.changed('state', 'stopped');
  }

  clearFault() {
    if (this.state !== 'fault') return;
    this.fault = null;
    this.state = 'idle';
    this.changed('state');
  }

  /** Writes memory to storage, tables included. */
  save(config) {
    if (this.moving) return 'moving';
    this.stored = { ...config, tables: { ...this.tables } };
    this.changed('stored');
    return null;
  }

  /** A power cycle: memory goes back to what was stored. */
  reboot() {
    if (this.moving) return 'moving';
    this.tables = { ...this.stored.tables };
    this.fault = null;
    this.state = 'idle';
    this.changed('state', 'reboot');
    return null;
  }
}
