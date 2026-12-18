#!/usr/bin/env node
/**
 * Real-browser verification for the Gen 2 design preview.
 * Zero dependencies: launches headless Chrome, drives it through CDP, asserts
 * behaviour, captures screenshots into evidence/, and writes verify-report.json.
 *
 * Run: node tools/verify.mjs [baseUrl]
 * If the static server is not already up at the base URL, this script starts one
 * on port 4400 and shuts it down at the end. Mock-only: no serial port, no hardware.
 */
import { spawn } from 'node:child_process';
import { readdir, readFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCopySummary, buildReadableReport, computeManifestDigest, sha256Hex, verifyEvidenceManifest } from '../src/core/evidence.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const STUDIO = normalize(join(HERE, '..'));
const EVIDENCE = join(STUDIO, 'evidence');
const TMP = join(EVIDENCE, 'tmp');
const PROFILE = join(STUDIO, '.tmp-chrome-profile');
const BASE_URL = (process.argv[2] ?? 'http://127.0.0.1:4400/').replace(/\/?$/, '/');
const BASE_ORIGIN = new URL(BASE_URL).origin;
const DEBUG_PORT = Number(process.env.CDP_PORT ?? 9347);
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const report = {
  generatedAt: new Date().toISOString(),
  url: BASE_URL,
  node: process.version,
  chromeVersion: null,
  viewports: { default: [1440, 900], extra: [[1280, 800], [1920, 1080]] },
  assertions: [],
  screenshots: [],
  downloads: [],
  clipboard: null,
  consoleErrors: [],
  httpErrors: [],
  limitations: [
    'All data, captures, receipts, calibration traces and plan results are deterministic Mock output.',
    'Chrome headless + CDP evidence is not a human usability or accessibility acceptance.',
    'No Rust backend, serial transport, WebView2 shell or physical device was exercised.',
  ],
};

function assert(name, ok, detail = '') {
  const entry = { name, ok: Boolean(ok), detail: String(detail ?? '') };
  report.assertions.push(entry);
  console.log(`${entry.ok ? 'PASS' : 'FAIL'}  ${name}${entry.detail ? ` — ${entry.detail}` : ''}`);
}

function pngSize(buf) {
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

async function isUp() {
  try {
    const r = await fetch(BASE_URL, { signal: AbortSignal.timeout(1200) });
    return r.ok;
  } catch {
    return false;
  }
}

let serverProc = null;
async function ensureServer() {
  if (await isUp()) return false;
  serverProc = spawn(process.execPath, ['tools/serve.mjs'], { cwd: STUDIO, stdio: 'ignore' });
  for (let i = 0; i < 50; i += 1) {
    await sleep(120);
    if (await isUp()) return true;
  }
  throw new Error(`static server did not start at ${BASE_URL}`);
}

function createCdp(wsUrl) {
  const socket = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(`${entry.method}: ${msg.error.message}`));
      else entry.resolve(msg.result);
      return;
    }
    for (const fn of listeners.get(msg.method) ?? []) fn(msg.params);
  });
  const opened = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('CDP websocket error')), { once: true });
  });
  return {
    opened,
    send(method, params = {}) {
      const id = nextId++;
      socket.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
    },
    on(method, fn) {
      if (!listeners.has(method)) listeners.set(method, []);
      listeners.get(method).push(fn);
    },
    close() {
      try { socket.close(); } catch { /* ignore */ }
    },
  };
}

