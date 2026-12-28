import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { proposalOf } from '../host/proposal.mjs';
import { Records } from '../host/records.mjs';
import { LOOPS, neutral, refuseTarget, STAGES } from '../host/rules.mjs';
import { Link, LinkError } from '../host/link.mjs';
import { typeOf } from '../host/messages.mjs';
import { Session } from '../host/session.mjs';
import { serve } from '../host/server.mjs';
import { decode, encode, Framer } from '../host/wire.mjs';

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const table = read('parameters');
const { vectors } = read('protocol');
const limits = { 'remote-current-cap': 0.5, 'current-limit': 2.5, 'velocity-limit': 200, 'gear-ratio': 2, 'remote-position-cap': 100 };

test('every official frame encodes and decodes to the same bytes', () => {
  assert.ok(vectors.length >= 40);
  for (const [type, role, sequence, session, payload, wire] of vectors) {
    const frame = { type: parseInt(type, 16), role: parseInt(role, 16), sequence: parseInt(sequence, 16), session: parseInt(session, 16), payload: Buffer.from(payload, 'hex') };
    assert.equal(encode(frame).toString('hex'), wire);
    const back = decode(Buffer.from(wire.replace(/00$/, ''), 'hex'));
    for (const key of ['type', 'role', 'sequence', 'session']) assert.equal(back[key], frame[key], `${wire} ${key}`);
    assert.equal(back.payload.toString('hex'), payload);
  }
});

test('a stream cut anywhere gives the same frames, and a damaged one is dropped and counted', () => {
  const good = Buffer.from(vectors[0][5], 'hex');
  const bad = Buffer.from(good);
  bad[3] ^= 0x40;
  const stream = Buffer.concat([good, bad, good]);
  for (let cut = 0; cut <= stream.length; cut += 1) {
    const framer = new Framer();
    const frames = [...framer.feed(stream.subarray(0, cut)), ...framer.feed(stream.subarray(cut))];
    assert.equal(frames.length, 2);
    assert.equal(framer.damaged, 1);
  }
});

test('targets beyond a limit, or not numbers, never leave this computer', () => {
  assert.equal(refuseTarget('current', [0, 0.5], limits), null);
  assert.equal(refuseTarget('current', [0.4, 0.4], limits), 'over-current-limit');
  assert.equal(refuseTarget('velocity', [100], limits), null);
  assert.equal(refuseTarget('velocity', [-100.1], limits), 'over-speed-limit');
  assert.equal(refuseTarget('position', [101], limits), 'over-position-limit');
  for (const bad of [[NaN], [Infinity], ['5'], [], [1, 2], null]) assert.equal(refuseTarget('velocity', bad, limits), 'bad-value');
  assert.equal(refuseTarget('sideways', [1], limits), 'bad-value');
  assert.equal(refuseTarget('impedance', [0, 0, -1, 0, 0], limits), 'bad-value');
});

test('the output switches on with a target that asks for no motion', () => {
  assert.deepEqual(neutral('velocity', { position: 3 }, [50]), [0]);
  assert.deepEqual(neutral('position', { position: 3 }, [50]), [3]);
  assert.deepEqual(neutral('impedance', { position: 3 }, [9, 1, 2, 0.1, 1]), [3, 0, 0, 0.1, 0]);
  assert.equal(LOOPS.current.accepts(-0.1, limits), false);
  assert.equal(LOOPS.position.accepts(13, limits), false);
});

test('a calibration step names the one that is missing', () => {
  assert.equal(STAGES.rotor.needs({}), null);
  assert.equal(STAGES.electrical.needs({}), 'no-commutation');
  assert.equal(STAGES.inertia.needs({ 'commutation-valid': 1 }), 'no-model');
  assert.equal(STAGES.cogging.needs({ 'commutation-valid': 1, 'adc-zero-state': 1, 'velocity-kp': 0 }), 'no-speed-gains');
  const ready = { 'commutation-valid': 1, 'adc-zero-state': 1, 'velocity-kp': 1, 'pole-pairs': 7, 'encoder-lut-enable': 1, 'velocity-limit': 12 };
  assert.equal(STAGES['encoder-fine'].needs(ready), null);
  assert.equal(STAGES['encoder-fine'].needs({ ...ready, 'encoder-lut-enable': 0 }), 'encoder-table-off');
  assert.equal(STAGES['encoder-fine'].needs({ ...ready, 'velocity-limit': 7 }), 'speed-limit-low');
});

