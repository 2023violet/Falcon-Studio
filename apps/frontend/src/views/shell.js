/** 应用外壳：appbar（设备 chip / STOP / 更多）、页签、状态栏、toast、外观与语言偏好。
 *  设计依据：DESIGN.md §1-§3、design-system §4（i18n 叶子规则 / 外观三态 / 单一事实源）、experience.md §2-§3。
 *  语义红线：STOP 常驻但 Mock 无真实传输时如实拒绝并提示；状态栏区分传输/识别/世代/数据/记录/采样。 */

import { icons } from '../core/icons.js';

const shellDict = {
  zh: {
    mockTag: 'Mock',
    sim: '仿真',
    more: '更多',
    appearance: '外观',
    language: '语言',
    prefs: '偏好设置…',
    notImplemented: '未实现',
    prefsTitle: '偏好设置页尚未实现（本切片只含外观与语言）',
    tabWorkbench: '工作台',
    tabCal: '校准',
    wheelHint: '滚轮缩放 X · Ctrl+滚轮缩放 Y · 拖动光标 · 双击复位该轨',
    themeDark: '深色',
    themeLight: '浅色',
    themeSystem: '跟随系统',
    stopTitle: 'STOP：常驻可及，不受弹窗遮挡；回执不等于功率级安全',
    devChipTitle: '打开全局设备面板（设备事实与连接配置）',
    devChipUnidentified: '设备未识别',
    devChipHandshaking: '设备握手中…',
    linkOpen: '传输 Open',
    linkOpening: '传输 Opening',
    linkClosing: '传输 Closing',
    linkClosed: '传输 Closed',
    linkFailed: '传输 Failed',
    devIdentified: '设备已识别',
    devUnidentified: '设备未识别',
    devHandshaking: '设备握手中',
    generation: '连接世代 #{n}',
    dataReplay: '回放 {t} / 60 s',
    dataEnded: '回放结束',
    dataNone: '数据 —（未连接）',
    recIdle: '记录 空闲',
    recOn: '记录 进行中（Mock）',
    recTitle: '本切片不写盘：记录状态仅为 Mock 交互演示',
    recPanelTitle: '打开记录面板（Mock：不写盘、无文件可操作）',
    events: '事件',
    eventsPanelTitle: '打开事件面板：连接 / 门禁 / 命令 / 记录事实流（Mock）',
    sampling: '轮询 1 kHz · Mock',
    samplingTitle: '协议事实：TELEMETRY_STREAM 不支持，首版按轮询设计；此数值为 Mock 会话参数',
    statusRegion: '链路与数据状态',
    srAnnounce: '状态更新',
    stopMockNotice: 'Mock 会话没有真实传输：STOP 未发送，不宣称已停止。',
    stopNotSent: 'STOP 未生效：{reason}',
    dataStaleNotice: '已断开：数据不再刷新，不得当作实时',
    generationTitleAccent: '连接世代随重连递增；旧回执不得污染新会话',
    mockStopNoTransport: 'Mock 无真实传输',
    mockNoDeviceAction: 'Mock 不提供设备级动作',
    noTransport: '传输未打开',
    deviceUnidentified: '设备未识别',
    invalidMode: '不支持的模式',
    outputLocked: 'OUTPUT_LOCKED（输出锁定镜像）',
  },
  en: {
    mockTag: 'Mock',
    sim: 'simulated',
    more: 'More',
    appearance: 'Appearance',
    language: 'Language',
    prefs: 'Preferences…',
    notImplemented: 'Not implemented',
    prefsTitle: 'Preferences page not implemented in this slice (appearance & language only)',
    tabWorkbench: 'Workbench',
    tabCal: 'Calibration',
    wheelHint: 'Wheel zoom X · Ctrl+wheel zoom Y · drag cursors · double-click resets track',
    themeDark: 'Dark',
    themeLight: 'Light',
    themeSystem: 'System',
    stopTitle: 'STOP: always reachable, never covered by popups; an ACK is not power-stage safety',
    devChipTitle: 'Open global device panel (facts & connection settings)',
    devChipUnidentified: 'Device unidentified',
    devChipHandshaking: 'Device handshaking…',
    linkOpen: 'Transport Open',
    linkOpening: 'Transport Opening',
    linkClosing: 'Transport Closing',
    linkClosed: 'Transport Closed',
    linkFailed: 'Transport Failed',
    devIdentified: 'Device identified',
    devUnidentified: 'Device unidentified',
    devHandshaking: 'Device handshaking',
    generation: 'Connection gen #{n}',
    dataReplay: 'Replay {t} / 60 s',
    dataEnded: 'Replay finished',
    dataNone: 'Data — (disconnected)',
    recIdle: 'Recording idle',
    recOn: 'Recording (Mock)',
    recTitle: 'No file written in this slice: recording state is a Mock interaction demo',
    recPanelTitle: 'Open recordings panel (Mock: nothing written, no file to act on)',
    events: 'Events',
    eventsPanelTitle: 'Open events panel: transport / gates / commands / recording facts (Mock)',
    sampling: 'Polling 1 kHz · Mock',
    samplingTitle: 'Protocol fact: TELEMETRY_STREAM is NOT_SUPPORTED; v1 is polling-based. Value is a Mock session parameter',
    statusRegion: 'Link and data status',
    srAnnounce: 'Status update',
    stopMockNotice: 'Mock session has no real transport: STOP was not sent and no stop is claimed.',
    stopNotSent: 'STOP not effective: {reason}',
    dataStaleNotice: 'Disconnected: data is not refreshing and must not be treated as live',
    generationTitleAccent: 'Connection generation increments on reconnect; stale ACKs must not pollute a new session',
    mockStopNoTransport: 'Mock has no real transport',
    mockNoDeviceAction: 'No device-level actions in a Mock session',
    noTransport: 'Transport is not open',
    deviceUnidentified: 'Device unidentified',
    invalidMode: 'Unsupported mode',
    outputLocked: 'OUTPUT_LOCKED (output lock mirror)',
  },
};

