import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode } from '../src/data/recordings.js';
import { analyse } from '../src/core/analysis.js';
import { check, propose, suggest, verdict } from '../src/core/plan.js';
import { finish, learnCogging, learnEncoder, run } from '../src/sim/bench.js';
import { gainsFor } from '../src/sim/plant.js';
import { DEFAULTS, SimSession } from '../src/sim/session.js';

const board = decode(JSON.parse(readFileSync(new URL('../data/recordings.json', import.meta.url))));
const flaws = { cogging: Float32Array.from(board.cogging.codes, (c) => c * board.cogging.scaleA), encoder: board.luts.cal9b };
const trips = { overspeed: 280, overcurrent: 1.5, divergenceS: 0.3 };
const turn = (speed, extra = {}, turns = 2) => {
  const settings = { ...gainsFor(60), limit: 0.6, coggingTable: null, encoderTable: null, ...extra };
  const r = finish(run({ flaws, speed, turns, settings, trips }));
  return r.fault ? r : analyse({ codes: r.codes, iq: r.iq, periodS: r.every * 4e-4, speed, direction: 1, lut: settings.encoderTable });
};

test('the model follows the board up the bandwidth ladder', () => {
  const ratios = [];
  for (const hz of [10, 20, 30, 45, 60, 80]) {
    for (const speed of [0.5, 1, 3, 6, 15]) {
      const real = board.runs.bandwidth.find((r) => r.row === String(hz) && r.speed === speed).reading.std;
      ratios.push(turn(speed, gainsFor(hz)).figures.std / real);
    }
  }
  for (const r of ratios) assert.ok(r > 0.45 && r < 2, `ratio ${r}`);
  const middle = [...ratios].sort((a, b) => a - b)[ratios.length / 2];
  assert.ok(middle > 0.8 && middle < 1.2, `median ratio ${middle}`);
});

test('100 Hz oscillates in the model as it did on the board', () => {
  assert.ok(turn(15, gainsFor(100)).iqRipple > 0.1);
  assert.ok(turn(15, gainsFor(80)).iqRipple < 0.1);
});

test('learned tables take out what they are for', () => {
  const cogging = finish(learnCogging({ flaws, encoderTable: null }));
  assert.ok(turn(3, { coggingTable: cogging.table }).figures.std < 0.5 * turn(3).figures.std);
  const encoder = finish(learnEncoder({ flaws }));
  assert.ok(encoder.kept.includes(1) && encoder.kept.includes(2));
  assert.ok(turn(180, { encoderTable: encoder.table }, 20).iqRipple < 0.3 * turn(180, {}, 20).iqRipple);
});

const drive = (session) => { for (let i = 0; i < 20000 && session.moving; i += 1) session.advance(200); };

test('nothing moves without a signature, and STOP leaves the rest unmeasured', () => {
  const session = new SimSession(flaws);
  const { plan } = propose({ question: 'q', ...suggest('open', DEFAULTS) }, 'agent');
  assert.equal(session.execute({ ...plan, id: 1 }, null), 'unsigned');
  assert.equal(session.state, 'idle');
  assert.equal(session.execute({ ...plan, id: 1 }, Date.now()), null);
  session.advance(16);
  session.stop();
  assert.equal(session.state, 'idle');
  assert.equal(session.plan.status, 'stopped');
  assert.equal(Object.keys(session.plan.cells).length, 1);
  session.advance(1000);
  assert.equal(Object.keys(session.plan.cells).length, 1);
});

test('a ladder ends itself when the loop starts to oscillate', () => {
  const session = new SimSession(flaws);
  const { plan } = propose({ question: 'q', turns: 2, current: 0.6, speeds: [3, 15], rows: [60, 100].map((hz) => ({ hz, cogging: false, encoder: false })) }, 'person');
  session.execute({ ...plan, id: 1 }, Date.now());
  drive(session);
  assert.equal(session.plan.stopped, 'RIPPLE');
  assert.equal(verdict(session.plan).best.row.hz, 60);
});

test('settings that need a missing table are refused, and a power cycle forgets unsaved tables', () => {
  const session = new SimSession(flaws);
  assert.equal(session.start({ ...DEFAULTS, cogging: true }), 'no-cogging');
  session.learn('cogging');
  assert.equal(session.start(DEFAULTS), 'moving');
  drive(session);
  assert.ok(session.tables.cogging);
  session.reboot();
  assert.equal(session.tables.cogging, null);
  session.learn('cogging');
  drive(session);
  session.save(DEFAULTS);
  session.reboot();
  assert.ok(session.tables.cogging);
});

test('a run past what the voltage allows trips, and only clearing the fault lets it run again', () => {
  const session = new SimSession(flaws);
  session.start({ ...DEFAULTS, speed: 230, turns: 20 });
  drive(session);
  assert.equal(session.state, 'fault');
  assert.equal(session.start(DEFAULTS), 'fault');
  session.clearFault();
  assert.equal(session.start(DEFAULTS), null);
  session.stop();
});

test('a plan outside the hard limits never reaches the signature', () => {
  const good = { question: 'q', turns: 2, current: 0.6, speeds: [3], rows: [{ hz: 60, cogging: false, encoder: false }] };
  assert.deepEqual(check(good), []);
  assert.deepEqual(check({ ...good, speeds: [500] }), ['speeds']);
  assert.deepEqual(check({ ...good, current: 3 }), ['current']);
  assert.deepEqual(check({ ...good, rows: [{ hz: 60 }] }), ['rows']);
  assert.deepEqual(check({ ...good, turns: 20, speeds: [0.5, 0.6, 0.7, 0.8] }), ['seconds']);
  assert.deepEqual(check(null), ['plan']);
});
