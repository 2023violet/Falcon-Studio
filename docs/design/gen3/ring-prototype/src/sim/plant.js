/**
 * A model of the bench motor: Board1's 2804 on 12 V with nothing on the shaft.
 *
 * Its flaws are the ones measured on the board: the cogging current CAL-8B learned and the
 * encoder error CAL-9B learned are played back as torque and as reading error. Friction, encoder noise and
 * the loop delay come from the bench notes and one fit to the speed ladder (see tests).
 * It is a model. It proves nothing about a physical motor.
 */
import { COUNTS, TAU } from '../core/analysis.js';

export const MOTOR = Object.freeze({
  kt: 1.5 * 7 * 0.0034114408772438765, // N·m/A: 1.5 × pole pairs × flux
  inertia: 1.5311007928175968e-6, // kg·m², CAL-7
  coulomb: 0.0305, // A of q current: the friction CAL-8B measured
  breakaway: 0.034, // A
  viscous: 0.00045, // A per rad/s, from the q current at 182 rad/s
  encoderNoise: 0.0008, // rad rms per reading
  fineError: 0.0006, // rad at 36 per turn; the board shows this order, its cause is open
  voltage: 5.45, // V the bridge can reach at 12 V with the 0.89 duty cap
  rs: 3.2551233768463135,
  polePairs: 7,
});

const DELAY = 2; // speed-loop periods between reading the angle and the current following
const STEP = 1e-4; // s: the fast step
export const LOOP_STEPS = 4; // speed loop every 400 µs

const wrap = (angle) => ((angle % TAU) + TAU) % TAU;

function sample(table, angle) {
  const x = (wrap(angle) / TAU) * table.length;
  const i = Math.floor(x) % table.length;
  return table[i] + (table[(i + 1) % table.length] - table[i]) * (x - Math.floor(x));
}

function noise(seed) {
  let state = seed >>> 0 || 1;
  const uniform = () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(uniform() + 1e-12)) * Math.cos(TAU * uniform());
}

/** Gains the firmware derives from a speed-loop bandwidth. */
export function gainsFor(hz) {
  const w = TAU * hz;
  const kp = (MOTOR.inertia * w) / MOTOR.kt;
  return { kp, ki: 0.25 * kp * w };
}

export class Plant {
  /** flaws: { cogging: A per angle bin, encoder: counts per knot, as learned on the board }. */
  constructor(flaws, seed = 1) {
    this.flaws = flaws;
    this.gauss = noise(seed);
    this.angle = 0.4;
    this.speed = 0;
    this.iq = 0;
    this.integral = 0;
    this.loopSpeed = 0;
    this.trace = 0;
    this.last = null;
    this.reference = 0;
    this.pending = new Array(DELAY).fill(0);
  }

  /** The angle the encoder reports: the true one, minus what the board's table would add back. */
  read() {
    const raw = this.angle
      - (sample(this.flaws.encoder, this.angle) * TAU) / COUNTS
      + MOTOR.fineError * Math.sin(36 * this.angle)
      + MOTOR.encoderNoise * this.gauss();
    return Math.round((raw / TAU) * COUNTS) * (TAU / COUNTS);
  }

  /**
   * One speed-loop period.
   * settings: { kp, ki, limit, coggingTable, encoderTable } with tables null when off.
   */
  step(command, settings) {
    let measured = this.read();
    if (settings.encoderTable) measured += (sample(settings.encoderTable, measured) * TAU) / COUNTS;
    const dt = STEP * LOOP_STEPS;
    if (this.last === null) this.last = measured;
    const rate = (measured - this.last) / dt;
    this.last = measured;
    this.loopSpeed += (rate - this.loopSpeed) * (1 - Math.exp(-TAU * 250 * dt));
    this.trace += (rate - this.trace) * (1 - Math.exp(-TAU * 80 * dt)); // what protection sees
    let demand = 0;
    if (command === null) {
      this.integral = 0;
    } else {
      const error = command - this.loopSpeed;
      const next = this.integral + settings.ki * error * dt;
      const feed = settings.coggingTable ? sample(settings.coggingTable, measured) : 0;
      const wanted = settings.kp * error + next + feed;
      demand = Math.max(-settings.limit, Math.min(settings.limit, wanted));
      if (demand === wanted || Math.sign(error) !== Math.sign(wanted)) this.integral = next;
    }
    this.reference = demand;
    this.pending.push(demand);
    demand = this.pending.shift();
    const current = 1 - Math.exp(-TAU * 150 * STEP);
    const headroom = MOTOR.voltage - Math.abs(this.speed) * (MOTOR.kt / 1.5);
    const reachable = Math.max(0, headroom / MOTOR.rs);
    for (let i = 0; i < LOOP_STEPS; i += 1) {
      const target = Math.sign(demand) === Math.sign(this.speed)
        ? Math.max(-reachable, Math.min(reachable, demand)) : demand;
      this.iq += (target - this.iq) * current;
      const drive = this.iq - sample(this.flaws.cogging, this.angle);
      if (this.speed === 0 && Math.abs(drive) <= MOTOR.breakaway) continue;
      const way = this.speed === 0 ? Math.sign(drive) : Math.sign(this.speed);
      const net = drive - way * MOTOR.coulomb - MOTOR.viscous * this.speed;
      const before = this.speed;
      this.speed += ((net * MOTOR.kt) / MOTOR.inertia) * STEP;
      if (before !== 0 && Math.sign(this.speed) !== Math.sign(before)) this.speed = 0;
      this.angle += this.speed * STEP;
    }
    return measured;
  }
}
