/** Drives an installed Chrome over its debugging port. No dependencies. */
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** fetch refuses some of the ports Chrome may pick. */
const listed = (port) => new Promise((done, fail) => { get(`http://127.0.0.1:${port}/json/list`, async (reply) => { let text = ''; for await (const part of reply) text += part; done(text); }).once('error', fail); });

/** The first one a person can see: a page left behind keeps its fields, with the same names, out of sight. */
const shown = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.checkVisibility())`;

export async function open(url) {
  const profile = await mkdtemp(join(tmpdir(), 'falcon-verify-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-proxy-server', '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((done, fail) => {
    let text = '';
    chrome.stderr.on('data', (part) => {
      text += part;
      const found = text.match(/ws:\/\/[^\s]+/);
      if (found) done(found[0]);
    });
    chrome.once('error', fail);
    chrome.once('exit', () => fail(new Error('Chrome closed before it was ready')));
  });
  const { port } = new URL(address);
  const [target] = JSON.parse(await listed(port)).filter((t) => t.type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done, { once: true }));

  let next = 1;
  const waiting = new Map();
  const errors = [];
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const { done, fail } = waiting.get(message.id);
      waiting.delete(message.id);
      return message.error ? fail(new Error(message.error.message)) : done(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map((a) => a.value ?? a.description).join(' '));
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') errors.push(message.params.entry.text);
  });
  // A browser that is gone answers nothing any more.
  const gone = () => new Error('Chrome is gone');
  socket.addEventListener('close', () => {
    for (const { fail } of waiting.values()) fail(gone());
    waiting.clear();
  });
  const send = (method, params = {}) => new Promise((done, fail) => {
    if (socket.readyState !== WebSocket.OPEN) return fail(gone());
    waiting.set(next, { done, fail });
    socket.send(JSON.stringify({ id: next, method, params }));
    next += 1;
  });
  for (const domain of ['Page', 'Runtime', 'Log']) await send(`${domain}.enable`);

  const page = {
    errors,
    version: (await send('Browser.getVersion')).product,
    send,
    async run(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    },
    async until(expression, ms = 15000) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (await page.run(expression)) return true;
        await sleep(60);
      }
      throw new Error(`timed out: ${expression}`);
    },
    size: (width, height, scale = 1) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false }),
    /** A finger in place of the mouse, as the page sees it. */
    touch: (on) => send('Emulation.setTouchEmulationEnabled', { enabled: on, maxTouchPoints: 5 }),
    async load(address = url) {
      await send('Page.navigate', { url: address });
      await page.until('document.readyState === "complete" && Boolean(window.falcon)');
    },
    async at(selector) {
      await page.until(`Boolean(${shown(selector)})`, 3000).catch(() => {});
      const box = await page.run(`(() => { const e = ${shown(selector)}; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
      if (!box) throw new Error(`nothing matches ${selector}`);
      return box;
    },
    mouse: (type, [x, y], held = false) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: held ? 1 : 0, clickCount: 1 }),
    async click(selector) {
      // A person waits for a button to become available too.
      await page.until(`(() => { const e = ${shown(selector)}; return Boolean(e) && !e.disabled; })()`, 5000).catch(() => { throw new Error(`nothing to click at ${selector}`); });
      const at = await page.at(selector);
      await page.mouse('mouseMoved', at);
      await page.mouse('mousePressed', at, true);
      await page.mouse('mouseReleased', at);
      await sleep(40);
    },
    async key(key, { code = key, ctrl = false, text, up = true } = {}) {
      const base = { key, code, modifiers: ctrl ? 2 : 0, windowsVirtualKeyCode: { ' ': 32, Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Tab: 9 }[key] ?? key.toUpperCase().charCodeAt(0) };
      await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text, ...base });
      if (up) await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    },
    type: (text) => send('Input.insertText', { text }),
    async shot(file) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(file, Buffer.from(data, 'base64'));
    },
    async close() {
      await send('Browser.close').catch(() => {});
      socket.close();
    },
  };
  return page;
}