test('a proposal needs a reason, known writable names and values in range', () => {
  const ask = (input) => proposalOf(input, table, limits);
  assert.equal(ask({ changes: { 'velocity-bandwidth': 20 } }).reason, 'needs-a-reason');
  assert.equal(ask({ reason: 'r', changes: { nothing: 1 } }).reason, 'not-writable');
  assert.equal(ask({ reason: 'r', changes: { 'commutation-valid': 1 } }).reason, 'not-writable');
  assert.equal(ask({ reason: 'r', changes: { 'velocity-bandwidth': 1e6 } }).reason, 'out-of-range');
  assert.equal(ask({ reason: 'r', trial: { loop: 'velocity', value: 5000 } }).reason, 'trial-not-allowed');
  assert.equal(ask({ reason: 'r' }).reason, 'empty');
  assert.equal(ask({ reason: 'r', changes: { 'velocity-bandwidth': 20 } }).ok, true);
});

test('a record is never overwritten, and a strange id reads nothing', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'falcon-records-'));
  const records = new Records(folder);
  const record = { id: 'one', kind: 'run', loop: null, mode: 'velocity', at: 1, ending: 'stopped', source: null, rows: [[0, 1, 0, 0, 0, 0, 0, 1, 0], [1, 2, 0, 0, 0, 0, 0, 1, 0]], targets: [[0, 1]], fast: null, fault: null };
  await records.keep(record);
  await assert.rejects(records.keep({ ...record, ending: 'fault' }), { code: 'EEXIST' });
  assert.equal(records.read('../one'), null);
  assert.equal(JSON.parse(await new Records(folder).read('one')).ending, 'stopped');
});

