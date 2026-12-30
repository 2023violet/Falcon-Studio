import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { proposalOf } from '../host/proposal.mjs';
import { Records } from '../host/records.mjs';
import { LOOPS, neutral, refuseTarget, STAGES } from '../host/rules.mjs';
import { Link, LinkError } from '../host/link.mjs';
import { typeOf } from '../host/messages.mjs';
import { build, COLUMNS } from '../host/motor.mjs';
import { Session } from '../host/session.mjs';
import { serve } from '../host/server.mjs';
import { simulatorPath } from '../host/virtual.mjs';
import { decode, encode, Framer } from '../host/wire.mjs';

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const table = read('parameters');
const { vectors } = read('protocol');
const limits = { 'remote-current-cap': 0.5, 'current-limit': 2.5, 'velocity-limit': 200, 'gear-ratio': 2, 'remote-position-cap': 100 };

// The host runs the program built from crates/falcon; an old one would test something else.
assert.equal(build(), null);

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
    for (const action of ['start', 'write', 'save', 'calibrate', 'trial', 'connect', 'inspect', 'update', 'stop']) assert.equal((await post('/api/do', { action }, agent)).status, 403, action);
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

test('a workbench that cannot start leaves the key of the one that runs alone', async () => {
  const home = mkdtempSync(join(tmpdir(), 'falcon-host-'));
  const host = await serve(0, { home });
  try {
    await assert.rejects(serve(host.port, { home }), { code: 'EADDRINUSE' });
    assert.equal(readFileSync(join(home, 'agent-key'), 'utf8'), host.agentKey);
  } finally { await host.close(); }
});

test('a reason that arrives in pieces keeps its Chinese characters', async () => {
  const host = await serve(0, { home: mkdtempSync(join(tmpdir(), 'falcon-host-')) });
  try {
    const reason = '把速度环提到二十赫兹';
    const text = Buffer.from(JSON.stringify({ reason, changes: { 'velocity-bandwidth': 20 } }));
    const middle = text.indexOf(Buffer.from('环')) + 1;
    const body = new ReadableStream({ async start(out) { out.enqueue(text.subarray(0, middle)); await new Promise((go) => setTimeout(go, 100)); out.enqueue(text.subarray(middle)); out.close(); } });
    const headers = { 'content-type': 'application/json', authorization: `Bearer ${host.agentKey}` };
    const at = `http://127.0.0.1:${host.port}/api`;
    assert.equal((await fetch(`${at}/propose`, { method: 'POST', headers, body, duplex: 'half' })).status, 200);
    assert.equal((await (await fetch(`${at}/state`, { headers })).json()).proposal.reason, reason);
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

// ── The whole chain: page, host, the program that drives, the virtual motor ──────────

const LOCAL = new URL('../.local/', import.meta.url);
const local = (path) => fileURLToPath(new URL(path, LOCAL));
const SIMULATOR = simulatorPath(local(''));

/** A home with a calibrated virtual motor, whose simulator has a name of its own to be found by. */
function furnished() {
  const home = mkdtempSync(join(tmpdir(), 'falcon-chain-'));
  const flash = local(`verify/calibrated-2804-${table.commit}.flash`);
  assert.ok(existsSync(flash), `no calibrated virtual motor at ${flash}: node tools/verify.mjs run makes one`);
  mkdirSync(join(home, 'devices'));
  copyFileSync(flash, join(home, 'devices', '2804.flash'));
  const name = `${home.split(/[\\/]/).at(-1)}.exe`;
  copyFileSync(SIMULATOR, join(home, name));
  const alive = () => spawnSync('tasklist', ['/NH', '/FI', `IMAGENAME eq ${name}`], { encoding: 'utf8' }).stdout.includes('falcon-');
  return { home, simulator: join(home, name), alive };
}

const until = async (what, good, ms = 10_000) => {
  for (const end = performance.now() + ms; !await good();) {
    if (performance.now() > end) throw new Error(`never came: ${what}`);
    await new Promise((go) => setTimeout(go, 5));
  }
};

/** A page as the browser would be one: it holds the key, listens, and starts the motor. */
async function visitor(link, drives = true) {
  const cookie = (await fetch(link, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0];
  const at = new URL(link).origin;
  const page = `page-${Math.random().toString(36).slice(2).padEnd(8, '0')}`;
  const closing = new AbortController();
  const events = await fetch(`${at}/api/events?page=${page}`, { headers: { cookie }, signal: closing.signal });
  (async () => { try { for await (const part of events.body) void part; } catch { /* closed */ } })();
  const act = async (action, args = {}) => (await fetch(`${at}/api/do`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ action, args, page }) })).json();
  const state = async () => (await fetch(`${at}/api/state`, { headers: { cookie } })).json();
  if (!drives) return { act, state, close: () => closing.abort() };
  assert.equal((await act('connect', { motor: '2804', event: 'none', after: 20 })).ok, true);
  await until('ready to run', async () => (await state()).ready.velocity.length === 0);
  assert.equal((await act('start', { mode: 'velocity', values: [20] })).ok, true);
  return { act, state, close: () => closing.abort() };
}

/** A host in this process, with its motor turning. */
async function turning() {
  const place = furnished();
  process.env.FALCON_SIMULATOR = place.simulator;
  const host = await serve(0, { home: place.home });
  const page = await visitor(host.link());
  await until('turning', () => host.session.samples.at(-1)?.[1] > 15);
  assert.ok(place.alive());
  return { ...place, host, page };
}

test('a page that closes stops the motor it started, and the run is kept', async () => {
  const { host, page } = await turning();
  try {
    const from = performance.now();
    page.close();
    await until('off', () => host.session.status.state === 'disabled' && !host.session.moving, 1500);
    assert.ok(performance.now() - from < 1000);
    await until('the record', () => host.records.heads.length === 1);
    assert.deepEqual([host.records.heads[0].ending, host.records.heads[0].kind], ['page-gone', 'run']);
    const record = JSON.parse(await host.records.read(host.records.heads[0].id));
    assert.deepEqual(record.columns, COLUMNS);
    assert.ok(record.rows.length > 10 && record.rows.every((row) => row.length === COLUMNS.length));
  } finally { await host.close(); }
});

test('a page that closes before its start is answered stops it as well, whoever else looks on', async () => {
  const { host, page } = await turning();
  try {
    assert.equal((await page.act('stop')).ok, true);
    await until('the run has ended', () => !host.session.run);
    const other = await visitor(host.link(), false);
    const { ask } = host.session;
    let started = null;
    host.session.ask = (what, ...more) => {
      const answer = ask.call(host.session, what, ...more);
      // The page is gone while the program is still busy with it.
      if (what === 'start') { started = answer; page.close(); }
      return answer;
    };
    page.act('start', { mode: 'velocity', values: [20] }).catch(() => {});
    await until('asked for', () => started);
    await started;
    await until('off', () => host.session.status.state === 'disabled' && !host.session.moving, 1500);
    await new Promise((go) => setTimeout(go, 500));
    assert.deepEqual([host.session.status.state, host.session.moving], ['disabled', false]);
    assert.ok(host.session.journal.some((e) => e.text === 'stop' && e.why === 'page-gone'));
    other.close();
  } finally { await host.close(); }
});

test('a host that hangs for longer than a second finds its motor stopped, and it stays so', async () => {
  const { host } = await turning();
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1600);
    // What it reads now was reported while it hung.
    await until('told of it', () => !host.session.run, 1000);
    assert.equal(host.session.status.state, 'disabled');
    await until('the record', () => host.records.heads.length === 1);
    assert.equal(host.records.heads[0].ending, 'page-gone');
    const { rows } = JSON.parse(await host.records.read(host.records.heads[0].id));
    assert.ok(rows.at(-1)[0] - rows[0][0] < 1.6, 'it had stopped before the host was back');
    await new Promise((go) => setTimeout(go, 300));
    assert.deepEqual([host.session.status.state, host.session.moving, host.session.hold], ['disabled', false, null]);
  } finally { await host.close(); }
});

