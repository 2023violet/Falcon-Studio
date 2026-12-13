/** 真实运行验证：启动 headless Chrome + CDP，检查控制台错误/DOM/交互/双主题，并截图存证。
 *  零依赖（Node 内置 fetch/WebSocket + Chrome DevTools Protocol）。
 *  前置：静态服务器已运行（node tools/serve.mjs）。
 *  用法：node tools/verify.mjs [http://127.0.0.1:4399/apps/frontend/]
 *  退出码：0 = 全部断言通过；1 = 有失败或页面异常。
 */
import { spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const FRONTEND = normalize(join(here, '..'));
const EVIDENCE = join(FRONTEND, 'evidence');
const PROFILE = join(FRONTEND, '.tmp-chrome-profile');
const BASE_URL = (process.argv[2] ?? 'http://127.0.0.1:4399/apps/frontend/').replace(/\/?$/, '/');
const DEBUG_PORT = Number(process.env.CDP_PORT ?? 9333);
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, { timeoutMs = 20000, intervalMs = 150, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  throw new Error(`timeout waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

function createCdp(wsUrl) {
  const socket = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`));
      else entry.resolve(message.result);
      return;
    }
    for (const fn of listeners.get(message.method) ?? []) fn(message.params);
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
      try {
        socket.close();
      } catch {
        /* ignore */
      }
    },
  };
}