async function main() {
  await mkdir(EVIDENCE, { recursive: true });
  await rm(TMP, { recursive: true, force: true });
  await mkdir(TMP, { recursive: true });
  await rm(PROFILE, { recursive: true, force: true });
  const startedServer = await ensureServer();
  if (startedServer) report.server = 'started by verify.mjs';
  else report.server = 'reused existing server';

  const chrome = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--remote-allow-origins=*',
    `--user-data-dir=${PROFILE}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--window-size=1440,900',
    'about:blank',
  ], { stdio: 'ignore' });
  chrome.on('error', (error) => { report.chromeSpawnError = error.message; });

  let cdp = null;
  let fatal = null;
  try {
    const target = await (async () => {
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        try {
          const r = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
          const list = await r.json();
          const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
          if (page) return page;
        } catch { /* retry */ }
        await sleep(150);
      }
      throw new Error('Chrome DevTools target did not appear');
    })();
    try {
      const v = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json();
      report.chromeVersion = v.Browser;
    } catch { /* optional */ }

    cdp = createCdp(target.webSocketDebuggerUrl);
    await cdp.opened;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');

    cdp.on('Runtime.exceptionThrown', (p) => {
      report.consoleErrors.push({ type: 'exception', text: p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? 'unknown exception' });
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error' || p.type === 'assert') {
        report.consoleErrors.push({ type: 'console', text: p.args?.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 500) });
      }
    });
    cdp.on('Log.entryAdded', (p) => {
      if (p.entry?.level === 'error') report.consoleErrors.push({ type: 'log', text: `${p.entry.text}${p.entry.url ? ` (${p.entry.url})` : ''}` });
    });
    cdp.on('Network.responseReceived', (p) => {
      if (p.response?.status >= 400) report.httpErrors.push({ status: p.response.status, url: p.response.url });
    });

    let downloadMode = 'none';
    try {
      await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: TMP });
      downloadMode = 'Page.setDownloadBehavior';
    } catch (e1) {
      try {
        await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: TMP, eventsEnabled: false });
        downloadMode = 'Browser.setDownloadBehavior';
      } catch (e2) {
        report.downloadError = `${e1.message} / ${e2.message}`;
      }
    }
    report.downloadMode = downloadMode;

    let clipboardGranted = false;
    try {
      await cdp.send('Browser.grantPermissions', { origin: BASE_ORIGIN, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
      clipboardGranted = true;
    } catch { /* optional; UI falls back to document.execCommand */ }

    // ── helpers bound to this CDP connection ────────────────────────────────
    const evaluate = async (expression) => {
      const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'evaluate failed');
      }
      return res.result?.value;
    };
    const js = async (fn, ...args) => evaluate(`(${fn.toString()})(${args.map((a) => JSON.stringify(a)).join(',')})`);
    const contrastReport = async (selectors) => js((sels) => {
      const parse = (c) => { const m = (c.match(/[\d.]+/g) ?? []).map(Number); return { r: m[0] ?? 0, g: m[1] ?? 0, b: m[2] ?? 0, a: m[3] ?? 1 }; };
      const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const solidBg = (el) => { let n = el; while (n) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a >= 1) return c; n = n.parentElement; } return { r: 255, g: 255, b: 255, a: 1 }; };
      return sels.map((sel) => {
        const el = document.querySelector(sel);
        if (!el) return { sel, missing: true };
        const fg = parse(getComputedStyle(el).color);
        const bg = solidBg(el);
        const a = lum(fg); const b = lum(bg);
        return { sel, ratio: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100, fg: getComputedStyle(el).color, bg: `rgb(${bg.r}, ${bg.g}, ${bg.b})`, text: (el.innerText || '').trim().slice(0, 20) };
      });
    }, selectors);
    const waitFor = async (fn, label, { args = [], timeout = 8000, interval = 80 } = {}) => {
      const deadline = Date.now() + timeout;
      let last = null;
      while (Date.now() < deadline) {
        try {
          const v = await js(fn, ...args);
          if (v) return v;
          last = v;
        } catch (err) {
          last = err.message;
        }
        await sleep(interval);
      }
      throw new Error(`timeout waiting for ${label} (last=${JSON.stringify(last)})`);
    };
    const waitExpr = async (expr, label, timeout = 8000) => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        const ok = await evaluate(`Boolean(${expr})`);
        if (ok) return true;
        await sleep(80);
      }
      throw new Error(`timeout waiting for ${label}`);
    };
    const setViewport = async (width, height) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height });
      await sleep(180);
    };
    const shot = async (name, { delay = 260 } = {}) => {
      await sleep(delay);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      const buf = Buffer.from(data, 'base64');
      const file = name.endsWith('.png') ? name : `${name}.png`;
      await writeFile(join(EVIDENCE, file), buf);
      const size = pngSize(buf);
      report.screenshots.push({ name: file, width: size.width, height: size.height });
      console.log(`SHOT  ${file} (${size.width}x${size.height})`);
    };
    const click = async (selector) => {
      const r = await js((sel) => {
        const el = document.querySelector(sel);
        if (!el) return 'missing';
        if (el.disabled) return 'disabled';
        el.click();
        return 'ok';
      }, selector);
      if (r !== 'ok') throw new Error(`click ${selector}: ${r}`);
      await sleep(70);
    };
    const typeInto = async (selector, text) => {
      const ok = await js((sel) => {
        const el = document.querySelector(sel);
        if (!el) return false;
        el.focus();
        if (typeof el.select === 'function') el.select();
        return true;
      }, selector);
      if (!ok) throw new Error(`typeInto: missing ${selector}`);
      await cdp.send('Input.insertText', { text });
      await sleep(140);
    };
    const pressKey = async (key, { code = key, vk = 0, modifiers = 0 } = {}) => {
      const base = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers };
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      await sleep(90);
    };
    const waitToastsGone = async (timeout = 4200) => {
      try {
        await waitFor(() => document.querySelectorAll('.toast').length === 0, 'toasts gone', { timeout, interval: 120 });
      } catch { /* non-fatal */ }
    };
    const waitToast = async (part, timeout = 3200) => waitFor((p) => [...document.querySelectorAll('.toast')].some((x) => x.innerText.includes(p)), `toast "${part}"`, { args: [part], timeout, interval: 60 });
    const waitDownload = async (prefix, timeout = 6000) => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        const names = await readdir(TMP).catch(() => []);
        const hit = names.find((n) => n.startsWith(prefix) && !n.endsWith('.crdownload'));
        if (hit) {
          const full = join(TMP, hit);
          const text = await readFile(full, 'utf8');
          const bytes = Buffer.byteLength(text);
          report.downloads.push({ name: hit, bytes, prefix });
          return { name: hit, text, bytes };
        }
        await sleep(100);
      }
      throw new Error(`download did not appear: ${prefix}`);
    };
    const scanText = async (label) => {
      const r = await js(() => {
        const txt = document.body.innerText || '';
        const re = /\b(?:tune|plan|falcon|cal|rec|common|nav|toast|device|palette|status|scope|review|readout|bench|note|settings|connect|cap|access|ev|top)\.[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*)?/g;
        const raw = [...new Set(txt.match(re) || [])];
        const badMatch = txt.match(/\b(?:undefined|NaN|\[object Object\])\b/);
        const negZero = txt.match(/[−-]0\.0+\b/);
        return { raw, bad: badMatch ? badMatch[0] : negZero ? negZero[0] : null };
      });
      assert(`i18n ${label}: no raw keys or placeholders`, r.raw.length === 0 && !r.bad, [...r.raw.slice(0, 6), r.bad].filter(Boolean).join(', '));
      return r;
    };
    const checkLayout = async (label, selectors = []) => {
      const r = await js((sels) => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const de = document.documentElement;
        const panel = document.querySelector('[data-overlay-panel]');
        const pr = panel?.getBoundingClientRect();
        const stop = document.querySelector('.stop-btn[data-act="stop"]');
        const sr = stop?.getBoundingClientRect();
        const mast = document.querySelector('.masthead')?.getBoundingClientRect();
        const stat = document.querySelector('.statusbar')?.getBoundingClientRect();
        const visibleIn = (el) => {
          const b = el.getBoundingClientRect();
          if (!(b.width > 0 && b.height > 0)) return false;
          const overlay = Boolean(el.closest('.overlay-root'));
          const inMast = Boolean(el.closest('.masthead'));
          const inStatus = Boolean(el.closest('.statusbar'));
          let clip = {
            left: 0,
            top: overlay || inMast ? 0 : (mast ? mast.bottom : 0),
            right: vw,
            bottom: overlay || inStatus ? vh : (stat ? stat.top : vh),
          };
          for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
            const cs = getComputedStyle(p);
            if (/(auto|scroll|hidden|clip)/.test(cs.overflowX + ' ' + cs.overflowY)) {
              const pb = p.getBoundingClientRect();
              clip = { left: Math.max(clip.left, pb.left), top: Math.max(clip.top, pb.top), right: Math.min(clip.right, pb.right), bottom: Math.min(clip.bottom, pb.bottom) };
            }
          }
          return b.left >= clip.left - 1 && b.right <= clip.right + 1 && b.top >= clip.top - 1 && b.bottom <= clip.bottom + 1;
        };
        const vis = {};
        for (const sel of sels) {
          const el = document.querySelector(sel);
          if (!el) { vis[sel] = null; continue; }
          const b = el.getBoundingClientRect();
          vis[sel] = { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom), in: visibleIn(el) };
        }
        return {
          vw, vh,
          scrollW: de.scrollWidth, bodyW: document.body.scrollWidth,
          panel: pr ? { left: Math.round(pr.left), top: Math.round(pr.top), right: Math.round(pr.right), bottom: Math.round(pr.bottom) } : null,
          stop: sr ? { left: Math.round(sr.left), top: Math.round(sr.top), right: Math.round(sr.right), bottom: Math.round(sr.bottom) } : null,
          vis,
        };
      }, selectors);
      assert(`layout ${label}: no horizontal overflow`, r.scrollW <= r.vw + 1 && r.bodyW <= r.vw + 1, `scrollW=${r.scrollW}/${r.bodyW} vw=${r.vw}`);
      if (r.panel) {
        assert(`layout ${label}: overlay panel within viewport`, r.panel.left >= -1 && r.panel.right <= r.vw + 1 && r.panel.top >= -1 && r.panel.bottom <= r.vh + 1, JSON.stringify(r.panel));
      }
      if (r.stop) {
        assert(`layout ${label}: STOP visible`, r.stop.left >= 0 && r.stop.right <= r.vw + 1 && r.stop.top >= 0 && r.stop.bottom <= r.vh + 1, JSON.stringify(r.stop));
      }
      for (const sel of selectors) {
        const v = r.vis[sel];
        assert(`layout ${label}: ${sel} visible`, Boolean(v && v.in), v ? JSON.stringify(v) : 'missing');
      }
      return r;
    };
    const waitView = (view) => waitFor((v) => window.__falconStudio?.state?.view === v && !window.__falconStudio.state.overlay, `view ${view}`, { args: [view] });
    const waitNoOverlay = () => waitFor(() => !window.__falconStudio?.state?.overlay && !document.querySelector('[data-overlay-panel]'), 'overlay closed');

    // =====================================================================
    // Connect / source field
    // =====================================================================
    await setViewport(1440, 900);
    await cdp.send('Page.navigate', { url: BASE_URL });
    await waitFor(() => window.__falconStudio && document.querySelector('.connect-screen'), 'connect screen', { timeout: 15000 });
    await waitFor(() => document.fonts?.status === 'loaded', 'fonts loaded', { timeout: 5000 });
    report.assertions.push({ name: 'boot: connect screen loads with no boot errors', ok: report.consoleErrors.length === 0, detail: JSON.stringify(report.consoleErrors.slice(0, 2)) });
    console.log(`BOOT  ${report.chromeVersion ?? 'chrome'} · consoleErrors=${report.consoleErrors.length}`);

    const connectInfo = await js(() => ({
      primary: document.querySelector('.source-card--primary')?.innerText ?? '',
      muted: [...document.querySelectorAll('.source-card--muted')].map((x) => x.innerText),
      enter: document.querySelector('[data-focus-key="connect-enter"]')?.innerText ?? '',
      overflow: document.documentElement.scrollWidth - innerWidth,
    }));
    assert('connect: Virtual bench is the primary source', /虚拟台架|Virtual bench/.test(connectInfo.primary) && /进入工作台|Open workspace/.test(connectInfo.enter), connectInfo.enter.replace(/\n/g, ' / '));
    const unavailable = await js(() => ({
      boardDisabled: document.querySelector('.source-card--muted .source-disabled')?.disabled === true,
      title: document.querySelectorAll('.source-card--muted')[0]?.querySelector('.source-disabled')?.title ?? '',
      tags: [...document.querySelectorAll('.source-card--muted .tag')].map((x) => x.textContent.trim()),
      boardText: document.querySelectorAll('.source-card--muted')[0]?.innerText ?? '',
    }));
    assert('connect: UART board is honestly marked unavailable in the preview', unavailable.boardDisabled && /本预览未包含|Not in preview/.test(unavailable.tags[0] ?? '') && /本预览范围|not part of this preview/.test(unavailable.title) && /AT32F415|COBS|115200/.test(unavailable.boardText), `${unavailable.tags.join(' / ')} · ${unavailable.title}`);
    const replay = await js(() => {
      const btn = document.querySelector('.source-card--muted:nth-of-type(3) .source-disabled');
      return { disabled: btn?.disabled === true, title: btn?.title ?? '', text: btn?.textContent.trim() ?? '', card: document.querySelectorAll('.source-card--muted')[1]?.innerText ?? '' };
    });
    assert('connect: replay is visibly an example and disabled in this preview', replay.disabled && /只读|Read-only/.test(connectInfo.muted[1] ?? '') && /暂未开放|Not available/.test(replay.text) && /示例回放不在本预览范围内|Example replay is not part of this preview/.test(replay.title), JSON.stringify(replay).slice(0, 180));
    await waitToastsGone();
    assert('connect: no horizontal overflow at 1440', connectInfo.overflow <= 1, `overflow=${connectInfo.overflow}`);
    await scanText('connect-zh');
    await checkLayout('connect 1440', ['[data-focus-key="connect-enter"]', '.connect-title', '.connect-facts']);
    await shot('01-connect-light-1440');

    // theme cycle light → dark → system → light
    await click('[data-act="cycle-theme"]');
    await waitFor(() => document.documentElement.dataset.theme === 'dark', 'dark connect');
    assert('theme: cycle light → dark', await js(() => document.documentElement.dataset.theme === 'dark'));
    await shot('02-connect-dark-1440');
    await click('[data-act="cycle-theme"]');
    await sleep(90);
    await click('[data-act="cycle-theme"]');
    await waitFor(() => document.documentElement.dataset.theme === 'light' && window.__falconStudio.prefs.theme === 'light', 'light connect restored');

    // language toggle on connect
    await click('[data-act="toggle-lang"]');
    await waitFor(() => document.documentElement.lang === 'en', 'connect English');
    const enConnect = await js(() => document.body.innerText);
    assert('connect: language toggle switches to English', /Open workspace/.test(enConnect) && /on record/.test(enConnect) && /Virtual bench/.test(enConnect));
    await scanText('connect-en');
    await shot('02b-connect-en-1440');
    await click('[data-act="toggle-lang"]');
    await waitFor(() => document.documentElement.lang === 'zh-CN', 'connect Chinese restored');

    // Enter key enters the workspace
    await js(() => { document.activeElement?.blur?.(); });
    await pressKey('Enter', { code: 'Enter', vk: 13 });
    await waitFor(() => window.__falconStudio.session && document.querySelector('[data-view="bench"]'), 'enter workspace via Enter', { timeout: 5000 });
    await waitToastsGone(800);
    const focusAfterEnter = await js(() => ({ tag: document.activeElement?.tagName, view: document.activeElement?.dataset?.view ?? null, isBrand: document.activeElement?.classList?.contains('mast-brand') ?? false }));
    assert('focus: Enter moves focus to the workspace view, not the brand button', focusAfterEnter.view === 'bench' && focusAfterEnter.isBrand === false, JSON.stringify(focusAfterEnter));

    // =====================================================================
    // Bench: idle, pending arm/start, steady window, observation, lock, STOP
    // =====================================================================
    const benchIdle = await js(() => {
      const s = window.__falconStudio.session;
      return {
        output: s.effectiveOutput,
        bw: s.config.velocityBandwidthHz,
        kp: s.config.velocityKp,
        mode: s.mode,
        readout: document.querySelector('[data-readout-band]')?.innerText ?? '',
        sourceBadge: document.querySelector('.statusbar')?.innerText ?? '',
      };
    });
    assert('bench: starts disabled in manual 60 Hz-equivalent state', benchIdle.output === 'disabled' && benchIdle.bw === 0 && Math.abs(benchIdle.kp - 0.016114) < 1e-9, JSON.stringify({ output: benchIdle.output, bw: benchIdle.bw, kp: benchIdle.kp }));
    assert('bench: Mock source and connection are named in the status bar', /Mock/.test(benchIdle.sourceBadge) && /连接代次 08|gen(?:eration)? 08/i.test(benchIdle.sourceBadge), benchIdle.sourceBadge.replace(/\n/g, ' '));
    await scanText('bench-idle-zh');
    await checkLayout('bench idle 1440', ['[data-focus-key="mode-velocity"]', '.annotation', '.readout-band', '[data-act="arm"]']);
    await shot('03-bench-idle-1440');
    await setViewport(1280, 800);
    await checkLayout('bench idle 1280', ['[data-act="arm"]', '.annotation', '.readout-band']);
    await setViewport(1440, 900);

    // STOP when already disabled: feedback only, no state change
    await click('.stop-btn');
    await waitToast('未使能');
    const afterIdleStop = await js(() => ({ output: window.__falconStudio.session.effectiveOutput, pending: window.__falconStudio.session.pending }));
    assert('STOP with disabled output: no state change, honest feedback', afterIdleStop.output === 'disabled' && afterIdleStop.pending === null);
    await waitToastsGone();

    // ARM is a pending request with receipt
    await click('[data-act="arm"]');
    await waitFor(() => window.__falconStudio.session.pending?.action === 'arm', 'arm pending request');
    assert('ARM: request is pending before a receipt arrives', await js(() => { const s = window.__falconStudio.session; return s.pending?.action === 'arm' && s.effectiveOutput === 'disabled'; }));
    await waitFor(() => window.__falconStudio.session.effectiveOutput === 'armed' && !window.__falconStudio.session.pending, 'armed receipt');
    await waitToast('输出已使能');
    assert('ARM: Start becomes available only after the armed receipt', await js(() => { const b = document.querySelector('[data-focus-key="btn-console-start"]'); if (!b) return false; const r = b.getBoundingClientRect(); return !b.disabled && r.width > 0 && r.bottom <= innerHeight; }));
    assert('ARM: resolves to armed without motion', await js(() => { const s = window.__falconStudio.session; return s.effectiveOutput === 'armed' && s.liveSamples.every((x) => Math.abs(x.omega) < 0.01) && Math.abs(s.plant.omega) < 1e-9; }));

    // START is pending, then running
    await click('[data-act="start"]');
    await waitFor(() => window.__falconStudio.session.pending?.action === 'start', 'start pending request');
    await waitFor(() => window.__falconStudio.session.effectiveOutput === 'running' && !window.__falconStudio.session.pending, 'running receipt');
    const obs = await waitFor(() => {
      const o = window.__falconStudio.session.observation;
      return o ? { severity: o.severity, sigma: o.sigma, band: o.band, speed: o.speed, samples: o.samples, from: o.from, to: o.to, pct: o.pct } : null;
    }, 'steady-window observation', { timeout: 6500 });
    assert('observation: 3 rad/s on manual 60 Hz exceeds the allowed limit', obs.severity === 'bad' && obs.sigma > obs.band, JSON.stringify(obs));
    const liveInfo = await js(() => {
      const s = window.__falconStudio.session;
      const c = document.querySelector('.bench-right canvas.scope-canvas');
      return { samples: s.liveSamples.length, canvasW: c?.width ?? 0, canvasH: c?.height ?? 0, annotationBad: !!document.querySelector('.annotation--bad'), planBtn: !!document.querySelector('.annotation [data-act="open-plan"]'), readout: document.querySelector('[data-readout-band]')?.innerText ?? '' };
    });
    assert('bench running: live Mock waveform + readout + Falcon plan suggestion', liveInfo.samples > 100 && liveInfo.canvasW > 100 && liveInfo.canvasH > 80 && liveInfo.annotationBad && liveInfo.planBtn, JSON.stringify({ samples: liveInfo.samples, canvas: `${liveInfo.canvasW}x${liveInfo.canvasH}`, annotationBad: liveInfo.annotationBad, planBtn: liveInfo.planBtn }));
    assert('bench running: readout shows feedback speed, target and deviation', /反馈|Feedback/.test(liveInfo.readout) && /目标|Target/.test(liveInfo.readout) && /偏差|Deviation/.test(liveInfo.readout) && /rad\/s/.test(liveInfo.readout), liveInfo.readout.replace(/\s+/g, ' ').slice(0, 160));
    await waitToastsGone(3600);
    await scanText('bench-running-zh');
    await checkLayout('bench running 1440', ['[data-focus-key="mode-velocity"]', '.annotation', '.readout-band']);
    await shot('04-bench-running-1440');

    // Scope view keyboard: P pauses/resumes only the view; ←/Home pan then reset it.
    await js(() => document.querySelector('.bench-right canvas.scope-canvas')?.focus());
    await pressKey('p', { code: 'KeyP', vk: 80 });
    await waitFor(() => window.__falconStudio.scopes.some((s) => s.mode === 'live' && s.paused), 'scope P pauses the live view');
    const scopePaused = await js(() => {
      const s = window.__falconStudio.session;
      const sc = window.__falconStudio.scopes.find((x) => x.mode === 'live');
      return { paused: sc?.paused, output: s.effectiveOutput, badge: !!document.querySelector('.scope-flag--paused'), pressed: document.querySelector('[data-scope-act="pause"]')?.getAttribute('aria-pressed') };
    });
    assert('scope: P pauses only the view (badge + pressed button) while output keeps running', scopePaused.paused === true && scopePaused.output === 'running' && scopePaused.badge === true && scopePaused.pressed === 'true', JSON.stringify(scopePaused));
    await pressKey('p', { code: 'KeyP', vk: 80 });
    await waitFor(() => window.__falconStudio.scopes.every((s) => s.mode !== 'live' || !s.paused), 'scope P resumes the live view');
    const beforePan = await js(() => { const sc = window.__falconStudio.scopes.find((x) => x.mode === 'live'); return { offset: sc?.offset ?? 0, windowS: sc?.windowS ?? 0 }; });
    await pressKey('ArrowLeft', { code: 'ArrowLeft', vk: 37 });
    await sleep(120);
    const panned = await js(() => { const sc = window.__falconStudio.scopes.find((x) => x.mode === 'live'); return { offset: sc?.offset ?? 0, windowS: sc?.windowS ?? 0 }; });
    assert('scope: ArrowLeft pans the live view without changing the window', panned.offset > beforePan.offset && Math.abs(panned.windowS - beforePan.windowS) < 1e-9, JSON.stringify({ beforePan, panned }));
    await pressKey('Home', { code: 'Home', vk: 36 });
    await sleep(120);
    const homed = await js(() => { const sc = window.__falconStudio.scopes.find((x) => x.mode === 'live'); return { offset: sc?.offset ?? 0, paused: sc?.paused ?? false }; });
    assert('scope: Home resets the live view to the latest window', homed.offset === 0 && homed.paused === false, JSON.stringify(homed));

    // responsive screenshots at 1280 and 1920
    await setViewport(1280, 800);
    await checkLayout('bench running 1280', ['.annotation', '.readout-band', '.scope-canvas-wrap']);
    await shot('04b-bench-running-1280');
    await setViewport(1920, 1080);
    await checkLayout('bench running 1920', ['.annotation', '.readout-band', '.scope-canvas-wrap']);
    await shot('04c-bench-running-1920');
    await setViewport(1440, 900);

    // mode lock while output active
    const lockInfo = await js(() => ({
      disabled: document.querySelector('[data-act="set-mode"][data-mode="impedance"]')?.disabled,
      title: document.querySelector('[data-act="set-mode"][data-mode="impedance"]')?.title ?? '',
      mode: window.__falconStudio.session.mode,
    }));
    assert('mode lock: Bench mode tiles disabled while output is active', lockInfo.disabled === true && lockInfo.mode === 'velocity', JSON.stringify(lockInfo));
    assert('mode lock: tile explains the lock', /锁定|停止|locked|stop/i.test(lockInfo.title), lockInfo.title);

    // Tune during a live run: local drafting stays open; Apply/Save stay blocked.
    await click('.mast-nav-btn[data-view="tune"]');
    await waitView('tune');
    await waitToastsGone(800);
    const tuneDuringRun = await js(() => ({
      output: window.__falconStudio.session.effectiveOutput,
      limitDisabled: document.querySelector('[data-focus-key="tune-72"]')?.disabled,
      modeDisabled: document.querySelector('[data-act="tune-mode-manual"]')?.disabled,
      lockText: document.querySelector('.review-lock')?.innerText.replace(/\s+/g, ' ') ?? '',
      planEntry: !!document.querySelector('.annotation [data-act="open-plan"]'),
      applyDisabled: document.querySelector('[data-act="tune-apply"]')?.disabled,
      saveDisabled: document.querySelector('[data-act="tune-save"]')?.disabled,
      discardDisabled: document.querySelector('[data-act="tune-discard"]')?.disabled,
    }));
    assert('tune while running: local fields stay editable while Apply/Save and mode switches stay locked', tuneDuringRun.output === 'running' && tuneDuringRun.limitDisabled === false && tuneDuringRun.modeDisabled === true && /暂存在本地|stay local|local/i.test(tuneDuringRun.lockText) && tuneDuringRun.applyDisabled === true && tuneDuringRun.saveDisabled === true && tuneDuringRun.discardDisabled === true, JSON.stringify(tuneDuringRun));
    await js(() => {
      const el = document.querySelector('[data-focus-key="tune-72"]');
      el.value = '11.5';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => window.__falconStudio.session.drafts.get(72) === 11.5, 'tune running draft staged');
    const stagedDuringRun = await js(() => ({
      output: window.__falconStudio.session.effectiveOutput,
      changes: window.__falconStudio.session.getChanges().map((c) => c.id),
      diffs: document.querySelectorAll('.diff-row').length,
      applyDisabled: document.querySelector('[data-act="tune-apply"]')?.disabled,
      saveDisabled: document.querySelector('[data-act="tune-save"]')?.disabled,
      discardDisabled: document.querySelector('[data-act="tune-discard"]')?.disabled,
      readback: window.__falconStudio.session.read(72),
    }));
    assert('tune while running: staged change stays local (no RAM write), Apply/Save blocked, Discard available', stagedDuringRun.output === 'running' && stagedDuringRun.changes.includes(72) && stagedDuringRun.diffs === 1 && stagedDuringRun.applyDisabled === true && stagedDuringRun.saveDisabled === true && stagedDuringRun.discardDisabled === false && stagedDuringRun.readback === 12, JSON.stringify(stagedDuringRun));
    await click('[data-act="tune-discard"]');
    await waitFor(() => window.__falconStudio.session.drafts.size === 0 && document.querySelectorAll('.diff-row').length === 0, 'tune running draft discarded');
    await waitToastsGone();
    await click('.mast-nav-btn[data-view="bench"]');
    await waitView('bench');
    await waitFor(() => window.__falconStudio.session.effectiveOutput === 'running', 'still running after Tune visit');

    // STOP is pending, then disabled
    await click('.stop-btn');
    await waitFor(() => window.__falconStudio.session.pending?.action === 'stop', 'stop pending request');
    assert('STOP: supersedes running state with a pending request', await js(() => { const s = window.__falconStudio.session; return s.pending?.action === 'stop' && s.effectiveOutput === 'running'; }));
    await waitFor(() => window.__falconStudio.session.effectiveOutput === 'disabled' && !window.__falconStudio.session.pending, 'stop receipt');
    await waitToast('输出已停止');
    assert('STOP: output becomes disabled', await js(() => { const s = window.__falconStudio.session; return s.effectiveOutput === 'disabled' && s.plant.omega === 0; }));
    await waitFor(() => document.querySelector('.annotation--neutral') && !document.querySelector('.annotation--bad') && document.querySelector('[data-falcon-dot]')?.dataset.tone === 'neutral', 'stopped observation retired from live surfaces');
    assert('STOP: retires the old ripple observation from the annotation and Falcon dot', await js(() => {
      const s = window.__falconStudio.session;
      const ann = document.querySelector('.annotation');
      return s.observation === null && /annotation--neutral/.test(ann?.className ?? '') && !document.querySelector('.annotation--bad') && document.querySelector('[data-falcon-dot]')?.dataset.tone === 'neutral' && /等待运行|Waiting for a run/.test(ann?.innerText ?? '') && s.liveSamples.length > 0;
    }), await js(() => document.querySelector('.annotation')?.innerText.replace(/\s+/g, ' ').slice(0, 120)));
    await waitFor(() => !document.querySelector('[data-act="set-mode"][data-mode="impedance"]')?.disabled, 'mode tiles unlocked after STOP');
    await waitToastsGone();

    // STOP wins over a pending ARM
    await click('[data-act="arm"]');
    await waitFor(() => window.__falconStudio.session.pending?.action === 'arm', 'pending arm before supersede');
    await click('.stop-btn');
    await waitFor(() => window.__falconStudio.session.effectiveOutput === 'disabled' && !window.__falconStudio.session.pending, 'STOP supersedes pending ARM', { timeout: 3000 });
    assert('STOP supersedes a pending ARM request', await js(() => { const s = window.__falconStudio.session; return s.effectiveOutput === 'disabled' && !s.pending; }));
    await waitToastsGone();

    // mode switch is unlocked after STOP; round-trip impedance → velocity
    await click('[data-act="set-mode"][data-mode="impedance"]');
    await waitFor(() => window.__falconStudio.session.mode === 'impedance', 'mode impedance');
    await click('[data-act="set-mode"][data-mode="velocity"]');
    await waitFor(() => window.__falconStudio.session.mode === 'velocity', 'mode velocity');
    assert('mode lock: switching works again after STOP', true);
    await waitToastsGone();

    // =====================================================================
    // Tune: manual → auto equivalent → 80 Hz candidate → manual → discard
    // =====================================================================
    await click('.mast-nav-btn[data-view="tune"]');
    await waitView('tune');
    await waitToastsGone();
    const tuneInitial = await js(() => ({
      bw: window.__falconStudio.session.config.velocityBandwidthHz,
      manualPressed: document.querySelector('[data-act="tune-mode-manual"]')?.getAttribute('aria-pressed'),
      diffs: document.querySelectorAll('.diff-row').length,
      applyDisabled: document.querySelector('[data-act="tune-apply"]')?.disabled,
      saveDisabled: document.querySelector('[data-act="tune-save"]')?.disabled,
    }));
    assert('tune: opens in manual mode with no drafts', tuneInitial.bw === 0 && tuneInitial.manualPressed === 'true' && tuneInitial.diffs === 0, JSON.stringify(tuneInitial));
    assert('tune: Apply/Save disabled without drafts', tuneInitial.applyDisabled === true && tuneInitial.saveDisabled === true);
    await scanText('tune-manual-zh');
    await checkLayout('tune manual 1440', ['[data-act="tune-apply"]', '[data-act="tune-save"]', '[data-act="tune-mode-auto"]', '.review-card']);
    await shot('06-tune-manual-1440');

    const tuneFields = await js(() => ({
      lease: document.querySelector('[data-focus-key="tune-74"]')?.value,
      leaseMin: document.querySelector('[data-focus-key="tune-74"]')?.getAttribute('min'),
      leaseMax: document.querySelector('[data-focus-key="tune-74"]')?.getAttribute('max'),
      leaseScale: document.querySelector('[data-focus-key="tune-74"]')?.dataset.scale,
      posKp: document.querySelector('[data-focus-key="tune-71"]')?.value,
    }));
    assert('tune fields: commandLeaseUs shows 100.0 ms (range 2.5–500 ms, scale 1000), position Kp keeps 3 decimals', tuneFields.lease === '100.0' && tuneFields.leaseMin === '2.5' && tuneFields.leaseMax === '500' && tuneFields.leaseScale === '1000' && tuneFields.posKp === '47.120', JSON.stringify(tuneFields));
    await js(() => {
      const el = document.querySelector('[data-focus-key="tune-74"]');
      el.value = '74.5';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => window.__falconStudio.session.drafts.get(74) === 74500, 'lease draft converted to microseconds');
    const leaseDraft = await js(() => {
      const s = window.__falconStudio.session;
      return { draftRaw: s.drafts.get(74), read: s.read(74), shown: document.querySelector('[data-focus-key="tune-74"]')?.value, changes: s.getChanges().map((c) => ({ id: c.id, to: c.to })) };
    });
    assert('tune units: editing 74.5 ms stages 74500 µs as a draft and does not write the 100000 µs RAM readback', leaseDraft.draftRaw === 74500 && leaseDraft.read === 100000 && leaseDraft.shown === '74.5' && leaseDraft.changes.some((c) => c.id === 74 && c.to === 74500), JSON.stringify(leaseDraft));
    await js(() => {
      const el = document.querySelector('[data-focus-key="tune-74"]');
      el.value = '0.5';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => window.__falconStudio.session.drafts.get(74) === 2500, 'lease below-min draft clamped to 2500 µs');
    const leaseClamped = await js(() => {
      const s = window.__falconStudio.session;
      return { draftRaw: s.drafts.get(74), read: s.read(74), shown: document.querySelector('[data-focus-key="tune-74"]')?.value, diff: document.querySelector('.diff-row')?.innerText.replace(/\s+/g, ' ') ?? '' };
    });
    assert('tune units: a below-min 0.5 ms lease entry clamps to 2.5 ms (2500 µs) without writing RAM', leaseClamped.draftRaw === 2500 && leaseClamped.read === 100000 && leaseClamped.shown === '2.5' && /2,?500/.test(leaseClamped.diff), JSON.stringify(leaseClamped));
    await click('[data-act="tune-discard"]');
    await waitFor(() => window.__falconStudio.session.drafts.size === 0, 'lease draft discarded');
    await waitToast('修改已放弃');
    await waitToastsGone();

    // Auto toggle stages the equivalent 60 Hz regulation constants
    await click('[data-act="tune-mode-auto"]');
    await waitFor(() => window.__falconStudio.session.drafts.size === 4, 'auto mode drafts');
    const auto60 = await js(() => {
      const s = window.__falconStudio.session;
      return { drafts: [...s.drafts], diffs: document.querySelectorAll('.diff-row').length, readout: document.querySelector('[data-tune-bw-out="velocity"]')?.textContent };
    });
    assert('tune auto: manual 60 Hz equivalent → auto 60 Hz with derived gains (4 drafts)', auto60.drafts.some(([id, v]) => id === 108 && v === 60) && auto60.diffs === 4, JSON.stringify(auto60.drafts.map(([id, v]) => `${id}=${Number(v.toFixed(5))}`)));

    // Slider to 80 Hz: live readout updates, then change commits the draft and derived gains
    await js(() => {
      const el = document.querySelector('input[data-input="tune-bandwidth"][data-mode="velocity"]');
      el.value = '80';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const liveBw = await js(() => ({ readout: document.querySelector('[data-tune-bw-out="velocity"]')?.textContent, draft: window.__falconStudio.session.drafts.get(108) }));
    assert('tune slider: live input updates bandwidth readout and draft', liveBw.readout === '80' && liveBw.draft === 80, JSON.stringify(liveBw));
    await js(() => {
      const el = document.querySelector('input[data-input="tune-bandwidth"][data-mode="velocity"]');
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await sleep(200);
    const auto80 = await js(() => {
      const s = window.__falconStudio.session;
      return {
        drafts: [...s.drafts],
        changes: s.getChanges().map((c) => ({ id: c.id, from: c.from, to: c.to })),
        diffs: document.querySelectorAll('.diff-row').length,
        review: document.querySelector('.review-card')?.innerText ?? '',
      };
    });
    const d80 = Object.fromEntries(auto80.drafts);
    assert('tune auto 80 Hz: four staged changes, derived gains match the plan candidate', auto80.diffs === 4 && d80[108] === 80 && Math.abs(d80[69] - 0.02148602975631608) < 1e-12 && Math.abs(d80[70] - 2.7000141294901714) < 1e-12 && Math.abs(d80[71] - 47.12388980384689) < 1e-12, JSON.stringify(auto80.drafts.map(([id, v]) => `${id}=${Number(v.toFixed(6))}`)));
    assert('tune auto 80 Hz: review lists 108 + 69 + 70 + 71', auto80.diffs === 4 && [108, 69, 70, 71].every((id) => auto80.changes.some((c) => c.id === id)));
    await scanText('tune-auto80-zh');
    await checkLayout('tune auto 80 staged 1440', ['[data-act="tune-apply"]', '[data-act="tune-save"]', '.review-card']);
    await shot('07-tune-auto-staged-1440');

    // Manual toggle while 80 Hz draft exists: stages derived gains + 0 Hz, leaving 3 gain drafts
    await click('[data-act="tune-mode-manual"]');
    await sleep(160);
    const manualBack = await js(() => { const s = window.__falconStudio.session; return { drafts: [...s.drafts], changes: s.getChanges().map((c) => c.id), bwReadback: s.read(108), bwPressed: document.querySelector('[data-act="tune-mode-manual"]')?.getAttribute('aria-pressed') }; });
    assert('tune manual: switching back stages the 80 Hz-equivalent manual gains and 0 Hz without silently discarding', manualBack.bwPressed === 'true' && manualBack.bwReadback === 0 && !manualBack.drafts.some(([id]) => id === 108) && manualBack.changes.includes(69) && manualBack.changes.includes(71), JSON.stringify(manualBack.drafts.map(([id, v]) => `${id}=${Number(v.toFixed(5))}`)));
    await click('[data-act="tune-discard"]');
    await waitFor(() => window.__falconStudio.session.drafts.size === 0, 'tune drafts discarded');
    await waitToast('修改已放弃');
    assert('tune discard: returns to clean manual 60 state', await js(() => { const s = window.__falconStudio.session; return s.drafts.size === 0 && s.config.velocityBandwidthHz === 0 && document.querySelectorAll('.diff-row').length === 0; }));
    await waitToastsGone();

    // =====================================================================
    // Plan P-014: authorize → running → result (80 Hz candidate), export
    // =====================================================================
    await click('.mast-nav-btn[data-view="bench"]');
    await waitView('bench');
    await click('[data-act="arm"]');
    await waitFor(() => window.__falconStudio.session.effectiveOutput === 'armed', 'plan run armed');
    await click('[data-act="start"]');
    await waitFor(() => window.__falconStudio.session.effectiveOutput === 'running', 'plan run running');
    await waitFor(() => window.__falconStudio.session.observation?.severity === 'bad', 'plan run observation', { timeout: 6500 });
    await waitToastsGone();
    await click('.annotation [data-act="open-plan"]');
    await waitFor(() => document.querySelector('.plan-modal') && window.__falconStudio.state.overlay?.type === 'plan', 'plan setup modal');
    await sleep(300);
    const planSetup = await js(() => ({
      status: window.__falconStudio.session.planRun?.status ?? 'setup',
      changes: [...document.querySelectorAll('.plan-change')].map((x) => x.innerText.replace(/\s+/g, ' ')),
      authDisabled: document.querySelector('[data-focus-key="plan-authorize"]')?.disabled,
      authChecked: document.querySelector('[data-change="plan-auth"]')?.checked,
      title: document.querySelector('.plan-title')?.textContent,
      intro: document.querySelector('.plan-intro')?.textContent ?? '',
      context: document.querySelector('.plan-context-line')?.textContent ?? '',
    }));
    assert('plan setup: opens from Falcon annotation in setup state', planSetup.status === 'setup' && planSetup.authChecked === false, JSON.stringify({ status: planSetup.status, title: planSetup.title }));
    assert('plan setup: 4 change rows (60 → 80 Hz and derived gains)', planSetup.changes.length === 4 && planSetup.changes.some((x) => /velocity-bandwidth/.test(x) && /80/.test(x)), planSetup.changes.join(' | ').slice(0, 220));
    assert('plan setup: position-kp row shows the real 47.120 → 47.124 change', planSetup.changes.some((x) => /position-kp/.test(x) && /47\.120/.test(x) && /47\.124/.test(x)), planSetup.changes.find((x) => /position-kp/.test(x)) ?? '');
    assert('plan setup: baseline bandwidth is rounded (≈60 Hz), not a raw float', /≈60 Hz/.test(planSetup.intro) && /≈60 Hz/.test(planSetup.context) && !/\d+\.\d{2,}\s*Hz/.test(`${planSetup.intro} ${planSetup.context}`), planSetup.intro.slice(0, 140));
    assert('plan setup: run button disabled until explicit authorization', planSetup.authDisabled === true);
    const planTagContrast = await contrastReport(['.plan-step > .tag']);
    assert('plan setup: step tags meet 4.5:1 on the paper surface', planTagContrast.every((x) => !x.missing && x.ratio >= 4.5), JSON.stringify(planTagContrast));
    await scanText('plan-setup-zh');
    await checkLayout('plan setup 1440', ['[data-change="plan-auth"]', '[data-focus-key="plan-authorize"]', '[data-focus-key="plan-export"]']);
    await click('[data-change="plan-auth"]');
    await waitFor(() => window.__falconStudio.ui.planAuth === true, 'plan authorization checkbox');
    await waitFor(() => !document.querySelector('[data-focus-key="plan-authorize"]')?.disabled, 'plan authorize enabled');
    await shot('08-plan-setup-1440');

    await click('[data-focus-key="plan-authorize"]');
    await waitFor(() => window.__falconStudio.session.planRun?.status === 'running', 'plan running');
    await sleep(680);
    const planRunInfo = await js(() => ({ step: window.__falconStudio.session.planRun.stepIndex, pct: Math.round((window.__falconStudio.session.planRun.progress ?? 0) * 100), output: window.__falconStudio.session.effectiveOutput, progressBar: document.querySelector('[data-plan-progress]')?.style.width, title: document.querySelector('.plan-running-title')?.textContent ?? '', activeStep: document.querySelector('.plan-step.is-active b')?.textContent ?? '', runningText: document.querySelector('.plan-running')?.textContent ?? '' }));
    assert('plan running: progress and disarm are visible', planRunInfo.step >= 0 && planRunInfo.pct > 0 && planRunInfo.progressBar !== '', JSON.stringify(planRunInfo));
    assert('plan running: step heading resolves its parameters (no {hz}/{cand} placeholders or raw floats)', planRunInfo.title.length > 0 && !/\{[a-z]+\}/.test(planRunInfo.runningText) && !/\d+\.\d{2,}\s*Hz/.test(planRunInfo.runningText) && (planRunInfo.step !== 1 || /≈60 Hz/.test(planRunInfo.title)), JSON.stringify({ title: planRunInfo.title, step: planRunInfo.step }));
    await checkLayout('plan running 1440', ['[data-act="plan-cancel"]', '.plan-progress']);
    await shot('09-plan-running-1440');

    await waitFor(() => window.__falconStudio.session.planRun?.status === 'done', 'plan done', { timeout: 9000 });
    await sleep(320);
    const planResult = await js(() => {
      const s = window.__falconStudio.session;
      const r = s.planRun;
      return {
        status: r.status, applied: r.applied, afterPass: r.result?.afterPass, beforePass: r.result?.beforePass, total: r.result?.total,
        rows: r.result?.rows?.map((x) => ({ speed: x.speed, after: Number(x.after.sigma.toFixed(3)), pass: x.after.pass })),
        bw: s.config.velocityBandwidthHz, kp: s.config.velocityKp, ki: s.config.velocityKi, pos: s.config.positionKp,
        target: s.targets.velocity.omega, output: s.effectiveOutput, unsaved: s.tuningUnsaved, saveSeq: s.saveSeq, auto: document.querySelector('.tune-right') ? true : false,
      tableRows: document.querySelectorAll('.plan-result-table tbody tr').length,
      title: document.querySelector('.plan-result-title')?.textContent,
      appliedList: document.querySelector('.plan-applied-list')?.innerText.replace(/\s+/g, ' ') ?? '',
      appliedEyebrow: document.querySelector('.plan-result-applied .eyebrow')?.textContent ?? '',
      resultBody: document.querySelector('.plan-result-body')?.textContent ?? '',
      tableHead: document.querySelector('.plan-result-table thead')?.innerText.replace(/\s+/g, ' ') ?? '',
      evidence: (() => {
        const el = document.querySelector('[data-plan-evidence]');
        if (!el) return null;
        const chart = el.querySelector('[data-evidence-chart]');
        const r = el.getBoundingClientRect();
        const c = chart?.getBoundingClientRect();
        return {
          bars: el.querySelectorAll('[data-bar]').length,
          beforeBars: el.querySelectorAll('[data-bar="before"]').length,
          afterBars: el.querySelectorAll('[data-bar="after"]').length,
          failBars: el.querySelectorAll('.chart-bar.is-fail').length,
          limits: [...el.querySelectorAll('[data-limit]')].map((x) => x.getAttribute('data-limit')),
          speeds: [...el.querySelectorAll('.chart-speed')].map((x) => x.textContent),
          values: [...el.querySelectorAll('.chart-val')].map((x) => x.textContent),
          counts: el.querySelector('.plan-evidence-count')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
          legend: el.querySelector('.plan-evidence-legend')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
          title: el.querySelector('.plan-evidence-title')?.textContent ?? '',
          aria: chart?.getAttribute('aria-label') ?? '',
          chartVisible: !!c && c.width > 200 && c.height > 60 && c.top >= 0 && c.bottom <= innerHeight,
          rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
        };
      })(),
      meta: (() => {
        const a = document.querySelector('.plan-result-applied')?.getBoundingClientRect();
        const m = document.querySelector('.plan-modal')?.getBoundingClientRect();
        return { appliedLeft: a?.left ?? null, modal: m ? { left: m.left, right: m.right, top: m.top, bottom: m.bottom } : null };
      })(),
      };
    });
    assert('plan result: 4/4 pass at 80 Hz (Mock simulation), baseline 2/4', planResult.afterPass === 4 && planResult.beforePass === 2 && planResult.total === 4 && planResult.tableRows === 4, JSON.stringify(planResult.rows));
    assert('plan result: 80 Hz + derived gains written to RAM, not saved, target restored, output disabled', planResult.bw === 80 && Math.abs(planResult.kp - 0.02148602975631608) < 1e-12 && Math.abs(planResult.ki - 2.7000141294901714) < 1e-12 && Math.abs(planResult.pos - 47.12388980384689) < 1e-12 && planResult.target === 3 && planResult.output === 'disabled' && planResult.unsaved === true && planResult.saveSeq === 15, JSON.stringify({ bw: planResult.bw, target: planResult.target, output: planResult.output, unsaved: planResult.unsaved, saveSeq: planResult.saveSeq }));
    assert('plan result: title and 4 result rows rendered', planResult.tableRows === 4 && /4|通过|pass/i.test(planResult.title ?? ''), String(planResult.title));
    assert('plan result: applied changes are formatted with names/units, not raw float tails', /velocity-bandwidth/.test(planResult.appliedList) && /velocity-kp/.test(planResult.appliedList) && /0\.021486/.test(planResult.appliedList) && !/0\.02148602975631608/.test(planResult.appliedList), planResult.appliedList.slice(0, 200));
    assert('plan result: applied list is labelled as already written, not pending', /已写入|written/i.test(planResult.appliedEyebrow), planResult.appliedEyebrow);
    assert('plan result: baseline is shown as ≈60 Hz in body and header, with no raw float', /≈60 Hz/.test(planResult.resultBody) && /≈60 Hz/.test(planResult.tableHead) && !/\d+\.\d{2,}\s*Hz/.test(`${planResult.resultBody} ${planResult.tableHead}`), `${planResult.resultBody} | ${planResult.tableHead}`.trim().slice(0, 220));
    const ev = planResult.evidence;
    assert('plan evidence: 8 bars, 4 limit lines and values match the result table', ev && ev.bars === 8 && ev.beforeBars === 4 && ev.afterBars === 4 && ev.failBars === 2 && ev.limits.join(',') === '0.10,0.10,0.15,0.30' && ev.speeds.join(',') === '0.5,1.0,3.0,6.0' && ev.values.join(',') === '0.050,0.029,0.091,0.053,0.241,0.145,0.404,0.253', JSON.stringify(ev ? { bars: ev.bars, limits: ev.limits, values: ev.values } : null));
    assert('plan evidence: count, legend and accessible name explain the 2/4 → 4/4 change', ev && /2\/4/.test(ev.counts) && /4\/4/.test(ev.counts) && /通过|pass/i.test(ev.counts) && /当前 60 Hz/.test(ev.legend) && /候选 80 Hz/.test(ev.legend) && /允许上限/.test(ev.legend) && /红\s*=\s*超限/.test(ev.legend) && /纹波对比图/.test(ev.aria) && /4 个速度点/.test(ev.aria) && /4\/4/.test(ev.aria), JSON.stringify({ counts: ev?.counts, legend: ev?.legend, aria: ev?.aria }));
    assert('plan evidence: figure sits in the left column, inside the modal and viewport, clear of RAM changes', ev && ev.chartVisible && ev.rect.right <= planResult.meta.appliedLeft - 6 && ev.rect.bottom <= planResult.meta.modal.bottom && ev.rect.left >= planResult.meta.modal.left, JSON.stringify({ evRect: ev?.rect, meta: planResult.meta }));
    await waitFor(() => window.__falconStudio.store?.get(window.__falconStudio.session.currentRun.id)?.manifest, 'plan result record persisted');
    const planEvidence = await js(() => {
      const el = document.querySelector('[data-evidence-block][data-evidence-variant="plan"]');
      const rec = window.__falconStudio.store?.get(window.__falconStudio.session.currentRun.id);
      return {
        runId: el?.dataset.evidenceRun ?? '',
        manifest: el?.dataset.evidenceManifest ?? '',
        revision: el?.dataset.evidenceRevision ?? '',
        storedManifest: rec?.manifest?.integrity?.manifestSha256 ?? '',
        storedPlan: rec?.plan?.planId ?? '',
        storedArtifact: rec?.artifacts?.some((a) => a.id === 'plan-export') ?? false,
        text: el?.innerText.replace(/\s+/g, ' ') ?? '',
        acts: [...(el?.querySelectorAll('[data-act]') ?? [])].map((b) => b.dataset.act),
      };
    });
    assert('plan evidence: plan result shows the P-014 local evidence block bound to the stored manifest', /^R-\d+$/.test(planEvidence.runId) && planEvidence.storedPlan === 'P-014' && planEvidence.storedArtifact === true && planEvidence.storedManifest && planEvidence.manifest === planEvidence.storedManifest && planEvidence.revision === '1', JSON.stringify({ runId: planEvidence.runId, rev: planEvidence.revision, manifest: planEvidence.manifest.slice(0, 12) }));
    assert('plan evidence: names method, Mock/non-hardware boundary and integrity limits', /mock\.p014\.guard-evaluation/.test(planEvidence.text) && /Mock/i.test(planEvidence.text) && /非真机/.test(planEvidence.text) && /不是法律签署/.test(planEvidence.text) && /不改变设备状态/.test(planEvidence.text), planEvidence.text.slice(0, 260));
    assert('plan evidence: offers manifest, readable report, copy, seal and open-in-record actions', ['export-manifest', 'export-report', 'copy-summary', 'seal-record', 'plan-open-record'].every((a) => planEvidence.acts.includes(a)), planEvidence.acts.join(', '));
    await scanText('plan-result-zh');
    await checkLayout('plan result 1440', ['[data-focus-key="plan-done"]', '[data-focus-key="plan-review-tuning"]', '[data-focus-key="plan-export"]', '[data-focus-key="plan-open-record"]', '[data-plan-evidence]', '.plan-evidence-count', '[data-evidence-block][data-evidence-variant="plan"]', '[data-evidence-block][data-evidence-variant="plan"] [data-act="plan-open-record"]']);
    await shot('10-plan-result-1440');

    // export plan JSON (real download)
    await click('[data-focus-key="plan-export"]');
    const planDl = await waitDownload('falcon-P-014-mock-plan');
    const planJson = JSON.parse(planDl.text);
    assert('plan export: JSON download has schema, runId, authorization, 4 changes and 4/4 evaluation', planJson.schema === 'falcon-studio.gen2.mock-plan/1' && /^R-\d+$/.test(planJson.runId ?? '') && planJson.status === 'done' && planJson.authorization?.authorized === true && planJson.changes?.length === 4 && planJson.evaluation?.afterPass === 4 && planJson.evaluation?.beforePass === 2 && planJson.source?.kind === 'mock', `${planDl.name} (${planDl.bytes} B) · runId=${planJson.runId}`);
    assert('plan export: scope and non-save caveats are explicit', /not authorized for real hardware|Virtual bench/i.test(planJson.source?.note ?? '') && /Simulation only/i.test((planJson.notes ?? []).join(' ')) && /not.*part of this authorization|STOP/i.test((planJson.notes ?? []).join(' ')));
    await waitToastsGone();
    await setViewport(1280, 800);
    await checkLayout('plan result 1280', ['[data-focus-key="plan-done"]', '[data-focus-key="plan-export"]', '[data-focus-key="plan-review-tuning"]', '[data-plan-evidence]', '.plan-evidence-count', '[data-evidence-block][data-evidence-variant="plan"]', '[data-evidence-block][data-evidence-variant="plan"] [data-act="plan-open-record"]']);
    await shot('10b-plan-result-1280');
    await setViewport(1440, 900);
    await click('[data-focus-key="plan-done"]');
    await waitNoOverlay();

    // Tune: review applied 80 Hz (RAM only), then save to device
    await click('.mast-nav-btn[data-view="tune"]');
    await waitView('tune');
    await waitToastsGone();
    const tuneApplied = await js(() => ({
      autoPressed: document.querySelector('[data-act="tune-mode-auto"]')?.getAttribute('aria-pressed'),
      autoLocked: document.querySelector('[data-act="tune-mode-manual"]')?.disabled,
      bw: window.__falconStudio.session.config.velocityBandwidthHz,
      diffs: document.querySelectorAll('.diff-row').length,
      review: document.querySelector('.review-card')?.innerText ?? '',
      saveDisabled: document.querySelector('[data-act="tune-save"]')?.disabled,
    }));
    assert('tune: applied 80 Hz auto state is unsaved in RAM with Save enabled', tuneApplied.autoPressed === 'true' && tuneApplied.bw === 80 && tuneApplied.diffs === 0 && /未保存|unsaved/i.test(tuneApplied.review) && tuneApplied.saveDisabled === false, JSON.stringify({ auto: tuneApplied.autoPressed, bw: tuneApplied.bw, diffs: tuneApplied.diffs, saveDisabled: tuneApplied.saveDisabled }));
    assert('tune: auto/manual switch remains available while idle', tuneApplied.autoLocked === false);
    await scanText('tune-applied-zh');
    await checkLayout('tune applied 1440', ['[data-act="tune-save"]', '.review-card']);
    await shot('11-tune-auto-applied-1440');
    await click('[data-act="tune-save"]');
    await waitFor(() => window.__falconStudio.session.saveSeq === 16 && !window.__falconStudio.session.tuningUnsaved, 'tune save receipt');
    await waitToast('已保存到设备');
    const saved = await js(() => { const s = window.__falconStudio.session; return { saveSeq: s.saveSeq, rev: s.tuningRevision, unsaved: s.tuningUnsaved, diffs: document.querySelectorAll('.diff-row').length, saveDisabled: document.querySelector('[data-act="tune-save"]')?.disabled }; });
    assert('tune save: store sequence advances to 16, unsaved clears, review resets', saved.saveSeq === 16 && saved.unsaved === false && saved.diffs === 0 && saved.saveDisabled === true, JSON.stringify(saved));
    await waitToastsGone();
    await shot('12-tune-saved-1440');

    // =====================================================================
    // Ledger: 122 params, search, expand, locks, invalid edit, discard
    // =====================================================================
    await click('[data-act="open-ledger"]');
    await waitFor(() => document.querySelector('.ledger-sheet') && window.__falconStudio.state.overlay?.type === 'ledger', 'ledger open');
    await sleep(320);
    const ledgerBase = await js(() => ({
      rows: document.querySelectorAll('.ledger-row').length,
      focus: document.activeElement?.dataset?.focusKey,
      total: document.querySelector('.ledger-toolbar-meta')?.innerText ?? '',
    }));
    const totalCount = Number((ledgerBase.total.match(/122/) ?? [])[0] ?? 0);
    assert('ledger: opens with all 122 parameters read back from the Mock snapshot', totalCount === 122 && ledgerBase.rows >= 100, JSON.stringify({ rows: ledgerBase.rows, total: ledgerBase.total.replace(/\s+/g, ' ').slice(0, 80) }));
    assert('ledger: search receives initial focus', ledgerBase.focus === 'ledger-search', String(ledgerBase.focus));
    await scanText('ledger-zh');
    await checkLayout('ledger 1440', ['[data-focus-key="ledger-search"]', '[data-focus-key="ledger-apply"]', '[data-focus-key="ledger-save"]']);
    await typeInto('[data-input="ledger-query"]', 'velocity');
    await waitFor(() => { const ids = [...document.querySelectorAll('.ledger-row')].map((x) => Number(x.dataset.ledgerRow)); return ids.length < 20 && ids.includes(108) && ids.includes(69); }, 'ledger velocity search');
    const filteredRows = await js(() => [...document.querySelectorAll('.ledger-row')].map((x) => Number(x.dataset.ledgerRow)));
    assert('ledger: search narrows the 122 rows to the velocity-related set', filteredRows.length >= 7 && filteredRows.length <= 12 && filteredRows.includes(108) && filteredRows.includes(69) && filteredRows.includes(72), filteredRows.join(', '));
    await click('[data-act="ledger-toggle"][data-id="108"]');
    await waitFor(() => document.querySelector('.ledger-row.is-open[data-ledger-row="108"]'), 'ledger row 108 expanded');
    const lock69 = await js(() => ({ disabled: document.querySelector('.ledger-input[data-id="69"]')?.disabled, lockNote: !!document.querySelector('.ledger-lock') }));
    assert('ledger: derived gains are locked while auto bandwidth > 0', lock69.disabled === true && lock69.lockNote === true, JSON.stringify(lock69));
    await scanText('ledger-open-zh');
    await shot('13-ledger-1440');

    // invalid value → inline error, not silently accepted
    await js(() => {
      const el = document.querySelector('.ledger-input[data-id="108"]');
      el.value = '';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => document.querySelector('.ledger-note--error'), 'ledger invalid error note');
    const invalidNote = await js(() => document.querySelector('.ledger-note--error')?.innerText ?? '');
    assert('ledger: blank editable value shows an inline error and stages nothing', /有效|invalid|数值|数字|有限/i.test(invalidNote) && await js(() => window.__falconStudio.session.drafts.size === 0), invalidNote.replace(/\s+/g, ' '));
    await js(() => {
      const el = document.querySelector('.ledger-input[data-id="108"]');
      el.value = '60';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => window.__falconStudio.session.drafts.size > 0, 'ledger draft staged');
    const ledgerDraft = await js(() => ({ drafts: [...window.__falconStudio.session.drafts], changes: window.__falconStudio.session.getChanges().map((c) => c.id), saveDisabled: document.querySelector('[data-focus-key="ledger-save"]')?.disabled, applyDisabled: document.querySelector('[data-focus-key="ledger-apply"]')?.disabled, draftTag: !!document.querySelector('.ledger-row[data-ledger-row="108"]')?.classList.contains('has-draft') }));
    assert('ledger: editing velocity-bandwidth stages auto-derived gains; Save blocked until apply/discard', ledgerDraft.drafts.some(([id, v]) => id === 108 && v === 60) && ledgerDraft.changes.includes(108) && ledgerDraft.changes.includes(69) && ledgerDraft.changes.includes(70) && ledgerDraft.saveDisabled === true && ledgerDraft.applyDisabled === false && ledgerDraft.draftTag === true, JSON.stringify({ drafts: ledgerDraft.drafts.map(([id, v]) => `${id}=${v}`), changes: ledgerDraft.changes }));
    await click('[data-focus-key="ledger-discard"]');
    await waitFor(() => window.__falconStudio.session.drafts.size === 0, 'ledger discarded');
    await waitToast('修改已放弃');
    assert('ledger discard: RAM readback untouched (still 80 Hz)', await js(() => window.__falconStudio.session.config.velocityBandwidthHz === 80 && window.__falconStudio.session.read(108) === 80));
    await waitToastsGone();
    await click('[data-focus-key="ledger-close"]');
    await waitNoOverlay();

    // =====================================================================
    // Calibrate: CAL-9 setup → running → done → save, then CAL-8 refusal
    // =====================================================================
    await click('.mast-nav-btn[data-view="calibrate"]');
    await waitView('calibrate');
    await waitToastsGone();
    const calSetup = await js(() => ({
      stage: window.__falconStudio.ui.calStageId,
      runDisabled: document.querySelector('[data-focus-key="cal-run"]')?.disabled,
      ack: document.querySelector('[data-change="cal-ack"]')?.checked,
      pre: [...document.querySelectorAll('.cal-pre-row')].map((x) => x.innerText.replace(/\s+/g, ' ')),
    }));
    assert('calibrate: defaults to CAL-9 encoder LUT with run blocked until shaft confirmation', calSetup.stage === 'encoder' && calSetup.runDisabled === true && calSetup.ack === false && calSetup.pre.length >= 5, JSON.stringify(calSetup.pre.slice(0, 3)));
    await scanText('cal9-setup-zh');
    await checkLayout('calibrate setup 1440', ['[data-focus-key="cal-ack"]', '[data-focus-key="cal-run"]', '[data-act="cal-select"][data-stage="cogging"]']);
    await shot('14-cal9-setup-1440');
    await setViewport(1280, 800);
    await checkLayout('calibrate setup 1280', ['[data-focus-key="cal-ack"]', '[data-focus-key="cal-run"]']);
    await setViewport(1440, 900);

    await click('[data-change="cal-ack"]');
    await waitFor(() => window.__falconStudio.ui.calAck === true && !document.querySelector('[data-focus-key="cal-run"]')?.disabled, 'calibration ack enables CTA');
    await click('[data-act="cal-run"]');
    await waitFor(() => window.__falconStudio.session.calibration.state === 'running', 'calibration running');
    await sleep(1400);
    const calRun = await js(() => {
      const s = window.__falconStudio.session;
      return { state: s.calibration.state, elapsed: s.calibration.elapsed, duration: s.calibration.durationS, stage: s.calibration.stageId, fill: document.querySelector('[data-cal-progress]')?.style.width, elapsedText: document.querySelector('[data-cal-elapsed]')?.textContent, phase: document.querySelector('[data-cal-phase]')?.textContent, headerPct: document.querySelector('[data-cal-progress-text]')?.textContent, modeLockedTabs: [...document.querySelectorAll('.mast-nav-btn')].every((b) => !b.disabled) };
    });
    assert('calibration CAL-9: running progress, elapsed time and phase are visible', calRun.state === 'running' && calRun.elapsed > 0.8 && calRun.fill !== '' && calRun.fill !== '0%' && /%/.test(calRun.fill ?? ''), JSON.stringify({ state: calRun.state, elapsed: calRun.elapsed, fill: calRun.fill, phase: calRun.phase }));
    assert('calibration CAL-9: header percentage stays in sync with the run (not stuck at 0%)', /^\d+%$/.test(calRun.headerPct ?? '') && calRun.headerPct !== '0%', String(calRun.headerPct));
    await scanText('cal9-running-zh');
    await checkLayout('calibrate running 1440', ['[data-act="cal-cancel"]', '.scope-card']);
    await shot('15-cal9-running-1440');
    await waitFor(() => window.__falconStudio.session.calibration.state === 'idle' && window.__falconStudio.session.calStages.encoder.status === 'done', 'CAL-9 complete', { timeout: 9000 });
    await sleep(320);
    const calDone = await js(() => {
      const s = window.__falconStudio.session;
      const r = s.calStages.encoder.result;
      return {
        status: s.calStages.encoder.status,
        result: r && { status: r.status, consistency: r.consistency, knots: r.knots, peak: r.peak },
        traceSamples: s.calLastTrace?.trace?.samples?.length ?? 0,
        saveDisabled: document.querySelector('[data-focus-key="cal-save"]')?.disabled,
        saveState: document.querySelector('.cal-save-state')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        saveNote: document.querySelector('.cal-save-note')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        runLabel: document.querySelector('[data-focus-key="cal-run"]')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        runDisabled: document.querySelector('[data-focus-key="cal-run"]')?.disabled,
        ack: document.querySelector('[data-change="cal-ack"]')?.checked,
        banner: document.querySelector('.result-banner')?.innerText ?? '',
      };
    });
    assert('calibration CAL-9: completes in Mock with VALID LUT, consistency 0.88, 128 knots, trace evidence', calDone.status === 'done' && calDone.result?.status === 'VALID' && Math.abs(calDone.result.consistency - 0.88) < 1e-9 && calDone.result.knots === 128 && calDone.traceSamples > 100, JSON.stringify(calDone.result));
    assert('calibration CAL-9: result banner visible; save becomes available and shows the unsaved state', /完成|有效|VALID/i.test(calDone.banner) && calDone.saveDisabled === false && /未保存|not saved/i.test(calDone.saveState) && /先写入 RAM|go to RAM|saving/i.test(calDone.saveNote), JSON.stringify({ state: calDone.saveState, note: calDone.saveNote.slice(0, 80) }));
    assert('calibration CAL-9: rerun requires a fresh shaft confirmation after completion', /重新运行|Rerun|Run again/i.test(calDone.runLabel) && calDone.runDisabled === true && calDone.ack === false, JSON.stringify({ label: calDone.runLabel, disabled: calDone.runDisabled, ack: calDone.ack }));
    await scanText('cal9-done-zh');
    await checkLayout('calibrate done 1440', ['[data-focus-key="cal-save"]', '.result-banner']);
    await shot('16-cal9-done-1440');
    await click('[data-focus-key="cal-save"]');
    await waitFor(() => window.__falconStudio.session.saveSeq === 17 && !window.__falconStudio.session.calUnsaved, 'calibration save');
    await waitToast('已保存到设备');
    const calSaved = await js(() => {
      const s = window.__falconStudio.session;
      return {
        saveSeq: s.saveSeq, calUnsaved: s.calUnsaved, tuningUnsaved: s.tuningUnsaved, calSavedSeq: s.calSavedSeq,
        saveState: document.querySelector('.cal-save-state')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        saveDisabled: document.querySelector('[data-focus-key="cal-save"]')?.disabled,
      };
    });
    assert('calibration save: store sequence advances to 17, calUnsaved clears, saved state shows seq 17', calSaved.saveSeq === 17 && calSaved.calSavedSeq === 17 && !calSaved.calUnsaved && !calSaved.tuningUnsaved && /已保存到设备 · 序号 17|Saved to device · seq 17/.test(calSaved.saveState) && calSaved.saveDisabled === true, JSON.stringify(calSaved));
    await waitToastsGone();

    // Rerun CAL-9 then reconnect while it is in flight: the new run is
    // cancelled, the previous saved table returns, and output stays disabled.
    const genBeforeCalRerun = await js(() => window.__falconStudio.session.connection.generation);
    await click('[data-change="cal-ack"]');
    await waitFor(() => window.__falconStudio.ui.calAck === true && !document.querySelector('[data-focus-key="cal-run"]')?.disabled, 'CAL-9 rerun enabled after ack');
    await click('[data-act="cal-run"]');
    await waitFor(() => window.__falconStudio.session.calibration.state === 'running' && window.__falconStudio.session.calStages.encoder.status === 'running', 'CAL-9 rerun running');
    await sleep(650);
    const calRerunLive = await js(() => ({ state: window.__falconStudio.session.calibration.state, stage: window.__falconStudio.session.calStages.encoder.status, result: window.__falconStudio.session.calStages.encoder.result, previous: window.__falconStudio.session.calStages.encoder.previousStatus }));
    assert('CAL-9 rerun: the new run clears the visible previous result while keeping it staged for restore', calRerunLive.state === 'running' && calRerunLive.stage === 'running' && calRerunLive.result === null && calRerunLive.previous === 'done', JSON.stringify(calRerunLive));
    await click('[data-act="open-device"]');
    await waitFor(() => document.querySelector('.device-sheet') && window.__falconStudio.state.overlay?.type === 'device', 'device drawer open for CAL-9 reconnect');
    await sleep(260);
    await click('[data-focus-key="device-reconnect"]');
    await waitFor(() => window.__falconStudio.session.pending?.action === 'reconnect', 'reconnect pending during CAL-9');
    await waitFor((g) => window.__falconStudio.session.connection.generation === g + 1 && !window.__falconStudio.session.pending, 'reconnect receipt during CAL-9', { args: [genBeforeCalRerun], timeout: 4000 });
    await waitToast('已重新连接');
    await sleep(320);
    const calRerunRestored = await js(() => {
      const s = window.__falconStudio.session;
      return {
        gen: s.connection.generation, calState: s.calibration.state, stage: s.calStages.encoder.status,
        result: s.calStages.encoder.result && { status: s.calStages.encoder.result.status, consistency: s.calStages.encoder.result.consistency, knots: s.calStages.encoder.result.knots },
        calUnsaved: s.calUnsaved, calSavedSeq: s.calSavedSeq, saveSeq: s.saveSeq, lastCancelled: s.calLastCancelled,
        output: s.effectiveOutput, cancelEvents: s.currentRun.events.filter((e) => e.titleKey === 'ev.calCancelled').length,
        abortTraffic: s.currentRun.traffic.some((x) => x.name === 'CALIBRATE_ABORT'),
      };
    });
    assert('reconnect during CAL-9 rerun: cancels the new run, keeps the previous saved table (0.88 / 128 knots, seq 17) and never resumes', calRerunRestored.gen === genBeforeCalRerun + 1 && calRerunRestored.calState === 'idle' && calRerunRestored.stage === 'done' && calRerunRestored.result?.status === 'VALID' && calRerunRestored.result?.consistency === 0.88 && calRerunRestored.result?.knots === 128 && calRerunRestored.calUnsaved === false && calRerunRestored.calSavedSeq === 17 && calRerunRestored.saveSeq === 17 && calRerunRestored.lastCancelled === 'encoder' && calRerunRestored.output === 'disabled' && calRerunRestored.cancelEvents >= 1 && calRerunRestored.abortTraffic === true, JSON.stringify(calRerunRestored));
    await click('[data-focus-key="device-close"]');
    await waitNoOverlay();
    await waitToastsGone();
    await scanText('cal9-rerun-restored-zh');
    await checkLayout('calibrate rerun restored 1440', ['[data-focus-key="cal-save"]', '.result-banner']);
    await shot('16b-cal9-rerun-cancelled-1440');

    // palette: open with Ctrl+K, inspect, filter, run CAL-8 refusal scenario
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await waitFor(() => document.querySelector('.palette') && window.__falconStudio.state.overlay?.type === 'palette', 'palette open via Ctrl+K');
    await sleep(250);
    const paletteInfo = await js(() => ({ items: document.querySelectorAll('.palette-item').length, groups: [...document.querySelectorAll('.palette-group-label')].map((x) => x.textContent.trim()), focus: document.activeElement?.id, active: document.querySelector('.palette-item.is-active')?.innerText ?? '' }));
    assert('palette: Ctrl+K opens, search focused, all four groups and scenario items present', paletteInfo.focus === 'palette-input' && paletteInfo.groups.length === 4 && paletteInfo.items >= 24, JSON.stringify({ items: paletteInfo.items, groups: paletteInfo.groups }));
    const paletteModal = await js(() => ({
      workspaceInert: document.getElementById('workspace')?.inert === true,
      navInert: document.querySelector('.mast-nav')?.inert === true,
      stopIsInert: document.querySelector('.stop-btn')?.inert === true,
      itemTabbable: [...document.querySelectorAll('.palette-item')].some((b) => b.tabIndex >= 0),
      activeDesc: document.getElementById('palette-input')?.getAttribute('aria-activedescendant'),
    }));
    assert('palette: background is inert, STOP stays live, and options stay out of the Tab order', paletteModal.workspaceInert && paletteModal.navInert && paletteModal.stopIsInert === false && paletteModal.itemTabbable === false && paletteModal.activeDesc === 'palette-item-0', JSON.stringify(paletteModal));
    await pressKey('Tab', { code: 'Tab', vk: 9 });
    const tabStop = await js(() => ({ key: document.activeElement?.dataset?.focusKey, inOverlay: !!document.activeElement?.closest?.('.overlay-root') }));
    assert('overlay focus: Tab from the palette reaches the masthead STOP, never the inert page', tabStop.key === 'top-stop' && tabStop.inOverlay === false, JSON.stringify(tabStop));
    await pressKey('Tab', { code: 'Tab', vk: 9 });
    const tabBack = await js(() => document.activeElement?.id);
    assert('overlay focus: Tab from STOP returns into the palette', tabBack === 'palette-input', String(tabBack));
    await scanText('palette-zh');
    await checkLayout('palette 1440', ['#palette-input', '.palette-item.is-active']);
    await shot('23-palette-1440');
    await typeInto('#palette-input', 'cal-8');
    await waitFor(() => { const items = [...document.querySelectorAll('.palette-item')]; return items.length === 1 && /CAL-8/.test(items[0].innerText); }, 'palette filtered to CAL-8 scenario');
    await pressKey('ArrowDown', { code: 'ArrowDown', vk: 40 });
    await pressKey('ArrowUp', { code: 'ArrowUp', vk: 38 });
    await pressKey('Enter', { code: 'Enter', vk: 13 });
    await waitFor(() => !document.querySelector('.palette') && window.__falconStudio.state.view === 'calibrate' && window.__falconStudio.session.calStages.cogging.status === 'failed', 'CAL-8 refusal scenario');
    await waitFor(() => window.__falconStudio.session.calibration.state === 'idle', 'CAL-8 scenario idle');
    await sleep(360);
    const cal8 = await js(() => {
      const s = window.__falconStudio.session;
      return {
        stage: window.__falconStudio.ui.calStageId, status: s.calStages.cogging.status, result: s.calStages.cogging.result && { status: s.calStages.cogging.result.status, consistency: s.calStages.cogging.result.consistency, peak: s.calStages.cogging.result.peak, rms: s.calStages.cogging.result.rms, friction: s.calStages.cogging.result.friction, table: s.calStages.cogging.result.table },
        saveSeq: s.saveSeq, bw: s.config.velocityBandwidthHz, readback: { status: s.readback[152], peak: s.readback[153], rms: s.readback[154], friction: s.readback[155], consistency: s.readback[156] },
        unsaved: s.calUnsaved, saveDisabled: document.querySelector('[data-act="cal-save"]')?.disabled,
        saveRow: !!document.querySelector('.cal-save-row'),
        ack: document.querySelector('[data-change="cal-ack"]')?.checked,
        runDisabled: document.querySelector('[data-focus-key="cal-run"]')?.disabled,
        runLabel: document.querySelector('[data-focus-key="cal-run"]')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
        headerPct: document.querySelector('[data-cal-progress-text]')?.textContent,
        banner: document.querySelector('.result-banner')?.innerText ?? '', traceSamples: s.calLastTrace?.trace?.samples?.length ?? 0,
        metrics: document.querySelector('.result-metrics')?.innerText.replace(/\s+/g, ' ') ?? '',
        selected: document.querySelector('.cal-step.is-active')?.innerText.replace(/\s+/g, ' ') ?? '',
      };
    });
    assert('CAL-8 scenario: table refused with consistency 0.49, peak 0.0445 / rms 0.0133 / friction 0.0292 readbacks, status 3, previous table kept, store seq unchanged', cal8.stage === 'cogging' && cal8.status === 'failed' && Math.abs(cal8.result?.consistency - 0.49) < 1e-9 && Math.abs(cal8.result?.peak - 0.0445) < 1e-9 && Math.abs(cal8.result?.rms - 0.0133) < 1e-9 && Math.abs(cal8.result?.friction - 0.0292) < 1e-9 && cal8.result?.table === 'previous-kept' && cal8.readback.status === 3 && Math.abs(cal8.readback.peak - 0.0445) < 1e-9 && Math.abs(cal8.readback.rms - 0.0133) < 1e-9 && Math.abs(cal8.readback.friction - 0.0292) < 1e-9 && Math.abs(cal8.readback.consistency - 0.49) < 1e-9 && cal8.saveSeq === 15, JSON.stringify({ result: cal8.result, readback: cal8.readback }));
    assert('CAL-8 refused: no saveable calibration result is staged and no Save row is offered', cal8.unsaved === false && cal8.saveRow === false && (cal8.saveDisabled === true || cal8.saveDisabled === undefined), JSON.stringify({ unsaved: cal8.unsaved, saveDisabled: cal8.saveDisabled, saveRow: cal8.saveRow }));
    assert('CAL-8 refused: metrics visibly report peak 0.0445 / rms 0.0133 / friction 0.0292 / consistency 0.49', /0\.0445/.test(cal8.metrics) && /0\.0133/.test(cal8.metrics) && /0\.0292/.test(cal8.metrics) && /0\.49/.test(cal8.metrics), cal8.metrics);
    assert('CAL-8 refused: rerun requires a fresh shaft confirmation', /重新运行|Rerun|Run again/i.test(cal8.runLabel) && cal8.runDisabled === true && cal8.ack === false, JSON.stringify({ label: cal8.runLabel, disabled: cal8.runDisabled, ack: cal8.ack }));
    assert('CAL-8 refused: header progress reads — instead of a misleading 0%', cal8.headerPct === '—', String(cal8.headerPct));
    assert('CAL-8 scenario: failure banner explains rejection; trace is present', /未通过|不一致|INCONSISTENT|rejected/i.test(cal8.banner) && cal8.traceSamples > 100, cal8.banner.replace(/\s+/g, ' ').slice(0, 120));
    await scanText('cal8-refused-zh');
    await checkLayout('cal8 refused 1440', ['.result-banner--fail', '[data-act="cal-select"][data-stage="cogging"]']);
    await shot('17-cal8-refused-1440');
    await waitToastsGone();

    // Plan STOP cancellation on the fresh 60 Hz session (safety: STOP always available)
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await waitFor(() => document.querySelector('.palette'), 'palette open for plan');
    await typeInto('#palette-input', 'P-014');
    await waitFor(() => { const items = [...document.querySelectorAll('.palette-item')]; return items.length >= 1 && /P-014/.test(items[0].innerText); }, 'palette P-014 item');
    await pressKey('Enter', { code: 'Enter', vk: 13 });
    await waitFor(() => document.querySelector('.plan-modal') && window.__falconStudio.state.overlay?.type === 'plan', 'plan setup from palette');
    await sleep(260);
    await click('[data-change="plan-auth"]');
    await waitFor(() => window.__falconStudio.ui.planAuth === true, 'plan auth checkbox');
    await click('[data-focus-key="plan-authorize"]');
    await waitFor(() => window.__falconStudio.session.planRun?.status === 'running', 'second plan running');
    await sleep(280);
    await click('.stop-btn');
    await waitFor(() => window.__falconStudio.session.planRun?.status === 'cancelled' && !window.__falconStudio.session.pending, 'plan cancelled by STOP', { timeout: 3000 });
    await waitToast('计划已停止');
    const planStopped = await js(() => {
      const s = window.__falconStudio.session;
      const r = s.planRun;
      return { status: r.status, applied: r.applied, reason: r.cancelReason ?? null, bw: s.config.velocityBandwidthHz, target: s.targets.velocity.omega, output: s.effectiveOutput, overlay: window.__falconStudio.state.overlay?.type, notice: document.querySelector('.plan-notice')?.innerText.replace(/\s+/g, ' ') ?? '' };
    });
    assert('plan STOP: cancels before apply, keeps RAM at 60 Hz, output disabled, overlay shows cancelled notice', planStopped.status === 'cancelled' && planStopped.applied === false && planStopped.bw === 0 && planStopped.target === 3 && planStopped.output === 'disabled' && planStopped.overlay === 'plan' && /停止|取消|stop|cancel/i.test(planStopped.notice), JSON.stringify(planStopped));
    const stopBeforeDom = await js(() => {
      const text = document.querySelector('.plan-modal')?.innerText.replace(/\s+/g, ' ') ?? '';
      return {
        tags: [...document.querySelectorAll('.plan-top-tags .tag')].map((x) => x.textContent.trim()),
        authControl: Boolean(document.querySelector('[data-change="plan-auth"], [data-focus-key="plan-authorize"]')),
        heading: document.querySelector('.plan-section-title')?.textContent ?? '',
        changes: [...document.querySelectorAll('.plan-change')].map((x) => x.innerText.replace(/\s+/g, ' ')),
        current: document.querySelector('.plan-context-line')?.textContent ?? '',
        snapshot: document.querySelector('.plan-context-auto')?.textContent ?? '',
        hint: document.querySelector('.plan-hint')?.innerText.replace(/\s+/g, ' ') ?? '',
        buttons: [...document.querySelectorAll('.plan-actions button')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
        allText: text,
      };
    });
    assert('plan STOP before apply: read-only stopped view replaces the authorisation form', stopBeforeDom.tags.includes('已停止') && !stopBeforeDom.tags.includes('等待授权') && stopBeforeDom.authControl === false && !/准备写入的变更/.test(stopBeforeDom.allText) && stopBeforeDom.heading === '原计划写入的变更（未写入）' && stopBeforeDom.buttons.includes('重新计划') && !stopBeforeDom.buttons.includes('授权并运行'), JSON.stringify({ tags: stopBeforeDom.tags, heading: stopBeforeDom.heading, buttons: stopBeforeDom.buttons }));
    assert('plan STOP before apply: lists the 4 unwritten changes and the 60 Hz baseline snapshot', stopBeforeDom.changes.length === 4 && stopBeforeDom.changes.every((x) => !/不变/.test(x)) && /velocity-bandwidth/.test(stopBeforeDom.changes[0]) && /0\s+80/.test(stopBeforeDom.changes[0]) && /velocity-kp/.test(stopBeforeDom.changes[1]) && /0\.016114/.test(stopBeforeDom.changes[1]) && /0\.021486/.test(stopBeforeDom.changes[1]) && /position-kp/.test(stopBeforeDom.changes[3]) && /47\.120/.test(stopBeforeDom.changes[3]) && /47\.124/.test(stopBeforeDom.changes[3]) && /velocity-bandwidth = 0（等效 ≈60 Hz）/.test(stopBeforeDom.current) && /基线 ≈60 Hz → 候选 80 Hz/.test(stopBeforeDom.snapshot) && /未写入任何参数/.test(stopBeforeDom.hint), JSON.stringify({ current: stopBeforeDom.current, snapshot: stopBeforeDom.snapshot, changes: stopBeforeDom.changes }));
    await scanText('plan-stopped-zh');
    await checkLayout('plan stopped 1440', ['[data-focus-key="plan-close-top"]', '.plan-notice', '[data-focus-key="plan-export"]', '[data-focus-key="plan-restart"]']);
    await shot('18-plan-stopped-1440');
    await waitToastsGone();
    await click('[data-focus-key="plan-restart"]');
    await waitFor(() => window.__falconStudio.session.planRun === null && document.querySelector('[data-change="plan-auth"]') && !document.querySelector('.plan-notice'), 'plan restart before apply returns to fresh setup');
    const restartBefore = await js(() => ({
      planRun: window.__falconStudio.session.planRun,
      tags: [...document.querySelectorAll('.plan-top-tags .tag')].map((x) => x.textContent.trim()),
      authChecked: document.querySelector('[data-change="plan-auth"]')?.checked,
      authDisabled: document.querySelector('[data-focus-key="plan-authorize"]')?.disabled,
      focus: document.activeElement?.dataset?.focusKey ?? null,
      notice: Boolean(document.querySelector('.plan-notice')),
      changes: [...document.querySelectorAll('.plan-change')].map((x) => x.innerText.replace(/\s+/g, ' ')),
      current: document.querySelector('.plan-context-line')?.textContent ?? '',
    }));
    assert('plan restart before apply: clears the stopped run and returns to a fresh, unauthorised 60 Hz setup', restartBefore.planRun === null && restartBefore.tags.includes('等待授权') && !restartBefore.tags.includes('已停止') && restartBefore.authChecked === false && restartBefore.authDisabled === true && restartBefore.focus === 'plan-auth' && restartBefore.notice === false && restartBefore.changes.length === 4 && /velocity-bandwidth = 0（等效 ≈60 Hz）/.test(restartBefore.current) && /0\s+80/.test(restartBefore.changes[0]), JSON.stringify({ tags: restartBefore.tags, focus: restartBefore.focus, current: restartBefore.current }));
    await click('[data-focus-key="plan-close-top"]');
    await waitNoOverlay();
    await waitView('calibrate');

    // Plan STOP after the apply step: keep the 80 Hz RAM write, mark it
    // unsaved, and explain the cancelled-after state in the plan overlay.
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await waitFor(() => document.querySelector('.palette'), 'palette open for third plan');
    await typeInto('#palette-input', 'P-014');
    await waitFor(() => { const items = [...document.querySelectorAll('.palette-item')]; return items.length >= 1 && /P-014/.test(items[0].innerText); }, 'palette P-014 item for third plan');
    await pressKey('Enter', { code: 'Enter', vk: 13 });
    await waitFor(() => document.querySelector('.plan-modal') && window.__falconStudio.state.overlay?.type === 'plan', 'plan setup from palette for third plan');
    await sleep(240);
    await click('[data-change="plan-auth"]');
    await waitFor(() => window.__falconStudio.ui.planAuth === true, 'third plan auth checkbox');
    await click('[data-focus-key="plan-authorize"]');
    await waitFor(() => window.__falconStudio.session.planRun?.status === 'running', 'third plan running');
    await waitFor(() => window.__falconStudio.session.planRun?.applied === true, 'third plan applied before STOP', { timeout: 6500 });
    await sleep(140);
    await click('.stop-btn');
    await waitFor(() => window.__falconStudio.session.planRun?.status === 'cancelled' && !window.__falconStudio.session.pending, 'third plan cancelled by STOP', { timeout: 3000 });
    await waitToast('计划已停止');
    const planStoppedAfter = await js(() => {
      const s = window.__falconStudio.session;
      const r = s.planRun;
      return { status: r.status, applied: r.applied, reason: r.cancelReason ?? null, bw: s.config.velocityBandwidthHz, unsaved: s.tuningUnsaved, seq: s.saveSeq, target: s.targets.velocity.omega, output: s.effectiveOutput, overlay: window.__falconStudio.state.overlay?.type, notice: document.querySelector('.plan-notice')?.innerText.replace(/\s+/g, ' ') ?? '' };
    });
    assert('plan STOP after apply: keeps the 80 Hz RAM write, marks it unsaved and explains that it remains unsaved', planStoppedAfter.status === 'cancelled' && planStoppedAfter.applied === true && planStoppedAfter.reason === 'stop' && planStoppedAfter.bw === 80 && planStoppedAfter.unsaved === true && planStoppedAfter.seq === 15 && planStoppedAfter.target === 3 && planStoppedAfter.output === 'disabled' && planStoppedAfter.overlay === 'plan' && /80 Hz/.test(planStoppedAfter.notice) && /保留|未保存|remain|unsaved/i.test(planStoppedAfter.notice), JSON.stringify(planStoppedAfter));
    const stopAfterDom = await js(() => {
      const text = document.querySelector('.plan-modal')?.innerText.replace(/\s+/g, ' ') ?? '';
      return {
        tags: [...document.querySelectorAll('.plan-top-tags .tag')].map((x) => x.textContent.trim()),
        authControl: Boolean(document.querySelector('[data-change="plan-auth"], [data-focus-key="plan-authorize"]')),
        heading: document.querySelector('.plan-section-title')?.textContent ?? '',
        changes: [...document.querySelectorAll('.plan-change')].map((x) => x.innerText.replace(/\s+/g, ' ')),
        current: document.querySelector('.plan-context-line')?.textContent ?? '',
        snapshot: document.querySelector('.plan-context-auto')?.textContent ?? '',
        hint: document.querySelector('.plan-hint')?.innerText.replace(/\s+/g, ' ') ?? '',
        buttons: [...document.querySelectorAll('.plan-actions button')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()),
        allText: text,
      };
    });
    assert('plan STOP after apply: read-only stopped view reports the 4 applied 60→80 changes, not an empty 80→80 setup', stopAfterDom.tags.includes('已停止') && !stopAfterDom.tags.includes('等待授权') && stopAfterDom.authControl === false && !/准备写入的变更/.test(stopAfterDom.allText) && stopAfterDom.heading === '已写入 RAM 的变更' && stopAfterDom.changes.length === 4 && stopAfterDom.changes.every((x) => !/不变/.test(x)) && /velocity-bandwidth/.test(stopAfterDom.changes[0]) && /0\s+80/.test(stopAfterDom.changes[0]) && /velocity-kp/.test(stopAfterDom.changes[1]) && /0\.016114/.test(stopAfterDom.changes[1]) && /0\.021486/.test(stopAfterDom.changes[1]) && /position-kp/.test(stopAfterDom.changes[3]) && /47\.120/.test(stopAfterDom.changes[3]) && /47\.124/.test(stopAfterDom.changes[3]) && /尚未保存/.test(stopAfterDom.hint), JSON.stringify({ heading: stopAfterDom.heading, changes: stopAfterDom.changes, hint: stopAfterDom.hint }));
    assert('plan STOP after apply: current state reads 80 Hz (≈80 Hz) with the 60 Hz snapshot and a save CTA', /velocity-bandwidth = 80（等效 ≈80 Hz）/.test(stopAfterDom.current) && /速度环 Kp = 0\.021486 \/ Ki = 2\.7000/.test(stopAfterDom.current) && /基线 ≈60 Hz → 候选 80 Hz/.test(stopAfterDom.snapshot) && stopAfterDom.buttons.includes('去整定页保存') && stopAfterDom.buttons.includes('重新计划') && !stopAfterDom.buttons.includes('授权并运行'), JSON.stringify({ current: stopAfterDom.current, snapshot: stopAfterDom.snapshot, buttons: stopAfterDom.buttons }));
    await scanText('plan-stopped-after-zh');
    await checkLayout('plan stopped after apply 1440', ['[data-focus-key="plan-close-top"]', '.plan-notice', '[data-focus-key="plan-review-tuning"]', '[data-focus-key="plan-restart"]']);
    await shot('18b-plan-stopped-after-apply-1440');
    await waitToastsGone();
    await click('[data-focus-key="plan-restart"]');
    await waitFor(() => window.__falconStudio.session.planRun === null && document.querySelector('[data-change="plan-auth"]') && !document.querySelector('.plan-notice'), 'plan restart after apply returns to fresh setup');
    const restartAfter = await js(() => {
      const s = window.__falconStudio.session;
      return {
        planRun: s.planRun, bw: s.config.velocityBandwidthHz, unsaved: s.tuningUnsaved, seq: s.saveSeq,
        tags: [...document.querySelectorAll('.plan-top-tags .tag')].map((x) => x.textContent.trim()),
        authChecked: document.querySelector('[data-change="plan-auth"]')?.checked,
        authDisabled: document.querySelector('[data-focus-key="plan-authorize"]')?.disabled,
        focus: document.activeElement?.dataset?.focusKey ?? null,
        notice: Boolean(document.querySelector('.plan-notice')),
        changes: [...document.querySelectorAll('.plan-change')].map((x) => x.innerText.replace(/\s+/g, ' ')),
        current: document.querySelector('.plan-context-line')?.textContent ?? '',
        auto: document.querySelector('.plan-context-auto')?.textContent ?? '',
      };
    });
    assert('plan restart after apply: keeps the unsaved 80 Hz RAM and returns to setup at 80 Hz marked already at candidate', restartAfter.planRun === null && restartAfter.bw === 80 && restartAfter.unsaved === true && restartAfter.seq === 15 && restartAfter.tags.includes('等待授权') && restartAfter.authChecked === false && restartAfter.authDisabled === true && restartAfter.notice === false && restartAfter.focus === 'plan-auth' && /velocity-bandwidth = 80（等效 ≈80 Hz）/.test(restartAfter.current) && /已为 80 Hz/.test(restartAfter.auto) && restartAfter.changes.length === 4 && restartAfter.changes.every((x) => /不变/.test(x)), JSON.stringify({ focus: restartAfter.focus, current: restartAfter.current, auto: restartAfter.auto, changes: restartAfter.changes }));
    await click('[data-focus-key="plan-close-top"]');
    await waitNoOverlay();
    await waitView('calibrate');

    // =====================================================================
    // Falcon + scenario running + Plan↔Falcon return + theme/lang + device
    // =====================================================================
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await waitFor(() => document.querySelector('.palette'), 'palette open for running scenario');
    await typeInto('#palette-input', '3 rad/s');
    await waitFor(() => [...document.querySelectorAll('.palette-item')].some((x) => /3 rad\/s/.test(x.innerText)), 'palette running scenario match');
    await pressKey('Enter', { code: 'Enter', vk: 13 });
    await waitFor(() => window.__falconStudio.state.view === 'bench' && window.__falconStudio.session.effectiveOutput === 'running' && window.__falconStudio.session.observation?.severity === 'bad', 'running scenario loaded', { timeout: 4000 });
    await waitToastsGone(4200);
    await click('[data-act="open-falcon"]');
    await waitFor(() => document.querySelector('.falcon-sheet') && window.__falconStudio.state.overlay?.type === 'falcon', 'falcon drawer open');
    await sleep(320);
    const falconInfo = await js(() => ({
      title: document.querySelector('.falcon-obs-title')?.textContent ?? '',
      gen: window.__falconStudio.session.connection.generation,
      planCard: !!document.querySelector('.falcon-plan-card'),
      planName: document.querySelector('.falcon-plan-card h3')?.textContent ?? '',
      obsBad: !!document.querySelector('.falcon-obs--bad'),
      context: document.querySelector('.falcon-context')?.innerText.replace(/\s+/g, ' ') ?? '',
      planAction: document.querySelector('.falcon-plan-actions [data-act="open-plan"]')?.textContent ?? '',
      closeIconW: document.querySelector('[data-focus-key="falcon-close"] svg')?.getBoundingClientRect().width ?? 0,
    }));
    assert('Falcon: explains the observation from Mock data and suggests the P-014 80 Hz plan', falconInfo.obsBad && falconInfo.planCard && /80 Hz/.test(falconInfo.planName) && /低速段|low-speed/i.test(falconInfo.planName), JSON.stringify({ title: falconInfo.title, plan: falconInfo.planName }));
    assert('Falcon: context names the live connection generation, signal count and Mock trace scope', new RegExp(`连接代次 ${falconInfo.gen}|gen(?:eration)? ${falconInfo.gen}\\b`, 'i').test(falconInfo.context) && /Mock/i.test(falconInfo.context) && /3|路/.test(falconInfo.context), JSON.stringify({ gen: falconInfo.gen, context: falconInfo.context }));
    assert('Falcon: close icon renders (btn-icon padding fix)', falconInfo.closeIconW > 8, `${falconInfo.closeIconW}px`);
    await scanText('falcon-zh');
    await checkLayout('falcon 1440', ['[data-focus-key="falcon-close"]', '[data-focus-key="falcon-open-plan"]', '[data-input="falcon-input"]']);
    await shot('20-falcon-1440');

    await click('[data-act="falcon-prompt"][data-answer="why"]');
    await waitFor(() => document.querySelector('.falcon-answer'), 'falcon scripted answer');
    const answerWhy = await js(() => document.querySelector('.falcon-answer')?.innerText.replace(/\s+/g, ' ') ?? '');
    assert('Falcon: rule-based "why" prompt answers with an explicit example label', /示例回答|Example answer/i.test(answerWhy) && /纹波|ripple/i.test(answerWhy), answerWhy.slice(0, 120));
    await click('[data-act="falcon-prompt"][data-answer="prev"]');
    await waitFor(() => /基线|此前|60 Hz|before|baseline/i.test(document.querySelector('.falcon-answer')?.innerText ?? ''), 'falcon baseline answer');
    await typeInto('[data-input="falcon-input"]', '下一步');
    await pressKey('Enter', { code: 'Enter', vk: 13 });
    await waitFor(() => document.querySelector('.falcon-answer [data-act="open-plan"]'), 'falcon "next" answer with plan CTA');
    await shot('20b-falcon-answer-1440');

    // Falcon → Plan setup → close returns to Falcon (returnTo)
    await click('.falcon-answer [data-act="open-plan"]');
    await waitFor(() => document.querySelector('.plan-modal') && window.__falconStudio.state.overlay?.returnTo === 'falcon', 'plan opened from Falcon');
    await sleep(280);
    await click('[data-focus-key="plan-close-top"]');
    await waitFor(() => document.querySelector('.falcon-sheet') && window.__falconStudio.state.overlay?.type === 'falcon', 'plan close returns to Falcon');
    assert('plan ↔ Falcon: closing a plan opened from Falcon returns to the Falcon drawer', true);
    await click('[data-focus-key="falcon-close"]');
    await waitNoOverlay();
    await waitView('bench');

    // Settings: dark theme screenshot, then English sweep, then restore zh/light
    await click('[data-act="open-settings"]');
    await waitFor(() => document.querySelector('.settings-modal'), 'settings open');
    await sleep(280);
    await scanText('settings-zh');
    await checkLayout('settings 1440', ['[data-focus-key="settings-close"]', '[data-focus-key="settings-theme-dark"]', '[data-focus-key="settings-lang-en"]']);
    await shot('24-settings-1440');
    await click('[data-theme="dark"][data-act="set-theme"]');
    await waitFor(() => document.documentElement.dataset.theme === 'dark' && window.__falconStudio.prefs.theme === 'dark', 'dark theme selected');
    await click('[data-focus-key="settings-close"]');
    await waitNoOverlay();
    await sleep(280);
    await scanText('bench-dark-zh');
    await checkLayout('bench dark 1440', ['.annotation', '.readout-band']);
    await shot('25-bench-dark-1440');
    await js(() => window.__falconStudio.toast('contrast probe', 'warn'));
    await sleep(120);
    const darkContrast = await contrastReport(['.stop-btn', '.deck .btn-stop', '.toast--warn']);
    assert('dark contrast: top STOP, deck STOP and warn toast meet 4.5:1', darkContrast.every((x) => !x.missing && x.ratio >= 4.5), JSON.stringify(darkContrast));
    await waitToastsGone();

    await click('[data-act="open-settings"]');
    await waitFor(() => document.querySelector('.settings-modal'), 'settings open for English');
    await sleep(220);
    await click('[data-act="set-lang"][data-lang="en"]');
    await waitFor(() => document.documentElement.lang === 'en' && /Settings|Appearance/.test(document.querySelector('.settings-modal')?.innerText ?? ''), 'English settings');
    await click('[data-focus-key="settings-close"]');
    await waitNoOverlay();
    await sleep(250);
    await waitToastsGone(600);
    const enBench = await js(() => document.body.innerText);
    assert('English: workspace chrome, console and annotation switch language', /Live waveform/.test(enBench) && /Falcon analysis/i.test(enBench) && /Output/.test(enBench) && !/工作台|控制台|输出/.test(enBench), enBench.slice(0, 90).replace(/\n/g, ' '));
    await scanText('bench-en');
    await checkLayout('bench EN 1440', ['.annotation', '.readout-band']);
    await shot('26-bench-en-1440');

    for (const view of ['tune', 'calibrate', 'record']) {
      await click(`.mast-nav-btn[data-view="${view}"]`);
      await waitView(view);
      await sleep(220);
      await scanText(`${view}-en`);
    }
    await click('.mast-nav-btn[data-view="bench"]');
    await waitView('bench');
    await click('[data-act="open-settings"]');
    await waitFor(() => document.querySelector('.settings-modal'), 'settings open for restore');
    await click('[data-act="set-lang"][data-lang="zh"]');
    await waitFor(() => document.documentElement.lang === 'zh-CN', 'Chinese restored');
    await click('[data-act="set-theme"][data-theme="light"]');
    await waitFor(() => document.documentElement.dataset.theme === 'light', 'light theme restored');
    await click('[data-focus-key="settings-close"]');
    await waitNoOverlay();
    await waitToastsGone(600);
    assert('theme/language: restored to light + Chinese', await js(() => document.documentElement.dataset.theme === 'light' && document.documentElement.lang === 'zh-CN'));

    // Device drawer: reconnect while running proves no motion resume; copy dossier
    await click('[data-act="open-device"]');
    await waitFor(() => document.querySelector('.device-sheet') && window.__falconStudio.state.overlay?.type === 'device', 'device drawer open');
    await sleep(320);
    const devInfo = await js(() => ({
      text: document.querySelector('.device-sheet')?.innerText ?? '',
      state: window.__falconStudio.session.effectiveOutput,
      gen: window.__falconStudio.session.connection.generation,
      protocol: document.querySelector('.device-sheet')?.innerText.includes('UART'),
      ntcUnread: /NTC/.test(document.querySelector('.device-sheet')?.innerText ?? '') && /—/.test(document.querySelector('.device-sheet')?.innerText ?? ''),
      closeIconW: document.querySelector('[data-focus-key="device-close"] svg')?.getBoundingClientRect().width ?? 0,
    }));
    assert('device: info names Mock source, firmware 2.0.0, protocol and the three condition layers', /2\.0\.0/.test(devInfo.text) && /UART/.test(devInfo.text) && /Mock/.test(devInfo.text) && /输出条件|Output conditions/.test(devInfo.text) && /能力声明|Capability/.test(devInfo.text), devInfo.text.replace(/\s+/g, ' ').trim().slice(0, 160).trim());
    assert('device: close icon renders and reconnect/copy actions are in the first screen', devInfo.closeIconW > 8 && /重连|重新连接|Reconnect/i.test(devInfo.text) && (/重连|重新连接|Reconnect/i.exec(devInfo.text)?.index ?? 9999) < 600, `${devInfo.closeIconW}px · at ${/重连|重新连接|Reconnect/i.exec(devInfo.text)?.index ?? -1}`);
    await scanText('device-zh');
    await checkLayout('device 1440', ['[data-focus-key="device-close"]', '[data-focus-key="device-reconnect"]', '[data-focus-key="device-copy"]']);
    await shot('22-device-1440');

    const genBefore = devInfo.gen;
    await click('[data-focus-key="device-reconnect"]');
    await waitFor(() => window.__falconStudio.session.pending?.action === 'reconnect', 'reconnect pending request');
    const pendingReconnect = await js(() => ({ pending: window.__falconStudio.session.pending?.action, output: window.__falconStudio.session.effectiveOutput, label: document.querySelector('[data-focus-key="device-reconnect"]')?.innerText ?? '' }));
    assert('reconnect: pending request visible with spinner state', pendingReconnect.pending === 'reconnect' && /重连|Reconnect/i.test(pendingReconnect.label), JSON.stringify(pendingReconnect));
    await waitFor((g) => window.__falconStudio.session.connection.generation === g + 1 && !window.__falconStudio.session.pending, 'reconnect receipt', { args: [genBefore], timeout: 4000 });
    await waitToast('已重新连接');
    const reconnected = await js(() => ({ gen: window.__falconStudio.session.connection.generation, output: window.__falconStudio.session.effectiveOutput, pending: window.__falconStudio.session.pending, obs: window.__falconStudio.session.observation }));
    assert('reconnect: a new generation arrives and motion does NOT resume', reconnected.gen === genBefore + 1 && reconnected.output === 'disabled' && reconnected.pending === null, JSON.stringify(reconnected));
    await sleep(650);
    assert('reconnect: still disabled after further ticks (no hidden auto-resume)', await js(() => window.__falconStudio.session.effectiveOutput === 'disabled' && window.__falconStudio.session.plant.omega === 0));

    // copy dossier: clipboard + feedback
    await click('[data-focus-key="device-copy"]');
    await sleep(420);
    const clip = { granted: clipboardGranted, toast: await js(() => [...document.querySelectorAll('.toast')].map((x) => x.innerText).join(' | ')) };
    try { clip.text = await js(() => navigator.clipboard.readText()); } catch (err) { clip.readError = err.message; }
    report.clipboard = clip;
    assert('device copy: gives a clear copied/failed feedback toast', /已复制|复制失败|copied|Copy failed/i.test(clip.toast), clip.toast.slice(0, 100));
    assert('device copy: clipboard contains the Mock dossier header', typeof clip.text === 'string' && clip.text.includes('Falcon Studio') && clip.text.includes('Mock'), clip.readError ?? (clip.text ? `${clip.text.length} chars` : 'no clipboard text'));
    await click('[data-focus-key="device-close"]');
    await waitNoOverlay();
    await waitToastsGone(600);

    // =====================================================================
    // Fault scenario + clear, Record examples, capture drawer
    // =====================================================================
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await waitFor(() => document.querySelector('.palette'), 'palette open for fault scenario');
    await typeInto('#palette-input', '过流');
    await waitFor(() => [...document.querySelectorAll('.palette-item')].some((x) => /过流/.test(x.innerText)), 'palette fault scenario match');
    await pressKey('Enter', { code: 'Enter', vk: 13 });
    await waitFor(() => window.__falconStudio.state.view === 'bench' && window.__falconStudio.session.effectiveOutput === 'fault', 'fault scenario loaded');
    await waitToastsGone(4200);
    const faultInfo = await js(() => ({
      output: window.__falconStudio.session.effectiveOutput,
      fault: window.__falconStudio.session.fault && { code: window.__falconStudio.session.fault.code, bit: window.__falconStudio.session.fault.bit },
      card: document.querySelector('.fault-card')?.innerText.replace(/\s+/g, ' ') ?? '',
      stopDisabled: document.querySelector('.stop-btn')?.disabled,
      modeDisabled: document.querySelector('[data-act="set-mode"][data-mode="impedance"]')?.disabled,
      armDisabled: document.querySelector('[data-act="arm"]')?.disabled,
      clearDisabled: document.querySelector('[data-act="clear-fault"]')?.disabled,
      dotTone: document.querySelector('[data-falcon-dot]')?.dataset.tone,
      dotTitle: document.querySelector('[data-falcon-dot]')?.title ?? '',
    }));
    assert('fault: over-current scenario latches output fault and blocks ARM/mode change', faultInfo.output === 'fault' && faultInfo.fault?.code === 'OVER_CURRENT' && faultInfo.armDisabled !== false && faultInfo.modeDisabled === true && faultInfo.clearDisabled === false, JSON.stringify({ fault: faultInfo.fault, armDisabled: faultInfo.armDisabled, modeDisabled: faultInfo.modeDisabled, clearDisabled: faultInfo.clearDisabled }));
    assert('fault: STOP stays enabled; fault card explains the latched state', faultInfo.stopDisabled !== true && /过流|OVER_CURRENT|故障/.test(faultInfo.card), faultInfo.card.slice(0, 100));
    assert('fault: Falcon status dot switches to danger, not a stale reading', faultInfo.dotTone === 'danger' && /故障|fault/i.test(faultInfo.dotTitle), JSON.stringify({ tone: faultInfo.dotTone, title: faultInfo.dotTitle }));
    await scanText('bench-fault-zh');
    await checkLayout('bench fault 1440', ['[data-act="clear-fault"]', '.fault-card', '.stop-btn']);
    await shot('05-bench-fault-1440');
    await click('.stop-btn');
    await waitToast('故障已锁定');
    const faultStop = await js(() => ({ output: window.__falconStudio.session.effectiveOutput, fault: window.__falconStudio.session.fault?.code ?? null, toast: document.querySelector('.toast--warn')?.innerText.replace(/\s+/g, ' ') ?? '', errorToast: !!document.querySelector('.toast--error') }));
    assert('fault: STOP while latched is reported as a warning about the latched state, not an action failure', faultStop.output === 'fault' && faultStop.fault === 'OVER_CURRENT' && /故障已锁定/.test(faultStop.toast) && faultStop.errorToast === false, JSON.stringify(faultStop));
    await waitToastsGone();
    await click('[data-act="clear-fault"]');
    await waitFor(() => window.__falconStudio.session.pending?.action === 'clear', 'clear fault pending');
    await waitFor(() => window.__falconStudio.session.effectiveOutput === 'disabled' && !window.__falconStudio.session.fault && !window.__falconStudio.session.pending, 'fault cleared');
    await waitToast('故障已清除');
    assert('fault clear: requires receipt, then returns to disabled with no fault', await js(() => window.__falconStudio.session.effectiveOutput === 'disabled' && window.__falconStudio.session.fault === null));
    await waitToastsGone();

    // Record example run (read-only)
    await click('.mast-nav-btn[data-view="record"]');
    await waitView('record');
    await waitToastsGone();
    await click('.run-item[data-run="R-041"]');
    await waitFor(() => window.__falconStudio.state.selectedRunId === 'R-041', 'R-041 selected');
    await waitFor(() => document.querySelector('.run-item.is-active[data-run="R-041"]') && document.querySelectorAll('.capture-row').length === 1, 'R-041 detail rendered with its capture');
    await sleep(220);
    const recExample = await js(() => ({
      runs: document.querySelectorAll('.run-item').length,
      stories: document.querySelectorAll('.story-item').length,
      captures: document.querySelectorAll('.capture-row').length,
      exportRunDisabled: document.querySelector('[data-act="export-run"]')?.disabled,
      title: document.querySelector('.rec-title')?.textContent ?? '',
      readonly: document.querySelector('.readonly-note')?.innerText ?? '',
      changesText: document.querySelector('.rec-changes')?.innerText.replace(/\s+/g, ' ') ?? '',
      authors: [...document.querySelectorAll('.story-head')].map((h) => ({ kind: h.querySelector('.story-kind')?.innerText.trim() ?? '', author: h.querySelector('.story-author')?.innerText.trim() ?? null })),
    }));
    const captureExampleDisabled = await js(() => [...document.querySelectorAll('.capture-row [data-act="export-capture"]')].every((b) => b.disabled));
    assert('record: R-041 example shows its read-only story and one stored capture', recExample.runs >= 5 && recExample.stories >= 4 && recExample.captures === 1, JSON.stringify({ runs: recExample.runs, stories: recExample.stories, captures: recExample.captures, title: recExample.title }));
    assert('record: example export is explicitly disabled (CSV and JSON)', recExample.exportRunDisabled === true && captureExampleDisabled === true, recExample.readonly);
    assert('record: change log keeps gain resolution (not rounded/scientific)', /0\.002686/.test(recExample.changesText) && /0\.016114/.test(recExample.changesText) && /15\.708/.test(recExample.changesText) && /47\.120/.test(recExample.changesText), recExample.changesText.slice(0, 260));
    assert('record: kind and author never repeat the same actor (no "FALCON Falcon" / "操作员 操作员")', recExample.authors.every((x) => !x.author || x.author.toLowerCase() !== x.kind.toLowerCase()) && recExample.authors.some((x) => x.author) && !/FALCON\s+Falcon|操作员\s+操作员/.test(JSON.stringify(recExample.authors)), JSON.stringify(recExample.authors.slice(0, 5)));
    const recGeom = await js(() => {
      const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), width: Math.round(b.width), scrollW: el.scrollWidth, clientW: el.clientWidth }; };
      const detail = document.querySelector('.rec-detail-col');
      const wrap = document.querySelector('.traffic-wrap');
      return {
        vw: window.innerWidth,
        docScrollW: document.documentElement.scrollWidth,
        detail: box(detail),
        grid: box(document.querySelector('.rec-grid')),
        rail: box(document.querySelector('.rec-rail')),
        cards: [...document.querySelectorAll('.rec-rail .rec-card, .rec-rail .rec-traffic')].map(box),
        wrap: wrap ? { ...box(wrap), tableRight: Math.round(document.querySelector('.traffic-table').getBoundingClientRect().right) } : null,
      };
    });
    assert('record example: right rail and its cards fit inside the 1440 viewport', recGeom.rail.right <= recGeom.vw && recGeom.cards.every((c) => c.right <= recGeom.vw) && recGeom.detail.scrollW <= recGeom.detail.clientW + 1, JSON.stringify(recGeom));
    assert('record example: protocol traffic table sits in the wide timeline column and fits without hidden horizontal scroll', recGeom.wrap && recGeom.wrap.clientW >= 500 && recGeom.wrap.tableRight <= recGeom.wrap.right + 1 && recGeom.wrap.scrollW <= recGeom.wrap.clientW + 1, JSON.stringify(recGeom.wrap));
    await scanText('record-example-zh');
    await checkLayout('record example 1440', ['.run-list', '.rec-story', '.rec-captures', '.rec-changes']);
    await shot('18-record-example-1440');

    // filters work
    await typeInto('[data-input="rec-query"]', '低速');
    await sleep(180);
    const searchedRuns = await js(() => [...document.querySelectorAll('.run-item')].map((x) => x.dataset.run));
    assert('record: search narrows runs to the slow-speed example', searchedRuns.includes('R-041') && searchedRuns.length < recExample.runs, searchedRuns.join(', '));
    await js(() => { const el = document.querySelector('[data-input="rec-query"]'); el.focus(); el.select(); });
    await pressKey('Backspace', { code: 'Backspace', vk: 8 });
    await waitFor(() => window.__falconStudio.ui.recQuery === '', 'record search cleared');
    await click('[data-act="rec-filter"][data-filter="examples"]');
    await sleep(140);
    const captureFilterCount = await js(() => document.querySelectorAll('.run-item').length);
    assert('record: examples filter narrows the list to the two seeded examples', captureFilterCount === 2 && captureFilterCount < recExample.runs, `runs=${captureFilterCount}`);
    await click('[data-act="rec-filter"][data-filter="all"]');
    await sleep(140);
    await click('[data-act="story-filter"][data-kind="falcon"]');
    await sleep(140);
    const falconStories = await js(() => ({ items: document.querySelectorAll('.story-item').length, allFalcon: [...document.querySelectorAll('.story-item')].every((x) => x.classList.contains('story-item--falcon')) }));
    assert('record: story filter shows only Falcon note events', falconStories.items >= 1 && falconStories.allFalcon, JSON.stringify(falconStories));
    await click('[data-act="story-filter"][data-kind="all"]');
    await sleep(120);

    // capture drawer (read-only example)
    await click('.capture-row [data-act="open-capture"]');
    await waitFor(() => document.querySelector('.capture-sheet') && window.__falconStudio.state.overlay?.type === 'capture', 'capture drawer open');
    await sleep(380);
    const capExample = await js(() => ({
      exportDisabled: document.querySelector('.capture-sheet [data-act="export-capture"]')?.disabled,
      canvas: (() => { const c = document.querySelector('.capture-sheet canvas.scope-canvas'); return c ? { w: c.width, h: c.height } : null; })(),
      meta: document.querySelector('.capture-meta-strip')?.innerText.replace(/\s+/g, ' ') ?? '',
      readonly: document.querySelector('.capture-head-tags')?.innerText ?? '',
    }));
    assert('capture drawer: read-only example, CSV disabled, scope renders the stored trace', capExample.exportDisabled === true && capExample.canvas && capExample.canvas.w > 100 && capExample.canvas.h > 80 && /Mock/.test(capExample.meta), JSON.stringify({ canvas: capExample.canvas, readonly: capExample.readonly }));
    await scanText('capture-example-zh');
    await checkLayout('capture example 1440', ['[data-focus-key="capture-close"]', '.capture-scope-card', '[data-focus-key="capture-export"]']);
    await shot('19-capture-example-1440');
    await click('[data-focus-key="capture-close"]');
    await waitNoOverlay();

    // =====================================================================
    // Live capture: record via scope, stop, record view, CSV + JSON downloads
    // =====================================================================
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await waitFor(() => document.querySelector('.palette'), 'palette open for reset');
    await typeInto('#palette-input', 'reset');
    await waitFor(() => [...document.querySelectorAll('.palette-item')].some((x) => /重置|reset/i.test(x.innerText)), 'palette reset match');
    await pressKey('Enter', { code: 'Enter', vk: 13 });
    await waitFor(() => window.__falconStudio.state.view === 'bench' && window.__falconStudio.session.saveSeq === 15 && window.__falconStudio.session.effectiveOutput === 'disabled' && window.__falconStudio.session.currentRun.captures.length === 0, 'reset scenario loaded');
    const liveRunId = await js(() => window.__falconStudio.session.currentRun.id);
    await waitToastsGone(4200);
    await click('[data-act="arm"]');
    await waitFor(() => window.__falconStudio.session.effectiveOutput === 'armed', 'live arm');
    await click('[data-act="start"]');
    await waitFor(() => window.__falconStudio.session.effectiveOutput === 'running', 'live running');
    await sleep(600);
    await click('[data-scope-act="record"]');
    await waitFor(() => window.__falconStudio.session.recording, 'recording started');
    await waitToast('已开始采集');
    await click('.mast-nav-btn[data-view="record"]');
    await waitView('record');
    await sleep(320);
    const recordingUi = await js(() => ({
      live: window.__falconStudio.session.recording,
      time: document.querySelector('[data-rec-live-time]')?.textContent ?? '',
      stopBtn: !!document.querySelector('[data-act="stop-recording"]'),
      selected: window.__falconStudio.state.selectedRunId,
    }));
    assert('record live: recording state and live timer are visible in the Record view', Boolean(recordingUi.live) && recordingUi.stopBtn === true && /采集|REC/.test(recordingUi.time) && recordingUi.selected === liveRunId, JSON.stringify({ ...recordingUi, liveRunId }));
    await shot('27a-record-recording-1440');
    await click('[data-act="stop-recording"]');
    await waitFor(() => !window.__falconStudio.session.recording && window.__falconStudio.session.currentRun.captures.length === 1, 'capture saved after stop recording');
    await waitToast('采集');
    await waitToastsGone(600);
    const liveCapture = await js(() => {
      const s = window.__falconStudio.session;
      const cap = s.currentRun.captures[0];
      return { captures: s.currentRun.captures.length, id: cap?.id, samples: cap?.samples?.length ?? 0, rate: cap?.sampleRate, duration: cap?.duration, gap: cap?.gapCount, exportDisabled: document.querySelector('.capture-row [data-act="export-capture"]')?.disabled, exportRunDisabled: document.querySelector('[data-act="export-run"]')?.disabled };
    });
    assert('record live: stop-recording creates a Mock capture backed by samples', liveCapture.captures === 1 && liveCapture.samples > 20 && liveCapture.rate === 100 && liveCapture.exportDisabled !== true && liveCapture.exportRunDisabled !== true, JSON.stringify(liveCapture));
    await scanText('record-live-zh');
    await checkLayout('record live 1440', ['.run-list', '.rec-story', '.rec-captures', '.rec-changes']);
    await shot('27-record-live-1440');

    await click('.capture-row [data-act="open-capture"]');
    await waitFor(() => document.querySelector('.capture-sheet'), 'live capture drawer open');
    await sleep(380);
    const capLive = await js(() => ({ exportDisabled: document.querySelector('.capture-sheet [data-act="export-capture"]')?.disabled, canvas: (() => { const c = document.querySelector('.capture-sheet canvas.scope-canvas'); return c ? { w: c.width, h: c.height } : null; })(), meta: document.querySelector('.capture-meta-strip')?.innerText.replace(/\s+/g, ' ') ?? '' }));
    assert('capture live: export enabled and trace rendered', capLive.exportDisabled !== true && capLive.canvas && capLive.canvas.w > 100 && capLive.canvas.h > 80, JSON.stringify(capLive));
    await scanText('capture-live-zh');
    await checkLayout('capture live 1440', ['[data-focus-key="capture-close"]', '.capture-scope-card']);
    await shot('28-capture-live-1440');
    await click('.capture-sheet [data-act="export-capture"]');
    const csvDl = await waitDownload(`falcon-${liveRunId}-capture-1-mock`);
    const csvLines = csvDl.text.split(/\r?\n/);
    assert('capture export: CSV download has provenance preamble, gap count and mock source column', /# source=mock/.test(csvDl.text) && /# sample_rate_hz=100/.test(csvDl.text) && /^source,t_s,/m.test(csvDl.text) && csvLines.filter((l) => /^mock,/.test(l)).length > 20, `${csvDl.name} · ${csvLines.length} lines · ${csvDl.bytes} B`);
    assert('capture export: CSV gaps are missing rows, not fabricated samples', /# gaps=\d+/.test(csvDl.text) && /# samples=\d+/.test(csvDl.text), (csvDl.text.match(/# gaps=\d+/) ?? [''])[0]);
    await click('[data-focus-key="capture-close"]');
    await waitNoOverlay();
    await waitToastsGone(600);
    await click('[data-act="export-run"]');
    const runDl = await waitDownload(`falcon-${liveRunId}-mock-run`);
    const runJson = JSON.parse(runDl.text);
    assert('run export: JSON download carries schema, mock source, story, traffic, changes, capture samples and the linkedPlan join field', runJson.schema === 'falcon-studio.gen2.mock-run/1' && runJson.source?.kind === 'mock' && runJson.run?.id === liveRunId && 'linkedPlan' in (runJson.run ?? {}) && Array.isArray(runJson.story) && runJson.story.length > 0 && Array.isArray(runJson.traffic) && runJson.traffic.length > 0 && runJson.captures?.length === 1 && runJson.captures[0]?.samples?.length > 20, `${runDl.name} · story=${runJson.story?.length} traffic=${runJson.traffic?.length} captures=${runJson.captures?.length}`);
    assert('run export: notes state Mock status and example read-only rule', /Mock/.test((runJson.notes ?? []).join(' ')) && runJson.source?.note?.includes('No device'), (runJson.notes ?? []).join(' ').slice(0, 90));
    await waitToastsGone();

    // gap scenario: deterministic 180 ms telemetry hole visible in the live buffer
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
    await waitFor(() => document.querySelector('.palette'), 'palette open for gap');
    await typeInto('#palette-input', '缺口');
    await waitFor(() => [...document.querySelectorAll('.palette-item')].some((x) => /缺口|gap/i.test(x.innerText)), 'palette gap match');
    await pressKey('Enter', { code: 'Enter', vk: 13 });
    await waitFor(() => window.__falconStudio.state.view === 'bench' && window.__falconStudio.session.effectiveOutput === 'running' && window.__falconStudio.session.liveSamples.length > 100, 'gap scenario loaded', { timeout: 4000 });
    const gapInfo = await js(() => {
      const s = window.__falconStudio.session;
      const xs = s.liveSamples.map((x) => x.t);
      let maxGap = 0;
      for (let i = 1; i < xs.length; i += 1) maxGap = Math.max(maxGap, xs[i] - xs[i - 1]);
      return { maxGap: Number(maxGap.toFixed(3)), samples: xs.length, obs: s.observation?.severity ?? null, fault: s.fault };
    });
    assert('gap scenario: a real ~180 ms telemetry hole exists in the live samples without a fault', gapInfo.maxGap > 0.1 && gapInfo.maxGap < 0.5 && gapInfo.fault === null, JSON.stringify(gapInfo));
    assert('gap scenario: observation still available from remaining steady samples', gapInfo.obs === 'bad', String(gapInfo.obs));
    await waitToastsGone(4200);
    await scanText('bench-gap-zh');
    await shot('29-bench-gap-1440');

    // =====================================================================
    // Local evidence loop: archive → capture annotation → revision → seal →
    // revise after seal → manifest/report/copy exports and history.
    // =====================================================================
    const selectRun = async (id) => {
      await click(`.run-item[data-run="${id}"]`);
      await waitFor((rid) => window.__falconStudio.state.selectedRunId === rid, `run selected ${id}`, { args: [id] });
      await sleep(180);
    };
    const tapCapturePlot = async (fraction) => js((f) => {
      const canvas = document.querySelector('.capture-sheet canvas.scope-canvas');
      const r = canvas.getBoundingClientRect();
      const x = r.left + r.width * f;
      const y = r.top + r.height * 0.5;
      const mk = (type) => new PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true,
        pointerId: 7, pointerType: 'mouse', button: 0,
        buttons: type === 'pointerdown' ? 1 : 0,
        clientX: x, clientY: y,
      });
      canvas.dispatchEvent(mk('pointerdown'));
      canvas.dispatchEvent(mk('pointerup'));
      return { x: Math.round(x), y: Math.round(y) };
    }, fraction);

    await waitFor((id) => window.__falconStudio.store?.get(id)?.run?.captures?.length === 1, `archived live run ${liveRunId} with capture`, { args: [liveRunId] });
    const archiveBase = await js(() => {
      const store = window.__falconStudio.store;
      return {
        summary: store.summary(),
        localIds: store.list().map((r) => r.id),
        examples: window.__falconStudio.session.getRuns().filter((r) => r.example).map((r) => r.id),
      };
    });
    assert('archive: local runs are persisted with counts and examples kept separate', archiveBase.summary.count >= 3 && archiveBase.summary.persistent === true && archiveBase.localIds.includes(liveRunId) && archiveBase.examples.length === 2 && !archiveBase.localIds.includes('R-040') && !archiveBase.localIds.includes('R-041'), JSON.stringify(archiveBase));
    await waitToastsGone(800);
    await click('.mast-nav-btn[data-view="record"]');
    await waitView('record');
    await sleep(260);
    await selectRun(liveRunId);
    const capBefore = await js((id) => {
      const r = window.__falconStudio.store.get(id);
      const run = window.__falconStudio.session.getRun(id);
      return {
        revision: r.revision, status: r.status, history: r.history.length,
        annotations: Object.keys(r.annotations).length,
        manifest: r.manifest.integrity.manifestSha256,
        archived: run?.archived === true, captureId: run?.captures?.[0]?.id ?? '',
        captureFrom: r.run.captures?.[0]?.from ?? 0, captureTo: r.run.captures?.[0]?.to ?? 0,
        selected: window.__falconStudio.state.selectedRunId,
      };
    }, liveRunId);
    assert('archive reopen: captured live run opens as archived rev 1 draft with no annotations yet', capBefore.revision === 1 && capBefore.status === 'draft' && capBefore.history === 0 && capBefore.annotations === 0 && capBefore.archived === true && capBefore.selected === liveRunId && capBefore.captureId.startsWith('cap-'), JSON.stringify(capBefore));

    await click('.rec-captures [data-act="open-capture"]');
    await waitFor(() => document.querySelector('.capture-sheet'), 'archived capture drawer open');
    await sleep(340);
    const capDrawerInitial = await js(() => ({
      state: document.querySelector('.capture-sheet [data-capture-state]')?.innerText ?? '',
      saved: document.querySelector('.capture-sheet [data-capture-saved-state]')?.dataset.captureSavedState ?? '',
      t1: document.querySelector('.capture-sheet [data-capture-t1]')?.innerText ?? '',
      t2: document.querySelector('.capture-sheet [data-capture-t2]')?.innerText ?? '',
      note: document.querySelector('.capture-sheet [data-capture-note]')?.value ?? '',
      cursorMode: Boolean(window.__falconStudio.ui.captureView?.cursorMode),
    }));
    assert('capture annotation: archived capture opens with no saved view and explains the next revision', /rev 2/i.test(capDrawerInitial.state) && capDrawerInitial.saved === 'empty' && capDrawerInitial.t1 === '未设置' && capDrawerInitial.t2 === '未设置' && capDrawerInitial.note === '' && capDrawerInitial.cursorMode === false, JSON.stringify(capDrawerInitial));
    await click('.capture-sheet [data-scope-act="cursor"]');
    await waitFor(() => document.querySelector('.capture-sheet [data-scope-act="cursor"]')?.getAttribute('aria-pressed') === 'true' && window.__falconStudio.ui.captureView?.cursorMode === true, 'capture cursor mode');
    await tapCapturePlot(0.32);
    await waitFor(() => window.__falconStudio.ui.captureView?.cursors?.a != null, 'capture T1 measured');
    await tapCapturePlot(0.68);
    await waitFor(() => window.__falconStudio.ui.captureView?.cursors?.b != null, 'capture T2 measured');
    const note1 = 'T1–T2 电流尖峰需复核，先记录为 Mock 观察。';
    await typeInto('.capture-sheet [data-capture-note]', note1);
    await waitFor((n) => window.__falconStudio.ui.captureView?.note === n, 'capture note draft', { args: [note1] });
    const capDraft = await js(() => {
      const cv = window.__falconStudio.ui.captureView;
      return {
        cursors: cv.cursors, note: cv.note,
        t1: document.querySelector('.capture-sheet [data-capture-t1]')?.innerText ?? '',
        t2: document.querySelector('.capture-sheet [data-capture-t2]')?.innerText ?? '',
        delta: document.querySelector('.capture-sheet [data-capture-delta]')?.innerText ?? '',
        state: document.querySelector('.capture-sheet [data-capture-state]')?.innerText ?? '',
        saved: document.querySelector('.capture-sheet [data-capture-saved-state]')?.dataset.captureSavedState ?? '',
      };
    });
    assert('capture annotation: T1/T2 clicks measure samples relative to capture start and mark the view dirty', Number.isFinite(capDraft.cursors.a) && Number.isFinite(capDraft.cursors.b) && capDraft.cursors.b > capDraft.cursors.a && / s$/.test(capDraft.t1) && / s$/.test(capDraft.t2) && / s$/.test(capDraft.delta) && capDraft.t1 !== capDraft.t2 && /有未保存修改/.test(capDraft.state) && capDraft.saved === 'empty', JSON.stringify(capDraft));
    await click('.capture-sheet [data-act="save-capture-view"]');
    await waitToast('已保存采集视图与标注');
    await waitFor((id) => window.__falconStudio.store.get(id)?.revision === 2, 'capture annotation rev 2 persisted', { args: [liveRunId] });
    await sleep(450);
    const capRev2 = await js((id) => {
      const r = window.__falconStudio.store.get(id);
      const ann = r.annotations?.[r.run.captures[0].id] ?? null;
      const cv = window.__falconStudio.ui.captureView;
      return {
        revision: r.revision, status: r.status, history: r.history.length,
        statuses: r.history.map((h) => h.status),
        ann, annotations: r.manifest.annotations,
        manifestHash: r.manifest.integrity.manifestSha256,
        manifestRev: r.manifest.record.revision,
        t1: document.querySelector('.capture-sheet [data-capture-t1]')?.innerText ?? '',
        t2: document.querySelector('.capture-sheet [data-capture-t2]')?.innerText ?? '',
        state: document.querySelector('.capture-sheet [data-capture-state]')?.innerText ?? '',
        saved: document.querySelector('.capture-sheet [data-capture-saved-state]')?.dataset.captureSavedState ?? '',
        savedCursors: document.querySelector('.capture-sheet [data-capture-saved-cursors]')?.innerText ?? '',
        savedNote: document.querySelector('.capture-sheet [data-capture-saved-note]')?.innerText ?? '',
        uiCursors: cv.cursors, uiNote: cv.note,
      };
    }, liveRunId);
    assert('capture annotation: saving creates rev 2 draft, keeps rev 1 in history and writes the view into manifest.annotations', capRev2.revision === 2 && capRev2.status === 'draft' && capRev2.history === 1 && capRev2.statuses[0] === 'draft' && capRev2.annotations.length === 1 && capRev2.annotations[0].note === note1 && capRev2.annotations[0].cursors.a === capRev2.ann.cursors.a && capRev2.annotations[0].cursors.b === capRev2.ann.cursors.b && capRev2.manifestRev === 2 && capRev2.ann.note === note1 && capRev2.manifestHash.length === 64, JSON.stringify({ rev: capRev2.revision, history: capRev2.history, ann: capRev2.ann, manifestAnnotations: capRev2.annotations }));
    assert('capture annotation: saved state, cursors and note are shown and no extra revision is autosaved afterwards', capRev2.saved === 'saved' && /已存 rev 2/i.test(capRev2.state) && new RegExp(capRev2.t1.replace(/\s+/g, '\\s+')).test(capRev2.savedCursors) && capRev2.savedNote.includes(note1) && capRev2.t1 === capDraft.t1 && capRev2.t2 === capDraft.t2 && capRev2.uiNote === note1, JSON.stringify({ state: capRev2.state, saved: capRev2.saved, savedCursors: capRev2.savedCursors, savedNote: capRev2.savedNote }));
    await scanText('capture-annot-zh');
    await checkLayout('capture annot 1440', ['[data-focus-key="capture-close"]', '.capture-scope-card', '[data-capture-saved-state="saved"]', '[data-focus-key="capture-save"]']);
    await shot('30-capture-annot-1440');
    await click('.capture-sheet [data-focus-key="capture-close"]');
    await waitNoOverlay();
    await sleep(220);
    const recRev2 = await js((id) => {
      const el = document.querySelector('[data-evidence-block][data-evidence-variant="record"]');
      const row = document.querySelector('.capture-annot-summary[data-capture-annot]');
      return {
        dataset: { rev: el?.dataset.evidenceRevision, status: el?.dataset.evidenceStatus, manifest: el?.dataset.evidenceManifest, run: el?.dataset.evidenceRun },
        text: el?.innerText.replace(/\s+/g, ' ') ?? '',
        cells: el?.querySelectorAll('.evidence-cell').length ?? 0,
        history: el?.querySelectorAll('[data-evidence-history] [data-act="export-prev-manifest"]').length ?? 0,
        historyRev: el?.querySelector('[data-evidence-history] [data-act="export-prev-manifest"]')?.dataset.rev ?? '',
        historyText: el?.querySelector('[data-evidence-history]')?.innerText.replace(/\s+/g, ' ') ?? '',
        rowStored: row?.dataset.captureStored ?? '',
        rowCursors: row?.querySelector('[data-capture-annot-cursors]')?.innerText ?? '',
        rowNote: row?.querySelector('[data-capture-annot-note]')?.innerText ?? '',
        sealDisabled: document.querySelector('[data-act="seal-record"]')?.disabled,
        acts: [...(el?.querySelectorAll('[data-act]') ?? [])].map((b) => b.dataset.act),
      };
    }, liveRunId);
    assert('record evidence: rev 2 draft block matches the stored manifest and exposes one prior revision', recRev2.dataset.run === liveRunId && recRev2.dataset.rev === '2' && recRev2.dataset.status === 'draft' && recRev2.dataset.manifest === capRev2.manifestHash && recRev2.cells === 8 && recRev2.history === 1 && recRev2.historyRev === '1' && /rev 1/.test(recRev2.historyText) && recRev2.sealDisabled === false, JSON.stringify({ dataset: recRev2.dataset, cells: recRev2.cells, history: recRev2.history, historyRev: recRev2.historyRev }));
    assert('record evidence: capture card shows the saved T1/T2 and note', recRev2.rowStored === 'true' && recRev2.rowCursors.includes('T1') && recRev2.rowCursors.includes('T2') && recRev2.rowNote.includes(note1), JSON.stringify({ stored: recRev2.rowStored, cursors: recRev2.rowCursors, note: recRev2.rowNote }));
    assert('record evidence: boundary and integrity scope are explicit, not a device or legal claim', /Mock/i.test(recRev2.text) && /非真机/.test(recRev2.text) && /本机/.test(recRev2.text) && /本地草稿/.test(recRev2.text) && !/undefined|NaN|\[object Object\]/.test(recRev2.text), recRev2.text.slice(0, 220));
    await scanText('record-rev2-zh');
    await checkLayout('record rev2 1440', ['.run-list', '.rec-story .rec-section-head', '.rec-captures', '.evidence-block', '[data-evidence-history]', '[data-act="seal-record"]']);
    await shot('31-record-history-1440');
    const storyScrollCheck = async (label) => {
      const r = await js(async () => {
        const col = document.querySelector('.rec-detail-col');
        const story = document.querySelector('.rec-story');
        const stat = document.querySelector('.statusbar');
        if (!col || !story || !stat) return { ok: false, reason: 'missing' };
        const dims = { scrollH: col.scrollHeight, clientH: col.clientHeight, scrollable: col.scrollHeight > col.clientHeight };
        col.scrollTop = col.scrollHeight;
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        const sb = story.getBoundingClientRect();
        const st = stat.getBoundingClientRect();
        const reachable = sb.bottom <= st.top + 1 && sb.top >= 0;
        col.scrollTop = 0;
        return { ...dims, storyBottom: Math.round(sb.bottom), statusTop: Math.round(st.top), reachable };
      });
      assert(`layout ${label}: archived record content is scroll-reachable above the status bar`, r.ok !== false && r.reachable === true && r.scrollable === true, JSON.stringify(r));
    };
    await storyScrollCheck('record rev2');

    await waitToastsGone(4200);
    await click('[data-act="seal-record"]');
    await waitToast('已封存');
    await waitFor((id) => window.__falconStudio.store.get(id)?.status === 'sealed', 'record sealed in store', { args: [liveRunId] });
    await sleep(280);
    const sealed = await js((id) => {
      const r = window.__falconStudio.store.get(id);
      const el = document.querySelector('[data-evidence-block][data-evidence-variant="record"]');
      return {
        revision: r.revision, status: r.status, history: r.history.length,
        sealedAt: r.sealedAt, sealedHash: r.sealedHash,
        manifestHash: r.manifest.integrity.manifestSha256,
        manifestRecordStatus: r.manifest.record.status,
        manifestRecordSeal: r.manifest.record.sealedHash,
        manifest: r.manifest,
        artifacts: r.artifacts.map((a) => ({ id: a.id, filename: a.filename, bytes: a.bytes, sha256: a.sha256 })),
        dataStatus: el?.dataset.evidenceStatus, dataRev: el?.dataset.evidenceRevision, dataManifest: el?.dataset.evidenceManifest,
        text: el?.innerText.replace(/\s+/g, ' ') ?? '',
        tags: [...(el?.querySelectorAll('.evidence-tags .tag') ?? [])].map((x) => x.innerText.trim()),
        sealDisabled: document.querySelector('[data-act="seal-record"]')?.disabled,
        sealTitle: document.querySelector('[data-act="seal-record"]')?.title ?? '',
        history: el?.querySelectorAll('[data-evidence-history] [data-act="export-prev-manifest"]').length ?? 0,
      };
    }, liveRunId);
    assert('seal: rev 2 becomes sealed in place with sealedHash equal to the manifest digest; manifest.record keeps the seal non-self-referential and history retained', sealed.revision === 2 && sealed.status === 'sealed' && sealed.history === 1 && sealed.sealedAt && sealed.sealedHash === sealed.manifestHash && sealed.manifestRecordSeal === null && sealed.manifestRecordStatus === 'sealed' && sealed.manifest.record.revision === 2 && sealed.manifest.record.sealedHash === null && sealed.manifest.record.sealedAt === sealed.sealedAt && sealed.manifest.record.history.length === 1 && sealed.manifest.record.history[0].status === 'draft', JSON.stringify({ rev: sealed.revision, status: sealed.status, sealedHash: sealed.sealedHash, manifestHash: sealed.manifestHash, manifestRecordSeal: sealed.manifestRecordSeal, history: sealed.manifest.record.history.length }));
    assert('seal: DOM shows sealed state, locked seal button and sealed digest; revision count does not change', sealed.dataStatus === 'sealed' && sealed.dataRev === '2' && sealed.dataManifest === sealed.manifestHash && sealed.tags.includes('已封存') && sealed.sealDisabled === true && /已封存|当前修订已封存/.test(sealed.sealTitle) && sealed.history === 1 && sealed.text.includes('封存时间'), JSON.stringify({ tags: sealed.tags, sealDisabled: sealed.sealDisabled, sealTitle: sealed.sealTitle }));
    assert('manifest: sealed manifest carries schema, Mock/non-hardware boundary, config fingerprint and annotation counts', sealed.manifest.schema === 'falcon-studio.gen2.evidence-manifest/1' && sealed.manifest.boundary.sourceKind === 'mock' && sealed.manifest.boundary.realHardware === false && sealed.manifest.boundary.deviceWrites === false && sealed.manifest.boundary.cloudUpload === false && /Falcon Studio/.test(sealed.manifest.app?.name ?? '') && sealed.manifest.provenance?.configuration?.fingerprint?.length > 10 && sealed.manifest.annotations.length === 1 && sealed.manifest.artifacts.length === 2 && sealed.manifest.windows.captures.length === 1 && sealed.manifest.integrity.legalSignature === false && sealed.manifest.integrity.realHardwareEvidence === false, JSON.stringify({ schema: sealed.manifest.schema, boundary: sealed.manifest.boundary, artifacts: sealed.manifest.artifacts.length }));
    await scanText('record-sealed-zh');
    await checkLayout('record sealed 1440', ['.rec-story .rec-section-head', '.evidence-block', '[data-evidence-history]']);
    await shot('32-record-sealed-1440');
    await storyScrollCheck('record sealed');

    // copy summary for the sealed revision
    await click('[data-act="copy-summary"]');
    await waitToast('已复制摘要');
    // Windows clipboard round-trips LF as CRLF; compare text content after newline normalisation.
    const clipSealed = (await js(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
    const sealedSummary = buildCopySummary(sealed.manifest, { lang: 'zh' });
    assert('copy summary: sealed revision copies a full evidence summary, not the short device dossier', clipSealed === sealedSummary && clipSealed.length > 400 && clipSealed.length !== 276 && clipSealed.includes('本地证据摘要') && clipSealed.includes(`修订 2 · 本地已封存`) && clipSealed.includes(`封存摘要 ${sealed.sealedHash}`) && clipSealed.includes(`Manifest SHA-256 ${sealed.manifestHash}`) && clipSealed.includes(note1) && clipSealed.includes('非真机') && clipSealed.includes('前版修订 1 个'), `${clipSealed.length} chars · ${clipSealed.slice(0, 84).replace(/\n/g, ' / ')}`);
    report.evidenceClipboard = { sealedRev2: { chars: clipSealed.length, excerpt: clipSealed.slice(0, 180) } };
    await waitToastsGone(800);

    // edit again after seal → new draft revision 3, sealed rev 2 preserved in history
    await click('.rec-captures [data-act="open-capture"]');
    await waitFor(() => document.querySelector('.capture-sheet'), 'capture drawer reopen after seal');
    await sleep(340);
    const capReopen = await js(() => ({
      saved: document.querySelector('.capture-sheet [data-capture-saved-state]')?.dataset.captureSavedState ?? '',
      savedNote: document.querySelector('.capture-sheet [data-capture-saved-note]')?.innerText ?? '',
      t1: document.querySelector('.capture-sheet [data-capture-t1]')?.innerText ?? '',
      t2: document.querySelector('.capture-sheet [data-capture-t2]')?.innerText ?? '',
      state: document.querySelector('.capture-sheet [data-capture-state]')?.innerText ?? '',
      cursorMode: Boolean(window.__falconStudio.ui.captureView?.cursorMode),
      note: document.querySelector('.capture-sheet [data-capture-note]')?.value ?? '',
    }));
    assert('capture annotation: reopening a sealed record restores saved T1/T2, note and shows rev 2 as sealed', capReopen.saved === 'saved' && capReopen.savedNote.includes(note1) && capReopen.t1 === capRev2.t1 && capReopen.t2 === capRev2.t2 && /已存 rev 2/i.test(capReopen.state) && capReopen.cursorMode === true && capReopen.note === note1, JSON.stringify(capReopen));
    const note2 = '封存后复核：T2 附近电流尖峰需复测，暂不改变设备。';
    await typeInto('.capture-sheet [data-capture-note]', note2);
    await waitFor((n) => window.__falconStudio.ui.captureView?.note === n, 'capture note edited after seal', { args: [note2] });
    await click('.capture-sheet [data-act="save-capture-view"]');
    await waitToast('新修订');
    await waitFor((id) => window.__falconStudio.store.get(id)?.revision === 3, 'post-seal revision 3 persisted', { args: [liveRunId] });
    await sleep(480);
    const rev3 = await js((id) => {
      const r = window.__falconStudio.store.get(id);
      return {
        revision: r.revision, status: r.status, sealedAt: r.sealedAt, sealedHash: r.sealedHash,
        history: r.history.map((h) => ({ revision: h.revision, status: h.status, sealedHash: h.sealedHash, manifestHash: h.manifest?.integrity?.manifestSha256 ?? null, note: h.annotations?.[r.run.captures[0].id]?.note ?? null })),
        annotations: r.annotations, manifestAnnotations: r.manifest.annotations,
        manifestHash: r.manifest.integrity.manifestSha256,
        manifestHistory: r.manifest.record.history.map((h) => ({ revision: h.revision, status: h.status, manifestSha256: h.manifestSha256, sealedHash: h.sealedHash })),
        artifacts: r.artifacts.map((a) => ({ id: a.id, filename: a.filename, bytes: a.bytes, sha256: a.sha256 })),
        t1: document.querySelector('.capture-sheet [data-capture-t1]')?.innerText ?? '',
        t2: document.querySelector('.capture-sheet [data-capture-t2]')?.innerText ?? '',
        state: document.querySelector('.capture-sheet [data-capture-state]')?.innerText ?? '',
        saved: document.querySelector('.capture-sheet [data-capture-saved-state]')?.dataset.captureSavedState ?? '',
        savedNote: document.querySelector('.capture-sheet [data-capture-saved-note]')?.innerText ?? '',
      };
    }, liveRunId);
    const ann2 = rev3.annotations?.[capBefore.captureId] ?? null;
    assert('edit after seal: creates rev 3 draft, keeps rev 1 draft and rev 2 sealed in history with its seal hash', rev3.revision === 3 && rev3.status === 'draft' && rev3.sealedHash === null && rev3.sealedAt === null && rev3.history.length === 2 && rev3.history[0].revision === 1 && rev3.history[0].status === 'draft' && rev3.history[1].revision === 2 && rev3.history[1].status === 'sealed' && rev3.history[1].sealedHash === sealed.sealedHash && rev3.history[1].manifestHash === sealed.manifestHash && rev3.history[1].note === note1 && ann2?.note === note2, JSON.stringify({ rev: rev3.revision, status: rev3.status, history: rev3.history.map((h) => ({ rev: h.revision, status: h.status, seal: h.sealedHash?.slice(0, 8) })) }));
    assert('edit after seal: manifest history mirrors two prior revisions and artifact bytes stay unchanged', rev3.manifestHistory.length === 2 && rev3.manifestHistory[0].revision === 1 && rev3.manifestHistory[0].status === 'draft' && rev3.manifestHistory[1].revision === 2 && rev3.manifestHistory[1].status === 'sealed' && rev3.manifestHistory[1].sealedHash === sealed.sealedHash && rev3.manifestHistory[1].manifestSha256 === sealed.manifestHash && rev3.manifestAnnotations.length === 1 && rev3.manifestAnnotations[0].note === note2 && JSON.stringify(rev3.artifacts) === JSON.stringify(sealed.artifacts), JSON.stringify({ hist: rev3.manifestHistory, artifacts: rev3.artifacts }));
    assert('edit after seal: capture drawer shows saved rev 3 and the revised note; no extra revision after settling', rev3.saved === 'saved' && /已存 rev 3/i.test(rev3.state) && rev3.savedNote.includes(note2) && rev3.t1 === capReopen.t1 && rev3.t2 === capReopen.t2, JSON.stringify({ state: rev3.state, saved: rev3.saved, savedNote: rev3.savedNote }));
    await scanText('capture-revised-zh');
    await click('.capture-sheet [data-focus-key="capture-close"]');
    await waitNoOverlay();
    await sleep(240);
    const recRev3 = await js((id) => {
      const el = document.querySelector('[data-evidence-block][data-evidence-variant="record"]');
      return {
        dataset: { rev: el?.dataset.evidenceRevision, status: el?.dataset.evidenceStatus, manifest: el?.dataset.evidenceManifest, run: el?.dataset.evidenceRun },
        historyBtns: [...(el?.querySelectorAll('[data-evidence-history] [data-act="export-prev-manifest"]') ?? [])].map((b) => ({ rev: b.dataset.rev, text: b.innerText.replace(/\s+/g, ' ') })),
        historyText: el?.querySelector('[data-evidence-history]')?.innerText.replace(/\s+/g, ' ') ?? '',
        sealDisabled: document.querySelector('[data-act="seal-record"]')?.disabled,
        actions: [...(el?.querySelectorAll('.evidence-actions [data-act]') ?? [])].map((b) => b.dataset.act),
        rowNote: document.querySelector('.capture-annot-summary[data-capture-annot] [data-capture-annot-note]')?.innerText ?? '',
      };
    }, liveRunId);
    assert('record evidence after revision: shows rev 3 draft, two history entries (rev 1, rev 2 sealed) and re-enabled seal', recRev3.dataset.rev === '3' && recRev3.dataset.status === 'draft' && recRev3.dataset.manifest === rev3.manifestHash && recRev3.historyBtns.length === 2 && recRev3.historyBtns[0].rev === '1' && recRev3.historyBtns[1].rev === '2' && /已封存/.test(recRev3.historyBtns[1].text) && recRev3.sealDisabled === false && recRev3.actions.includes('export-manifest') && recRev3.actions.includes('export-report') && recRev3.actions.includes('copy-summary') && recRev3.actions.includes('seal-record') && recRev3.rowNote.includes(note2), JSON.stringify({ dataset: recRev3.dataset, history: recRev3.historyBtns, actions: recRev3.actions }));
    await scanText('record-rev3-zh');
    await checkLayout('record rev3 1440', ['.run-list', '.rec-story .rec-section-head', '.rec-captures', '.evidence-block', '[data-evidence-history]', '[data-act="seal-record"]']);
    await shot('33-record-revision-1440');
    await storyScrollCheck('record rev3');
    await waitToastsGone(800);

    // exports for rev 3 + prior manifests from retained history
    const recForVerify = await js((id) => {
      const r = window.__falconStudio.store.get(id);
      return { manifest: r.manifest, artifacts: r.artifacts, history: r.history.map((h) => ({ revision: h.revision, manifest: h.manifest, artifacts: h.artifacts })) };
    }, liveRunId);
    await click('[data-act="export-manifest"]');
    const manifestDl = await waitDownload(`falcon-${liveRunId}-mock-evidence-manifest-r3`);
    const manifest = JSON.parse(manifestDl.text);
    assert('manifest export: rev 3 manifest JSON matches the stored record, canonical digest and history', manifest.schema === 'falcon-studio.gen2.evidence-manifest/1' && manifest.record.revision === 3 && manifest.record.status === 'draft' && manifest.record.history.length === 2 && manifest.record.history[1].status === 'sealed' && manifest.record.history[1].sealedHash === sealed.sealedHash && manifest.integrity.manifestSha256 === rev3.manifestHash && computeManifestDigest(manifest) === manifest.integrity.manifestSha256 && JSON.stringify(manifest) === JSON.stringify(recForVerify.manifest), `${manifestDl.name} · ${Math.round(manifestDl.bytes / 1024)} KB · sha=${manifest.integrity.manifestSha256.slice(0, 12)}…`);
    const manifestVerify = verifyEvidenceManifest(manifest, recForVerify.artifacts);
    const runArt = recForVerify.artifacts.find((a) => a.id === 'run-export');
    const capArt = recForVerify.artifacts.find((a) => a.id === `capture-${capBefore.captureId}`);
    const runArtJson = JSON.parse(runArt?.text ?? '{}');
    assert('manifest export: local digest and both artifact hashes verify against stored bytes; stored run artifact is the run JSON and capture artifact is CSV', manifestVerify.ok === true && manifestVerify.artifactResults?.length === 2 && manifestVerify.artifactResults.every((a) => a.ok) && runArtJson.schema === 'falcon-studio.gen2.mock-run/1' && runArtJson.run?.id === liveRunId && runArtJson.captures?.length === 1 && /# source=mock/.test(capArt?.text ?? '') && /^source,t_s,/m.test(capArt?.text ?? '') && manifest.artifacts.find((a) => a.role === 'run-export')?.sha256 === sha256Hex(runArt?.text ?? '') && manifest.artifacts.find((a) => a.role === 'capture-csv')?.sha256 === sha256Hex(capArt?.text ?? ''), JSON.stringify({ errors: manifestVerify.errors, artifacts: manifestVerify.artifactResults?.map((a) => ({ id: a.id, ok: a.ok, bytes: a.bytes })) }));
    assert('manifest export: records Mock/non-hardware boundary, capture window, annotation view and no plan join', manifest.boundary.sourceKind === 'mock' && manifest.boundary.realHardware === false && manifest.boundary.deviceWrites === false && manifest.boundary.cloudUpload === false && manifest.windows.captures.length === 1 && manifest.windows.captures[0].samples === runJson.captures[0].samples.length && manifest.annotations.length === 1 && manifest.annotations[0].note === note2 && manifest.plan === null, JSON.stringify({ boundary: manifest.boundary, captures: manifest.windows.captures.length, plan: manifest.plan }));
    await click('[data-act="export-report"]');
    const reportDl = await waitDownload(`falcon-${liveRunId}-mock-evidence-report-r3`);
    const expectedReport = buildReadableReport(manifest, { lang: 'zh' });
    assert('report export: readable Markdown exactly renders the current manifest and states limits', reportDl.text === expectedReport && reportDl.text.includes(`# 证据可读报告 — ${liveRunId}`) && reportDl.text.includes(manifest.integrity.manifestSha256) && reportDl.text.includes('source.kind = `mock`') && reportDl.text.includes('realHardware = `false`') && reportDl.text.includes(note2) && reportDl.text.includes('rev 2 · 本地已封存') && reportDl.text.includes('不是法律签署') && reportDl.text.includes('不替代 manifest'), `${reportDl.name} · ${reportDl.bytes} B · ${reportDl.text.split(/\r?\n/).length} lines`);
    await click('[data-act="export-prev-manifest"][data-rev="2"]');
    const prev2Dl = await waitDownload(`falcon-${liveRunId}-mock-evidence-manifest-r2`);
    const prev2 = JSON.parse(prev2Dl.text);
    const prev2Verify = verifyEvidenceManifest(prev2, recForVerify.artifacts);
    assert('history export: prior rev 2 manifest is the sealed version with its own digest and original note', prev2.record.revision === 2 && prev2.record.status === 'sealed' && prev2.record.sealedHash === null && prev2.record.sealedAt === sealed.sealedAt && prev2.integrity.manifestSha256 === sealed.manifestHash && computeManifestDigest(prev2) === prev2.integrity.manifestSha256 && prev2.annotations.length === 1 && prev2.annotations[0].note === note1 && prev2Verify.ok === true && prev2.record.history.length === 1 && prev2.record.history[0].status === 'draft', `${prev2Dl.name} · ${prev2Dl.bytes} B · sha=${prev2.integrity.manifestSha256.slice(0, 12)}…`);
    await click('[data-act="export-prev-manifest"][data-rev="1"]');
    const prev1Dl = await waitDownload(`falcon-${liveRunId}-mock-evidence-manifest-r1`);
    const prev1 = JSON.parse(prev1Dl.text);
    const prev1Verify = verifyEvidenceManifest(prev1, recForVerify.artifacts);
    assert('history export: prior rev 1 manifest is the original draft with no annotations and its own digest', prev1.record.revision === 1 && prev1.record.status === 'draft' && prev1.annotations.length === 0 && prev1.record.history.length === 0 && prev1.integrity.manifestSha256 === capBefore.manifest && computeManifestDigest(prev1) === prev1.integrity.manifestSha256 && prev1Verify.ok === true && prev1.integrity.manifestSha256 !== sealed.manifestHash && prev1.integrity.manifestSha256 !== rev3.manifestHash, `${prev1Dl.name} · ${prev1Dl.bytes} B · sha=${prev1.integrity.manifestSha256.slice(0, 12)}…`);

    // copy summary for draft rev 3 (includes history + revised note)
    await click('[data-act="copy-summary"]');
    await waitToast('已复制摘要');
    const clipRev3 = (await js(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
    const rev3Summary = buildCopySummary(manifest, { lang: 'zh' });
    assert('copy summary: draft rev 3 summary reflects the revision, revised note, history count and boundary', clipRev3 === rev3Summary && clipRev3.length > 400 && clipRev3 !== clipSealed && clipRev3.includes('修订 3 · 草稿') && clipRev3.includes('封存摘要 —') && clipRev3.includes(`Manifest SHA-256 ${manifest.integrity.manifestSha256}`) && clipRev3.includes(note2) && clipRev3.includes('前版修订 2 个') && clipRev3.includes('非真机') && !clipRev3.includes(note1), `${clipRev3.length} chars`);
    report.evidenceClipboard.rev3 = { chars: clipRev3.length, excerpt: clipRev3.slice(0, 180) };
    await waitToastsGone(800);

    // Stored artifacts are the exact download bytes: re-exporting the archived run/capture reuses them.
    await rm(join(TMP, `falcon-${liveRunId}-mock-run.json`), { force: true });
    await click('[data-act="export-run"]');
    const runRedl = await waitDownload(`falcon-${liveRunId}-mock-run`);
    assert('artifact reuse: archived run export downloads the stored run-export bytes unchanged', runRedl.text === runArt.text, `${runRedl.name} · ${runRedl.bytes} B · sha=${sha256Hex(runArt.text).slice(0, 12)}…`);
    await rm(join(TMP, `falcon-${liveRunId}-capture-1-mock.csv`), { force: true });
    await click('.rec-captures [data-act="open-capture"]');
    await waitFor(() => document.querySelector('.capture-sheet'), 'capture drawer open for artifact re-export');
    await sleep(320);
    await click('.capture-sheet [data-act="export-capture"]');
    const csvRedl = await waitDownload(`falcon-${liveRunId}-capture-1-mock`);
    await click('.capture-sheet [data-focus-key="capture-close"]');
    await waitNoOverlay();
    await waitToastsGone(800);
    assert('artifact reuse: archived capture CSV export downloads the stored capture-csv bytes unchanged', csvRedl.text === capArt.text, `${csvRedl.name} · ${csvRedl.bytes} B · sha=${sha256Hex(capArt.text).slice(0, 12)}…`);

    // =====================================================================
    // Refresh persistence, reopened records, delete, clear, corrupt raw and
    // IndexedDB-unavailable fallback. All actions here affect only the
    // browser-local archive; example runs stay read-only and untouched.
    // =====================================================================
    const reloadPage = async (label, timeout = 15000) => {
      await cdp.send('Page.reload', { ignoreCache: true });
      await sleep(180);
      await waitFor(() => window.__falconStudio?._archiveLoaded && document.querySelector('.connect-screen') && document.fonts?.status === 'loaded', label, { timeout });
      await sleep(380);
    };
    const readConnectCard = async () => js(() => {
      const card = document.querySelector('[data-connect-local]');
      const warnings = [...document.querySelectorAll('[data-storage-warning]')].map((el) => ({ kind: el.dataset.storageWarning, text: el.innerText.replace(/\s+/g, ' ') }));
      return {
        exists: Boolean(card),
        empty: card?.dataset.connectEmpty ?? null,
        run: card?.dataset.connectRun ?? null,
        revision: card?.dataset.connectRevision ?? null,
        status: card?.dataset.connectStatus ?? null,
        text: card?.innerText.replace(/\s+/g, ' ') ?? '',
        hashTitle: card?.querySelector('.connect-local-hash')?.getAttribute('title') ?? '',
        warnings,
        summary: window.__falconStudio.store?.summary() ?? null,
        latestId: window.__falconStudio.store?.list()[0]?.id ?? null,
        screen: window.__falconStudio.state.screen,
      };
    });
    const rawRunKeys = async () => js(async () => new Promise((resolve, reject) => {
      const req = indexedDB.open('falcon-studio-gen2-local', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('runs')) req.result.createObjectStore('runs', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('runs', 'readonly');
        const get = tx.objectStore('runs').getAllKeys();
        get.onsuccess = () => { const keys = get.result; db.close(); resolve(keys); };
        get.onerror = () => reject(get.error);
      };
      req.onerror = () => reject(req.error);
    }));
    const putRaw = async (raw) => js((value) => new Promise((resolve, reject) => {
      const req = indexedDB.open('falcon-studio-gen2-local', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('runs')) req.result.createObjectStore('runs', { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('runs', 'readwrite');
        tx.objectStore('runs').put(value);
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    }), raw);
    const goRecord = async () => {
      await click('.mast-nav-btn[data-view="record"]');
      await waitView('record');
      await sleep(280);
    };

    await waitToastsGone(800);
    await reloadPage('reload to verify persisted archive');
    const connectLocal = await readConnectCard();
    assert('refresh: connect restores the latest persisted record as rev 3 draft with count, identity and manifest digest', connectLocal.screen === 'connect' && connectLocal.exists === true && connectLocal.empty === null && connectLocal.run === liveRunId && connectLocal.revision === '3' && connectLocal.status === 'draft' && connectLocal.summary?.count === 5 && connectLocal.summary?.corruptCount === 0 && connectLocal.summary?.persistent === true && connectLocal.summary?.unavailable === false && connectLocal.warnings.length === 0 && connectLocal.latestId === liveRunId && connectLocal.hashTitle === manifest.integrity.manifestSha256, JSON.stringify({ run: connectLocal.run, rev: connectLocal.revision, status: connectLocal.status, summary: connectLocal.summary, hash: connectLocal.hashTitle.slice(0, 12) }));
    assert('refresh: local card shows latest revision line, count, kept examples note, artifact counts and open action', connectLocal.text.includes(`最近 ${liveRunId} · rev 3`) && /本地草稿/.test(connectLocal.text) && /5 条本地记录/.test(connectLocal.text) && /最多 20 条/.test(connectLocal.text) && /1 采集/.test(connectLocal.text) && /2 产物/.test(connectLocal.text) && /1 标注/.test(connectLocal.text) && /示例不参与删除或封存/.test(connectLocal.text), connectLocal.text.slice(0, 300));
    assert('refresh: local card exposes open-latest and separates entering a new session', await js(() => {
      const open = document.querySelector('[data-act="open-latest-record"]');
      const enter = document.querySelector('[data-act="enter"][data-focus-key="connect-local-enter"]');
      return Boolean(open && !open.disabled && !enter);
    }), 'open-latest-record only');
    await scanText('connect-local-reload-zh');
    await checkLayout('connect local reload 1440', ['[data-connect-local]', '.connect-local-id', '.connect-local-hash', '[data-act="open-latest-record"]']);
    await shot('34-connect-local-1440');

    await click('[data-act="open-latest-record"]');
    await waitFor((id) => window.__falconStudio.state.screen === 'workspace' && window.__falconStudio.state.view === 'record' && window.__falconStudio.state.selectedRunId === id, 'open latest record', { args: [liveRunId] });
    await sleep(400);
    const recReopen = await js((id) => {
      const app = window.__falconStudio;
      const st = app.store;
      const rec = st.get(id);
      const el = document.querySelector('[data-evidence-block][data-evidence-variant="record"]');
      const row = document.querySelector('.capture-annot-summary[data-capture-annot]');
      const session = app.session;
      return {
        screen: app.state.screen, view: app.state.view, selected: app.state.selectedRunId,
        currentId: session.currentRun.id, recording: Boolean(session.recording), output: session.effectiveOutput,
        runArchived: session.getRun(id)?.archived === true,
        revision: rec?.revision, status: rec?.status, history: rec?.history?.length,
        manifestHash: rec?.manifest?.integrity?.manifestSha256,
        dataRev: el?.dataset.evidenceRevision, dataStatus: el?.dataset.evidenceStatus, dataManifest: el?.dataset.evidenceManifest,
        acts: [...(el?.querySelectorAll('[data-act]') ?? [])].map((b) => b.dataset.act),
        historyBtns: [...(el?.querySelectorAll('[data-evidence-history] [data-act="export-prev-manifest"]') ?? [])].map((b) => b.dataset.rev),
        rowStored: row?.dataset.captureStored ?? '', rowNote: row?.querySelector('[data-capture-annot-note]')?.innerText ?? '',
        warnings: [...document.querySelectorAll('[data-storage-warning]')].map((x) => x.dataset.storageWarning),
        runIds: [...document.querySelectorAll('.run-list .run-item')].map((x) => x.dataset.run),
        exampleIds: session.getRuns().filter((r) => r.example).map((r) => r.id),
      };
    }, liveRunId);
    assert('refresh: opening the latest record starts a fresh, disabled live session and selects the archived rev 3 draft', recReopen.screen === 'workspace' && recReopen.view === 'record' && recReopen.selected === liveRunId && recReopen.currentId !== liveRunId && recReopen.recording === false && recReopen.output === 'disabled' && recReopen.runArchived === true && recReopen.revision === 3 && recReopen.status === 'draft' && recReopen.history === 2 && recReopen.manifestHash === manifest.integrity.manifestSha256, JSON.stringify({ current: recReopen.currentId, recording: recReopen.recording, output: recReopen.output, rev: recReopen.revision, status: recReopen.status }));
    assert('refresh: reopened record UI shows rev 3 draft, restored annotation, two prior revisions and no degraded banner', recReopen.dataRev === '3' && recReopen.dataStatus === 'draft' && recReopen.dataManifest === recReopen.manifestHash && recReopen.acts.includes('export-manifest') && recReopen.acts.includes('export-report') && recReopen.acts.includes('copy-summary') && recReopen.acts.includes('seal-record') && recReopen.historyBtns.join(',') === '1,2' && recReopen.rowStored === 'true' && recReopen.rowNote.includes(note2) && recReopen.warnings.length === 0 && recReopen.exampleIds.length === 2 && recReopen.runIds.includes(liveRunId) && recReopen.runIds.includes('R-040') && recReopen.runIds.includes('R-041'), JSON.stringify({ data: [recReopen.dataRev, recReopen.dataStatus], acts: recReopen.acts, history: recReopen.historyBtns, row: recReopen.rowNote.slice(0, 40), warnings: recReopen.warnings }));
    await scanText('record-reopen-zh');
    await checkLayout('record reopen 1440', ['.run-list', '.rec-story .rec-section-head', '.rec-captures', '.evidence-block', '[data-evidence-history]', '[data-act="seal-record"]']);
    await shot('35-record-reopen-1440');
    await storyScrollCheck('record reopen');
    await setViewport(1280, 800);
    await sleep(320);
    await checkLayout('record reopen 1280', ['.run-list', '.evidence-block', '.rec-captures']);
    await shot('35b-record-reopen-1280');
    await setViewport(1440, 900);
    await sleep(300);

    await click('.rec-captures [data-act="open-capture"]');
    await waitFor(() => document.querySelector('.capture-sheet'), 'reopened capture drawer');
    await sleep(340);
    const capReopenReload = await js(() => ({
      state: document.querySelector('.capture-sheet [data-capture-state]')?.innerText ?? '',
      saved: document.querySelector('.capture-sheet [data-capture-saved-state]')?.dataset.captureSavedState ?? '',
      savedNote: document.querySelector('.capture-sheet [data-capture-saved-note]')?.innerText ?? '',
      savedCursors: document.querySelector('.capture-sheet [data-capture-saved-cursors]')?.innerText ?? '',
      note: document.querySelector('.capture-sheet [data-capture-note]')?.value ?? '',
      t1: document.querySelector('.capture-sheet [data-capture-t1]')?.innerText ?? '',
      t2: document.querySelector('.capture-sheet [data-capture-t2]')?.innerText ?? '',
      cursorMode: Boolean(window.__falconStudio.ui.captureView?.cursorMode),
      usable: !document.querySelector('.capture-sheet [data-capture-note]')?.disabled,
    }));
    assert('refresh: reopened capture restores T1/T2, cursor mode, revised note and rev 3 saved state from the persisted annotation', capReopenReload.saved === 'saved' && /已存 rev 3/i.test(capReopenReload.state) && capReopenReload.note === note2 && capReopenReload.savedNote.includes(note2) && capReopenReload.t1 === capRev2.t1 && capReopenReload.t2 === capRev2.t2 && capReopenReload.savedCursors.includes(capRev2.t1) && capReopenReload.savedCursors.includes(capRev2.t2) && capReopenReload.cursorMode === true && capReopenReload.usable === true, JSON.stringify({ state: capReopenReload.state, saved: capReopenReload.saved, t1: capReopenReload.t1, t2: capReopenReload.t2, note: capReopenReload.note.slice(0, 30) }));
    await scanText('capture-reopen-zh');
    await checkLayout('capture reopen 1440', ['.capture-sheet', '[data-capture-saved-state="saved"]', '[data-capture-note]', '[data-focus-key="capture-save"]']);
    await shot('36-capture-reopen-1440');
    await click('.capture-sheet [data-focus-key="capture-close"]');
    await waitNoOverlay();
    await sleep(220);

    // Plan-linked archive: P-014 plan + artifact remains usable after refresh.
    const planRec = await js(() => {
      const s = window.__falconStudio.store;
      const r = s.list().find((x) => x.artifacts?.some((a) => a.id === 'plan-export'));
      if (!r) return null;
      const p = r.manifest.plan;
      const art = r.artifacts.find((a) => a.id === 'plan-export');
      return {
        id: r.id, revision: r.revision, status: r.status,
        planId: p?.planId ?? null, planStatus: p?.status ?? null,
        before: p?.evaluation?.beforePass ?? null, after: p?.evaluation?.afterPass ?? null, total: p?.evaluation?.total ?? null,
        methodId: p?.evaluation?.method?.methodId ?? null, applied: p?.applied ?? null,
        artifactText: art?.text ?? '', artifactFilename: art?.filename ?? '',
        manifestHash: r.manifest.integrity.manifestSha256,
        manifestArtifact: r.manifest.artifacts.find((a) => a.role === 'plan-export'),
      };
    });
    const planArtJson = JSON.parse(planRec?.artifactText || '{}');
    assert('plan archive: persisted plan record keeps the P-014 evaluation, linked manifest and self-consistent plan artifact bytes', Boolean(planRec) && planRec.id !== liveRunId && planRec.planId === 'P-014' && ['done', 'cancelled'].includes(planRec.planStatus) && planRec.before === 2 && planRec.after === 4 && planRec.total === 4 && planRec.methodId === 'mock.p014.guard-evaluation' && planArtJson.schema === 'falcon-studio.gen2.mock-plan/1' && planArtJson.planId === 'P-014' && planArtJson.runId === planRec.id && planArtJson.status === planRec.planStatus && planArtJson.evaluation?.beforePass === 2 && planArtJson.evaluation?.afterPass === 4 && planArtJson.evaluation?.total === 4 && planArtJson.evaluation?.method?.methodId === 'mock.p014.guard-evaluation' && planRec.manifestArtifact?.sha256 === sha256Hex(planRec.artifactText) && planRec.manifestArtifact?.bytes === Buffer.byteLength(planRec.artifactText), JSON.stringify({ id: planRec?.id, plan: planRec?.planId, status: planRec?.planStatus, artifactStatus: planArtJson.status, before: planRec?.before, after: planRec?.after, total: planRec?.total, artifactBytes: planRec?.artifactText?.length }));
    await selectRun(planRec.id);
    const planRecordUi = await js(() => {
      const el = document.querySelector('[data-evidence-block][data-evidence-variant="record"]');
      const btn = el?.querySelector('[data-act="export-record-plan"]');
      return {
        text: el?.innerText.replace(/\s+/g, ' ') ?? '',
        dataRev: el?.dataset.evidenceRevision, dataStatus: el?.dataset.evidenceStatus, dataRun: el?.dataset.evidenceRun, dataManifest: el?.dataset.evidenceManifest,
        acts: [...(el?.querySelectorAll('[data-act]') ?? [])].map((b) => b.dataset.act),
        exportPlanDisabled: btn?.disabled, exportPlanFocus: btn?.dataset.focusKey ?? '',
        history: [...(el?.querySelectorAll('[data-evidence-history] [data-act="export-prev-manifest"]') ?? [])].map((b) => b.dataset.rev),
        captures: document.querySelectorAll('.rec-captures [data-act="open-capture"]').length,
      };
    });
    assert('plan archive: record evidence links P-014 and the guard method and enables exporting the stored plan artifact', planRecordUi.dataRun === planRec.id && planRecordUi.dataRev === String(planRec.revision) && planRecordUi.dataManifest === planRec.manifestHash && /P-014/.test(planRecordUi.text) && /mock\.p014\.guard-evaluation/.test(planRecordUi.text) && planRecordUi.acts.includes('export-record-plan') && planRecordUi.exportPlanDisabled === false && planRecordUi.exportPlanFocus === `evidence-plan-${planRec.id}`, JSON.stringify({ run: planRecordUi.dataRun, data: [planRecordUi.dataRev, planRecordUi.dataStatus], acts: planRecordUi.acts, text: planRecordUi.text.slice(0, 240) }));
    await rm(join(TMP, 'falcon-P-014-mock-plan.json'), { force: true });
    await click('[data-act="export-record-plan"]');
    const planRedl = await waitDownload('falcon-P-014-mock-plan');
    assert('plan archive: re-exporting the archived plan downloads the stored plan artifact bytes unchanged', planRedl.text === planRec.artifactText && planRedl.bytes === Buffer.byteLength(planRec.artifactText), `${planRedl.name} · ${planRedl.bytes} B · sha=${sha256Hex(planRec.artifactText).slice(0, 12)}…`);
    await waitToastsGone(700);
    await scanText('record-plan-zh');
    await checkLayout('record plan 1440', ['.run-list', '.evidence-block', '[data-act="export-record-plan"]', '.rec-captures', '.rec-story .rec-section-head']);
    await shot('36b-record-plan-1440');
    const planScroll = await js(async () => {
      const col = document.querySelector('.rec-detail-col');
      const changes = document.querySelector('.rec-changes');
      const stat = document.querySelector('.statusbar');
      if (!col || !changes || !stat) return { ok: false };
      const dims = { scrollH: col.scrollHeight, clientH: col.clientHeight, scrollable: col.scrollHeight > col.clientHeight };
      const st = stat.getBoundingClientRect();
      col.scrollTop += changes.getBoundingClientRect().bottom - (st.top - 8);
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const ch = changes.getBoundingClientRect();
      const reachable = ch.bottom <= st.top + 1 && ch.top >= 0;
      col.scrollTop = 0;
      return { ...dims, changesTop: Math.round(ch.top), changesBottom: Math.round(ch.bottom), statusTop: Math.round(st.top), reachable };
    });
    assert('layout record plan: scrolling the long archived record brings the full plan change log above the status bar', planScroll.ok !== false && planScroll.scrollable === true && planScroll.reachable === true, JSON.stringify(planScroll));

    // Delete with confirmation: cancel first, then confirm.
    await click('[data-act="rec-delete-run"]');
    await waitFor(() => document.querySelector('.confirm-strip[data-confirm="delete"]'), 'delete confirmation strip');
    await sleep(220);
    const delConfirm = await js((id) => ({
      text: document.querySelector('.confirm-strip[data-confirm="delete"]')?.innerText.replace(/\s+/g, ' ') ?? '',
      role: document.querySelector('.confirm-strip[data-confirm="delete"]')?.getAttribute('role') ?? '',
      activeAct: document.activeElement?.dataset?.act ?? '',
      activeFocus: document.activeElement?.dataset?.focusKey ?? '',
      stillStored: Boolean(window.__falconStudio.store.get(id)),
    }), planRec.id);
    assert('delete: confirmation is an alertdialog naming the record and focuses the destructive confirm; record is not removed yet', delConfirm.role === 'alertdialog' && delConfirm.text.includes(planRec.id) && /仅删除本地存档/.test(delConfirm.text) && delConfirm.activeAct === 'rec-delete-confirm' && delConfirm.activeFocus === 'rec-delete-confirm' && delConfirm.stillStored === true, JSON.stringify(delConfirm));
    await waitToastsGone(4200);
    await scanText('record-delete-confirm-zh');
    await checkLayout('record delete confirm 1440', ['.confirm-strip[data-confirm="delete"]', '[data-act="rec-delete-confirm"]', '[data-act="rec-delete-cancel"]']);
    await shot('37-record-delete-confirm-1440');
    await click('[data-act="rec-delete-cancel"]');
    await waitFor(() => !document.querySelector('.confirm-strip[data-confirm="delete"]'), 'delete cancelled');
    await sleep(260);
    const afterDeleteCancel = await js((id) => ({
      stored: Boolean(window.__falconStudio.store.get(id)), selected: window.__falconStudio.state.selectedRunId,
      activeAct: document.activeElement?.dataset?.act ?? '',
      count: window.__falconStudio.store.list().length,
    }), planRec.id);
    assert('delete: cancel keeps the record, selection and count and returns focus to the delete button', afterDeleteCancel.stored === true && afterDeleteCancel.selected === planRec.id && afterDeleteCancel.count === 5 && afterDeleteCancel.activeAct === 'rec-delete-run', JSON.stringify(afterDeleteCancel));
    await click('[data-act="rec-delete-run"]');
    await waitFor(() => document.querySelector('.confirm-strip[data-confirm="delete"]'), 'delete confirmation again');
    await sleep(160);
    await click('[data-act="rec-delete-confirm"]');
    await waitToast(`已删除本地记录 ${planRec.id}`);
    await waitFor((id) => window.__falconStudio.store.get(id) === null && window.__falconStudio.store.summary().count === 4, 'record deleted from store', { args: [planRec.id] });
    await sleep(380);
    const afterDelete = await js((id) => {
      const app = window.__falconStudio;
      return {
        count: app.store.summary().count, corrupt: app.store.summary().corruptCount, stored: Boolean(app.store.get(id)),
        locals: app.store.list().map((r) => r.id),
        selected: app.state.selectedRunId, selectedExists: Boolean(app.session.getRun(app.state.selectedRunId)),
        planItem: Boolean(document.querySelector(`.run-item[data-run="${id}"]`)),
        runIds: [...document.querySelectorAll('.run-list .run-item')].map((x) => x.dataset.run),
        examples: app.session.getRuns().filter((r) => r.example).map((r) => r.id),
        toasts: [...document.querySelectorAll('.toast')].map((x) => x.innerText),
        evidenceRun: document.querySelector('[data-evidence-block][data-evidence-variant="record"]')?.dataset.evidenceRun ?? '',
      };
    }, planRec.id);
    assert('delete: confirming removes only that local record, keeps examples, and falls back to a valid run', afterDelete.stored === false && afterDelete.count === 4 && afterDelete.corrupt === 0 && !afterDelete.locals.includes(planRec.id) && afterDelete.planItem === false && !afterDelete.runIds.includes(planRec.id) && afterDelete.selected !== planRec.id && afterDelete.selectedExists === true && afterDelete.examples.sort().join(',') === 'R-040,R-041' && afterDelete.toasts.some((x) => x.includes(`已删除本地记录 ${planRec.id}`)), JSON.stringify(afterDelete));
    await scanText('record-deleted-zh');
    await checkLayout('record deleted 1440', ['.run-list', '.rec-captures', '.rec-story .rec-section-head']);
    await shot('38-record-deleted-1440');
    await waitToastsGone(800);

    // Clear all local records, with cancel first, then confirm.
    await selectRun(liveRunId);
    const beforeClear = await js((id) => ({ rev: window.__falconStudio.store.get(id)?.revision, status: window.__falconStudio.store.get(id)?.status, selected: window.__falconStudio.state.selectedRunId }), liveRunId);
    assert('clear: the retained rev 3 record can be selected before clearing', beforeClear.selected === liveRunId && beforeClear.rev === 3 && beforeClear.status === 'draft', JSON.stringify(beforeClear));
    await click('[data-act="rec-clear-records"]');
    await waitFor(() => document.querySelector('.confirm-strip[data-confirm="clear"]'), 'clear confirmation strip');
    await sleep(220);
    const clearConfirm = await js(() => ({
      text: document.querySelector('.confirm-strip[data-confirm="clear"]')?.innerText.replace(/\s+/g, ' ') ?? '',
      role: document.querySelector('.confirm-strip[data-confirm="clear"]')?.getAttribute('role') ?? '',
      activeAct: document.activeElement?.dataset?.act ?? '',
      count: window.__falconStudio.store.list().length,
    }));
    assert('clear: confirmation names the count, warns examples/live session are unaffected and focuses confirm', clearConfirm.role === 'alertdialog' && /确认清空全部 4 条本地记录/.test(clearConfirm.text) && /示例与实时会话不受影响/.test(clearConfirm.text) && clearConfirm.activeAct === 'rec-clear-confirm' && clearConfirm.count === 4, JSON.stringify(clearConfirm));
    await waitToastsGone(4200);
    await scanText('record-clear-confirm-zh');
    await checkLayout('record clear confirm 1440', ['.confirm-strip[data-confirm="clear"]', '[data-act="rec-clear-confirm"]', '[data-act="rec-clear-cancel"]']);
    await shot('38b-record-clear-confirm-1440');
    await click('[data-act="rec-clear-cancel"]');
    await waitFor(() => !document.querySelector('.confirm-strip[data-confirm="clear"]'), 'clear cancelled');
    await sleep(240);
    const afterClearCancel = await js((id) => ({
      count: window.__falconStudio.store.list().length, stored: Boolean(window.__falconStudio.store.get(id)),
      selected: window.__falconStudio.state.selectedRunId,
      activeAct: document.activeElement?.dataset?.act ?? '',
    }), liveRunId);
    assert('clear: cancel leaves all four records and selection intact and restores focus', afterClearCancel.count === 4 && afterClearCancel.stored === true && afterClearCancel.selected === liveRunId && afterClearCancel.activeAct === 'rec-clear-records', JSON.stringify(afterClearCancel));
    await click('[data-act="rec-clear-records"]');
    await waitFor(() => document.querySelector('.confirm-strip[data-confirm="clear"]'), 'clear confirmation again');
    await sleep(160);
    await click('[data-act="rec-clear-confirm"]');
    await waitToast('已清空 4 条本地记录');
    await waitFor(() => window.__falconStudio.store.summary().count === 0 && !document.querySelector('[data-storage-warning]'), 'all local records cleared');
    await sleep(420);
    const cleared = await js(() => {
      const app = window.__falconStudio;
      const s = app.store;
      return {
        summary: s.summary(), locals: s.list().map((r) => r.id),
        selected: app.state.selectedRunId, current: app.session.currentRun.id,
        selectedRec: Boolean(s.get(app.state.selectedRunId)),
        runIds: [...document.querySelectorAll('.run-list .run-item')].map((x) => x.dataset.run),
        sessionRuns: app.session.getRuns().map((r) => ({ id: r.id, example: Boolean(r.example), live: Boolean(r.live), archived: Boolean(r.archived) })),
        clearDisabled: document.querySelector('[data-act="rec-clear-records"]')?.disabled,
        warnings: [...document.querySelectorAll('[data-storage-warning]')].map((x) => x.dataset.storageWarning),
        modeText: document.querySelector('.rec-store-mode')?.innerText.replace(/\s+/g, ' ') ?? '',
        toasts: [...document.querySelectorAll('.toast')].map((x) => x.innerText),
      };
    });
    assert('clear: confirms remove all four local records and archived runs, keep the live session and read-only examples, and disable clear', cleared.summary.count === 0 && cleared.summary.corruptCount === 0 && cleared.summary.persistent === true && cleared.locals.length === 0 && cleared.selected === cleared.current && cleared.selectedRec === false && cleared.runIds.includes(cleared.current) && cleared.runIds.includes('R-040') && cleared.runIds.includes('R-041') && !cleared.runIds.some((id) => ['R-046', 'R-045', 'R-044', 'R-043', 'R-042'].includes(id)) && cleared.sessionRuns.filter((r) => r.example).length === 2 && cleared.clearDisabled === true && cleared.warnings.length === 0 && /浏览器/.test(cleared.modeText) && cleared.toasts.some((x) => /已清空 4 条本地记录/.test(x)), JSON.stringify({ summary: cleared.summary, selected: cleared.selected, current: cleared.current, runIds: cleared.runIds, mode: cleared.modeText, clearDisabled: cleared.clearDisabled }));
    await scanText('record-cleared-zh');
    await checkLayout('record cleared 1440', ['.run-list', '.rec-captures', '.rec-story .rec-section-head', '.rec-archive-controls']);
    await shot('39-record-cleared-1440');
    await waitToastsGone(800);

    // Corrupt raw record: skipped, banner shown, raw retained until an explicit clear.
    await putRaw({ schema: 'broken-test', id: 'R-999', marker: 'corrupt-without-validation' });
    await reloadPage('reload with corrupt raw record');
    const rawCorrupt = await rawRunKeys();
    const connectCorrupt = await readConnectCard();
    assert('corrupt: an unvalidated raw record is skipped (count 0), surfaced as corrupt and kept in IndexedDB rather than auto-deleted', rawCorrupt.includes('R-999') && connectCorrupt.screen === 'connect' && connectCorrupt.empty === 'true' && connectCorrupt.run === null && connectCorrupt.summary.count === 0 && connectCorrupt.summary.corruptCount === 1 && connectCorrupt.summary.persistent === true && connectCorrupt.latestId === null && connectCorrupt.warnings.length === 1 && connectCorrupt.warnings[0].kind === 'corrupt' && /本地记录校验失败/.test(connectCorrupt.warnings[0].text) && /1 条本地记录无法通过校验/.test(connectCorrupt.warnings[0].text) && /未自动删除/.test(connectCorrupt.warnings[0].text), JSON.stringify({ raw: rawCorrupt, summary: connectCorrupt.summary, warnings: connectCorrupt.warnings }));
    assert('corrupt: connect card offers entering a fresh workspace without showing the raw record as a local run', connectCorrupt.text.includes('尚无本地记录') && !connectCorrupt.text.includes('R-999') && await js(() => Boolean(document.querySelector('[data-act="enter"][data-focus-key="connect-local-enter"]'))), connectCorrupt.text.slice(0, 180));
    await scanText('connect-corrupt-zh');
    await checkLayout('connect corrupt 1440', ['[data-connect-local]', '[data-storage-warning="corrupt"]', '[data-act="enter"][data-focus-key="connect-local-enter"]']);
    await shot('40-connect-corrupt-1440');
    await click('[data-act="enter"][data-focus-key="connect-local-enter"]');
    await waitFor(() => window.__falconStudio.state.screen === 'workspace', 'enter workspace with corrupt raw record');
    await sleep(300);
    await goRecord();
    const recCorrupt = await js(() => ({
      summary: window.__falconStudio.store.summary(),
      warnings: [...document.querySelectorAll('[data-storage-warning]')].map((x) => ({ kind: x.dataset.storageWarning, text: x.innerText.replace(/\s+/g, ' ') })),
      runIds: [...document.querySelectorAll('.run-list .run-item')].map((x) => x.dataset.run),
      selected: window.__falconStudio.state.selectedRunId,
      clearDisabled: document.querySelector('[data-act="rec-clear-records"]')?.disabled,
      modeText: document.querySelector('.rec-store-mode')?.innerText.replace(/\s+/g, ' ') ?? '',
    }));
    assert('corrupt: record view shows the corrupt banner and index mode, lists no R-999 run, and enables clear for the corrupt raw data', recCorrupt.summary.count === 0 && recCorrupt.summary.corruptCount === 1 && recCorrupt.warnings.length === 1 && recCorrupt.warnings[0].kind === 'corrupt' && /无法通过校验/.test(recCorrupt.warnings[0].text) && !recCorrupt.runIds.includes('R-999') && recCorrupt.runIds.includes('R-040') && recCorrupt.runIds.includes('R-041') && recCorrupt.clearDisabled === false && /浏览器/.test(recCorrupt.modeText), JSON.stringify(recCorrupt));
    await click('[data-act="rec-clear-records"]');
    await waitFor(() => document.querySelector('.confirm-strip[data-confirm="clear"]'), 'clear confirmation with corrupt count');
    await sleep(220);
    const corruptConfirm = await js(() => ({
      text: document.querySelector('.confirm-strip[data-confirm="clear"]')?.innerText.replace(/\s+/g, ' ') ?? '',
      activeAct: document.activeElement?.dataset?.act ?? '',
    }));
    assert('corrupt: clear confirmation states that clearing also removes the 1 corrupt record', /确认清空全部 0 条本地记录/.test(corruptConfirm.text) && /1 条本地记录无法通过校验/.test(corruptConfirm.text) && /清空本地记录会一并移除/.test(corruptConfirm.text) && corruptConfirm.activeAct === 'rec-clear-confirm', JSON.stringify(corruptConfirm));
    await waitToastsGone(600);
    await click('[data-act="rec-clear-confirm"]');
    await waitToast('已移除 1 条损坏的本地记录');
    await waitFor(() => window.__falconStudio.store.summary().corruptCount === 0 && !document.querySelector('[data-storage-warning]'), 'corrupt raw removed');
    await sleep(360);
    const rawAfterCorrupt = await rawRunKeys();
    const corruptCleared = await js(() => {
      const app = window.__falconStudio;
      return {
        summary: app.store.summary(), warnings: [...document.querySelectorAll('[data-storage-warning]')].length,
        clearDisabled: document.querySelector('[data-act="rec-clear-records"]')?.disabled,
        modeText: document.querySelector('.rec-store-mode')?.innerText.replace(/\s+/g, ' ') ?? '',
        runIds: [...document.querySelectorAll('.run-list .run-item')].map((x) => x.dataset.run),
        selected: app.state.selectedRunId,
      };
    });
    assert('corrupt: clearing removes the corrupt raw record from IndexedDB, hides the banner and does not touch the live session or examples', !rawAfterCorrupt.includes('R-999') && corruptCleared.summary.count === 0 && corruptCleared.summary.corruptCount === 0 && corruptCleared.summary.persistent === true && corruptCleared.warnings === 0 && corruptCleared.clearDisabled === true && /浏览器/.test(corruptCleared.modeText) && corruptCleared.runIds.includes('R-040') && corruptCleared.runIds.includes('R-041') && corruptCleared.runIds.includes(corruptCleared.selected), JSON.stringify({ raw: rawAfterCorrupt, summary: corruptCleared.summary, runIds: corruptCleared.runIds }));
    await scanText('record-corrupt-cleared-zh');
    await checkLayout('record corrupt cleared 1440', ['.run-list', '.rec-captures', '.rec-story .rec-section-head', '.rec-archive-controls']);
    await shot('41-record-corrupt-cleared-1440');
    await waitToastsGone(800);

    // IndexedDB unavailable: graceful in-memory fallback, explicit banner, lost on refresh.
    const memScript = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(window,'indexedDB',{configurable:true,get(){return undefined}});" });
    await reloadPage('reload with IndexedDB unavailable');
    const connectMemory = await readConnectCard();
    assert('memory fallback: unavailable IndexedDB degrades to memory mode with warning and empty local card', connectMemory.screen === 'connect' && connectMemory.empty === 'true' && connectMemory.run === null && connectMemory.summary.persistent === false && connectMemory.summary.unavailable === true && connectMemory.summary.reason === 'unavailable' && connectMemory.summary.count === 0 && connectMemory.warnings.length === 1 && connectMemory.warnings[0].kind === 'memory' && /本地存储不可用/.test(connectMemory.warnings[0].text) && /刷新后会丢失/.test(connectMemory.warnings[0].text), JSON.stringify({ summary: connectMemory.summary, warnings: connectMemory.warnings }));
    await scanText('connect-memory-zh');
    await checkLayout('connect memory 1440', ['[data-connect-local]', '[data-storage-warning="memory"]', '[data-act="enter"][data-focus-key="connect-local-enter"]']);
    await shot('42-connect-memory-1440');
    await click('[data-act="enter"][data-focus-key="connect-local-enter"]');
    await waitFor(() => window.__falconStudio.state.screen === 'workspace', 'enter workspace in memory mode');
    await sleep(300);
    await goRecord();
    const memRecord = await js(() => ({
      summary: window.__falconStudio.store.summary(),
      warnings: [...document.querySelectorAll('[data-storage-warning]')].map((x) => ({ kind: x.dataset.storageWarning, text: x.innerText.replace(/\s+/g, ' ') })),
      modeText: document.querySelector('.rec-store-mode')?.innerText.replace(/\s+/g, ' ') ?? '',
      saveBtn: Boolean(document.querySelector('[data-act="save-local-snapshot"]')),
      current: window.__falconStudio.session.currentRun.id,
    }));
    assert('memory fallback: record view explains memory-only storage and offers manual save', memRecord.summary.persistent === false && memRecord.summary.unavailable === true && memRecord.warnings.length === 1 && memRecord.warnings[0].kind === 'memory' && /本地存储不可用/.test(memRecord.warnings[0].text) && /内存/.test(memRecord.modeText) && memRecord.saveBtn === true, JSON.stringify(memRecord));
    await click('[data-act="save-local-snapshot"]');
    await waitToast('已保存本地草稿');
    await waitFor((id) => window.__falconStudio.store.get(id)?.revision === 1, 'manual snapshot written to memory store', { args: [memRecord.current] });
    await sleep(340);
    const memSaved = await js((id) => {
      const app = window.__falconStudio;
      const rec = app.store.get(id);
      return {
        summary: app.store.summary(), revision: rec?.revision, status: rec?.status,
        warnings: [...document.querySelectorAll('[data-storage-warning]')].map((x) => ({ kind: x.dataset.storageWarning, text: x.innerText.replace(/\s+/g, ' ') })),
        modeText: document.querySelector('.rec-store-mode')?.innerText.replace(/\s+/g, ' ') ?? '',
        selected: app.state.selectedRunId, current: id,
        evidenceRun: document.querySelector('[data-evidence-block][data-evidence-variant="record"]')?.dataset.evidenceRun ?? '',
        evidenceRev: document.querySelector('[data-evidence-block][data-evidence-variant="record"]')?.dataset.evidenceRevision ?? '',
        toasts: [...document.querySelectorAll('.toast')].map((x) => x.innerText),
      };
    }, memRecord.current);
    assert('memory fallback: manual save persists the draft into page memory while the degraded banner and mode stay visible', memSaved.summary.count >= 1 && memSaved.summary.persistent === false && memSaved.summary.unavailable === true && memSaved.revision === 1 && memSaved.status === 'draft' && memSaved.warnings.length === 1 && memSaved.warnings[0].kind === 'memory' && /内存/.test(memSaved.modeText) && memSaved.evidenceRun === memSaved.current && memSaved.evidenceRev === '1' && memSaved.toasts.some((x) => /已保存本地草稿/.test(x)), JSON.stringify({ summary: memSaved.summary, rev: memSaved.revision, warnings: memSaved.warnings, mode: memSaved.modeText }));
    await scanText('record-memory-fallback-zh');
    await checkLayout('record memory fallback 1440', ['.run-list', '[data-storage-warning="memory"]', '.evidence-block', '[data-act="save-local-snapshot"]']);
    await shot('43-record-memory-fallback-1440');
    await waitToastsGone(800);
    await reloadPage('reload to show memory-only records are lost');
    const connectLost = await readConnectCard();
    assert('memory fallback: refresh loses the memory-only draft (count 0, no latest record) and clearly warns again', connectLost.screen === 'connect' && connectLost.empty === 'true' && connectLost.run === null && connectLost.summary.count === 0 && connectLost.summary.persistent === false && connectLost.summary.unavailable === true && connectLost.warnings.length === 1 && connectLost.warnings[0].kind === 'memory', JSON.stringify({ summary: connectLost.summary, warnings: connectLost.warnings }));
    await scanText('connect-memory-lost-zh');
    await checkLayout('connect memory lost 1440', ['[data-connect-local]', '[data-storage-warning="memory"]', '[data-act="enter"][data-focus-key="connect-local-enter"]']);
    await shot('44-connect-memory-lost-1440');
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: memScript.identifier });
    await reloadPage('reload with normal IndexedDB restored');
    const restored = await readConnectCard();
    assert('memory fallback: removing the block restores normal IndexedDB mode with no warning and empty archive', restored.screen === 'connect' && restored.empty === 'true' && restored.summary.persistent === true && restored.summary.unavailable === false && restored.summary.count === 0 && restored.warnings.length === 0, JSON.stringify({ summary: restored.summary, warnings: restored.warnings }));
    await click('[data-act="enter"][data-focus-key="connect-local-enter"]');
    await waitFor(() => window.__falconStudio.state.screen === 'workspace', 'enter workspace after storage restored');
    await sleep(280);
    await click('.mast-nav-btn[data-view="bench"]');
    await waitView('bench');
    await sleep(320);
    assert('storage recovery: workspace is back on the bench in light zh with no overlay for the final checks', await js(() => {
      const app = window.__falconStudio;
      return app.state.view === 'bench' && app.state.overlay === null && document.documentElement.lang === 'zh-CN' && document.documentElement.dataset.theme === 'light' && Boolean(document.querySelector('[data-view="bench"]'));
    }), 'bench restored');

    // English captured in overlays (palette/settings were screenshotted in zh; scan palette in EN quickly)
    await click('[data-act="open-settings"]');
    await waitFor(() => document.querySelector('.settings-modal'), 'settings open for EN overlay scan');
    await click('[data-act="set-lang"][data-lang="en"]');
    await waitFor(() => document.documentElement.lang === 'en', 'EN for overlay scan');
    await click('[data-focus-key="settings-close"]');
    await waitNoOverlay();
    await sleep(220);
    await click('[data-act="open-palette"]');
    await waitFor(() => document.querySelector('.palette'), 'EN palette open');
    await sleep(220);
    await scanText('palette-en');
    await pressKey('Escape', { code: 'Escape', vk: 27 });
    await waitFor(() => !document.querySelector('.palette'), 'palette closed via Esc');
    assert('palette: Esc closes the overlay and restores the workspace', await js(() => window.__falconStudio.state.overlay === null && !!document.querySelector('[data-view="bench"]')));
    await click('[data-act="open-settings"]');
    await waitFor(() => document.querySelector('.settings-modal'), 'settings open final restore');
    await click('[data-act="set-lang"][data-lang="zh"]');
    await waitFor(() => document.documentElement.lang === 'zh-CN', 'final zh restore');
    await click('[data-focus-key="settings-close"]');
    await waitNoOverlay();
    await waitToastsGone(800);
    await scanText('final-zh');

    // IME / composition guard: shortcuts stay inert while composing, then work again.
    await js(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true, isComposing: true }));
    });
    await sleep(140);
    const imeDirect = await js(() => ({ overlay: window.__falconStudio.state.overlay, palette: !!document.querySelector('.palette') }));
    await js(() => {
      document.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    await sleep(140);
    const imeActive = await js(() => ({ overlay: window.__falconStudio.state.overlay, palette: !!document.querySelector('.palette'), composing: window.__falconStudio._composing }));
    assert('keyboard: Ctrl+K stays inert during IME composition (isComposing and compositionstart)', imeDirect.overlay === null && imeDirect.palette === false && imeActive.overlay === null && imeActive.palette === false && imeActive.composing === true, JSON.stringify({ imeDirect, imeActive }));
    await js(() => {
      document.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    await waitFor(() => document.querySelector('.palette'), 'palette opens after IME composition ends');
    await pressKey('Escape', { code: 'Escape', vk: 27 });
    await waitFor(() => !document.querySelector('.palette'), 'palette closed after IME recovery');
    assert('keyboard: Ctrl+K opens the palette again once composition ends', await js(() => window.__falconStudio.state.overlay === null && window.__falconStudio._composing === false));

    // Final: console + HTTP clean, screenshot sizes match their viewport.
    assert('runtime: no uncaught exceptions or console errors during the whole run', report.consoleErrors.length === 0, JSON.stringify(report.consoleErrors.slice(0, 4)));
    assert('runtime: no HTTP >= 400 responses', report.httpErrors.length === 0, JSON.stringify(report.httpErrors.slice(0, 4)));
    const expectedSizes = { '01-connect-light-1440': [1440, 900], '04b-bench-running-1280': [1280, 800], '04c-bench-running-1920': [1920, 1080], '10b-plan-result-1280': [1280, 800] };
    for (const [name, [w, h]] of Object.entries(expectedSizes)) {
      const s = report.screenshots.find((x) => x.name === `${name}.png`);
      assert(`evidence: ${name}.png is ${w}×${h}`, Boolean(s && s.width === w && s.height === h), s ? `${s.width}×${s.height}` : 'missing');
    }
  } catch (error) {
    fatal = error;
    assert('verification run completed without fatal error', false, error.message);
    console.error(`FATAL ${error.stack ?? error.message}`);
  } finally {
    report.finishedAt = new Date().toISOString();
    report.fatal = fatal ? fatal.message : null;
    report.summary = {
      assertions: report.assertions.length,
      passed: report.assertions.filter((a) => a.ok).length,
      failed: report.assertions.filter((a) => !a.ok).length,
      screenshots: report.screenshots.length,
      downloads: report.downloads.length,
    };
    try {
      if (cdp) await cdp.send('Browser.close').catch(() => {});
    } catch { /* ignore */ }
    try { cdp?.close(); } catch { /* ignore */ }
    await sleep(250);
    try { chrome.kill(); } catch { /* ignore */ }
    if (startedServer) { try { serverProc?.kill(); } catch { /* ignore */ } }
    await writeFile(join(EVIDENCE, 'verify-report.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(`\nSUMMARY  ${report.summary.passed}/${report.summary.assertions} assertions passed · ${report.summary.failed} failed · ${report.summary.screenshots} screenshots · ${report.summary.downloads} downloads`);
    console.log(`REPORT   ${join(EVIDENCE, 'verify-report.json')}`);
  }
  process.exitCode = report.summary.failed > 0 ? 1 : 0;
}

main();
