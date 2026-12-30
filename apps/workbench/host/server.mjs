/**
 * The workbench's own process, on this computer only. The page and an agent both talk to it in
 * intentions, never in protocol bytes. The page, opened by a person, may move the motor. An agent
 * holds a different key that reads and proposes, and nothing more.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLUMNS, Motor } from './motor.mjs';
import { proposalOf } from './proposal.mjs';
import { Records } from './records.mjs';
import { EVENTS, MOTORS, simulator, virtualMotor } from './virtual.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const OPEN = ['index.html', 'src', 'styles', 'data'];
/** A firmware for the largest chip, two digits a byte, and what goes around it. */
const BODY_MAX = 272 * 1024;
const FRAME_MS = 33;
/** Seconds of readings a page starts with: the last minute, which it also reports on. */
const PAGE_S = 60;
const STRANGER = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Falcon Studio</title><body style="font:16px/1.7 system-ui;max-width:36em;margin:15vh auto;padding:0 24px"><p>这个浏览器还没有被允许操作电机。请回到启动工作台的窗口，用那里最新的一条链接打开。</p><p lang="en">This browser may not operate the motor yet. Go back to the window that started the workbench and use the newest link shown there.</p>';

const same = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * @param invited told of the next link that opens a page, once the present one is used
 * @param board the serial port of a real board. Without it none can be connected, whatever a page asks for
 */
