/**
 * One request at a time over one connection, except STOP: it leaves at once, past whatever waits or is
 * still unanswered (the firmware keeps a reply slot for it), and takes back every queued request that
 * could move the motor. A read may be asked again; a write whose reply is lost is reported as unknown
 * and never repeated.
 */
import { Framer, ROLE, encode } from './wire.mjs';
import { nameOf, read, typeOf } from './messages.mjs';

const REPEATABLE = new Set(['HELLO', 'CAPABILITY_READ', 'STATUS_READ', 'LIFECYCLE_READ', 'FAULT_READ', 'FAULT_SNAPSHOT_READ', 'PARAM_READ', 'PARAM_READ_BATCH', 'TELEMETRY_READ', 'CALIBRATE_READ', 'COGGING_READ', 'ENCODER_LUT_READ', 'FAST_RECORD_READ', 'STOP']);
const ATTEMPTS = 4;
const REPLY_MS = 1000;
/**
 * What is asked while the motor moves is given up soon: a reply takes under 30 ms, and a second of waiting
 * for a lost one would hold back the commands that keep the motor alive.
 */
const QUICK_MS = { SETPOINT: 40, TELEMETRY_READ: 40, STOP: 40, PARAM_READ_BATCH: 60, CALIBRATE_READ: 60 };
const STOP_ATTEMPTS = 25;
/** What can set the motor moving, or keep it so. */
const MOVES = new Set(['ARM', 'START', 'SETPOINT', 'CALIBRATE_START', 'SET_MODE', 'FAST_RECORD']);
const QUEUE_MAX = 64;

export class LinkError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

export class Link {
  /** `seen` receives every frame both ways, for the message log. */
  constructor(write, seen) {
    this.write = write;
    this.seen = seen;
    this.framer = new Framer();
    this.queue = [];
    this.sequence = Math.floor(Math.random() * 2 ** 32);
    this.session = 0;
    this.closed = false;
    this.lost = 0;
    this.stops = 0;
    this.moves = 0;
    this.urgent = null;
  }

  feed(chunk) {
    for (const frame of this.framer.feed(chunk)) {
      const job = [this.urgent, this.active].find((j) => j && frame.sequence === j.sequence && frame.type === j.type);
      if (frame.role !== ROLE.response || !job) continue;
      if (job.name === 'HELLO') this.session = frame.session;
      else if (frame.session !== this.session) continue;
      clearTimeout(job.timer);
      this.settle(job, frame);
    }
  }

  settle(job, frame) {
    let reply;
    try {
      reply = read(job.name, frame.payload);
    } catch {
      reply = { result: 'BAD_RESPONSE' };
    }
    this.seen({ way: 'in', name: nameOf(frame.type), result: reply.result, bytes: frame.payload, sequence: frame.sequence });
    this.done(job);
    // BUSY means the request was not carried out: it met the control step's own update.
    if (reply.result === 'BUSY' && job.attempt < ATTEMPTS) setTimeout(() => this.again(job), 3);
    else job.resolve(reply);
    this.next();
  }

  done(job) {
    if (this.urgent === job) this.urgent = null;
    else this.active = null;
  }

  again(job) {
    if (this.closed) return job.reject(new LinkError('closed'));
    if (job.name === 'STOP') return this.halt(job);
    if (MOVES.has(job.name) && job.stops !== this.stops) return job.reject(new LinkError('stopped'));
    this.queue.push(job);
    this.next();
  }

  /**
   * Sends STOP now. A later STOP shares the one under way, unless something that moves the motor has left
   * since: then the reply to come may be about the time before, and STOP is sent anew.
   */
  halt(job) {
    if (this.urgent) {
      this.urgent.others.push(job);
      if (this.urgent.moves === this.moves) return;
      clearTimeout(this.urgent.timer);
      this.send(this.urgent);
      return;
    }
    this.urgent = job;
    this.send(job);
  }

  /** @param attempts how often a lost read is asked for; one that comes round again by itself is asked once */
  call(name, payload = Buffer.alloc(0), attempts = ATTEMPTS) {
    if (this.closed) return Promise.reject(new LinkError('closed'));
    if (this.queue.length >= QUEUE_MAX && name !== 'STOP') return Promise.reject(new LinkError('queue-full'));
    return new Promise((resolve, reject) => {
      if (name === 'STOP') {
        this.stops += 1;
        const dropped = this.queue.filter((j) => MOVES.has(j.name));
        this.queue = this.queue.filter((j) => !MOVES.has(j.name));
        for (const j of dropped) j.reject(new LinkError('stopped'));
      }
      const job = { name, type: typeOf(name), payload, attempt: 0, attempts, stops: this.stops, others: [] };
      job.resolve = (reply) => { for (const j of job.others) j.resolve(reply); resolve(reply); };
      job.reject = (error) => { for (const j of job.others) j.reject(error); reject(error); };
      if (name === 'STOP') return this.halt(job);
      this.queue.push(job);
      this.next();
    });
  }

  next() {
    if (this.active || this.closed) return;
    const job = this.queue.shift();
    if (!job) return;
    this.active = job;
    this.send(job);
  }

  send(job) {
    job.attempt += 1;
    if (MOVES.has(job.name)) this.moves += 1;
    job.moves = this.moves;
    if (job.name !== 'HELLO' || job.attempt === 1) {
      job.sequence = this.sequence;
      this.sequence = (this.sequence + 1) >>> 0;
    }
    if (job.name === 'HELLO') this.session = 0;
    job.timer = setTimeout(() => this.silent(job), QUICK_MS[job.name] ?? REPLY_MS);
    this.seen({ way: 'out', name: job.name, bytes: job.payload, sequence: job.sequence });
    this.write(encode({ type: job.type, sequence: job.sequence, session: this.session, payload: job.payload }));
  }

  silent(job) {
    this.done(job);
    this.lost += 1;
    if (!QUICK_MS[job.name]) this.framer.bytes = [];
    this.seen({ way: 'none', name: job.name, sequence: job.sequence });
    if (job.name === 'STOP' && job.attempt < STOP_ATTEMPTS) return this.halt(job);
    if (REPEATABLE.has(job.name) && job.name !== 'STOP' && job.attempt < job.attempts) this.queue.unshift(job);
    else job.reject(new LinkError('no-reply'));
    this.next();
  }

  close() {
    this.closed = true;
    for (const job of [this.active, this.urgent]) clearTimeout(job?.timer);
    for (const job of [this.active, this.urgent, ...this.queue]) job?.reject(new LinkError('closed'));
    this.active = null;
    this.urgent = null;
    this.queue = [];
  }
}