export function createShell(ctx, { onViewChange } = {}) {
  const { i18n, theme, bus, session, format } = ctx;
  i18n.extend(shellDict);

  const doc = document;
  const devChip = doc.getElementById('devChip');
  const devDot = doc.getElementById('devDot');
  const devChipName = doc.getElementById('devChipName');
  const stopBtn = doc.getElementById('stopBtn');
  const moreBtn = doc.getElementById('moreBtn');
  const moreMenu = doc.getElementById('moreMenu');
  const themeTri = doc.getElementById('themeTri');
  const langSeg = doc.getElementById('langSeg');
  const prefsRow = doc.getElementById('prefsRow');
  const tabWorkbench = doc.getElementById('tabWorkbench');
  const tabCalibration = doc.getElementById('tabCalibration');
  const statusBar = doc.getElementById('statusBar');
  const toastEl = doc.getElementById('toast');
  const srStatus = doc.getElementById('srStatus');

  const unsubs = [];
  // 语言切换后清空 live region 旧语言播报，避免读屏残留/重复朗读（新播报用新语言）
  if (srStatus && typeof i18n.onChange === 'function') {
    unsubs.push(i18n.onChange(() => { srStatus.textContent = ''; }));
  }
  let activeView = 'workbench';
  let toastTimer = null;

  // ── 静态文案与无障碍标签 ────────────────────────────────────────────────
  themeTri.querySelectorAll('button').forEach((b) => {
    b.dataset.iTitle = `theme${b.dataset.mode[0].toUpperCase()}${b.dataset.mode.slice(1)}`;
    b.dataset.iAria = b.dataset.iTitle;
  });
  stopBtn.dataset.iTitle = 'stopTitle';
  devChip.dataset.iTitle = 'devChipTitle';
  prefsRow.dataset.iTitle = 'prefsTitle';
  statusBar.setAttribute('aria-label', i18n.t('statusRegion'));
  i18n.localize(doc);

  // ── 更多菜单 ────────────────────────────────────────────────────────────
  function setMenu(open) {
    moreMenu.classList.toggle('open', open);
    moreBtn.setAttribute('aria-expanded', String(open));
  }
  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMenu(!moreMenu.classList.contains('open'));
  });
  const onDocClick = (e) => {
    if (!moreMenu.contains(e.target) && !moreBtn.contains(e.target)) setMenu(false);
  };
  doc.addEventListener('click', onDocClick);
  const onDocKeydown = (e) => {
    if (e.key === 'Escape') setMenu(false);
  };
  doc.addEventListener('keydown', onDocKeydown);

  // ── 外观三态 ────────────────────────────────────────────────────────────
  function syncThemeSeg() {
    themeTri.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.mode === theme.mode));
    });
  }
  themeTri.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (btn) theme.set(btn.dataset.mode);
  });
  unsubs.push(theme.onChange(syncThemeSeg));
  syncThemeSeg();

  // ── 语言 ────────────────────────────────────────────────────────────────
  function syncLangSeg() {
    langSeg.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.lang === i18n.lang));
    });
  }
  langSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-lang]');
    if (btn) i18n.setLang(btn.dataset.lang);
  });
  unsubs.push(
    i18n.onChange(() => {
      syncLangSeg();
      statusBar.setAttribute('aria-label', i18n.t('statusRegion'));
      renderStatus();
      renderDeviceChip();
    }),
  );
  syncLangSeg();

  // ── 页签 ────────────────────────────────────────────────────────────────
  function setActiveView(id) {
    activeView = id;
    tabWorkbench.setAttribute('aria-current', id === 'workbench' ? 'page' : 'false');
    tabCalibration.setAttribute('aria-current', id === 'calibration' ? 'page' : 'false');
    // aria-current="false" 语义不当：非当前页签直接移除属性
    if (id !== 'workbench') tabWorkbench.removeAttribute('aria-current');
    if (id !== 'calibration') tabCalibration.removeAttribute('aria-current');
  }
  const onTabClick = (e) => {
    const btn = e.target.closest('button[data-view]');
    if (!btn) return;
    setActiveView(btn.dataset.view);
    onViewChange?.(btn.dataset.view);
  };
  tabWorkbench.addEventListener('click', onTabClick);
  tabCalibration.addEventListener('click', onTabClick);

  // ── 设备 chip：打开全局设备面板（路线 α） ────────────────────────────────
  devChip.addEventListener('click', () => {
    bus.emit('device-panel:open', { trigger: devChip });
  });
  unsubs.push(
    bus.on('device-panel:open', () => devChip.setAttribute('aria-expanded', 'true')),
    bus.on('device-panel:close', () => devChip.setAttribute('aria-expanded', 'false')),
  );
  devChip.setAttribute('aria-expanded', 'false');

  // ── STOP：语义常驻，Mock 下如实拒绝 ─────────────────────────────────────
  stopBtn.addEventListener('click', () => {
    const result = session.commands.stop();
    if (result.accepted) {
      showToast(i18n.t('stopMockNotice'), 'warn');
    } else {
      showToast(i18n.tf('stopNotSent', { reason: i18n.t(result.reasonKey) }), 'danger');
    }
  });

  prefsRow.addEventListener('click', () => {
    showToast(i18n.t('prefsTitle'), 'warn');
  });

  // ── toast ───────────────────────────────────────────────────────────────
  function showToast(text, kind = 'warn') {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.dataset.kind = kind;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = null;
    }, 4200);
  }

  // 视图经 bus 请求 toast（如设备面板「复制摘要」的成功/失败反馈）
  unsubs.push(
    bus.on('toast:show', (payload) => {
      if (!payload || !payload.text) return;
      showToast(String(payload.text), payload.kind === 'ok' ? 'ok' : 'warn');
    }),
  );

  // ── 状态栏（稳定 DOM：状态每 100ms 更新，但元素不重建——否则焦点/aria-expanded 会被摧毁）──
  const statusRefs = {};
  function buildStatusItem(key, icon, { panel = '' } = {}) {
    const node = document.createElement(panel ? 'button' : 'span');
    if (panel) {
      node.type = 'button';
      node.className = 'sit sitbtn';
      node.dataset.panel = panel;
      node.setAttribute('aria-expanded', 'false');
    } else {
      node.className = 'sit';
    }
    node.innerHTML = `${icons.svg(icon, 12)}<span class="sit-t"></span>`;
    statusRefs[key] = { node, text: node.querySelector('.sit-t') };
    return node;
  }
  statusBar.replaceChildren(
    buildStatusItem('link', 'link'),
    buildStatusItem('device', 'check'),
    buildStatusItem('gen', 'layer'),
    buildStatusItem('data', 'clock'),
    buildStatusItem('rec', 'rec', { panel: 'records' }),
    buildStatusItem('events', 'warn', { panel: 'events' }),
    buildStatusItem('sampling', 'pulse'),
  );

  function setStatus(key, text, { tone = '', title = '' } = {}) {
    const ref = statusRefs[key];
    if (!ref) return;
    if (ref.text.textContent !== text) ref.text.textContent = text;
    ref.node.classList.toggle('ok', tone === 'ok');
    ref.node.classList.toggle('stale', tone === 'stale');
    ref.node.classList.toggle('rec-on', tone === 'rec-on');
    if (ref.node.title !== title) ref.node.title = title;
  }

  function eventAlertCount() {
    const list = typeof session.events?.list === 'function' ? session.events.list() : [];
    return list.filter((record) => record.severity && record.severity !== 'info').length;
  }

  function renderStatus() {
    const s = session.getState();
    const transport = s.transport.status;
    const transportKey = {
      open: 'linkOpen', opening: 'linkOpening', closing: 'linkClosing', closed: 'linkClosed', failed: 'linkFailed',
    }[transport] ?? 'linkClosed';
    const connected = transport === 'open';
    const deviceTone = s.device.status === 'identified' ? 'ok' : s.device.status === 'handshaking' ? 'stale' : '';
    const dataText = !connected
      ? i18n.t('dataNone')
      : s.data.ended
        ? i18n.t('dataEnded')
        : i18n.tf('dataReplay', { t: format.num(s.data.playheadS, 1) });
    const alerts = eventAlertCount();

    setStatus('link', i18n.t(transportKey), {
      tone: connected ? 'ok' : transport === 'opening' ? 'stale' : '',
      title: transport,
    });
    setStatus('device', s.device.status === 'identified' ? i18n.t('devIdentified') : s.device.status === 'handshaking' ? i18n.t('devHandshaking') : i18n.t('devUnidentified'), { tone: deviceTone });
    setStatus('gen', i18n.tf('generation', { n: s.generation }), { title: i18n.t('generationTitleAccent') });
    setStatus('data', dataText, { tone: connected ? (s.data.ended ? 'stale' : '') : 'stale', title: connected ? '' : i18n.t('dataStaleNotice') });
    setStatus('rec', s.recording.status === 'recording' ? i18n.t('recOn') : i18n.t('recIdle'), {
      tone: s.recording.status === 'recording' ? 'rec-on' : '',
      title: i18n.t('recPanelTitle'),
    });
    setStatus('events', `${i18n.t('events')}${alerts > 0 ? ` ${alerts}` : ''}`, {
      tone: alerts > 0 ? 'stale' : '',
      title: i18n.t('eventsPanelTitle'),
    });
    setStatus('sampling', i18n.t('sampling'), { title: i18n.t('samplingTitle') });
    announceTransitions(s);
  }

  /* ── 屏幕阅读器状态播报：只播报状态"迁移"，不随 100ms 刷新刷屏 ─────────── */
  let lastAnnounced = null;
  function announceTransitions(s) {
    const snapshot = {
      link: s.transport.status,
      device: s.device.status,
      gen: s.generation,
      rec: s.recording.status,
      ended: Boolean(s.data.ended),
    };
    if (!lastAnnounced) {
      lastAnnounced = snapshot;
      return;
    }
    const parts = [];
    if (snapshot.link !== lastAnnounced.link) parts.push(statusRefs.link.text.textContent);
    if (snapshot.device !== lastAnnounced.device) parts.push(statusRefs.device.text.textContent);
    if (snapshot.gen !== lastAnnounced.gen) parts.push(statusRefs.gen.text.textContent);
    if (snapshot.rec !== lastAnnounced.rec) parts.push(statusRefs.rec.text.textContent);
    if (snapshot.ended !== lastAnnounced.ended) parts.push(statusRefs.data.text.textContent);
    lastAnnounced = snapshot;
    if (!parts.length || !srStatus) return;
    // 先清空再写入，确保相同文案连续两次变化也会被朗读
    srStatus.textContent = '';
    srStatus.textContent = `${i18n.t('srAnnounce')}: ${parts.join(' · ')}`;
  }

  /** 底部面板开合时同步入口 aria-expanded（面板由 main 创建，事件经 bus 广播）。 */
  function syncPanelTriggers({ open = false, tab = '' } = {}) {
    for (const [key, panel] of [['rec', 'records'], ['events', 'events']]) {
      statusRefs[key].node.setAttribute('aria-expanded', String(open && tab === panel));
    }
  }

  statusBar.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-panel]');
    if (!trigger) return;
    bus.emit('bottom-panel:open', { tab: trigger.dataset.panel, trigger });
  });
  unsubs.push(bus.on('bottom-panel:open', ({ tab } = {}) => syncPanelTriggers({ open: true, tab })));
  unsubs.push(bus.on('bottom-panel:close', () => syncPanelTriggers({ open: false })));

  function renderDeviceChip() {
    const s = session.getState();
    const status = s.device.status;
    const identified = status === 'identified';
    devChipName.textContent = identified
      ? s.device.identity.name
      : status === 'handshaking'
        ? i18n.t('devChipHandshaking')
        : i18n.t('devChipUnidentified');
    devDot.className = `dot ${identified ? '' : status === 'handshaking' ? 'warn' : 'idle'}`.trim();
    devChip.title = i18n.t('devChipTitle');
  }

  const refreshChrome = () => {
    renderStatus();
    renderDeviceChip();
  };
  unsubs.push(session.subscribeState(refreshChrome), session.subscribeTick(refreshChrome));
  refreshChrome();
  setActiveView(activeView);

  return {
    setActiveView: (id) => setActiveView(id),
    showToast,
    getActiveView: () => activeView,
    dispose() {
      for (const off of unsubs.splice(0)) off();
      doc.removeEventListener('click', onDocClick);
      doc.removeEventListener('keydown', onDocKeydown);
      if (toastTimer) clearTimeout(toastTimer);
    },
  };
}
