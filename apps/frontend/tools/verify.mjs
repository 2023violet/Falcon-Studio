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
import { contrastRatio, parseColor } from './contrast.mjs';
import { auditI18n } from './i18n-lint.mjs';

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
    assert('状态栏六项 + 事件入口', structure.statusItems === 7, `items=${structure.statusItems}`);
    assert('STOP 常驻可及', structure.stopButtons === 1);
    assert('无 undefined/NaN 文本', structure.textUndefined === false);

    // ── 空态：新会话记录页无记录（与"有记录"区分，不伪造行） ───────────────
    const emptyRecords = await evaluate(`(async () => {
      window.__falcon.openBottomPanel('records');
      await new Promise((resolve) => setTimeout(resolve, 260));
      const root = document.getElementById('bottomPanel');
      const empty = root.querySelector('[data-ref="recordEmpty"]');
      const rows = root.querySelectorAll('tbody tr.bp-recrow').length;
      const count = root.querySelector('[data-ref="count"]').textContent;
      const summary = root.querySelector('[data-ref="recordSummary"]').textContent;
      window.__falcon.closeBottomPanel();
      return {
        emptyVisible: Boolean(empty) && empty.hidden === false,
        emptyText: empty ? empty.textContent : '',
        rows,
        count,
        summary,
      };
    })()`);
    assert('空态：新会话记录页显示"本会话尚无记录"、0 行、计数与汇总为 0', emptyRecords.emptyVisible === true && /尚无记录|No recordings/.test(emptyRecords.emptyText) && emptyRecords.rows === 0 && /共\s*0\s*条/.test(emptyRecords.count) && /共\s*0\s*条/.test(emptyRecords.summary), JSON.stringify(emptyRecords));

    // ── 2026-12-12 P0 视觉/可读性修复的回归断言 ───────────────────────────
    const polish = await evaluate(`(() => {
      const chip = document.querySelector('#viewHost .cursor-chip');
      const chipRect = chip ? chip.getBoundingClientRect() : null;
      const plots = [...document.querySelectorAll('#viewHost .tracksvg')];
      const chipOverlapsPlot = Boolean(chipRect) && plots.some((svg) => {
        const r = svg.getBoundingClientRect();
        return !(chipRect.bottom <= r.top || chipRect.top >= r.bottom);
      });
      const posTrack = document.querySelector('#viewHost .track[data-track="pos"]');
      const yLabels = posTrack
        ? [...posTrack.querySelectorAll('svg text')].map((node) => node.textContent.trim())
        : [];
      const leafText = [...document.querySelectorAll('#viewHost *')].filter(
        (el) => el.children.length === 0 && (el.textContent || '').trim() && el.getClientRects().length > 0,
      );
      const fontSizes = [...new Set(leafText.map((el) => parseFloat(getComputedStyle(el).fontSize)))].sort((a, b) => a - b);
      const thermal = ['motorTemp', 'driverTemp', 'busVoltage'].map((role) => {
        const node = document.querySelector('#viewHost [data-role="' + role + '"]');
        return node ? node.textContent.trim() : 'missing';
      });
      const cjk = leafText.filter((el) => /[\\u4e00-\\u9fff]/.test(el.textContent)).map((el) => el.textContent.trim().slice(0, 24));
      const gapTips = [...document.querySelectorAll('#viewHost .databar .tick')].map((b) => b.getAttribute('title') || '');
      return { chipPosition: chip ? getComputedStyle(chip).position : 'missing', chipOverlapsPlot, yLabels, fontSizes, thermal, cjkCount: cjk.length, cjkSample: cjk.slice(0, 6), gapTips };
    })()`);
    assert('光标读数条移出绘图区（不覆盖曲线）', polish.chipPosition === 'static' && polish.chipOverlapsPlot === false, JSON.stringify({ position: polish.chipPosition, overlaps: polish.chipOverlapsPlot }));
    assert('Y 轴圆整刻度（含 0/20/40 类整步长）', polish.yLabels.includes('20') && polish.yLabels.includes('0'), polish.yLabels.join(' / '));
    assert('字号刻度收敛（≤5 档且最小 ≥10px）', polish.fontSizes.length <= 5 && polish.fontSizes.every((size) => size >= 10), polish.fontSizes.join(', '));
    assert('Mock 仿真读数点亮观察面（不全是 —）', polish.thermal.every((value) => value !== 'missing' && !value.startsWith('—')), polish.thermal.join(' | '));
    assert('数据条缺口刻度带范围与丢失样本数（可解释、可点跳转）', polish.gapTips.some((tip) => /0\.90/.test(tip) && /51/.test(tip)), JSON.stringify(polish.gapTips));
    const cjkBefore = polish.cjkCount;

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

    // 禁用写按钮的原因对读屏可达：aria-describedby 指向行内门禁说明
    const gateA11y = await evaluate(`(async () => {
      window.__falcon.session.commands.setEnabled(true);
      await new Promise((resolve) => setTimeout(resolve, 220));
      const panel = document.querySelector('#viewHost .parampanel');
      const row = panel.querySelector('.pp-row[data-id]');
      const rowId = row.dataset.id;
      row.click();
      await new Promise((resolve) => setTimeout(resolve, 140));
      const check = (selector) => {
        const btn = panel.querySelector(selector);
        const id = btn ? btn.getAttribute('aria-describedby') : null;
        const target = id ? document.getElementById(id) : null;
        return Boolean(target) && target.textContent.trim().length > 0;
      };
      const result = {
        submit: check('button[data-act="submit"][disabled]'),
        default: check('button[data-act="default"][disabled]'),
      };
      window.__falcon.session.commands.setEnabled(false);
      await new Promise((resolve) => setTimeout(resolve, 180));
      // 复原行展开状态（renderList 会重建 DOM，必须按 id 重新查询），避免影响后续草稿/键盘用例
      if (panel.querySelector('input[data-draft-id]')) {
        panel.querySelector('.pp-row[data-id="' + rowId + '"]')?.click();
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      return result;
    })()`);
    assert('禁用写按钮原因对读屏可达（aria-describedby 指向行内门禁说明）', gateA11y.submit === true && gateA11y.default === true, JSON.stringify(gateA11y));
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
      const recBtn = document.querySelector('#viewHost .scopebar .recbtn');
      const color = recBtn ? getComputedStyle(recBtn).color : '';
      const text = recBtn?.textContent ?? '';
      const status = document.querySelector('#statusBar')?.innerText ?? '';
      window.__falcon.session.commands.setRecording(false);
      return { on, color, text, status };
    })()`);
    assert('记录状态可达且状态栏同步', recording.on === 'recording' && /记录/.test(recording.status), `rec=${recording.on}`);
    const ratio = recording.color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    const rgb = ratio ? ratio.slice(1).map(Number) : [];
    // 记录用品牌橙（填充 #F54E00 / 文本 a11y token #B8420A 浅色、#FF6B24 / #FF8A4C 深色）；危险红专属 STOP/危险动作
    const brandOk =
      (rgb[0] === 245 && rgb[1] === 78 && rgb[2] === 0) ||
      (rgb[0] === 184 && rgb[1] === 66 && rgb[2] === 10) ||
      (rgb[0] === 255 && rgb[1] === 107 && rgb[2] === 36) ||
      (rgb[0] === 255 && rgb[1] === 138 && rgb[2] === 76);
    assert('记录使用品牌橙而非危险红（红色专属 STOP/危险动作）', brandOk, `color=${recording.color}`);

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

    // 面板 1280×800 截图改变了视口；恢复到参考尺寸，避免后续断言/截图受窄宽响应式影响
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');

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

    // 禁用来源按钮的原因对读屏可达（Virtual/物理设备不可用原因）
    const srcA11y = await evaluate(`(async () => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 240));
      const panel = document.getElementById('devicePanel');
      const buttons = [...panel.querySelectorAll('.dp-seg button[disabled]')];
      const described = buttons.filter((btn) => {
        const id = btn.getAttribute('aria-describedby');
        const target = id ? document.getElementById(id) : null;
        return Boolean(target) && target.textContent.trim().length > 0;
      }).length;
      window.__falcon.closeDevicePanel();
      return { total: buttons.length, described };
    })()`);
    assert('禁用来源按钮原因对读屏可达（aria-describedby 指向来源说明）', srcA11y.total >= 2 && srcA11y.described === srcA11y.total, JSON.stringify(srcA11y));
    assert('面板内无校准发起（发起归校准页签）、无 Replay 来源', panelStates.hasCalStart === false && panelStates.hasReplay === false);

    // 评审辅助（状态演示分段）默认隐藏，只有 ?dev=1 出现
    const devGating = await evaluate(`(() => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      const panel = document.getElementById('devicePanel');
      const seg = panel.querySelector('[data-ref="stateSeg"]');
      const hidden = !seg || getComputedStyle(seg).display === 'none';
      window.__falcon.closeDevicePanel();
      return hidden;
    })()`);
    assert('评审辅助控件默认不进产品界面（?dev=1 才显示）', devGating === true);

    // 设备面板「复制摘要」：成功或失败都必须有可见反馈（失败不静默）
    const copySummary = await evaluate(`(async () => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 220));
      const btn = document.querySelector('#devicePanel .dp-copy');
      const label = btn ? btn.textContent.trim() : '';
      if (btn) btn.click();
      await new Promise((resolve) => setTimeout(resolve, 480));
      const toast = document.getElementById('toast');
      const result = {
        label,
        visible: Boolean(toast) && toast.hidden === false,
        text: toast ? toast.textContent : '',
      };
      window.__falcon.closeDevicePanel();
      return result;
    })()`);
    assert('设备面板可复制诊断摘要（成功/失败均有可见反馈）', /复制摘要/.test(copySummary.label) && copySummary.visible === true && /已复制|复制失败/.test(copySummary.text), JSON.stringify(copySummary));

    // Toast 行为：重复触发复用同一节点并刷新计时、不抢焦点、不遮挡 STOP、自动消失
    const toastBehavior = await evaluate(`(async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await wait(220);
      const panel = document.getElementById('devicePanel');
      const copyBtn = panel.querySelector('[data-ref="copyBtn"]');
      copyBtn.focus();
      const focusBefore = document.activeElement === copyBtn;
      copyBtn.click();
      await wait(140);
      const toast = document.getElementById('toast');
      const first = {
        visible: toast.hidden === false,
        text: toast.textContent,
        kind: toast.dataset.kind,
        nodes: document.querySelectorAll('.toast').length,
      };
      copyBtn.click();
      await wait(140);
      const second = {
        text: toast.textContent,
        visible: toast.hidden === false,
        focusStillCopy: document.activeElement === copyBtn,
      };
      const toastRect = toast.getBoundingClientRect();
      const stopRect = document.getElementById('stopBtn').getBoundingClientRect();
      const overlapsStop = !(toastRect.bottom <= stopRect.top || toastRect.top >= stopRect.bottom || toastRect.right <= stopRect.left || toastRect.left >= stopRect.right);
      const inViewport = toastRect.left >= 0 && toastRect.right <= window.innerWidth + 1 && toastRect.bottom <= window.innerHeight + 1;
      window.__falcon.closeDevicePanel();
      await wait(4600);
      const autoHidden = toast.hidden === true;
      return { focusBefore, first, second, overlapsStop, inViewport, autoHidden, toastNodes: document.querySelectorAll('.toast').length };
    })()`);
    assert('Toast：重复触发复用同一节点并刷新计时、不抢焦点、不遮挡 STOP、4.2s 后自动消失', toastBehavior.focusBefore === true && toastBehavior.first.visible === true && ['ok', 'warn'].includes(toastBehavior.first.kind) && toastBehavior.first.nodes === 1 && toastBehavior.second.visible === true && toastBehavior.second.text === toastBehavior.first.text && toastBehavior.second.focusStillCopy === true && toastBehavior.overlapsStop === false && toastBehavior.inViewport === true && toastBehavior.autoHidden === true && toastBehavior.toastNodes === 1, JSON.stringify(toastBehavior));

    // 断开后数据本身必须可见地失效（横幅 + 降饱和），重连恢复；设备面板显示"未识别"而非占位 0
    const staleUi = await evaluate(`(async () => {
      window.__falcon.session.commands.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 180));
      const scope = document.querySelector('#viewHost .scope');
      const banner = scope?.querySelector('.scope-stale');
      const active = Boolean(scope?.classList.contains('is-stale')) && Boolean(banner) && banner.hidden === false;
      const bannerText = banner ? banner.textContent.trim() : '';
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 260));
      const panel = document.getElementById('devicePanel');
      const panelText = panel ? panel.innerText : '';
      const panelUnidentified = /未识别|Unidentified/.test(panelText);
      const noFakeZero = !/协议版本\s*0|Protocol version\s*0/.test(panelText);
      window.__falcon.closeDevicePanel();
      window.__falcon.session.commands.connect();
      await new Promise((resolve) => setTimeout(resolve, 750));
      const restored = Boolean(scope?.classList.contains('is-stale')) === false && (banner ? banner.hidden === true : false);
      return { active, bannerText, panelUnidentified, noFakeZero, restored };
    })()`);
    assert('断开时数据可见地失效（横幅+降饱和），重连后恢复', staleUi.active === true && staleUi.restored === true, JSON.stringify(staleUi));
    assert('未识别态：设备面板显示"未识别"，不伪造协议版本 0', staleUi.panelUnidentified === true && staleUi.noFakeZero === true, JSON.stringify(staleUi));

    // ── 第二轮：底部事件/记录面板 ─────────────────────────────────────────
    const bottomEvents = await evaluate(`(async () => {
      const trigger = document.querySelector('#statusBar [data-panel="events"]');
      trigger.click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const root = document.getElementById('bottomPanel');
      const visible = Boolean(root) && root.hidden === false && root.getClientRects().length > 0;
      const openNow = window.__falcon.isBottomPanelOpen();
      const rows = root ? root.querySelectorAll('[data-seek-time]').length : 0;
      const expanded = trigger.getAttribute('aria-expanded');
      const seekRow = root ? root.querySelector('[data-seek-time]') : null;
      let pausedAfterSeek = null;
      if (seekRow) {
        seekRow.click();
        await new Promise((resolve) => setTimeout(resolve, 140));
        pausedAfterSeek = window.__falcon.getSnapshot().control.paused;
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 100));
      return {
        open: openNow,
        visible,
        rows,
        expanded,
        pausedAfterSeek,
        closed: window.__falcon.isBottomPanelOpen() === false,
        expandedAfter: trigger.getAttribute('aria-expanded'),
        focusBack: document.activeElement === trigger,
        rootId: root ? root.id : '',
      };
    })()`);
    assert('事件面板可打开且列出事件（可点事件跳转并暂停跟随）', bottomEvents.open === true && bottomEvents.visible === true && bottomEvents.rows >= 2 && bottomEvents.expanded === 'true' && bottomEvents.pausedAfterSeek === true, JSON.stringify(bottomEvents));
    assert('事件面板 Esc 关闭、aria-expanded 复位、焦点回触发按钮', bottomEvents.closed === true && bottomEvents.expandedAfter === 'false' && bottomEvents.focusBack === true, JSON.stringify(bottomEvents));

    // 事件筛选：级别 chips + 文本搜索（不改变数据源，只影响渲染）
    const eventFilter = await evaluate(`(async () => {
      document.querySelector('#statusBar [data-panel="events"]').click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const root = document.getElementById('bottomPanel');
      const rowCount = () => root.querySelectorAll('tbody tr[data-severity]').length;
      const before = rowCount();
      const chips = root.querySelectorAll('.bp-chip[data-severity]').length;
      root.querySelector('.bp-chip[data-severity="warn"]').click();
      await new Promise((resolve) => setTimeout(resolve, 140));
      const warnRows = [...root.querySelectorAll('tbody tr[data-severity]')];
      const warn = { rows: warnRows.length, allWarn: warnRows.every((row) => row.dataset.severity === 'warn'), pressed: root.querySelector('.bp-chip[data-severity="warn"]').getAttribute('aria-pressed'), count: root.querySelector('[data-ref="count"]').textContent };
      const search = root.querySelector('[data-ref="eventSearch"]');
      // 搜索独立于级别：先回到「全部」再搜索
      root.querySelector('.bp-chip[data-severity="all"]').click();
      search.value = 'stop';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 140));
      const stopRows = [...root.querySelectorAll('tbody tr[data-severity]')];
      const stop = { rows: stopRows.length, allContainStop: stopRows.every((row) => /STOP/i.test(row.textContent)) };
      search.value = 'zzzz';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 140));
      const emptyFiltered = { rows: rowCount(), visible: root.querySelector('[data-ref="eventEmptyFiltered"]').hidden === false };
      search.value = '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 140));
      const restored = rowCount();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 120));
      return { before, chips, warn, stop, emptyFiltered, restored };
    })()`);
    assert('事件筛选：级别 chips 生效且计数同步', eventFilter.chips === 4 && eventFilter.warn.rows > 0 && eventFilter.warn.rows < eventFilter.before && eventFilter.warn.allWarn === true && eventFilter.warn.pressed === 'true' && /共/.test(eventFilter.warn.count), JSON.stringify(eventFilter));
    assert('事件搜索：文本过滤（含协议代码文案）且清空后恢复', eventFilter.stop.rows > 0 && eventFilter.stop.allContainStop === true && eventFilter.emptyFiltered.rows === 0 && eventFilter.emptyFiltered.visible === true && eventFilter.restored >= eventFilter.before, JSON.stringify(eventFilter));

    // 面板键盘："/" 聚焦搜索、搜索内 Esc 先清空、chips 方向键 roving
    const panelKeys = await evaluate(`(async () => {
      document.querySelector('#statusBar [data-panel="events"]').click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const root = document.getElementById('bottomPanel');
      const search = root.querySelector('[data-ref="eventSearch"]');
      root.querySelector('[data-tab="events"]').focus();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 90));
      const slashFocus = document.activeElement === search;
      search.value = 'stop';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 130));
      const beforeEsc = root.querySelectorAll('tbody tr[data-severity]').length;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 130));
      const afterEsc = {
        open: window.__falcon.isBottomPanelOpen(),
        value: search.value,
        rows: root.querySelectorAll('tbody tr[data-severity]').length,
      };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 130));
      const closed = window.__falcon.isBottomPanelOpen() === false;
      document.querySelector('#statusBar [data-panel="events"]').click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const warn = root.querySelector('.bp-chip[data-severity="warn"]');
      warn.focus();
      root.querySelector('[data-ref="eventFilter"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 130));
      const errorChip = root.querySelector('.bp-chip[data-severity="error"]');
      const arrows = {
        focused: document.activeElement === errorChip,
        pressed: errorChip.getAttribute('aria-pressed'),
        warnPressed: warn.getAttribute('aria-pressed'),
      };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 130));
      return { slashFocus, beforeEsc, afterEsc, closed, arrows };
    })()`);
    assert('面板键盘："/" 聚焦搜索；搜索内 Esc 先清空（面板不关），再 Esc 才关闭', panelKeys.slashFocus === true && panelKeys.afterEsc.open === true && panelKeys.afterEsc.value === '' && panelKeys.afterEsc.rows >= panelKeys.beforeEsc && panelKeys.closed === true, JSON.stringify(panelKeys));
    assert('筛选 chips 方向键 roving（ArrowRight 选中错误级并聚焦）', panelKeys.arrows.focused === true && panelKeys.arrows.pressed === 'true' && panelKeys.arrows.warnPressed === 'false', JSON.stringify(panelKeys.arrows));
    await evaluate(`(async () => {
      document.querySelector('#statusBar [data-panel="events"]').click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      document.querySelector('#bottomPanel .bp-chip[data-severity="warn"]').click();
      await new Promise((resolve) => setTimeout(resolve, 160));
      return true;
    })()`);
    await capture(cdp, 'bottom-panel-filtered-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await evaluate(`window.__falcon.closeBottomPanel()`);
    await sleep(140);

    const bottomRecords = await evaluate(`(async () => {
      window.__falcon.session.commands.setRecording(true);
      const trigger = document.querySelector('#statusBar [data-panel="records"]');
      trigger.click();
      await new Promise((resolve) => setTimeout(resolve, 180));
      const root = document.getElementById('bottomPanel');
      const text = root ? root.innerText : '';
      const row = root ? root.querySelector('[data-record-id]') : null;
      const disabledActions = root ? [...root.querySelectorAll('[data-record-id] button')].filter((b) => b.disabled).length : 0;
      const locate = root ? [...root.querySelectorAll('[data-record-id] button')].find((b) => b.textContent.trim() === '定位') : null;
      const locateEnabled = Boolean(locate) && locate.disabled === false;
      const summary = root ? root.querySelector('[data-ref="recordSummary"]')?.textContent ?? '' : '';
      if (locateEnabled) {
        window.__falcon.session.commands.setPaused(false);
        locate.click();
        await new Promise((resolve) => setTimeout(resolve, 140));
      }
      const pausedAfterLocate = window.__falcon.getSnapshot().control.paused;
      window.__falcon.session.commands.setRecording(false);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 120));
      return {
        row: Boolean(row),
        notWritten: /未写盘/.test(text),
        disabledActions,
        locateEnabled,
        pausedAfterLocate,
        summary,
        closed: window.__falcon.isBottomPanelOpen() === false,
      };
    })()`);
    assert('记录面板列出 Mock 记录且如实标注未写盘、文件动作禁用有可见原因', bottomRecords.row === true && bottomRecords.notWritten === true && bottomRecords.disabledActions >= 1 && bottomRecords.closed === true, JSON.stringify(bottomRecords));
    assert('记录「定位」不依赖文件：可用且点击后暂停跟随', bottomRecords.locateEnabled === true && bottomRecords.pausedAfterLocate === true, JSON.stringify(bottomRecords));
    assert('记录页汇总行：条数/状态/累计时长/缺口可见', /共\s*\d+\s*条/.test(bottomRecords.summary) && /完成/.test(bottomRecords.summary) && /缺口/.test(bottomRecords.summary), bottomRecords.summary);

    // 禁用动作原因对读屏可达（记录「打开/导出」aria-describedby 指向可见原因）
    const disabledReasons = await evaluate(`(async () => {
      window.__falcon.openBottomPanel('records');
      await new Promise((resolve) => setTimeout(resolve, 260));
      const root = document.getElementById('bottomPanel');
      const buttons = [...root.querySelectorAll('.bp-arow button[disabled]')];
      const described = buttons.filter((btn) => {
        const id = btn.getAttribute('aria-describedby');
        const target = id ? document.getElementById(id) : null;
        return Boolean(target) && target.textContent.trim().length > 0;
      }).length;
      window.__falcon.closeBottomPanel();
      return { total: buttons.length, described };
    })()`);
    assert('禁用动作原因对读屏可达（记录打开/导出 aria-describedby 指向可见原因）', disabledReasons.total >= 2 && disabledReasons.described === disabledReasons.total, JSON.stringify(disabledReasons));
    await evaluate(`(async () => {
      // 截图前造一条有时长的记录（Mock 仅本地演示；不写盘），避免回放结束后 0.0 s 的观感
      window.__falcon.session.commands.restartReplay();
      await new Promise((resolve) => setTimeout(resolve, 120));
      window.__falcon.session.commands.setRecording(true);
      await new Promise((resolve) => setTimeout(resolve, 1200));
      window.__falcon.session.commands.setRecording(false);
      window.__falcon.openBottomPanel('records');
      await new Promise((resolve) => setTimeout(resolve, 240));
      return true;
    })()`);
    await capture(cdp, 'bottom-panel-records-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await evaluate(`window.__falcon.closeBottomPanel()`);
    await sleep(140);

    // 边界/压力回归：事件 200 上限、记录 50 上限、渲染耗时预算、筛选在满载下仍可用
    const stress = await evaluate(`(async () => {
      const session = window.__falcon.session;
      // 灌事件：Mock 无传输时 STOP 每次都会产生一条拒绝事件（真实事件，非伪造）
      for (let i = 0; i < 260; i += 1) session.commands.stop();
      await new Promise((resolve) => setTimeout(resolve, 120));
      const eventsLen = session.events.list().length;
      // 灌记录：快速开始/停止 55 次 → 记录有界 50
      session.commands.restartReplay();
      for (let i = 0; i < 55; i += 1) {
        session.commands.setRecording(true);
        session.commands.setRecording(false);
      }
      await new Promise((resolve) => setTimeout(resolve, 160));
      const recordsLen = session.recordings.list().length;
      const t0 = performance.now();
      window.__falcon.openBottomPanel('events');
      const eventsCost = performance.now() - t0;
      await new Promise((resolve) => setTimeout(resolve, 220));
      const root = document.getElementById('bottomPanel');
      // 面板筛选状态在会话内粘滞（上一步可能停在 error），先回到「全部」再测满载行数
      root.querySelector('.bp-chip[data-severity="all"]').click();
      await new Promise((resolve) => setTimeout(resolve, 180));
      const eventRows = root.querySelectorAll('tbody tr.bp-erow').length;
      const eventCountText = root.querySelector('[data-ref="count"]').textContent;
      const debug = {
        activeTab: root.querySelector('[data-tab][aria-selected="true"]')?.dataset.tab ?? '',
        eventsNow: session.events.list().length,
        eventBodyRows: root.querySelectorAll('tbody tr').length,
      };
      root.querySelector('.bp-chip[data-severity="error"]').click();
      await new Promise((resolve) => setTimeout(resolve, 160));
      const warnRows = root.querySelectorAll('tbody tr.bp-erow').length;
      const warnExpected = session.events.list().filter((record) => record.severity === 'error').length;
      const warnCountText = root.querySelector('[data-ref="count"]').textContent;
      root.querySelector('.bp-chip[data-severity="all"]').click();
      const t1 = performance.now();
      window.__falcon.openBottomPanel('records');
      const recordsCost = performance.now() - t1;
      await new Promise((resolve) => setTimeout(resolve, 220));
      const recordRows = root.querySelectorAll('tbody tr.bp-recrow[data-record-id]').length;
      const recordCountText = root.querySelector('[data-ref="count"]').textContent;
      const summary = root.querySelector('[data-ref="recordSummary"]').textContent;
      window.__falcon.closeBottomPanel();
      return { eventsLen, recordsLen, eventsCost: Math.round(eventsCost), recordsCost: Math.round(recordsCost), eventRows, eventCountText, warnRows, warnExpected, warnCountText, recordRows, recordCountText, summary, debug };
    })()`);
    assert('压力：事件有界 200、记录有界 50（不无限增长）', stress.eventsLen <= 200 && stress.eventsLen >= 190 && stress.recordsLen <= 50 && stress.recordsLen >= 45, JSON.stringify(stress));
    assert('压力：满载渲染在预算内（事件 <800ms、记录 <400ms）且行数与计数一致', stress.eventRows === stress.eventsLen && stress.eventRows <= 200 && stress.recordsCost < 400 && stress.eventsCost < 800 && /共\s*\d+\s*条/.test(stress.eventCountText) && /共\s*\d+\s*条/.test(stress.recordCountText), JSON.stringify(stress));
    assert('压力：满载下筛选精确（错误行数 = 会话中错误事件数，计数同步）', stress.warnRows === stress.warnExpected && new RegExp('共\\s*' + stress.warnExpected + '\\s*条').test(stress.warnCountText), JSON.stringify({ warnRows: stress.warnRows, warnExpected: stress.warnExpected, warnCountText: stress.warnCountText }));
    assert('压力：记录汇总不虚增（条数 ≤ 上限 50）', /共\s*(?:[1-9]|[1-4]\d|50)\s*条/.test(stress.summary), stress.summary);

    // ── 重复/并发操作健壮性：幂等（不重复事件/记录）、面板快速开关、无残留 ──
    const idempotency = await evaluate(`(async () => {
      const session = window.__falcon.session;
      const seen = [];
      const unsub = session.events.subscribe((record) => seen.push(record.key));
      const keys = (key) => seen.filter((item) => item === key).length;
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      // 从已断开状态开始：双击重连只应产生一次连接请求、世代 +1
      session.commands.disconnect();
      await wait(260);
      seen.length = 0;
      const genBefore = session.getState().generation;
      session.commands.connect();
      session.commands.connect();
      await wait(950);
      const afterConnect = { gen: session.getState().generation, transport: session.getState().transport.status, connectRequests: keys('evConnectRequested') };
      // 重复断开：第二次无操作
      seen.length = 0;
      session.commands.disconnect();
      session.commands.disconnect();
      await wait(260);
      const afterDisc = { transport: session.getState().transport.status, disconnects: keys('evDisconnected') };
      // 重复开始/停止记录：各只生效一次（记录列表有界，用最新一条状态判断）
      const recordsBefore = session.recordings.list().length;
      session.commands.setRecording(true);
      session.commands.setRecording(true);
      await wait(340);
      const duringRec = session.recordings.list().at(-1);
      const recordingNow = session.getState().recording.status;
      session.commands.setRecording(false);
      session.commands.setRecording(false);
      await wait(320);
      const lastRec = session.recordings.list().at(-1);
      const afterRec = {
        status: session.getState().recording.status,
        startedEvents: keys('evRecordingStarted'),
        latestStatus: lastRec ? lastRec.status : 'missing',
        count: session.recordings.list().length,
        before: recordsBefore,
      };
      // 面板快速开关 6 次：最终关闭、不残留多份 toast 节点
      for (let i = 0; i < 6; i += 1) {
        window.__falcon.openBottomPanel('events');
        window.__falcon.closeBottomPanel();
      }
      await wait(240);
      const panelChurn = {
        open: window.__falcon.isBottomPanelOpen(),
        toastNodes: document.querySelectorAll('.toast').length,
        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
      session.commands.connect();
      await wait(950);
      unsub();
      return { genBefore, afterConnect, afterDisc, recordingNow, duringStatus: duringRec ? duringRec.status : 'missing', afterRec, panelChurn, transportNow: session.getState().transport.status };
    })()`);
    assert('幂等：双击重连只产生一次连接请求（世代 +1、事件 +1）', idempotency.afterConnect.gen === idempotency.genBefore + 1 && idempotency.afterConnect.transport === 'open' && idempotency.afterConnect.connectRequests === 1, JSON.stringify(idempotency.afterConnect));
    assert('幂等：重复断开只记一次事件；重复开始/停止记录各只生效一次', idempotency.afterDisc.transport === 'closed' && idempotency.afterDisc.disconnects === 1 && idempotency.recordingNow === 'recording' && idempotency.duringStatus === 'recording' && idempotency.afterRec.status === 'idle' && idempotency.afterRec.startedEvents === 1 && idempotency.afterRec.latestStatus === 'completed' && idempotency.afterRec.count <= 50, JSON.stringify({ afterDisc: idempotency.afterDisc, recordingNow: idempotency.recordingNow, duringStatus: idempotency.duringStatus, afterRec: idempotency.afterRec }));
    assert('面板快速开关 6 次：最终关闭、无重复 toast 节点、无水平溢出', idempotency.panelChurn.open === false && idempotency.panelChurn.toastNodes === 1 && idempotency.panelChurn.docOverflow === false && idempotency.transportNow === 'open', JSON.stringify(idempotency.panelChurn));
    // 游标边界：夹取 0 与 T1<T2 最小间隔；seek 越界夹取 60s
    const bounds = await evaluate(`(async () => {
      const svg = document.querySelector('#viewHost .tracksvg');
      const chip = document.querySelector('#viewHost .cursor-chip');
      const read = () => {
        const text = chip ? chip.innerText : '';
        return {
          t1: Number((text.match(/T1\\s+([\\d.]+)/) || [])[1]),
          t2: Number((text.match(/T2\\s+([\\d.]+)/) || [])[1]),
        };
      };
      svg.focus();
      for (let i = 0; i < 400; i += 1) svg.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 140));
      const atZero = read();
      for (let i = 0; i < 400; i += 1) svg.dispatchEvent(new KeyboardEvent('keydown', { key: ';', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 140));
      const atGap = read();
      for (let i = 0; i < 700; i += 1) svg.dispatchEvent(new KeyboardEvent('keydown', { key: '"', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 160));
      const atTop = read();
      return { atZero, atGap, atTop };
    })()`);
    assert('游标边界：T1 夹取 0、T2 夹取 T1+1ms、T2 上限 60s（始终 T1<T2）', bounds.atZero.t1 === 0 && bounds.atGap.t1 === 0 && bounds.atGap.t2 > 0 && bounds.atGap.t2 <= 0.01 && bounds.atTop.t2 === 60 && bounds.atTop.t1 < bounds.atTop.t2, JSON.stringify(bounds));

    // 面板共存：设备面板压挤 + 底部面板压挤（底部只占 stage 宽度，不压住设备面板）
    const coexist = await evaluate(`(async () => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 220));
      const dockBtn = document.querySelector('#devicePanel .dp-dock');
      if (dockBtn && dockBtn.getAttribute('aria-pressed') !== 'true') dockBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 260));
      window.__falcon.openBottomPanel('events');
      await new Promise((resolve) => setTimeout(resolve, 220));
      const squeeze = document.querySelector('#bottomPanel .bp-dock');
      if (squeeze && squeeze.getAttribute('aria-pressed') !== 'true') squeeze.click();
      await new Promise((resolve) => setTimeout(resolve, 260));
      const dp = document.querySelector('#devicePanel .dp-panel');
      const bp = document.getElementById('bottomPanel');
      const dpRect = dp.getBoundingClientRect();
      const bpRect = bp.getBoundingClientRect();
      return {
        docked: document.body.classList.contains('dp-docked'),
        squeezed: document.body.classList.contains('bp-squeezed'),
        dpVisible: dpRect.width > 0,
        bpVisible: bp.hidden === false,
        dpLeft: Math.round(dpRect.left),
        dpRight: Math.round(dpRect.right),
        bpLeft: Math.round(bpRect.left),
        bpRight: Math.round(bpRect.right),
        bpHeight: Math.round(bpRect.height),
      };
    })()`);
    await capture(cdp, 'panels-coexist-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    assert('面板共存：设备压挤 + 底部压挤互不遮挡（底部右缘不越过设备面板左缘）', coexist.docked === true && coexist.squeezed === true && coexist.dpVisible === true && coexist.bpVisible === true && coexist.bpRight <= coexist.dpLeft + 1 && coexist.bpHeight === 240, JSON.stringify(coexist));
    const coexistEsc = await evaluate(`(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 240));
      const afterFirst = { bottomOpen: window.__falcon.isBottomPanelOpen(), deviceOpen: window.__falcon.isDevicePanelOpen() };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 280));
      const afterSecond = {
        bottomOpen: window.__falcon.isBottomPanelOpen(),
        deviceOpen: window.__falcon.isDevicePanelOpen(),
        focusId: document.activeElement ? document.activeElement.id : '',
      };
      // 复原：设备面板回覆盖模式并关闭（不留压挤副作用给后续用例）
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 220));
      const dock = document.querySelector('#devicePanel .dp-dock');
      if (dock && dock.getAttribute('aria-pressed') === 'true') dock.click();
      await new Promise((resolve) => setTimeout(resolve, 220));
      window.__falcon.closeDevicePanel();
      // 复原：底部面板压挤偏好（用户显式关闭，避免影响后续"默认覆盖"用例）
      window.__falcon.openBottomPanel('events');
      await new Promise((resolve) => setTimeout(resolve, 220));
      const squeezeReset = document.querySelector('#bottomPanel .bp-dock');
      if (squeezeReset && squeezeReset.getAttribute('aria-pressed') === 'true') squeezeReset.click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      window.__falcon.closeBottomPanel();
      return { afterFirst, afterSecond };
    })()`);
    assert('Esc 层级：压挤共存时先关底部浮层、再关设备面板并回焦设备 chip', coexistEsc.afterFirst.bottomOpen === false && coexistEsc.afterFirst.deviceOpen === true && coexistEsc.afterSecond.bottomOpen === false && coexistEsc.afterSecond.deviceOpen === false && coexistEsc.afterSecond.focusId === 'devChip', JSON.stringify(coexistEsc));
    await evaluate(`(() => {
      window.__falcon.session.commands.restartReplay();
      const toast = document.getElementById('toast');
      if (toast) toast.hidden = true;
      document.querySelector('#statusBar [data-panel="events"]').click();
      return true;
    })()`);
    await sleep(240);
    await capture(cdp, 'bottom-panel-events-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await evaluate(`(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return true;
    })()`);
    await sleep(120);


    // ── 底部面板：英文无残留 / 深色 / 1280×800 几何 ──────────────────────
    const bottomEn = await evaluate(`(async () => {
      window.__falcon.i18n.setLang('en');
      window.__falcon.openBottomPanel('events');
      await new Promise((resolve) => setTimeout(resolve, 200));
      const root = document.getElementById('bottomPanel');
      const cjk = root
        ? [...root.querySelectorAll('*')].filter(
            (el) => el.children.length === 0 && /[\\u4e00-\\u9fff]/.test(el.textContent || '') && el.getClientRects().length > 0,
          ).map((el) => el.textContent.trim().slice(0, 20))
        : ['missing'];
      window.__falcon.closeBottomPanel();
      window.__falcon.i18n.setLang('zh');
      await new Promise((resolve) => setTimeout(resolve, 160));
      return { cjk };
    })()`);
    assert('英文界面底部面板无中文残留', bottomEn.cjk.length === 0, JSON.stringify(bottomEn.cjk));

    await evaluate(`window.__falcon.theme.set('dark')`);
    await sleep(150);
    await evaluate(`window.__falcon.openBottomPanel('events')`);
    await sleep(220);
    await capture(cdp, 'bottom-panel-events-dark-1440x900.png', { width: 1440, height: 900 }, 'dark');
    await evaluate(`window.__falcon.closeBottomPanel()`);
    await sleep(120);

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(280);
    await evaluate(`window.__falcon.theme.set('light')`);
    await evaluate(`window.__falcon.openBottomPanel('events')`);
    await sleep(220);
    const bottomNarrow = await evaluate(`(() => {
      const root = document.getElementById('bottomPanel');
      const rect = root.getBoundingClientRect();
      const close = root.querySelector('[data-ref="close"]');
      return {
        visible: root.hidden === false && rect.height > 0,
        height: Math.round(rect.height),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        bottomGap: Math.round(window.innerHeight - rect.bottom),
        fits: rect.left >= 0 && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight,
        closeVisible: Boolean(close) && close.getClientRects().length > 0,
        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    })()`);
    assert('底部面板 1280×800 几何正确（左右 12px、底 26px、高 240px、无溢出）', bottomNarrow.visible === true && bottomNarrow.height === 240 && bottomNarrow.left === 12 && bottomNarrow.right === 1268 && bottomNarrow.bottomGap === 26 && bottomNarrow.fits === true && bottomNarrow.closeVisible === true && bottomNarrow.docOverflow === false, JSON.stringify(bottomNarrow));
    await capture(cdp, 'bottom-panel-events-light-1280x800.png', { width: 1280, height: 800 }, 'light');
    await evaluate(`window.__falcon.closeBottomPanel()`);
    await sleep(120);
    // 记录页在 1280×800 的几何与事件页一致（同一面板几何，不因页签改变）
    const recordsNarrow = await evaluate(`(async () => {
      window.__falcon.openBottomPanel('records');
      await new Promise((resolve) => setTimeout(resolve, 220));
      const root = document.getElementById('bottomPanel');
      const rect = root.getBoundingClientRect();
      const summary = root.querySelector('[data-ref="recordSummary"]')?.textContent ?? '';
      const result = {
        height: Math.round(rect.height),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        bottomGap: Math.round(window.innerHeight - rect.bottom),
        activeTab: root.querySelector('[data-tab][aria-selected="true"]')?.dataset.tab ?? '',
        summary: summary.slice(0, 40),
      };
      window.__falcon.closeBottomPanel();
      return result;
    })()`);
    assert('记录页 1280×800 几何与事件页一致（240 高 / 左右 12 / 底 26）', recordsNarrow.height === 240 && recordsNarrow.left === 12 && recordsNarrow.right === 1268 && recordsNarrow.bottomGap === 26 && recordsNarrow.activeTab === 'records', JSON.stringify(recordsNarrow));
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(280);
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');

    // ── 底部面板覆盖 / 压挤切换（默认覆盖不变） ──────────────────────────
    const squeeze = await evaluate(`(async () => {
      window.__falcon.openBottomPanel('events');
      await new Promise((resolve) => setTimeout(resolve, 200));
      const root = document.getElementById('bottomPanel');
      const btn = root ? root.querySelector('.bp-dock') : null;
      const stage = document.getElementById('viewHost');
      const before = {
        body: document.body.classList.contains('bp-squeezed'),
        pressed: btn ? btn.getAttribute('aria-pressed') : 'missing',
        text: btn ? btn.textContent.trim() : '',
      };
      if (btn) btn.click();
      await new Promise((resolve) => setTimeout(resolve, 240));
      const panelRect = root.getBoundingClientRect();
      const stageRect = stage.getBoundingClientRect();
      const iqTrack = document.querySelector('#viewHost .track[data-track="iq"]');
      const iqRect = iqTrack ? iqTrack.getBoundingClientRect() : null;
      const databar = document.querySelector('#viewHost .databar');
      const databarRect = databar ? databar.getBoundingClientRect() : null;
      const squeezed = {
        body: document.body.classList.contains('bp-squeezed'),
        pressed: btn ? btn.getAttribute('aria-pressed') : 'missing',
        panelTop: Math.round(panelRect.top),
        stageHeight: Math.round(stageRect.height),
        contentBottom: Math.round(stageRect.bottom - parseFloat(getComputedStyle(stage).paddingBottom || '0')),
        iqBottom: iqRect ? Math.round(iqRect.bottom) : null,
        noOverlap: iqRect ? iqRect.bottom <= panelRect.top + 1 : false,
        databarVisible: databarRect ? databarRect.height > 0 && databarRect.bottom <= panelRect.top + 1 : false,
      };
      if (btn) btn.click();
      await new Promise((resolve) => setTimeout(resolve, 220));
      const restored = { body: document.body.classList.contains('bp-squeezed'), stageHeight: Math.round(stage.getBoundingClientRect().height) };
      return { before, squeezed, restored };
    })()`);
    assert('底部面板默认覆盖布局（默认不变）', squeeze.before.body === false && squeeze.before.pressed === 'false', JSON.stringify(squeeze.before));
    assert('底部面板压挤：内容上移，波形与数据条不被遮挡', squeeze.squeezed.body === true && squeeze.squeezed.pressed === 'true' && squeeze.squeezed.noOverlap === true && squeeze.squeezed.databarVisible === true && squeeze.squeezed.stageHeight >= 400, JSON.stringify(squeeze.squeezed));
    assert('底部面板切回覆盖后布局恢复', squeeze.restored.body === false, JSON.stringify(squeeze.restored));
    await evaluate(`(() => { const btn = document.querySelector('#bottomPanel .bp-dock'); if (btn) btn.click(); return true; })()`);
    await sleep(260);
    await capture(cdp, 'bottom-panel-squeezed-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await evaluate(`window.__falcon.closeBottomPanel()`);
    await sleep(140);
    const dock = await evaluate(`(async () => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 150));
      const panel = document.getElementById('devicePanel');
      const dockBtn = panel ? panel.querySelector('.dp-dock') : null;
      const params = document.querySelector('#viewHost .parampanel');
      const scopeSvg = document.querySelector('#viewHost .tracksvg');
      const before = { body: document.body.classList.contains('dp-docked'), paramsDisplay: getComputedStyle(params).display, docked: dockBtn ? dockBtn.getAttribute('aria-pressed') : 'missing' };
      dockBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 180));
      const docked = {
        body: document.body.classList.contains('dp-docked'),
        paramsDisplay: getComputedStyle(params).display,
        waveformWidth: Math.round(scopeSvg.getBoundingClientRect().width),
        panelVisible: panel.getClientRects().length > 0,
        ariaModal: panel.querySelector('.dp-panel').getAttribute('aria-modal'),
        pressed: dockBtn.getAttribute('aria-pressed'),
      };
      dockBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 180));
      const restored = { body: document.body.classList.contains('dp-docked'), paramsDisplay: getComputedStyle(params).display };
      window.__falcon.closeDevicePanel();
      await new Promise((resolve) => setTimeout(resolve, 120));
      return { before, docked, restored };
    })()`);
    assert('设备面板默认仍为覆盖布局（已批准路线 α 不变）', dock.before.body === false && dock.before.paramsDisplay === 'flex', JSON.stringify(dock.before));
    assert('压挤布局：参数面板收起、波形保留可见、面板非模态', dock.docked.body === true && dock.docked.paramsDisplay === 'none' && dock.docked.waveformWidth > 300 && dock.docked.panelVisible === true && dock.docked.ariaModal === 'false' && dock.docked.pressed === 'true', JSON.stringify(dock.docked));
    assert('压挤切回覆盖后参数面板恢复', dock.restored.body === false && dock.restored.paramsDisplay === 'flex', JSON.stringify(dock.restored));
    await evaluate(`(async () => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 150));
      const btn = document.querySelector('#devicePanel .dp-dock');
      if (btn) btn.click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      return true;
    })()`);
    await capture(cdp, 'device-panel-docked-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await evaluate(`(async () => {
      const btn = document.querySelector('#devicePanel .dp-dock');
      if (btn) btn.click();
      await new Promise((resolve) => setTimeout(resolve, 150));
      window.__falcon.closeDevicePanel();
      return true;
    })()`);
    await sleep(120);

    // ── 第二轮：波形键盘可达 + 事件跳转 ─────────────────────────────────
    const keyboard = await evaluate(`(async () => {
      const svg = document.querySelector('#viewHost .tracksvg');
      const label = svg ? svg.getAttribute('aria-label') || '' : '';
      const tabindex = svg ? svg.getAttribute('tabindex') : null;
      if (svg) svg.focus();
      const focused = document.activeElement === svg;
      const zoomKey = new KeyboardEvent('keydown', { key: '+', bubbles: true, cancelable: true });
      if (svg) svg.dispatchEvent(zoomKey);
      await new Promise((resolve) => setTimeout(resolve, 140));
      const pausedAfterZoom = window.__falcon.getSnapshot().control.paused;
      const panKey = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
      if (svg) svg.dispatchEvent(panKey);
      await new Promise((resolve) => setTimeout(resolve, 140));
      const pausedAfterPan = window.__falcon.getSnapshot().control.paused;
      window.__falcon.session.commands.setPaused(false);
      window.__falcon.bus.emit('scope:seek', { timeS: 30 });
      await new Promise((resolve) => setTimeout(resolve, 140));
      const pausedAfterSeek = window.__falcon.getSnapshot().control.paused;
      window.__falcon.session.commands.setPaused(false);
      return { label, tabindex, focused, pausedAfterZoom, pausedAfterPan, pausedAfterSeek };
    })()`);
    assert('波形轨道可聚焦且有键盘操作说明', keyboard.tabindex === '0' && keyboard.focused === true && keyboard.label.length > 4, JSON.stringify(keyboard));
    assert('键盘缩放/平移即脱离实时跟随；scope:seek 跳转并暂停', keyboard.pausedAfterZoom === true && keyboard.pausedAfterPan === true && keyboard.pausedAfterSeek === true, JSON.stringify(keyboard));

    // 游标键盘：轨道聚焦时 [ ] 移 T1、; ' 移 T2（10ms 步进；Shift 100ms）
    const cursorKeys = await evaluate(`(async () => {
      const svg = document.querySelector('#viewHost .tracksvg');
      const chip = document.querySelector('#viewHost .cursor-chip');
      const read = () => {
        const text = chip ? chip.innerText : '';
        const t1 = Number((text.match(/T1\\s+([\\d.]+)/) || [])[1]);
        const t2 = Number((text.match(/T2\\s+([\\d.]+)/) || [])[1]);
        return { t1, t2 };
      };
      svg.focus();
      const before = read();
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: ']', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 120));
      const afterT1 = read();
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: ';', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 120));
      const afterT2 = read();
      return {
        before,
        afterT1,
        afterT2,
        paused: window.__falcon.getSnapshot().control.paused,
      };
    })()`);
    const t1Step = Math.abs(cursorKeys.afterT1.t1 - cursorKeys.before.t1 - 0.01);
    const t2Step = Math.abs(cursorKeys.afterT2.t2 - cursorKeys.afterT1.t2 + 0.01);
    assert('游标键盘：] 使 T1 +10ms、; 使 T2 −10ms（并暂停跟随）', t1Step < 0.0011 && t2Step < 0.0011 && cursorKeys.paused === true, JSON.stringify(cursorKeys));

    // 跟随键盘：F 暂停/恢复（与点击「已暂停/实时」chip 等价；采集从不停）
    const followKeys = await evaluate(`(async () => {
      const svg = document.querySelector('#viewHost .tracksvg');
      const live = document.querySelector('#viewHost .scopebar .tbtn');
      const snap = () => window.__falcon.getSnapshot();
      const playhead = () => window.__falcon.session.telemetry.getPlayhead();
      svg.focus();
      const before = { paused: snap().control.paused, playhead: playhead() };
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 420));
      const resumed = {
        paused: snap().control.paused,
        playhead: playhead(),
        text: live ? live.innerText : '',
        pressed: live ? live.getAttribute('aria-pressed') : '',
      };
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 220));
      const pausedAgain = {
        paused: snap().control.paused,
        text: live ? live.innerText : '',
        pressed: live ? live.getAttribute('aria-pressed') : '',
      };
      return { before, resumed, pausedAgain };
    })()`);
    assert('跟随键盘：F 恢复实时跟随（播放头继续推进），再按 F 暂停', followKeys.before.paused === true && followKeys.resumed.paused === false && followKeys.resumed.playhead > followKeys.before.playhead + 0.05 && followKeys.resumed.pressed === 'false' && /实时|Live/.test(followKeys.resumed.text) && followKeys.pausedAgain.paused === true && followKeys.pausedAgain.pressed === 'true' && /已暂停|Paused/.test(followKeys.pausedAgain.text), JSON.stringify(followKeys));

    // 图例显示/隐藏通道：aria-pressed 同步、曲线隐藏、当前值不冒充数据（显示 — 并说明）
    const legendToggle = await evaluate(`(async () => {
      const head = document.querySelectorAll('#viewHost .track-head')[0];
      const legend = head ? head.querySelector('.lgd') : null;
      const path = document.querySelector('#viewHost .tracksvg path[data-channel="pos.measured"]');
      const current = head ? head.querySelector('.track-cur b') : null;
      if (!legend || !path || !current) return { ok: false };
      const read = () => ({
        pressed: legend.getAttribute('aria-pressed'),
        label: legend.getAttribute('aria-label') || '',
        off: legend.classList.contains('off'),
        visibility: path.getAttribute('visibility'),
        current: current.textContent,
        currentTitle: current.getAttribute('title') || '',
      });
      const before = read();
      legend.click();
      await new Promise((resolve) => setTimeout(resolve, 260));
      const hidden = read();
      legend.click();
      await new Promise((resolve) => setTimeout(resolve, 260));
      const restored = read();
      return { ok: true, before, hidden, restored };
    })()`);
    assert('图例可隐藏/恢复通道：aria-pressed 同步、曲线 visibility 切换、当前值显示 — 并说明', legendToggle.ok === true && legendToggle.before.pressed === 'true' && legendToggle.before.visibility === 'visible' && legendToggle.hidden.pressed === 'false' && legendToggle.hidden.visibility === 'hidden' && legendToggle.hidden.off === true && legendToggle.hidden.current === '—' && /隐藏/.test(legendToggle.hidden.currentTitle) && legendToggle.restored.pressed === 'true' && legendToggle.restored.visibility === 'visible' && legendToggle.restored.current !== '—', JSON.stringify(legendToggle));
    // 证据截图：隐藏「反馈」通道（曲线消失、图例变淡、当前值 —），随后恢复
    await evaluate(`(async () => {
      const legends = [...document.querySelectorAll('#viewHost .track-head .lgd')];
      const feedback = legends.find((node) => /反馈|Feedback/.test(node.textContent));
      if (feedback) feedback.click();
      await new Promise((resolve) => setTimeout(resolve, 260));
      return true;
    })()`);
    await capture(cdp, 'workbench-legend-hidden-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await evaluate(`(async () => {
      const legends = [...document.querySelectorAll('#viewHost .track-head .lgd')];
      const feedback = legends.find((node) => /反馈|Feedback/.test(node.textContent));
      if (feedback) feedback.click();
      await new Promise((resolve) => setTimeout(resolve, 220));
      return true;
    })()`);

    // ── 语言切换 ──────────────────────────────────────────────────────────
    const lang = await evaluate(`(async () => {
      const before = document.getElementById('tabWorkbench').textContent.trim();
      window.__falcon.i18n.setLang('en');
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const en = document.getElementById('tabWorkbench').textContent.trim();
      const langAttr = document.documentElement.lang;
      const status = document.querySelector('#statusBar')?.innerText ?? '';
      const leakDetails = [...document.querySelectorAll('#viewHost *')].filter(
        (el) => el.children.length === 0 && /[\\u4e00-\\u9fff]/.test(el.textContent || '') && el.getClientRects().length > 0,
      ).map((el) => ({ role: el.dataset.i || el.closest('[data-role]')?.dataset.role || '', cls: el.className?.baseVal ?? el.className ?? '', text: el.textContent.trim().slice(0, 24) }));
      const intentNotes = [...document.querySelectorAll('[data-role="intentNote"]')].map((el) => ({ text: el.textContent, hidden: el.hidden, inView: Boolean(el.closest('#viewHost')), rects: el.getClientRects().length }));
      const cjkLeaks = leakDetails;
      window.__falcon.i18n.setLang('zh');
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const back = document.getElementById('tabWorkbench').textContent.trim();
      return { before, en, back, langAttr, hasEnglishStatus: /Transport|Device|Recording/i.test(status), cjkLeaks, intentNotes };
    })()`);
    assert('语言切换（zh→en→zh）且会话不重建', lang.before === '工作台' && lang.en === 'Workbench' && lang.back === '工作台', JSON.stringify(lang));
    assert('英文状态下状态栏同步为英文', lang.hasEnglishStatus === true);
    assert('英文界面无中文残留（含设备名）', lang.cjkLeaks.length === 0, JSON.stringify(lang.cjkLeaks));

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
    const keyboardHint = await evaluate(`(() => {
      const list = document.querySelector('#viewHost [data-role="list"]');
      return { title: list?.title ?? '', body: document.querySelector('#viewHost .parampanel')?.innerText.includes('Ctrl+Enter') ?? false };
    })()`);
    assert('参数面板具备键盘流提示（Ctrl+Enter 提交全部草稿）', /Ctrl\+Enter/.test(keyboardHint.title), keyboardHint.title);

    // 键盘流真实可用：编辑草稿 → Ctrl+Enter → 进入「已提交·待读回」（仍受写入门槛约束）
    const batchSubmit = await evaluate(`(async () => {
      const panel = document.querySelector('#viewHost .parampanel');
      const row = panel ? panel.querySelector('.pp-row[data-id]') : null;
      if (!row) return { ok: false, reason: 'no row' };
      const id = row.dataset.id;
      row.click();
      await new Promise((resolve) => setTimeout(resolve, 80));
      const input = panel.querySelector('input[data-draft-id="' + id + '"]');
      if (!input) return { ok: false, reason: 'no draft input' };
      input.value = '123.4';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 80));
      const pendingBefore = panel.querySelectorAll('.pp-st.brand').length;
      const list = panel.querySelector('[data-role="list"]');
      list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 150));
      const pendingAfter = panel.querySelectorAll('.pp-st.brand').length;
      const activity = panel.querySelector('[data-role="footerActivity"]')?.textContent?.trim() ?? '';
      return { ok: true, id, pendingBefore, pendingAfter, activity };
    })()`);
    assert('参数键盘流：Ctrl+Enter 提交草稿并进入待读回', batchSubmit.ok === true && batchSubmit.pendingAfter > batchSubmit.pendingBefore, JSON.stringify(batchSubmit));

    // 草稿校验：越界被夹取、非法被忽略，两者都给可见原因（不只静默回弹）
    const draftValidation = await evaluate(`(async () => {
      const panel = document.querySelector('#viewHost .parampanel');
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const ids = [...panel.querySelectorAll('.pp-row[data-id]')].map((row) => row.dataset.id);
      let rowId = null;
      let input = null;
      // 选一个同时有 min/max 的参数行（部分行只有单边范围，无法验证夹取）
      for (const id of ids.slice(0, 8)) {
        let candidate = panel.querySelector('input[data-draft-id="' + id + '"]');
        if (!candidate) {
          panel.querySelector('.pp-row[data-id="' + id + '"]')?.click();
          await wait(150);
          candidate = panel.querySelector('input[data-draft-id="' + id + '"]');
        }
        if (candidate && candidate.hasAttribute('min') && candidate.hasAttribute('max')) {
          rowId = id;
          input = candidate;
          break;
        }
        if (candidate) {
          panel.querySelector('.pp-row[data-id="' + id + '"]')?.click();
          await wait(110);
        }
      }
      if (!input) return { error: 'no min/max row' };
      input.value = String(Number(input.max) + 1000);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(200);
      const clampedHint = panel.querySelector('.pp-drafthint');
      const clampedText = clampedHint ? clampedHint.textContent : '';
      const clampedValue = panel.querySelector('input[data-draft-id="' + rowId + '"]')?.value || '';
      const input2 = panel.querySelector('input[data-draft-id="' + rowId + '"]');
      input2.value = 'abc';
      input2.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(200);
      const invalidText = (panel.querySelector('.pp-drafthint') || {}).textContent || '';
      panel.querySelector('[data-role="discardDrafts"]')?.click();
      await wait(180);
      panel.querySelector('.pp-row[data-id="' + rowId + '"]')?.click();
      await wait(180);
      return {
        rowId,
        clampedText,
        clampedValue,
        invalidText,
        draftChipVisible: Boolean(panel.querySelector('.pp-draftchip:not([hidden])')),
      };
    })()`);
    assert('草稿校验：越界输入被夹取并给可见范围原因；非法输入被忽略并给可见原因', /范围|range|clamp/i.test(draftValidation.clampedText) && draftValidation.clampedValue !== '' && Number(draftValidation.clampedValue) < 1000000 && /非法|invalid/i.test(draftValidation.invalidText) && draftValidation.draftChipVisible === false, JSON.stringify(draftValidation));

    // 参数面板键盘："/" 聚焦搜索、Esc 清空搜索并恢复列表
    const paramsKeys = await evaluate(`(async () => {
      const panel = document.querySelector('#viewHost .parampanel');
      const search = panel.querySelector('[data-role="search"]');
      const tree = panel.querySelector('[data-role="tree"]');
      const firstGroup = tree.querySelector('button[data-group]');
      firstGroup.focus();
      firstGroup.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 90));
      const slashFocus = document.activeElement === search;
      search.value = 'bandwidth';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 130));
      const filtered = panel.querySelectorAll('.pp-row[data-id]').length;
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 130));
      const cleared = { value: search.value, rows: panel.querySelectorAll('.pp-row[data-id]').length };
      return { slashFocus, filtered, cleared };
    })()`);
    assert('参数面板键盘："/" 聚焦搜索，Esc 清空搜索并恢复列表', paramsKeys.slashFocus === true && paramsKeys.filtered > 0 && paramsKeys.filtered < 16 && paramsKeys.cleared.value === '' && paramsKeys.cleared.rows >= paramsKeys.filtered, JSON.stringify(paramsKeys));

    // 空态：参数搜索无结果时给明确空态（不显示虚构行）
    const paramsEmptySearch = await evaluate(`(async () => {
      const panel = document.querySelector('#viewHost .parampanel');
      const search = panel.querySelector('[data-role="search"]');
      search.value = 'zzzz-no-such-param';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 180));
      const list = panel.querySelector('[data-role="list"]');
      const text = list ? list.innerText : '';
      const rows = panel.querySelectorAll('.pp-row[data-id]').length;
      search.value = '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 180));
      return { text, rows, restored: panel.querySelectorAll('.pp-row[data-id]').length };
    })()`);
    assert('空态：参数搜索无结果时给明确空态（不显示虚构行）', paramsEmptySearch.rows === 0 && /无匹配|No matching/.test(paramsEmptySearch.text) && paramsEmptySearch.restored > 0, JSON.stringify(paramsEmptySearch));

    // 参数组树方向键（roving tabindex，与底部面板 chips 共用 core/roving）
    const treeKeys = await evaluate(`(async () => {
      const panel = document.querySelector('#viewHost .parampanel');
      const tree = panel.querySelector('[data-role="tree"]');
      const buttons = () => [...tree.querySelectorAll('button[data-group]')];
      const count = buttons().length;
      const before = buttons().findIndex((b) => b.getAttribute('aria-pressed') === 'true');
      buttons()[before].focus();
      tree.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 150));
      const after = buttons().findIndex((b) => b.getAttribute('aria-pressed') === 'true');
      const focused = document.activeElement === buttons()[after];
      const tabindexOk = buttons().filter((b) => b.tabIndex === 0).length === 1 && buttons()[after].tabIndex === 0;
      const rows = panel.querySelectorAll('.pp-row[data-id]').length;
      return { count, before, after, focused, tabindexOk, rows, label: buttons()[after]?.textContent?.trim() ?? '' };
    })()`);
    assert('参数组树方向键 roving：ArrowDown 选中下一组并聚焦（唯一 tabindex=0）', treeKeys.after === (treeKeys.before + 1) % treeKeys.count && treeKeys.focused === true && treeKeys.tabindexOk === true, JSON.stringify(treeKeys));

    // 草稿安全与可见性：未提交计数可见；收起/展开、切语言、开设备面板后草稿不丢、不误提交；放弃后计数消失
    const draftSafety = await evaluate(`(async () => {
      const panel = document.querySelector('#viewHost .parampanel');
      if (!panel) return { ok: false, reason: 'no panel' };
      if (panel.hidden) {
        panel.querySelector('[data-pmode="fixed"]').click();
        await new Promise((resolve) => setTimeout(resolve, 160));
      }
      // 组树键盘测试可能停在无已核对行的组；回到「全部」保证有行可编辑
      panel.querySelector('button[data-group="all"]')?.click();
      await new Promise((resolve) => setTimeout(resolve, 140));
      const row = panel.querySelector('.pp-row[data-id]');
      if (!row) return { ok: false, reason: 'no row' };
      const id = row.dataset.id;
      row.click();
      await new Promise((resolve) => setTimeout(resolve, 90));
      const input = panel.querySelector('input[data-draft-id="' + id + '"]');
      if (!input) return { ok: false, reason: 'no draft input' };
      input.value = '321.9';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 120));
      const draftValue = panel.querySelector('input[data-draft-id="' + id + '"]')?.value ?? null;
      const chip = panel.querySelector('[data-role="draftChip"]');
      const chipVisible = Boolean(chip) && chip.hidden === false;
      const chipText = chip ? chip.textContent : '';
      const pendingBefore = panel.querySelectorAll('.pp-st.brand').length;
      // 收起 → 展开
      panel.querySelector('[data-pmode="collapsed"]').click();
      await new Promise((resolve) => setTimeout(resolve, 160));
      panel.querySelector('[data-pmode="fixed"]').click();
      await new Promise((resolve) => setTimeout(resolve, 160));
      let afterToggle = null;
      for (let attempt = 0; attempt < 2 && afterToggle === null; attempt += 1) {
        panel.querySelector('.pp-row[data-id="' + id + '"]')?.click();
        await new Promise((resolve) => setTimeout(resolve, 110));
        afterToggle = panel.querySelector('input[data-draft-id="' + id + '"]')?.value ?? null;
      }
      // 切语言（en → zh）
      window.__falcon.i18n.setLang('en');
      await new Promise((resolve) => setTimeout(resolve, 160));
      const chipEn = panel.querySelector('[data-role="draftChip"]')?.textContent ?? '';
      window.__falcon.i18n.setLang('zh');
      await new Promise((resolve) => setTimeout(resolve, 160));
      // 打开/关闭设备面板
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 180));
      window.__falcon.closeDevicePanel();
      await new Promise((resolve) => setTimeout(resolve, 160));
      let afterDevice = null;
      for (let attempt = 0; attempt < 2 && afterDevice === null; attempt += 1) {
        panel.querySelector('.pp-row[data-id="' + id + '"]')?.click();
        await new Promise((resolve) => setTimeout(resolve, 110));
        afterDevice = panel.querySelector('input[data-draft-id="' + id + '"]')?.value ?? null;
      }
      const pendingAfter = panel.querySelectorAll('.pp-st.brand').length;
      return { ok: true, chipVisible, chipText, draftValue, afterToggle, chipEn, afterDevice, pendingBefore, pendingAfter };
    })()`);
    assert('草稿可见性：未提交草稿计数在面板头可见', draftSafety.ok === true && draftSafety.chipVisible === true && /未提交\s*\d+/.test(draftSafety.chipText), JSON.stringify(draftSafety));
    assert('草稿安全：收起/展开、切语言、开设备面板后不丢不误提交', draftSafety.draftValue !== null && draftSafety.afterToggle === draftSafety.draftValue && draftSafety.afterDevice === draftSafety.draftValue && /unsaved/.test(draftSafety.chipEn) && draftSafety.pendingAfter === draftSafety.pendingBefore, JSON.stringify(draftSafety));
    // 证据截图：面板头「未提交 N」计数可见（此时草稿仍在），随后放弃草稿验证计数消失
    await capture(cdp, 'workbench-draft-chip-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    const draftDiscard = await evaluate(`(async () => {
      const panel = document.querySelector('#viewHost .parampanel');
      panel.querySelector('[data-role="discardDrafts"]')?.click();
      await new Promise((resolve) => setTimeout(resolve, 160));
      const chip = panel.querySelector('[data-role="draftChip"]');
      return { hidden: Boolean(chip) && chip.hidden === true, text: chip ? chip.textContent : '' };
    })()`);
    assert('草稿放弃后：面板头计数消失、按钮回到无草稿态', draftDiscard.hidden === true && draftDiscard.text === '', JSON.stringify(draftDiscard));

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
    const compactDefault = await evaluate(`(() => {
      const panel = document.querySelector('#viewHost .parampanel');
      const stage = document.getElementById('viewHost');
      return { hidden: panel ? panel.hidden : null, noParams: stage.classList.contains('no-params') };
    })()`);
    assert('1280×800 默认收起参数面板（波形占宽，手动可展开）', compactDefault.hidden === true && compactDefault.noParams === true, JSON.stringify(compactDefault));
    await evaluate(`(() => { window.__falcon.session.commands.restartReplay(); const t = document.getElementById('toast'); if (t) t.hidden = true; window.__falcon.theme.set('light'); return true; })()`);
    await sleep(200);
    await capture(cdp, 'workbench-light-1280x800.png', { width: 1280, height: 800 }, 'light');
    // 英文文案更长：1280 下同样不允许工具栏横滚 / 轨道标题竖排
    const narrowEn = await evaluate(`(async () => {
      window.__falcon.i18n.setLang('en');
      await new Promise((resolve) => setTimeout(resolve, 300));
      const bar = document.querySelector('#viewHost .scopebar');
      const heads = [...document.querySelectorAll('#viewHost .track-head')];
      const headParts = heads.flatMap((h) => [...h.children].filter((el) => el.getClientRects().length > 0));
      const out = {
        barNoScroll: bar ? bar.scrollWidth <= bar.clientWidth + 1 : false,
        noVerticalWrap: headParts.every((el) => el.getBoundingClientRect().height <= 26 && el.getBoundingClientRect().width > 0),
        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
      window.__falcon.i18n.setLang('zh');
      await new Promise((resolve) => setTimeout(resolve, 260));
      return out;
    })()`);
    assert('1280×800 英文文案不溢出（工具栏不横滚、无竖排）', narrowEn.barNoScroll === true && narrowEn.noVerticalWrap === true && narrowEn.docOverflow === false, JSON.stringify(narrowEn));

    // 窄屏 × 深色 × 英文组合：设备面板只能覆盖（压挤禁用给原因）、底部覆盖/压挤、Esc 层级
    const narrowCombos = await evaluate(`(async () => {
      window.__falcon.theme.set('dark');
      window.__falcon.i18n.setLang('en');
      await new Promise((resolve) => setTimeout(resolve, 320));
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 280));
      const dp = document.querySelector('#devicePanel .dp-panel');
      const dpRect = dp.getBoundingClientRect();
      const dockBtn = document.querySelector('#devicePanel .dp-dock');
      const overlay = !document.body.classList.contains('dp-docked');
      const dpFits = dpRect.left >= 0 && dpRect.right <= window.innerWidth + 1;
      const dockDisabled = dockBtn ? dockBtn.disabled === true : false;
      const dockReason = dockBtn ? dockBtn.getAttribute('title') || '' : '';
      // 底部面板同时打开：设备面板覆盖式在上 → Esc 先关设备，再关底部
      window.__falcon.openBottomPanel('events');
      await new Promise((resolve) => setTimeout(resolve, 280));
      const bp = document.getElementById('bottomPanel');
      const bpRect = bp.getBoundingClientRect();
      const bpFits = bpRect.left >= 0 && bpRect.right <= window.innerWidth + 1 && Math.round(bpRect.height) === 240;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 260));
      const afterFirst = { device: window.__falcon.isDevicePanelOpen(), bottom: window.__falcon.isBottomPanelOpen() };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 260));
      const afterSecond = { device: window.__falcon.isDevicePanelOpen(), bottom: window.__falcon.isBottomPanelOpen() };
      // 1280 高度 800 ≥720：底部压挤可用
      window.__falcon.openBottomPanel('events');
      await new Promise((resolve) => setTimeout(resolve, 260));
      const squeezeBtn = document.querySelector('#bottomPanel .bp-dock');
      if (squeezeBtn && squeezeBtn.getAttribute('aria-pressed') !== 'true') squeezeBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 280));
      return {
        overlay,
        dpFits,
        dockDisabled,
        dockReason,
        bpFits,
        afterFirst,
        afterSecond,
        squeezed: document.body.classList.contains('bp-squeezed'),
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    })()`);
    await capture(cdp, 'workbench-en-dark-1280x800.png', { width: 1280, height: 800 }, 'dark');
    assert('窄屏组合：1280 设备面板仅覆盖（压挤禁用并给原因）、面板不溢出', narrowCombos.overlay === true && narrowCombos.dpFits === true && narrowCombos.dockDisabled === true && narrowCombos.dockReason.length > 0, JSON.stringify(narrowCombos));
    assert('窄屏组合：底部面板覆盖几何正确、Esc 先关设备再关底部', narrowCombos.bpFits === true && narrowCombos.afterFirst.device === false && narrowCombos.afterFirst.bottom === true && narrowCombos.afterSecond.device === false && narrowCombos.afterSecond.bottom === false, JSON.stringify(narrowCombos));
    assert('窄屏组合：深色英文下底部压挤可用且无水平溢出', narrowCombos.squeezed === true && narrowCombos.overflow === false, JSON.stringify({ squeezed: narrowCombos.squeezed, overflow: narrowCombos.overflow }));
    await evaluate(`(async () => {
      window.__falcon.closeBottomPanel();
      window.__falcon.theme.set('light');
      window.__falcon.i18n.setLang('zh');
      await new Promise((resolve) => setTimeout(resolve, 260));
      return true;
    })()`);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    // 视口回到 1440 后重建工作台：≥1366 默认固定分屏（B 基线），截图与断言都按参考尺寸
    await evaluate(`(() => { window.__falcon.switchView('workbench'); return true; })()`);
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const restoredLayout = await evaluate(`(() => {
      const panel = document.querySelector('#viewHost .parampanel');
      return { visible: Boolean(panel) && panel.hidden === false, noParams: document.getElementById('viewHost').classList.contains('no-params') };
    })()`);
    assert('1440×900 默认固定分屏（B 基线不受响应式影响）', restoredLayout.visible === true && restoredLayout.noParams === false, JSON.stringify(restoredLayout));

    // ── 状态转换稳定性：resize 释放压挤；语言/主题切换保留面板状态、查询与焦点 ──
    const dockedStart = await evaluate(`(async () => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 300));
      const dockBtn = document.querySelector('#devicePanel .dp-dock');
      if (dockBtn && dockBtn.getAttribute('aria-pressed') !== 'true') dockBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 320));
      return { docked: document.body.classList.contains('dp-docked'), open: window.__falcon.isDevicePanelOpen() };
    })()`);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(420);
    const dockedNarrow = await evaluate(`(() => ({
      docked: document.body.classList.contains('dp-docked'),
      open: window.__falcon.isDevicePanelOpen(),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      dockDisabled: Boolean(document.querySelector('#devicePanel .dp-dock')?.disabled),
    }))()`);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(420);
    const dockedBack = await evaluate(`(async () => {
      const result = { docked: document.body.classList.contains('dp-docked'), open: window.__falcon.isDevicePanelOpen() };
      window.__falcon.closeDevicePanel();
      await new Promise((resolve) => setTimeout(resolve, 240));
      // 语言切换：底部面板打开 + 搜索词 + 焦点应全部保留
      window.__falcon.openBottomPanel('events');
      await new Promise((resolve) => setTimeout(resolve, 300));
      const root = document.getElementById('bottomPanel');
      const search = root.querySelector('.bp-search');
      search.focus();
      search.value = 'stop';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
      window.__falcon.i18n.setLang('en');
      await new Promise((resolve) => setTimeout(resolve, 320));
      const afterEn = {
        open: window.__falcon.isBottomPanelOpen(),
        tab: root.querySelector('[aria-selected="true"]')?.dataset.tab ?? '',
        query: root.querySelector('.bp-search').value,
        focusInSearch: document.activeElement === root.querySelector('.bp-search'),
      };
      window.__falcon.i18n.setLang('zh');
      await new Promise((resolve) => setTimeout(resolve, 320));
      const afterZh = {
        open: window.__falcon.isBottomPanelOpen(),
        query: root.querySelector('.bp-search').value,
        focusInSearch: document.activeElement === root.querySelector('.bp-search'),
      };
      // 主题切换：面板状态保留
      window.__falcon.theme.set('dark');
      await new Promise((resolve) => setTimeout(resolve, 220));
      const dark = { open: window.__falcon.isBottomPanelOpen(), theme: document.documentElement.dataset.theme ?? '' };
      window.__falcon.theme.set('light');
      await new Promise((resolve) => setTimeout(resolve, 220));
      window.__falcon.closeBottomPanel();
      // 清掉本轮写入的布局偏好（deviceDock），避免影响后续"覆盖式默认"断言
      if (window.__falcon.prefs && typeof window.__falcon.prefs.clear === 'function') window.__falcon.prefs.clear();
      return { ...result, afterEn, afterZh, dark, closed: window.__falcon.isBottomPanelOpen() === false };
    })()`);
    assert('状态转换：1440 压挤 → 缩到 1280 自动释放为覆盖（面板保持打开、不溢出），回宽屏后不自动重新压挤', dockedStart.docked === true && dockedStart.open === true && dockedNarrow.docked === false && dockedNarrow.open === true && dockedNarrow.overflow === false && dockedNarrow.dockDisabled === true && dockedBack.docked === false && dockedBack.open === true, JSON.stringify({ dockedStart, dockedNarrow, dockedBack: { docked: dockedBack.docked, open: dockedBack.open } }));
    assert('状态转换：语言切换保留底部面板打开、页签与搜索词，焦点仍在搜索框', dockedBack.afterEn.open === true && dockedBack.afterEn.tab === 'events' && dockedBack.afterEn.query === 'stop' && dockedBack.afterEn.focusInSearch === true && dockedBack.afterZh.open === true && dockedBack.afterZh.query === 'stop' && dockedBack.afterZh.focusInSearch === true, JSON.stringify({ afterEn: dockedBack.afterEn, afterZh: dockedBack.afterZh }));
    assert('状态转换：主题切换保留底部面板状态，切换后仍可关闭', dockedBack.dark.open === true && dockedBack.dark.theme === 'dark' && dockedBack.closed === true, JSON.stringify({ dark: dockedBack.dark, closed: dockedBack.closed }));

    // ── 英文布局回归（长文案不溢出/不截断）+ 英文/深色证据截图 ──────────────
    await evaluate(`window.__falcon.i18n.setLang('en')`);
    await sleep(300);
    const enWorkbench = await evaluate(`(() => {
      const clipped = (root, selector) => {
        if (!root) return ['no-root'];
        return [...root.querySelectorAll(selector)]
          .filter((el) => !el.classList.contains('sr-only'))
          .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
          .map((el) => (typeof el.className === 'string' && el.className ? el.className.split(' ')[0] : el.tagName) + ':' + el.textContent.trim().slice(0, 16));
      };
      const bar = document.querySelector('#viewHost .scopebar');
      const status = document.getElementById('statusBar');
      const panel = document.querySelector('#viewHost .parampanel');
      return {
        barOverflow: bar ? bar.scrollWidth > bar.clientWidth + 1 : true,
        statusOverflow: status ? status.scrollWidth > status.clientWidth + 1 : true,
        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        barClipped: clipped(bar, 'button, .seg button'),
        statusClipped: clipped(status, 'span, button'),
        paramsHeaderClipped: clipped(panel, '.pp-h > *'),
        treeClipped: clipped(panel, '.pp-g'),
        treeHeights: panel ? [...panel.querySelectorAll('.pp-g')].map((el) => Math.round(el.getBoundingClientRect().height)) : [],
        statusClipped: clipped(panel, '.pp-st'),
      };
    })()`);
    assert('英文工作台：工具栏/状态栏/参数头不溢出、无截断', enWorkbench.barOverflow === false && enWorkbench.statusOverflow === false && enWorkbench.docOverflow === false && enWorkbench.barClipped.length === 0 && enWorkbench.statusClipped.length === 0 && enWorkbench.paramsHeaderClipped.length === 0 && enWorkbench.treeClipped.length === 0, JSON.stringify(enWorkbench));
    assert('英文参数面板：组树两行内不重叠、状态列不截断', enWorkbench.treeHeights.length > 0 && enWorkbench.treeHeights.every((h) => h > 0 && h <= 44) && enWorkbench.statusClipped.length === 0, JSON.stringify({ treeHeights: enWorkbench.treeHeights, statusClipped: enWorkbench.statusClipped }));
    await capture(cdp, 'workbench-en-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    const enDevice = await evaluate(`(async () => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 280));
      const dp = document.querySelector('#devicePanel .dp-panel');
      const head = dp ? dp.querySelector('.dp-h') : null;
      return {
        panelOverflow: dp ? dp.scrollWidth > dp.clientWidth + 2 : true,
        headerOverflow: head ? head.scrollWidth > head.clientWidth + 2 : true,
        title: head ? head.textContent.trim().slice(0, 48) : '',
      };
    })()`);
    assert('英文设备面板：面板与头部不横向溢出', enDevice.panelOverflow === false && enDevice.headerOverflow === false, JSON.stringify(enDevice));
    await capture(cdp, 'device-panel-en-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await evaluate(`window.__falcon.closeDevicePanel()`);
    await sleep(200);
    const enBottom = await evaluate(`(async () => {
      window.__falcon.openBottomPanel('events');
      await new Promise((resolve) => setTimeout(resolve, 260));
      const root = document.getElementById('bottomPanel');
      const tabs = root.querySelector('[role="tablist"]');
      const filter = root.querySelector('.bp-filter');
      const tabClipped = tabs ? [...tabs.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 2).length : -1;
      return {
        panelOverflow: root.scrollWidth > root.clientWidth + 2,
        filterOverflow: filter ? filter.scrollWidth > filter.clientWidth + 2 : true,
        tabClipped,
      };
    })()`);
    assert('英文底部面板：面板/筛选行不横向溢出、页签不截断', enBottom.panelOverflow === false && enBottom.filterOverflow === false && enBottom.tabClipped === 0, JSON.stringify(enBottom));
    await capture(cdp, 'bottom-panel-events-en-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await evaluate(`window.__falcon.closeBottomPanel()`);
    await sleep(180);
    // 深色设备面板证据（现有深色证据只覆盖工作台/底部面板）
    await evaluate(`window.__falcon.theme.set('dark')`);
    await evaluate(`window.__falcon.openDevicePanel(document.getElementById('devChip'))`);
    await sleep(300);
    await capture(cdp, 'device-panel-dark-1440x900.png', { width: 1440, height: 900 }, 'dark');
    await evaluate(`window.__falcon.closeDevicePanel()`);
    await evaluate(`window.__falcon.theme.set('light')`);
    await evaluate(`window.__falcon.i18n.setLang('zh')`);
    await sleep(300);

    // ── i18n 文本一致性：词典全量审计（单位间距/英文 CJK/术语唯一）+ 渲染抽检 ──
    const dictEntries = await evaluate(`window.__falcon.i18n.entries()`);
    const i18nAudit = auditI18n(dictEntries);
    assert('i18n 词典：单位间距统一、英文无 CJK、同一概念中文术语唯一', i18nAudit.units.length === 0 && i18nAudit.cjk.length === 0 && i18nAudit.terms.length === 0, JSON.stringify(i18nAudit).slice(0, 1500));
    const renderedEn = await evaluate(`(async () => {
      window.__falcon.i18n.setLang('en');
      await new Promise((resolve) => setTimeout(resolve, 320));
      return { text: document.body.innerText, lang: document.documentElement.lang };
    })()`);
    const renderedZh = await evaluate(`(async () => {
      window.__falcon.i18n.setLang('zh');
      await new Promise((resolve) => setTimeout(resolve, 320));
      return { text: document.body.innerText, lang: document.documentElement.lang };
    })()`);
    assert('i18n 渲染：英文界面无中文残留、中文界面无 undefined/NaN/占位符', renderedEn.lang === 'en' && !/[\u4e00-\u9fff]/.test(renderedEn.text) && renderedZh.lang === 'zh-CN' && !/undefined|NaN|\{[a-zA-Z]+\}/.test(renderedZh.text), JSON.stringify({ enCjk: (renderedEn.text.match(/[\u4e00-\u9fff]+/g) || []).slice(0, 6), zhBad: (renderedZh.text.match(/undefined|NaN|\{[a-zA-Z]+\}/g) || []).slice(0, 6) }));

    // ── 可访问性：状态迁移播报 / 焦点可见 / 减少动效 ──────────────────────
    const a11y = await evaluate(`(async () => {
      const sr = document.getElementById('srStatus');
      const live = {
        exists: Boolean(sr),
        role: sr ? sr.getAttribute('role') : '',
        ariaLive: sr ? sr.getAttribute('aria-live') : '',
        atomic: sr ? sr.getAttribute('aria-atomic') : '',
        statusBarLive: document.getElementById('statusBar').getAttribute('aria-live'),
      };
      window.__falcon.session.commands.setRecording(true);
      await new Promise((resolve) => setTimeout(resolve, 280));
      const recStart = sr.textContent;
      await new Promise((resolve) => setTimeout(resolve, 700));
      const idleTicks = sr.textContent;
      window.__falcon.session.commands.setRecording(false);
      await new Promise((resolve) => setTimeout(resolve, 340));
      const recStop = sr.textContent;
      const btn = document.querySelector('#viewHost .scopebar .tbtn');
      btn.focus();
      const cs = getComputedStyle(btn);
      const focusRing = { width: cs.outlineWidth, style: cs.outlineStyle };
      btn.blur();
      return { live, recStart, idleTicks, recStop, focusRing };
    })()`);
    assert('屏幕阅读器：状态区 role=status/polite/atomic，记录开始与结束有播报、空闲刷新不刷屏', a11y.live.exists === true && a11y.live.role === 'status' && a11y.live.ariaLive === 'polite' && a11y.live.atomic === 'true' && a11y.live.statusBarLive === null && /记录|Record/.test(a11y.recStart) && a11y.idleTicks === a11y.recStart && a11y.recStop !== a11y.recStart && /记录|Record/.test(a11y.recStop), JSON.stringify(a11y));
    assert('键盘焦点可见：工具栏按钮 focus-visible 有 ≥2px 实线轮廓', a11y.focusRing.style === 'solid' && parseFloat(a11y.focusRing.width) >= 2, JSON.stringify(a11y.focusRing));

    // 减少动效（prefers-reduced-motion: reduce）：面板动画与按钮过渡都关闭
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const reduced = await evaluate(`(async () => {
      window.__falcon.openBottomPanel('events');
      await new Promise((resolve) => setTimeout(resolve, 280));
      const panel = document.getElementById('bottomPanel');
      const tbtn = document.querySelector('#viewHost .scopebar .tbtn');
      const panelAnim = getComputedStyle(panel).animationName;
      const tbtnTransition = getComputedStyle(tbtn).transitionDuration;
      window.__falcon.closeBottomPanel();
      return { panelAnim, tbtnTransition };
    })()`);
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    assert('减少动效：reduced-motion 下面板动画与按钮过渡均关闭', reduced.panelAnim === 'none' && (reduced.tbtnTransition === '0s' || /^0s/.test(reduced.tbtnTransition)), JSON.stringify(reduced));

    // ── 对比度审计：浅/深主题的文本与图形 token 达 WCAG 阈值 ────────────────
    const tokenLight = await evaluate(`(() => {
      const read = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      const brandText = document.querySelector('#viewHost .pp-st.brand');
      return {
        tokens: Object.fromEntries(['--canvas','--surface','--muted','--text','--text2','--brand','--brand-text','--ok','--ok-text','--warn','--danger','--t1','--t2','--t3'].map((name) => [name, read(name)])),
        appliedBrandText: brandText ? getComputedStyle(brandText).color : '',
      };
    })()`);
    await evaluate(`window.__falcon.theme.set('dark')`);
    await sleep(180);
    const tokenDark = await evaluate(`(() => {
      const read = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return Object.fromEntries(['--canvas','--surface','--muted','--text','--text2','--brand','--brand-text','--ok','--ok-text','--warn','--danger','--t1','--t2','--t3'].map((name) => [name, read(name)]));
    })()`);
    await evaluate(`window.__falcon.theme.set('light')`);
    await sleep(180);
    const contrastChecks = (tokens, themeName) => {
      const rows = [
        ['text/canvas', '--text', '--canvas', 7],
        ['text2/canvas', '--text2', '--canvas', 4.5],
        ['brand-text/surface', '--brand-text', '--surface', 4.5],
        ['brand-text/canvas', '--brand-text', '--canvas', 4.5],
        ['ok-text/surface', '--ok-text', '--surface', 4.5],
        ['warn/surface', '--warn', '--surface', 4.5],
        ['danger/surface', '--danger', '--surface', 4.5],
        ['t1/surface', '--t1', '--surface', 3],
        ['t2/surface', '--t2', '--surface', 3],
        ['t3/surface', '--t3', '--surface', 3],
      ];
      return rows
        .map(([label, fgVar, bgVar, min]) => ({ label: `${themeName}:${label}`, ratio: contrastRatio(tokens[fgVar], tokens[bgVar]), min }))
        .filter((row) => !(row.ratio >= row.min));
    };
    const contrastFailures = [...contrastChecks(tokenLight.tokens, 'light'), ...contrastChecks(tokenDark, 'dark')];
    assert('对比度：浅/深主题文本与图形 token 达 WCAG 阈值（文本 4.5 / 图形 3.0）', contrastFailures.length === 0, JSON.stringify(contrastFailures));
    const appliedColor = parseColor(tokenLight.appliedBrandText);
    const brandTextToken = parseColor(tokenLight.tokens['--brand-text']);
    assert('对比度：品牌强调文字实际使用 --brand-text（而非低对比填充色）', Boolean(appliedColor && brandTextToken) && Math.abs(appliedColor.r - brandTextToken.r) < 0.01 && Math.abs(appliedColor.g - brandTextToken.g) < 0.01 && Math.abs(appliedColor.b - brandTextToken.b) < 0.01, JSON.stringify({ applied: tokenLight.appliedBrandText, token: tokenLight.tokens['--brand-text'] }));

    // 高对比度模式（Windows forced-colors）：颜色被压平时圆点补边框、选中态补轮廓
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    await sleep(180);
    const forcedColors = await evaluate(`(() => {
      const dot = document.querySelector('#viewHost .pp-st i');
      const selected = document.querySelector('#viewHost [aria-pressed="true"]');
      const dotCs = dot ? getComputedStyle(dot) : null;
      const selCs = selected ? getComputedStyle(selected) : null;
      return {
        matched: window.matchMedia('(forced-colors: active)').matches,
        dotBorder: dotCs ? dotCs.borderTopStyle + ' ' + dotCs.borderTopWidth : '',
        selectedOutline: selCs ? selCs.outlineStyle + ' ' + selCs.outlineWidth : '',
      };
    })()`);
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    await sleep(120);
    const dotWidth = Number((forcedColors.dotBorder.split(' ')[1] || '0').replace('px', ''));
    const selWidth = Number((forcedColors.selectedOutline.split(' ')[1] || '0').replace('px', ''));
    assert('高对比度模式：forced-colors 生效时圆点有边框、选中态有轮廓（颜色不是唯一载体）', forcedColors.matched === true && /solid/.test(forcedColors.dotBorder) && dotWidth >= 1 && /solid/.test(forcedColors.selectedOutline) && selWidth >= 2, JSON.stringify(forcedColors));

    // ── 焦点管理：无正 tabindex / 设备面板焦点陷阱 / 参数面板收起焦点救援 ──
    const focusAudit = await evaluate(`(() => {
      const positive = [...document.querySelectorAll('[tabindex]')].filter((el) => Number(el.getAttribute('tabindex')) > 0).length;
      const focusables = document.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])').length;
      return { positive, focusables };
    })()`);
    assert('焦点管理：无正 tabindex（Tab 顺序即 DOM 顺序）且可聚焦元素充足', focusAudit.positive === 0 && focusAudit.focusables > 50, JSON.stringify(focusAudit));
    const trap = await evaluate(`(async () => {
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 280));
      const panel = document.getElementById('devicePanel');
      const list = () => [...panel.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.getClientRects().length > 0);
      const focusables = list();
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const openedFocus = document.activeElement === panel.querySelector('[data-ref="closeBtn"]');
      last.focus();
      return { count: focusables.length, openedFocus };
    })()`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await sleep(180);
    const trapWrap = await evaluate(`(() => {
      const panel = document.getElementById('devicePanel');
      const list = () => [...panel.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.getClientRects().length > 0);
      return { wrapped: document.activeElement === list()[0] };
    })()`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
    await sleep(180);
    const trapShift = await evaluate(`(() => {
      const panel = document.getElementById('devicePanel');
      const list = () => [...panel.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.getClientRects().length > 0);
      const items = list();
      return { wrappedBack: document.activeElement === items[items.length - 1] };
    })()`);
    assert('设备面板焦点陷阱：打开聚焦首个控件、Tab 从末尾回首个、Shift+Tab 从首个回末尾', trap.openedFocus === true && trapWrap.wrapped === true && trapShift.wrappedBack === true, JSON.stringify({ trap, trapWrap, trapShift }));
    const focusRescue = await evaluate(`(async () => {
      window.__falcon.closeDevicePanel();
      await new Promise((resolve) => setTimeout(resolve, 220));
      const panel = document.querySelector('#viewHost .parampanel');
      const row = panel.querySelector('.pp-row[data-id]');
      row.focus();
      const insideBefore = panel.contains(document.activeElement);
      panel.querySelector('[data-pmode="collapsed"]').click();
      await new Promise((resolve) => setTimeout(resolve, 260));
      const active = document.activeElement;
      const rescued = Boolean(active) && !panel.contains(active) && Boolean(active.closest('#viewHost .scopebar'));
      const paramsCollapsed = document.getElementById('viewHost').classList.contains('no-params');
      panel.querySelector('[data-pmode="fixed"]').click();
      await new Promise((resolve) => setTimeout(resolve, 240));
      return { insideBefore, rescued, paramsCollapsed };
    })()`);
    assert('参数面板收起：焦点从面板内移到工具栏「参数」按钮（不丢焦点）', focusRescue.insideBefore === true && focusRescue.paramsCollapsed === true && focusRescue.rescued === true, JSON.stringify(focusRescue));

    // ── 用户旅程闭环：连接 → 使能 → 记录 → 停止 → 断开 → 重连（不自动恢复使能） ──
    const journey = await evaluate(`(async () => {
      const session = window.__falcon.session;
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      session.commands.disconnect();
      await wait(300);
      session.commands.connect();
      await wait(950);
      session.commands.restartReplay();
      await wait(180);
      session.commands.setEnabled(true);
      await wait(240);
      const enabled = session.getState().control.enabled;
      session.commands.setRecording(true);
      await wait(460);
      const recStatus = session.getState().recording.status;
      const recOnChip = Boolean(document.querySelector('#statusBar .sit.rec-on'));
      session.commands.setRecording(false);
      await wait(340);
      const lastRec = session.recordings.list().at(-1);
      const stopStatus = session.getState().recording.status;
      session.commands.disconnect();
      await wait(300);
      const scope = document.querySelector('#viewHost .scope');
      const stale = Boolean(scope?.classList.contains('is-stale'));
      session.commands.connect();
      await wait(950);
      const afterReconnect = {
        enabled: session.getState().control.enabled,
        transport: session.getState().transport.status,
        stale: Boolean(scope?.classList.contains('is-stale')),
      };
      return {
        enabled,
        recStatus,
        recOnChip,
        stopStatus,
        written: lastRec ? lastRec.written : null,
        recSamples: lastRec ? lastRec.samples : 0,
        stale,
        afterReconnect,
      };
    })()`);
    assert('用户旅程：连接→使能→记录→停止→断开→重连状态闭环，且重连不自动恢复使能', journey.enabled === true && journey.recStatus === 'recording' && journey.recOnChip === true && journey.stopStatus === 'idle' && journey.written === false && journey.recSamples > 0 && journey.stale === true && journey.afterReconnect.enabled === false && journey.afterReconnect.transport === 'open' && journey.afterReconnect.stale === false, JSON.stringify(journey));

    // ── 波形交互性能预算：平移/缩放/游标/图例渲染耗时 + DOM 有界 ────────────
    const perf = await evaluate(`(async () => {
      window.__falcon.session.commands.restartReplay();
      await new Promise((resolve) => setTimeout(resolve, 240));
      const svg = document.querySelector('#viewHost .tracksvg');
      const legend = document.querySelector('#viewHost .lgd');
      const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const timeOnce = async (fn) => {
        const start = performance.now();
        fn();
        await nextFrame();
        return performance.now() - start;
      };
      const pans = [];
      for (let i = 0; i < 10; i += 1) {
        pans.push(await timeOnce(() => svg.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))));
      }
      const zooms = [];
      for (let i = 0; i < 5; i += 1) {
        zooms.push(await timeOnce(() => svg.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true, cancelable: true }))));
      }
      const cursors = [];
      for (let i = 0; i < 5; i += 1) {
        cursors.push(await timeOnce(() => svg.dispatchEvent(new KeyboardEvent('keydown', { key: ']', bubbles: true, cancelable: true }))));
      }
      const legendTimes = [];
      for (let i = 0; i < 3; i += 1) legendTimes.push(await timeOnce(() => legend.click()));
      legend.click(); // 复原图例（3 次切换后隐藏 → 第 4 次恢复）
      svg.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true, cancelable: true }));
      await nextFrame();
      const paths = [...document.querySelectorAll('#viewHost .tracks svg path')];
      const stats = {
        paths: paths.filter((node) => (node.getAttribute('d') || '').length > 20).length,
        pathChars: paths.reduce((sum, node) => sum + (node.getAttribute('d') || '').length, 0),
        ticks: document.querySelectorAll('#viewHost .tracks .tick').length,
      };
      const max = (list) => Math.max(...list);
      return {
        pans,
        zooms,
        cursors,
        legendTimes,
        stats,
        maxPan: max(pans),
        sumPan: pans.reduce((sum, value) => sum + value, 0),
        maxZoom: max(zooms),
        maxCursor: max(cursors),
        maxLegend: max(legendTimes),
      };
    })()`);
    assert('性能：波形平移单次渲染 <120ms、10 次合计 <900ms', perf.maxPan < 120 && perf.sumPan < 900, JSON.stringify({ maxPan: Math.round(perf.maxPan), sumPan: Math.round(perf.sumPan) }));
    assert('性能：缩放/游标/图例切换单次渲染 <140ms', perf.maxZoom < 140 && perf.maxCursor < 140 && perf.maxLegend < 140, JSON.stringify({ maxZoom: Math.round(perf.maxZoom), maxCursor: Math.round(perf.maxCursor), maxLegend: Math.round(perf.maxLegend) }));
    assert('性能：波形 DOM 有界（路径 ≤40、路径总长 <3MB、刻度 ≤200）', perf.stats.paths <= 40 && perf.stats.pathChars < 3000000 && perf.stats.ticks <= 200, JSON.stringify(perf.stats));

    // ── 高频切换稳定性：视图/主题/语言各 10 次，不泄漏 DOM、不重置会话 ──────
    const churn = await evaluate(`(async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const snapshot = () => ({
        tracks: document.querySelectorAll('#viewHost .tracks .track').length,
        paths: document.querySelectorAll('#viewHost .tracks svg path').length,
        statusbars: document.querySelectorAll('#statusBar').length,
        toastNodes: document.querySelectorAll('.toast').length,
        events: window.__falcon.session.events.list().length,
        transport: window.__falcon.session.getState().transport.status,
      });
      const baseline = snapshot();
      for (let i = 0; i < 10; i += 1) {
        window.__falcon.switchView('calibration');
        await wait(40);
        window.__falcon.switchView('workbench');
        await wait(40);
      }
      for (let i = 0; i < 10; i += 1) {
        window.__falcon.theme.set(i % 2 === 0 ? 'dark' : 'light');
        await wait(20);
      }
      for (let i = 0; i < 10; i += 1) {
        window.__falcon.i18n.setLang(i % 2 === 0 ? 'en' : 'zh');
        await wait(20);
      }
      window.__falcon.theme.set('light');
      window.__falcon.i18n.setLang('zh');
      await wait(320);
      return {
        baseline,
        after: snapshot(),
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        paramsVisible: (() => {
          const panel = document.querySelector('#viewHost .parampanel');
          return Boolean(panel) && panel.hidden === false;
        })(),
      };
    })()`);
    assert('高频切换 10 次视图/主题/语言：波形 DOM 不泄漏（3 轨、路径有界、单状态栏/toast），页面不溢出', churn.after.tracks === 3 && churn.after.paths <= 40 && churn.after.statusbars === 1 && churn.after.toastNodes === 1 && churn.overflow === false && churn.paramsVisible === true, JSON.stringify({ baseline: churn.baseline, after: churn.after, overflow: churn.overflow }));
    assert('高频切换不重置会话：传输保持打开、事件流未清零', churn.after.transport === 'open' && churn.after.events >= churn.baseline.events, JSON.stringify({ baselineEvents: churn.baseline.events, afterEvents: churn.after.events, transport: churn.after.transport }));

    // ── 截图（真实 headless 渲染；先复位 Mock 回放播放头，避免长测试跑到缓冲区末尾） ─
    await evaluate(`(() => { window.__falcon.session.commands.restartReplay(); const t = document.getElementById('toast'); if (t) t.hidden = true; window.__falcon.theme.set('light'); return true; })()`);
    await sleep(250);
    await capture(cdp, 'workbench-light-1440x900.png', { width: 1440, height: 900 }, 'light');
    await evaluate(`window.__falcon.theme.set('dark')`);
    await sleep(200);
    await capture(cdp, 'workbench-dark-1440x900.png', { width: 1440, height: 900 }, 'dark');
    await evaluate(`window.__falcon.theme.set('light')`);

    // ── 偏好持久化（布局/视图偏好跨会话记住；不存设备事实）──────────────
    await evaluate(`(async () => {
      // 从已知状态开始：清空偏好并重建工作台（固定分屏）
      window.__falcon.prefs.clear();
      window.__falcon.switchView('workbench');
      await new Promise((resolve) => setTimeout(resolve, 120));
      // 参数面板：用户选择收起
      window.__falcon.bus.emit('params:toggle');
      // 设备面板：压挤
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 160));
      const dockBtn = document.querySelector('#devicePanel .dp-dock');
      if (dockBtn) dockBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 160));
      window.__falcon.closeDevicePanel();
      // 底部面板：记录页签 + 压挤
      window.__falcon.openBottomPanel('records');
      await new Promise((resolve) => setTimeout(resolve, 200));
      const squeezeBtn = document.querySelector('#bottomPanel .bp-dock');
      const beforeClick = { open: window.__falcon.isBottomPanelOpen(), prefs: window.__falcon.prefs.all(), tab: document.querySelector('#bottomPanel [aria-selected="true"]')?.dataset.tab ?? '' };
      if (squeezeBtn) squeezeBtn.click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const afterClick = { prefs: window.__falcon.prefs.all(), squeezed: document.body.classList.contains('bp-squeezed') };
      window.__falcon.closeBottomPanel();
      return { beforeClick, afterClick };
    })()`);
    await cdp.send('Page.reload', { ignoreCache: false });
    await waitFor(async () => evaluate('Boolean(window.__falcon && window.__falcon.ready)'), {
      label: 'app ready after reload',
      timeoutMs: 20000,
    });
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const persisted = await evaluate(`(async () => {
      const stage = document.getElementById('viewHost');
      const prefsBefore = window.__falcon.prefs.all();
      const paramsCollapsed = stage.classList.contains('no-params');
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 220));
      const deviceDocked = document.body.classList.contains('dp-docked');
      window.__falcon.closeDevicePanel();
      window.__falcon.openBottomPanel();
      await new Promise((resolve) => setTimeout(resolve, 240));
      const bottomSqueezed = document.body.classList.contains('bp-squeezed');
      const activeTab = document.querySelector('#bottomPanel [data-tab][aria-selected="true"]')?.dataset.tab ?? '';
      window.__falcon.closeBottomPanel();
      return { paramsCollapsed, deviceDocked, bottomSqueezed, activeTab, prefsBefore, prefs: window.__falcon.prefs.all() };
    })()`);
    assert('偏好持久化：重载后恢复参数面板收起', persisted.paramsCollapsed === true, JSON.stringify(persisted));
    assert('偏好持久化：重载后设备压挤 / 底部压挤 + 记录页签恢复', persisted.deviceDocked === true && persisted.bottomSqueezed === true && persisted.activeTab === 'records', JSON.stringify(persisted));
    await evaluate(`(() => { window.__falcon.prefs.clear(); window.__falcon.switchView('workbench'); return true; })()`);
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const clearedPrefs = await evaluate(`(() => ({
      noParams: document.getElementById('viewHost').classList.contains('no-params'),
      docked: document.body.classList.contains('dp-docked'),
      squeezed: document.body.classList.contains('bp-squeezed'),
    }))()`);
    assert('清除偏好后回到默认布局（无全局布局类残留）', clearedPrefs.noParams === false && clearedPrefs.docked === false && clearedPrefs.squeezed === false, JSON.stringify(clearedPrefs));

    // ── 偏好矩阵：显式改回默认值后重载仍按最后选择；窄屏响应式优先；损坏/非法存储退化 ──
    const setMatrix = await evaluate(`(async () => {
      window.__falcon.switchView('workbench');
      await new Promise((resolve) => setTimeout(resolve, 120));
      // 先显式设成"非默认"组合
      if (!document.getElementById('viewHost').classList.contains('no-params')) window.__falcon.bus.emit('params:toggle');
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 180));
      const dockOn = document.querySelector('#devicePanel .dp-dock');
      if (dockOn && dockOn.getAttribute('aria-pressed') !== 'true') dockOn.click();
      await new Promise((resolve) => setTimeout(resolve, 160));
      window.__falcon.closeDevicePanel();
      window.__falcon.openBottomPanel('records');
      await new Promise((resolve) => setTimeout(resolve, 200));
      const sqOn = document.querySelector('#bottomPanel .bp-dock');
      if (sqOn && sqOn.getAttribute('aria-pressed') !== 'true') sqOn.click();
      await new Promise((resolve) => setTimeout(resolve, 160));
      const nonDefault = window.__falcon.prefs.all();
      // 再显式改回默认组合（用户最后一次选择应被记住）
      if (document.getElementById('viewHost').classList.contains('no-params')) window.__falcon.bus.emit('params:toggle');
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 180));
      const dockOff = document.querySelector('#devicePanel .dp-dock');
      if (dockOff && dockOff.getAttribute('aria-pressed') === 'true') dockOff.click();
      await new Promise((resolve) => setTimeout(resolve, 160));
      window.__falcon.closeDevicePanel();
      const sqOff = document.querySelector('#bottomPanel .bp-dock');
      if (sqOff && sqOff.getAttribute('aria-pressed') === 'true') sqOff.click();
      await new Promise((resolve) => setTimeout(resolve, 160));
      window.__falcon.closeBottomPanel();
      window.__falcon.openBottomPanel('events');
      await new Promise((resolve) => setTimeout(resolve, 200));
      window.__falcon.closeBottomPanel();
      return { nonDefault, defaults: window.__falcon.prefs.all() };
    })()`);
    assert('偏好矩阵：显式设置四类偏好并改回默认（记录最后选择）', setMatrix.nonDefault.paramsMode === 'collapsed' && setMatrix.nonDefault.deviceDock === true && setMatrix.nonDefault.bottomSqueeze === true && setMatrix.nonDefault.bottomTab === 'records' && setMatrix.defaults.paramsMode === 'fixed' && setMatrix.defaults.deviceDock === false && setMatrix.defaults.bottomSqueeze === false && setMatrix.defaults.bottomTab === 'events', JSON.stringify(setMatrix));
    await cdp.send('Page.reload', { ignoreCache: false });
    await waitFor(async () => evaluate('Boolean(window.__falcon && window.__falcon.ready)'), { label: 'app ready after matrix reload', timeoutMs: 20000 });
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const matrixRestored = await evaluate(`(async () => {
      const stage = document.getElementById('viewHost');
      const paramsFixed = !stage.classList.contains('no-params');
      window.__falcon.openDevicePanel(document.getElementById('devChip'));
      await new Promise((resolve) => setTimeout(resolve, 220));
      const deviceOverlay = !document.body.classList.contains('dp-docked');
      window.__falcon.closeDevicePanel();
      window.__falcon.openBottomPanel();
      await new Promise((resolve) => setTimeout(resolve, 240));
      const notSqueezed = !document.body.classList.contains('bp-squeezed');
      const tab = document.querySelector('#bottomPanel [data-tab][aria-selected="true"]')?.dataset.tab ?? '';
      window.__falcon.closeBottomPanel();
      return { paramsFixed, deviceOverlay, notSqueezed, tab, prefs: window.__falcon.prefs.all() };
    })()`);
    assert('偏好矩阵：重载后按最后选择恢复（固定分屏 / 覆盖 / 不压挤 / 事件页签）', matrixRestored.paramsFixed === true && matrixRestored.deviceOverlay === true && matrixRestored.notSqueezed === true && matrixRestored.tab === 'events', JSON.stringify(matrixRestored));

    // 窄屏：响应式默认优先于记忆（<1366 参数面板一律收起，且不覆盖用户偏好）
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.reload', { ignoreCache: false });
    await waitFor(async () => evaluate('Boolean(window.__falcon && window.__falcon.ready)'), { label: 'app ready at 1280', timeoutMs: 20000 });
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const narrowPrefs = await evaluate(`(() => ({
      collapsed: document.getElementById('viewHost').classList.contains('no-params'),
      paramsMode: window.__falcon.prefs.all().paramsMode,
    }))()`);
    assert('偏好×响应式：1280 重载后参数面板按响应式收起，偏好仍保留 fixed', narrowPrefs.collapsed === true && narrowPrefs.paramsMode === 'fixed', JSON.stringify(narrowPrefs));
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.reload', { ignoreCache: false });
    await waitFor(async () => evaluate('Boolean(window.__falcon && window.__falcon.ready)'), { label: 'app ready back at 1440', timeoutMs: 20000 });
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const widePrefs = await evaluate(`(() => ({ collapsed: document.getElementById('viewHost').classList.contains('no-params') }))()`);
    assert('偏好×响应式：回到 1440 重载后恢复固定分屏（窄屏未覆盖偏好）', widePrefs.collapsed === false, JSON.stringify(widePrefs));

    // 损坏 / 非法存储：静默退化为默认，不崩溃、不残留布局类
    await evaluate(`localStorage.setItem('falcon.prefs.v1', '{broken json')`);
    await cdp.send('Page.reload', { ignoreCache: false });
    await waitFor(async () => evaluate('Boolean(window.__falcon && window.__falcon.ready)'), { label: 'app ready after corrupt prefs', timeoutMs: 20000 });
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const corrupt = await evaluate(`(() => ({
      prefs: window.__falcon.prefs.all(),
      noParams: document.getElementById('viewHost').classList.contains('no-params'),
      docked: document.body.classList.contains('dp-docked'),
      squeezed: document.body.classList.contains('bp-squeezed'),
      errors: window.__falcon.errors.length,
    }))()`);
    assert('偏好：损坏 JSON 静默退化为默认且无未捕获错误', Object.keys(corrupt.prefs).length === 0 && corrupt.noParams === false && corrupt.docked === false && corrupt.squeezed === false && corrupt.errors === 0, JSON.stringify(corrupt));
    await evaluate(`localStorage.setItem('falcon.prefs.v1', JSON.stringify({ paramsMode: 'collapsed', deviceDock: 'x', bottomSqueeze: 'yes', bottomTab: 'nope', evil: 1 }))`);
    await cdp.send('Page.reload', { ignoreCache: false });
    await waitFor(async () => evaluate('Boolean(window.__falcon && window.__falcon.ready)'), { label: 'app ready after invalid prefs', timeoutMs: 20000 });
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const invalid = await evaluate(`(() => ({
      prefs: window.__falcon.prefs.all(),
      keys: Object.keys(window.__falcon.prefs.all()).sort(),
      noParams: document.getElementById('viewHost').classList.contains('no-params'),
      docked: document.body.classList.contains('dp-docked'),
      squeezed: document.body.classList.contains('bp-squeezed'),
    }))()`);
    assert('偏好：非法值逐项清洗、非白名单键不进入（只存布局/视图偏好）', invalid.prefs.paramsMode === 'collapsed' && invalid.keys.join(',') === 'paramsMode' && invalid.noParams === true && invalid.docked === false && invalid.squeezed === false, JSON.stringify(invalid));
    await evaluate(`localStorage.removeItem('falcon.prefs.v1')`);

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