export function serve(port, { home = join(ROOT, '.local'), invited = null, board = null } = {}) {
  mkdirSync(join(home, 'devices'), { recursive: true });
  const personKey = randomBytes(24).toString('hex');
  // Opens one browser as the person's, once. An agent that fetches the front page gets no key to the motor.
  let ticket = randomBytes(24).toString('hex');
  const agentKey = randomBytes(24).toString('hex');
  const table = JSON.parse(readFileSync(join(ROOT, 'data/parameters.json'), 'utf8'));
  const records = new Records(join(home, 'records'));
  const pages = new Map();
  let proposal = null;
  let proposals = 0;

  const tell = (kind, detail) => {
    const text = `event: ${kind}\ndata: ${JSON.stringify(detail)}\n\n`;
    for (const page of pages.values()) page.write(text);
  };
  const session = new Motor(table, (kind, detail) => {
    if (kind === 'state') queueState();
    else if (kind === 'journal') tell('journal', detail);
    else if (kind === 'record') {
      records.keep(detail).then((head) => tell('record', head), (error) => session.note('event', 'record-failed', { detail: error.message }));
    }
  }, board);
  const whole = () => {
    // A proposal was made for one motor in one connection; another one is another matter.
    if (proposal && proposal.generation !== session.generation) { session.note('event', 'proposal-dropped', { id: proposal.id }); proposal = null; }
    return { ...session.view(), proposal };
  };
  let queued = false;
  const queueState = () => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; tell('state', whole()); }, 15);
  };
  let beats = 0;
  const beat = setInterval(() => {
    // A page that hears nothing cannot know what the motor does; this tells it the host is alive.
    beats += 1;
    if (beats % 8 === 0) tell('beat', beats);
    const rows = session.takeFresh();
    if (rows.length && pages.size) tell('samples', { generation: session.generation, rows });
  }, FRAME_MS);

  /** One of the virtual motors, as the session takes it. */
  const virtual = ({ motor, event, after }) => {
    const built = simulator(home);
    if (!built) return { ok: false, reason: 'no-simulator' };
    if (!MOTORS.some((m) => m.id === motor) || !EVENTS.some((e) => e.id === event) || !(after >= 1 && after <= 600)) return { ok: false, reason: 'bad-value' };
    return { about: { id: `virtual-${motor}`, kind: 'virtual', motor, event, after, commit: built.commit ?? null, uncommitted: built.uncommitted ?? null },
      motor: virtualMotor({ ...built, motor, event, after, flash: join(home, 'devices', `${motor}.flash`) }) };
  };
  const actions = {
    connect({ motor, event, after, locked }) {
      // What a board was when it was first seen, with its firmware locked. The program keeps and compares it.
      const kept = join(home, 'board', `${motor}.json`);
      if (motor === 'board1') return board ? session.connect({ id: 'board1', motor, port: board }, { board: kept }) : { ok: false, reason: 'no-board' };
      const built = simulator(home);
      if (!built) return { ok: false, reason: 'no-simulator' };
      if (motor === 'practice') {
        const lock = locked !== false;
        // Practice begins with the locked one, and the motor may have been calibrated anew since the last time.
        if (lock && ['closed', 'lost'].includes(session.phase)) rmSync(kept, { force: true });
        return session.connect({ id: 'virtual-practice', motor, commit: built.commit ?? null, uncommitted: built.uncommitted ?? null },
          { ...virtualMotor({ ...built, motor: '2804', flash: join(home, 'devices', '2804.flash') }), board: kept, locked: lock });
      }
      const chosen = virtual({ motor, event, after });
      return chosen.reason ? chosen : session.connect(chosen.about, chosen.motor);
    },
    inspect: ({ image }) => session.inspect(image),
    /** Without a motor connected, `source` names the one that waits for a firmware. */
    update({ image, older, source }) {
      const chosen = source ? virtual(source) : null;
      if (chosen?.reason) return chosen;
      return session.update({ image, older: older === true, kept: join(home, 'firmware'), ...(chosen ? { about: chosen.about, ...chosen.motor } : {}) });
    },
    disconnect: () => session.disconnect(),
    restart: () => session.restart(),
    start: ({ mode, values, seconds }, page) => session.start({ mode, values, seconds, owner: page }),
    rehearse: (args, page) => session.rehearse(page),
    target: ({ values }) => session.retarget(values),
    trial: ({ loop, value, from, length }, page) => session.trial({ loop, value, from, length, owner: page }),
    calibrate: ({ stage }, page) => session.calibrate(stage, page),
    stop: () => session.stop(),
    write: ({ changes }) => (changes && typeof changes === 'object' ? session.write(changes) : { ok: false, reason: 'bad-value' }),
    save: () => session.save(),
    clear: () => session.clearFault(),
    settle({ id }) {
      if (proposal?.id === id) { proposal = null; queueState(); }
      return { ok: true };
    },
  };

  const json = (response, code, value) => response.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(value));
  const body = async (request) => {
    let text = '';
    request.setEncoding('utf8');
    for await (const part of request) {
      text += part;
      if (text.length > BODY_MAX) throw new Error('too large');
    }
    const value = JSON.parse(text || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value;
  };

  const server = createServer(async (request, response) => {
    try {
      const local = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`];
      // Other names pointing here, and other sites' pages, get nothing.
      if (!local.includes(request.headers.host)) return response.writeHead(403).end();
      const { origin } = request.headers;
      if (origin && !local.includes(origin.replace('http://', ''))) return response.writeHead(403).end();
      const url = new URL(request.url, 'http://local');
      const path = decodeURIComponent(url.pathname);
      const person = same(new RegExp(`(?:^|; )${cookie()}=([0-9a-f]+)`).exec(request.headers.cookie ?? '')?.[1], personKey);
      if (path === '/open') return enter(url.searchParams.get('ticket'), person, response);
      if (!path.startsWith('/api/')) return person || path !== '/' ? await file(path, response) : response.writeHead(401, { 'content-type': 'text/html; charset=utf-8' }).end(STRANGER);
      const agent = same(request.headers.authorization?.replace('Bearer ', ''), agentKey);
      if (!person && !agent) return json(response, 401, { ok: false, reason: 'no-key' });

      if (request.method === 'GET') {
        if (path === '/api/state') return json(response, 200, whole());
        if (path === '/api/samples') return json(response, 200, { columns: COLUMNS, generation: session.generation, rows: session.samples.filter((r) => r[0] >= (session.samples.at(-1)[0] - PAGE_S)) });
        if (path === '/api/journal') return json(response, 200, { journal: session.journal, frames: session.frames });
        if (path === '/api/records') return json(response, 200, records.heads);
        if (path === '/api/start') return json(response, 200, { motors: MOTORS.map(({ args, ...m }) => m), events: EVENTS.map(({ args, ...e }) => e), simulator: Boolean(simulator(home)), board, columns: COLUMNS });
        const id = /^\/api\/records\/([\w-]+)$/.exec(path)?.[1];
        const found = id && records.read(id);
        if (found) return response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(await found);
        if (path === '/api/events' && person) return listen(url.searchParams.get('page'), response);
        return json(response, 404, { ok: false, reason: 'unknown' });
      }
      if (request.method !== 'POST' || !request.headers['content-type']?.startsWith('application/json')) return json(response, 405, { ok: false, reason: 'unknown' });
      const input = await body(request);
      if (path === '/api/propose') {
        // An agent waits its turn: a proposal nobody has answered yet is not replaced.
        if (proposal) return json(response, 409, { ok: false, reason: 'proposal-open' });
        if (session.view().board) return json(response, 409, { ok: false, reason: 'not-on-a-board' });
        const checked = proposalOf(input, table, session.values);
        if (!checked.ok) return json(response, 422, checked);
        proposals += 1;
        proposal = { id: proposals, author: agent && !person ? 'agent' : 'person', at: Date.now(), generation: session.generation, ...checked.proposal };
        session.note('event', 'proposed', { id: proposal.id });
        queueState();
        return json(response, 200, { ok: true, id: proposal.id });
      }
      if (path !== '/api/do') return json(response, 404, { ok: false, reason: 'unknown' });
      if (!person) return json(response, 403, { ok: false, reason: 'needs-a-person' });
      const { action, args = {}, page } = input;
      if (!Object.hasOwn(actions, action) || !args || typeof args !== 'object') return json(response, 404, { ok: false, reason: 'unknown' });
      if (action !== 'stop' && !pages.has(page)) return json(response, 409, { ok: false, reason: 'page-not-listening' });
      return json(response, 200, await actions[action](args, page));
    } catch (error) {
      if (!response.headersSent) json(response, 400, { ok: false, reason: 'bad-request', detail: error.message });
    }
  });

  function listen(page, response) {
    if (!page || !/^[\w-]{8,64}$/.test(page)) return json(response, 400, { ok: false, reason: 'bad-value' });
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    response.write(`retry: 800\nevent: state\ndata: ${JSON.stringify(whole())}\n\n`);
    pages.get(page)?.end();
    pages.set(page, response);
    response.on('close', () => {
      if (pages.get(page) !== response) return;
      pages.delete(page);
      // Whoever set the motor moving must still be watching it.
      if (session.moving && (session.movesFor(page) || !pages.size)) session.stop('page-gone');
    });
  }

  /** Cookies are shared by every port of this computer, so each host names its own. */
  function cookie() { return `falcon-${server.address().port}`; }

  function enter(given, person, response) {
    if (!same(given ?? '', ticket)) return person ? response.writeHead(303, { location: '/' }).end() : response.writeHead(401, { 'content-type': 'text/html; charset=utf-8' }).end(STRANGER);
    ticket = randomBytes(24).toString('hex');
    response.writeHead(303, { location: '/', 'cache-control': 'no-store', 'set-cookie': `${cookie()}=${personKey}; HttpOnly; SameSite=Strict; Path=/` }).end();
    invited?.(invite());
  }
  const invite = () => `http://127.0.0.1:${server.address().port}/open?ticket=${ticket}`;

  async function file(path, response) {
    const name = path === '/' ? 'index.html' : path.slice(1);
    const target = resolve(ROOT, name);
    const type = TYPES[extname(target)];
    // Judged after resolving: on Windows a backslash separates folders too.
    if (!type || !OPEN.includes(relative(ROOT, target).split(sep)[0])) return response.writeHead(404).end();
    try {
      const content = await readFile(target);
      response.writeHead(200, {
        'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
      }).end(content);
    } catch {
      response.writeHead(404).end();
    }
  }

  const close = async () => {
    clearInterval(beat);
    await session.close();
    for (const page of pages.values()) page.end();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  };
  return new Promise((ready, fail) => {
    server.once('error', async (error) => { clearInterval(beat); await session.close(); fail(error); });
    server.listen(port, '127.0.0.1', () => {
      // Only now: another workbench may be running here, and its agent goes on using its key.
      writeFileSync(join(home, 'agent-key'), agentKey, { mode: 0o600 });
      ready({ port: server.address().port, link: invite, agentKey, session, records, close });
    });
  });
}