test('the host answers nobody without a key and gives an agent no way to move the motor', async () => {
  const host = await serve(0, { home: mkdtempSync(join(tmpdir(), 'falcon-host-')) });
  const at = `http://127.0.0.1:${host.port}`;
  const post = (path, body, headers = {}) => fetch(at + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const agent = { authorization: `Bearer ${host.agentKey}` };
  try {
    assert.equal((await fetch(`${at}/api/state`)).status, 401);
    assert.equal((await fetch(`${at}/api/state`, { headers: agent })).status, 200);
    assert.equal((await fetch(`${at}/api/state`, { headers: { ...agent, origin: 'http://elsewhere.example' } })).status, 403);
    for (const action of ['start', 'write', 'save', 'calibrate', 'trial', 'connect', 'stop']) assert.equal((await post('/api/do', { action }, agent)).status, 403, action);
    assert.equal((await fetch(`${at}/api/events?page=12345678`, { headers: agent })).status, 404);
    for (const path of ['/host/server.mjs', '/.local/agent-key', '/package.json', '/src/%2e%2e/package.json', '/src/..%5cpackage.json', '/src/..%5c.local%5cvirtual%5cbuild.json', '/%5c%5cserver%5cshare%5cx.json']) assert.equal((await fetch(at + path)).status, 404, path);
    const front = await fetch(`${at}/`);
    assert.deepEqual([front.status, front.headers.get('set-cookie')], [401, null], 'the front page hands out no key');
    const link = host.link();
    const page = await fetch(link, { redirect: 'manual' });
    const cookie = page.headers.get('set-cookie');
    assert.equal((await fetch(link, { redirect: 'manual' })).status, 401, 'a link opens one browser, once');
    assert.match(cookie, /HttpOnly; SameSite=Strict/);
    const person = { cookie: cookie.split(';')[0] };
    assert.equal((await post('/api/do', { action: 'start', args: { mode: 'velocity', values: [1] }, page: 'nobody-listening' }, person)).status, 409);
    assert.equal((await post('/api/do', { action: 'constructor' }, person)).status, 404);
  } finally { await host.close(); }
});

test('a fault cleared while its record is still being completed is recorded all the same', async () => {
  const kept = [];
  const session = new Session(table, (kind, detail) => { if (kind === 'record') kept.push(detail); });
  session.link = { framer: { damaged: 0 }, lost: 0, call: async () => ({ result: 'OK', valid: 0 }) };
  const done = session.tripped({ faults: 1 << 16, mode: 'velocity' });
  session.fault = null;
  await done;
  assert.deepEqual(kept.map((r) => [r.ending, r.fault.faults]), [['fault', ['DRIVER_FAULT']]]);
});

test('STOP leaves at once past an unanswered request, and takes back what would move the motor', async () => {
  const out = { sent: [] };
  const link = new Link((bytes) => out.sent.push(decode(bytes.subarray(0, -1)).type), () => {});
  const waiting = link.call('TELEMETRY_READ').catch((e) => e.reason);
  const arm = link.call('ARM').catch((e) => e.reason);
  const read = link.call('PARAM_READ', Buffer.from([1, 0])).catch((e) => e.reason);
  link.call('STOP').catch(() => {});
  assert.deepEqual(out.sent, [typeOf('TELEMETRY_READ'), typeOf('STOP')]);
  assert.equal(await arm, 'stopped');
  link.close();
  assert.deepEqual([await waiting, await read], ['closed', 'closed']);
});

test('a second STOP is sent anew when something that moves the motor has left since the first', async () => {
  const sent = [];
  const link = new Link((bytes) => sent.push(decode(bytes.subarray(0, -1)).type), () => {});
  link.call('STOP').catch(() => {});
  link.call('STOP').catch(() => {});
  assert.equal(sent.length, 1, 'the first covers the second');
  link.call('CALIBRATE_START', Buffer.from([1])).catch(() => {});
  link.call('STOP').catch(() => {});
  assert.deepEqual(sent, ['STOP', 'CALIBRATE_START', 'STOP'].map(typeOf));
  link.close();
});

test('a read that is due again anyway is asked once, so its loss does not hold back the next command', async () => {
  const sent = [];
  const link = new Link((bytes) => sent.push(decode(bytes.subarray(0, -1)).type), () => {});
  const lost = link.call('PARAM_READ_BATCH', Buffer.from([1, 119, 0]), 1);
  link.call('SETPOINT').catch(() => {});
  const began = performance.now();
  await assert.rejects(lost, { reason: 'no-reply' });
  assert.ok(performance.now() - began < 90, 'given up well inside the 100 ms the command lives');
  assert.deepEqual(sent, ['PARAM_READ_BATCH', 'SETPOINT'].map(typeOf));
  link.close();
});

/** A session on a device that does what it is told, slowly enough to be interrupted anywhere. */
function rigged(ms) {
  const session = new Session(table, () => {});
  const state = { state: 'disabled', result: 'OK', sampled: false, inhibited: true, stopping: false, faults: 0, mode: 'velocity', position: 0, dirty: false, sensorFresh: true };
  const sent = [];
  let id = 0;
  let stops = 0;
  Object.assign(session, { phase: 'open', source: { kind: 'virtual' }, device: { locked: true }, status: { ...state }, values: { 'commutation-valid': 1, 'adc-zero-state': 1, 'velocity-kp': 1, 'velocity-limit': 200, 'gear-ratio': 1, 'command-lease-us': 100000, 'remote-position-cap': 100 } });
  const later = () => new Promise((go) => setTimeout(go, ms));
  session.link = { framer: { damaged: 0 }, lost: 0, close() {}, async call(name) {
    sent.push(name);
    if (name === 'STOP') { stops += 1; state.state = 'disabled'; state.inhibited = true; return { result: 'ACCEPTED' }; }
    const mine = stops;
    await later();
    if (mine !== stops && ['ARM', 'START', 'CALIBRATE_START', 'SETPOINT'].includes(name)) throw new LinkError('stopped');
    if (name === 'ARM') { state.state = 'ready'; id += 1; return { result: 'ACCEPTED', id }; }
    if (name === 'START') { state.state = 'running'; state.inhibited = false; id += 1; return { result: 'ACCEPTED', id }; }
    if (name === 'LIFECYCLE_READ') return { result: 'OK', id, receipt: 'APPLIED', state: state.state };
    if (name === 'TELEMETRY_READ') return { ...state };
    return { result: 'ACCEPTED' };
  } };
  session.loop(session.generation);
  return { session, sent, state };
}

test('a stop at any moment of starting leaves the output off, with nothing armed after it', async () => {
  for (let after = 0; after <= 40; after += 2) {
    const { session, sent, state } = rigged(3);
    const start = session.start({ mode: 'velocity', values: [5], owner: 'a' });
    await new Promise((go) => setTimeout(go, after));
    const stopped = await session.stop();
    await start;
    await new Promise((go) => setTimeout(go, 30));
    assert.equal(stopped.ok, true, `${after} ms: confirmed`);
    assert.deepEqual([state.state, session.moving, session.hold], ['disabled', false, null], `${after} ms`);
    const late = sent.slice(sent.lastIndexOf('STOP') + 1).filter((name) => ['ARM', 'START', 'SETPOINT'].includes(name));
    assert.deepEqual(late, [], `${after} ms`);
    session.link = null;
  }
});

test('a calibration that waits for the rotor to rest is stopped like any motion', async () => {
  const { session, sent } = rigged(1);
  const asked = session.calibrate('rotor', 'a');
  await new Promise((go) => setTimeout(go, 20));
  assert.deepEqual([session.moving, session.owner], [true, 'a']);
  await session.stop();
  assert.equal((await asked).reason, 'stopped');
  assert.equal(sent.includes('CALIBRATE_START'), false);
  session.link = null;
});

test('who set the motor moving stays its owner when another page asks in vain', async () => {
  const { session } = rigged(1);
  await session.start({ mode: 'velocity', values: [5], owner: 'a' });
  assert.equal((await session.start({ mode: 'velocity', values: [9], owner: 'b' })).reason, 'moving');
  assert.equal(session.owner, 'a');
  await session.stop();
  session.link = null;
});