async function main() {
  await mkdir(EVIDENCE, { recursive: true });
  await rm(PROFILE, { recursive: true, force: true });

  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${PROFILE}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--window-size=1440,900',
      BASE_URL,
    ],
    { stdio: 'ignore' },
  );
  chrome.on('error', (error) => {
    console.error(`chrome spawn failed: ${error.message}`);
  });

  const report = {
    generatedAt: new Date().toISOString(),
    url: BASE_URL,
    chromeVersion: null,
    assertions: [],
    consoleErrors: [],
    screenshots: [],
  };

  const assert = (name, ok, detail = '') => {
    report.assertions.push({ name, ok: Boolean(ok), detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  };

  let cdp = null;
  try {
    const target = await waitFor(async () => {
      const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const targets = await response.json();
      return targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    }, { label: 'chrome devtools target' });

    cdp = createCdp(target.webSocketDebuggerUrl);
    await cdp.opened;
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.enable');

    cdp.on('Runtime.exceptionThrown', (params) => {
      report.consoleErrors.push({ type: 'exception', text: params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text });
    });
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type !== 'error' && params.type !== 'warning') return;
      report.consoleErrors.push({ type: params.type, text: params.args.map((a) => a.value ?? a.description ?? '').join(' ') });
    });
    cdp.on('Log.entryAdded', (params) => {
      const entry = params.entry ?? {};
      if (entry.level !== 'error') return;
      if ((entry.url ?? '').endsWith('/favicon.ico')) return;
      report.consoleErrors.push({ type: 'log', source: entry.source, text: entry.text, url: entry.url });
    });

    // 重新加载以获得完整错误捕获（从文档开始）
    await cdp.send('Page.reload', { ignoreCache: true });
    const version = await cdp.send('Browser.getVersion').catch(() => null);
    report.chromeVersion = version?.product ?? null;

    const evaluate = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      });
      if (result.exceptionDetails) {
        throw new Error(`evaluate failed: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ''}`);
      }
      return result.result.value;
    };

    await waitFor(async () => evaluate('Boolean(window.__falcon && window.__falcon.ready)'), {
      label: 'app ready (window.__falcon.ready)',
      timeoutMs: 20000,
    });
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');

    // ── DOM / 结构 ────────────────────────────────────────────────────────
    const structure = await evaluate(`(() => {
      const host = document.getElementById('viewHost');
      return {
        views: host.querySelectorAll(':scope > .col, :scope > .parampanel, :scope > .scope').length,
        tracks: document.querySelectorAll('#viewHost .tracks .track').length,
        trackSvgs: document.querySelectorAll('#viewHost .tracks svg').length,
        paths: [...document.querySelectorAll('#viewHost .tracks svg path')].filter(p => (p.getAttribute('d')||'').length > 20).length,
        statusItems: document.querySelectorAll('#statusBar .sit').length,
        stopButtons: document.querySelectorAll('#stopBtn').length,
        textUndefined: /undefined|\\[object Object\\]|NaN/.test(document.body.innerText),
        wheelHint: document.querySelector('.wheelhint')?.textContent?.trim() ?? '',
      };
    })()`);
    assert('三列结构（左栏 + 参数面板 + 波形）', structure.views === 3, `views=${structure.views}`);
    assert('三轨波形存在', structure.tracks === 3 && structure.trackSvgs === 3, `tracks=${structure.tracks} svg=${structure.trackSvgs}`);
    assert('波形路径已绘制', structure.paths >= 4, `paths=${structure.paths}`);
    assert('状态栏六项', structure.statusItems === 6, `items=${structure.statusItems}`);
    assert('STOP 常驻可及', structure.stopButtons === 1);
    assert('无 undefined/NaN 文本', structure.textUndefined === false);

    // ── 会话语义（Mock 显式 / 门禁 / 写入门槛） ───────────────────────────
    const sessionFacts = await evaluate(`(() => {
      const s = window.__falcon.getSnapshot();
      const chip = document.querySelector('#devChip .src')?.innerText ?? '';
      return {
        source: window.__falcon.session.source.kind,
        simulated: window.__falcon.session.source.simulated,
        chipText: chip,
        protocol: s.device.identity.protocolVersion,
        firmware: s.device.identity.firmware,
        capabilityRaw: s.device.capabilities.raw,
        gateLayers: s.device.gates.layers.length,
        enabledBefore: s.control.enabled,
        generation: s.generation,
      };
    })()`);
    assert('数据来源 = Mock 且显式标注仿真', sessionFacts.source === 'mock' && sessionFacts.simulated === true && /Mock/.test(sessionFacts.chipText) && /仿真/.test(sessionFacts.chipText), sessionFacts.chipText);
    assert('设备事实来自协议基线（协议 1 / 固件 0.1.0 / 能力 63+64+128）', sessionFacts.protocol === 1 && sessionFacts.firmware === '0.1.0' && sessionFacts.capabilityRaw === '63 + 64 + 128');
    assert('门禁三层齐全', sessionFacts.gateLayers === 3, `layers=${sessionFacts.gateLayers}`);

    const gateAfterEnable = await evaluate(`(() => {
      const before = document.querySelectorAll('.pp-act[disabled]').length;
      window.__falcon.session.commands.setEnabled(true);
      const s = window.__falcon.getSnapshot();
      const after = document.querySelectorAll('.pp-act[disabled]').length;
      const gateText = document.querySelector('.pp-gate')?.textContent ?? '';
      window.__falcon.session.commands.setEnabled(false);
      return { enabled: s.control.enabled, inhibit: s.device.gates.inhibitConfirmed, before, after, gateText };
    })()`);
    assert('使能生效且 INHIBIT 随之撤销（会话语义）', gateAfterEnable.enabled === true && gateAfterEnable.inhibit === false, `enabled=${gateAfterEnable.enabled} inhibit=${gateAfterEnable.inhibit}`);
    assert('参数写入门槛随使能关闭（提交/默认/保存禁用并可读原因）', gateAfterEnable.after > gateAfterEnable.before && /DISABLED/.test(gateAfterEnable.gateText), `disabled=${gateAfterEnable.before}→${gateAfterEnable.after} gate="${gateAfterEnable.gateText.trim()}"`);

    // ── 记录 / STOP 反馈 ──────────────────────────────────────────────────
    const stopFeedback = await evaluate(`(() => {
      document.getElementById('stopBtn').click();
      const toast = document.getElementById('toast');
      return { hidden: toast.hidden, text: toast.textContent, kind: toast.dataset.kind };
    })()`);
    assert('STOP 请求如实拒绝并给出可见反馈', stopFeedback.hidden === false && stopFeedback.text.length > 0 && stopFeedback.kind === 'danger', stopFeedback.text);

    const recording = await evaluate(`(() => {
      window.__falcon.session.commands.setRecording(true);
      const on = window.__falcon.getSnapshot().recording.status;
      const text = document.querySelector('#recBtn')?.textContent ?? '';
      const status = document.querySelector('#statusBar')?.innerText ?? '';
      window.__falcon.session.commands.setRecording(false);
      return { on, text, status };
    })()`);
    assert('记录状态可达且状态栏同步', recording.on === 'recording' && /记录/.test(recording.status), `rec=${recording.on}`);

    // ── 设备面板（路线 α 抽屉） ───────────────────────────────────────────
    const panelOpen = await evaluate(`(() => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      const panel = document.getElementById('devicePanel');
      const dialog = panel?.querySelector('.dp-panel');
      const rect = dialog?.getBoundingClientRect();
      const fits = Boolean(rect) && rect.top >= 0 && rect.left >= 0 && rect.bottom <= window.innerHeight + 1 && rect.right <= window.innerWidth + 1;
      const scrollable = Boolean(dialog) && (dialog.scrollHeight > dialog.clientHeight ? getComputedStyle(dialog).overflowY !== 'visible' : true);
      return {
        open: window.__falcon.isDevicePanelOpen(),
        exists: Boolean(panel),
        visible: panel ? !panel.hidden && getComputedStyle(panel).display !== 'none' : false,
        fits,
        scrollable,
        width: rect ? Math.round(rect.width) : 0,
        role: dialog?.getAttribute('role') ?? '',
        ariaModal: dialog?.getAttribute('aria-modal') ?? '',
        focusInside: Boolean(panel) && panel.contains(document.activeElement),
      };
    })()`);
    assert('设备面板可打开且可见（chip 触发）', panelOpen.open === true && panelOpen.exists === true && panelOpen.visible === true, JSON.stringify(panelOpen));
    assert('设备面板在视口内且可滚动（600px 右锚抽屉，D6 密度）', panelOpen.fits === true && panelOpen.width === 600 && panelOpen.scrollable === true, `width=${panelOpen.width} fits=${panelOpen.fits} scroll=${panelOpen.scrollable}`);
    assert('设备面板为 dialog 且焦点进入面板', panelOpen.role === 'dialog' && panelOpen.ariaModal === 'true' && panelOpen.focusInside === true, `role=${panelOpen.role} focus=${panelOpen.focusInside}`);
    await sleep(250);
    await evaluate(`(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; return true; })()`);
    await capture(cdp, 'device-panel-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await capture(cdp, 'device-panel-light-1280x800.png', { width: 1280, height: 800 }, 'light');
    const escClose = await evaluate(`(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { open: window.__falcon.isDevicePanelOpen(), focusBack: document.activeElement === document.getElementById('devChip') };
    })()`);
    assert('Esc 关闭设备面板且焦点回到触发者', escClose.open === false && escClose.focusBack === true, JSON.stringify(escClose));
    const panelClosed = await evaluate(`window.__falcon.isDevicePanelOpen()`);
    assert('设备面板可关闭', panelClosed === false);

    // ── 设备三态 / 断开重连 / 面板内无校准发起（D3/D5） ──────────────────
    const panelStates = await evaluate(`(async () => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      const panel = document.getElementById('devicePanel');
      const closeBtn = panel.querySelector('[data-ref="close"], .dp-close');
      const buttons = [...panel.querySelectorAll('button')];
      const byText = (t) => buttons.find((b) => (b.textContent || '').includes(t));
      const text0 = panel.innerText;
      const hasCalStart = /开始校准|全部校准|Start calibration/.test(text0);
      const hasReplay = /Replay/.test(text0);

      byText('断开')?.click();
      await new Promise((r) => setTimeout(r, 120));
      const sOff = window.__falcon.getSnapshot();
      const textOff = panel.innerText;
      const fakeZero = /协议版本\\s*0|固件\\s*0\\b/.test(textOff);

      window.__falcon.session.commands.connect();
      const sHs = window.__falcon.getSnapshot();
      const genBefore = sOff.generation;
      await new Promise((r) => setTimeout(r, 700));
      const sOn = window.__falcon.getSnapshot();
      const textOn = panel.innerText;
      window.__falcon.closeDevicePanel();
      return {
        hasCalStart, hasReplay, fakeZero,
        offTransport: sOff.transport.status, offDevice: sOff.device.status,
        hsTransport: sHs.transport.status, hsDevice: sHs.device.status,
        onTransport: sOn.transport.status, onDevice: sOn.device.status,
        generation: [genBefore, sOn.generation],
        showsUnidentified: /未识别|unidentified/i.test(textOff),
        showsFirmware: /0\\.1\\.0/.test(textOn),
      };
    })()`);
    assert('断开：传输/设备分层且未识别字段不占位 0', panelStates.offTransport === 'closed' && panelStates.offDevice === 'unidentified' && panelStates.showsUnidentified === true && panelStates.fakeZero === false, JSON.stringify(panelStates));
    assert('连接：opening/handshaking → open/identified，世代递增', panelStates.hsTransport === 'opening' && panelStates.hsDevice === 'handshaking' && panelStates.onTransport === 'open' && panelStates.onDevice === 'identified' && panelStates.generation[1] === panelStates.generation[0] + 1, JSON.stringify(panelStates.generation));
    assert('面板内无校准发起（发起归校准页签）、无 Replay 来源', panelStates.hasCalStart === false && panelStates.hasReplay === false);

    // ── 语言切换 ──────────────────────────────────────────────────────────
    const lang = await evaluate(`(async () => {
      const before = document.getElementById('tabWorkbench').textContent.trim();
      window.__falcon.i18n.setLang('en');
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const en = document.getElementById('tabWorkbench').textContent.trim();
      const langAttr = document.documentElement.lang;
      const status = document.querySelector('#statusBar')?.innerText ?? '';
      window.__falcon.i18n.setLang('zh');
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const back = document.getElementById('tabWorkbench').textContent.trim();
      return { before, en, back, langAttr, hasEnglishStatus: /Transport|Device|Recording/i.test(status) };
    })()`);
    assert('语言切换（zh→en→zh）且会话不重建', lang.before === '工作台' && lang.en === 'Workbench' && lang.back === '工作台', JSON.stringify(lang));
    assert('英文状态下状态栏同步为英文', lang.hasEnglishStatus === true);

    // ── 主题三态 ──────────────────────────────────────────────────────────
    const themes = await evaluate(`(() => {
      const out = {};
      window.__falcon.theme.set('dark'); out.dark = document.documentElement.dataset.theme;
      window.__falcon.theme.set('light'); out.light = document.documentElement.dataset.theme;
      window.__falcon.theme.set('system'); out.system = document.documentElement.dataset.theme;
      return out;
    })()`);
    assert('外观三态（dark/light/system）生效', themes.dark === 'dark' && themes.light === 'light' && ['dark', 'light'].includes(themes.system), JSON.stringify(themes));

    // ── 参数面板收起/展开 ─────────────────────────────────────────────────
    const paramsToggle = await evaluate(`(() => {
      const before = document.querySelector('#viewHost').classList.contains('no-params');
      window.__falcon.bus.emit('params:toggle');
      const collapsed = document.querySelector('#viewHost').classList.contains('no-params');
      const hidden = document.querySelector('#viewHost .parampanel')?.hidden;
      window.__falcon.bus.emit('params:toggle');
      const expanded = !document.querySelector('#viewHost').classList.contains('no-params');
      return { before, collapsed, hidden, expanded };
    })()`);
    assert('参数面板可收起/展开（波形占宽）', paramsToggle.before === false && paramsToggle.collapsed === true && paramsToggle.hidden === true && paramsToggle.expanded === true, JSON.stringify(paramsToggle));

    // ── 校准页签：未验收布局不实现，给出原因 ─────────────────────────────
    const calibration = await evaluate(`(() => {
      window.__falcon.switchView('calibration');
      const text = document.getElementById('viewHost').innerText;
      return { view: window.__falcon.getView(), hasReason: /待负责人验收/.test(text) || /Pending owner acceptance/.test(text) };
    })()`);
    assert('校准页签显示待验收原因（不实现未验收布局）', calibration.view === 'calibration' && calibration.hasReason === true, JSON.stringify(calibration));
    await evaluate(`window.__falcon.switchView('workbench')`);

    // ── 窄窗口布局（UX-01 最低 1280×800：不允许溢出/字符级竖排） ───────────
    await evaluate(`window.__falcon.switchView('workbench')`);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(320);
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const narrow = await evaluate(`(() => {
      const bar = document.querySelector('#viewHost .scopebar');
      const scope = document.querySelector('#viewHost .scope');
      const barRect = bar?.getBoundingClientRect();
      const visible = (el) => el.getClientRects().length > 0;
      const kids = bar ? [...bar.children].filter(visible) : [];
      const contained = Boolean(barRect) && kids.every((el) => {
        const r = el.getBoundingClientRect();
        return r.left >= barRect.left - 1 && r.right <= barRect.right + 1;
      });
      const barNoScroll = bar ? bar.scrollWidth <= bar.clientWidth + 1 : false;
      const heads = [...document.querySelectorAll('#viewHost .track-head')];
      const headParts = heads.flatMap((h) => [...h.children].filter(visible));
      const noVerticalWrap = headParts.every((el) => el.getBoundingClientRect().height <= 26 && el.getBoundingClientRect().width > 0);
      const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1;
      const col = document.querySelector('#viewHost .col');
      const colScrollable = !col || col.scrollHeight <= col.clientHeight + 1 || ['auto', 'scroll'].includes(getComputedStyle(col).overflowY);
      const stageOverflow = document.querySelector('#viewHost').scrollWidth > window.innerWidth + 1;
      const colMetrics = col ? { scrollHeight: col.scrollHeight, clientHeight: col.clientHeight } : null;
      return { contained, barNoScroll, noVerticalWrap, docOverflow, colScrollable, stageOverflow, barWidth: barRect ? Math.round(barRect.width) : 0, kids: kids.length, headParts: headParts.length, colMetrics };
    })()`);
    assert('1280×800 波形工具栏不裁切/不横向滚动（窄宽自适应）', narrow.contained === true && narrow.barNoScroll === true, JSON.stringify(narrow));
    assert('1280×800 轨道标题无字符级竖排', narrow.noVerticalWrap === true, `parts=${narrow.headParts}`);
    assert('1280×800 页面无水平溢出', narrow.docOverflow === false && narrow.stageOverflow === false, JSON.stringify(narrow));
    assert('1280×800 左栏可滚动（内容不被无提示裁掉）', narrow.colScrollable === true);
    await evaluate(`(() => { window.__falcon.session.commands.restartReplay(); const t = document.getElementById('toast'); if (t) t.hidden = true; window.__falcon.theme.set('light'); return true; })()`);
    await sleep(200);
    await capture(cdp, 'workbench-light-1280x800.png', { width: 1280, height: 800 }, 'light');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');

    // ── 截图（真实 headless 渲染；先复位 Mock 回放播放头，避免长测试跑到缓冲区末尾） ─
    await evaluate(`(() => { window.__falcon.session.commands.restartReplay(); const t = document.getElementById('toast'); if (t) t.hidden = true; window.__falcon.theme.set('light'); return true; })()`);
    await sleep(250);
    await capture(cdp, 'workbench-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await evaluate(`window.__falcon.theme.set('dark')`);
    await sleep(200);
    await capture(cdp, 'workbench-dark-1440x900.png', { width: 1440, height: 900 }, 'dark');
    await evaluate(`window.__falcon.theme.set('light')`);

    // ── 控制台错误（排除 favicon） ────────────────────────────────────────
    const pageErrors = await evaluate('window.__falcon.errors');
    assert('无未捕获 JS 错误', Array.isArray(pageErrors) && pageErrors.length === 0, JSON.stringify(pageErrors));
    assert('无控制台错误/异常', report.consoleErrors.length === 0, JSON.stringify(report.consoleErrors.slice(0, 4)));

    const failed = report.assertions.filter((a) => !a.ok);
    report.summary = { total: report.assertions.length, passed: report.assertions.length - failed.length, failed: failed.length };
    console.log(`\n${report.summary.passed}/${report.summary.total} assertions passed`);
    process.exitCode = failed.length === 0 ? 0 : 1;
  } catch (error) {
    report.error = String(error?.stack ?? error);
    report.summary = { total: report.assertions.length, passed: report.assertions.filter((a) => a.ok).length, failed: report.assertions.filter((a) => !a.ok).length };
    console.error(`\nVERIFY FAILED: ${error?.message ?? error}`);
    if (report.consoleErrors.length > 0) {
      console.error('console errors captured:');
      for (const entry of report.consoleErrors) console.error(`  - [${entry.type}] ${entry.text ?? ''} ${entry.url ?? ''}`);
    }
    process.exitCode = 1;
  } finally {
    try {
      if (cdp) {
        await writeFile(join(EVIDENCE, 'verify-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
      }
    } catch {
      /* ignore */
    }
    cdp?.close();
    chrome.kill();
    await sleep(400);
    await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  }

  async function capture(client, fileName, metrics, themeName) {
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: metrics.width,
      height: metrics.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(120);
    if (themeName) {
      await client.send('Runtime.evaluate', { expression: `window.__falcon.theme.set('${themeName}')` });
      await sleep(120);
    }
    const shot = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    await writeFile(join(EVIDENCE, fileName), Buffer.from(shot.data, 'base64'));
    report.screenshots.push(fileName);
    console.log(`screenshot  ${fileName}`);
  }
}

main();