test('a calibration is aborted when its page closes', async () => {
  const { host, page } = await turning();
  try {
    assert.equal((await page.act('stop')).ok, true);
    assert.equal((await page.act('calibrate', { stage: 'rotor' })).ok, true);
    await until('it measures', () => ['ALIGN', 'SWEEP'].includes(host.session.calibration.state), 20_000);
    page.close();
    await until('aborted', () => !host.session.calibration.running, 2000);
    assert.deepEqual([host.session.calibration.state, host.session.calibration.failure], ['FAILED', 'ABORTED']);
  } finally { await host.close(); }
});

test('when the program that drives is killed the motor is off, the host says so, and a new connection starts nothing', async () => {
  const { host, page, alive } = await turning();
  try {
    const { generation } = host.session;
    // A process killed in the middle of a line leaves half of it behind.
    host.session.child.stdout.push('{"record":{"id"');
    host.session.child.kill('SIGKILL');
    await until('off', () => !alive(), 3000);
    await until('told of it', () => host.session.phase === 'lost', 1000);
    assert.deepEqual([host.session.moving, (await page.act('stop')).reason], [false, 'closed']);
    assert.equal(host.session.journal.at(-1).text, 'link-lost');
    assert.deepEqual((await page.state()).ready.velocity, ['closed']);
    assert.equal((await page.act('connect', { motor: '2804', event: 'none', after: 20 })).ok, true);
    assert.ok(host.session.generation > generation);
    await new Promise((go) => setTimeout(go, 300));
    assert.deepEqual([host.session.status.state, host.session.moving], ['disabled', false]);
  } finally { await host.close(); }
});

test('when the host is killed the motor is off', async () => {
  const { home, simulator, alive } = furnished();
  const program = `import { serve } from ${JSON.stringify(new URL('../host/server.mjs', import.meta.url).href)}; const host = await serve(0, { home: ${JSON.stringify(home)} }); console.log(host.link());`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', program], { env: { ...process.env, FALCON_SIMULATOR: simulator }, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    let link = '';
    child.stdout.on('data', (text) => { link += text; });
    await until('its link', () => link.includes('\n'));
    const page = await visitor(link.trim());
    await until('running', async () => (await page.state()).status.state === 'running');
    assert.ok(alive());
    child.kill('SIGKILL');
    await until('off', () => !alive(), 3000);
  } finally { child.kill('SIGKILL'); }
});
