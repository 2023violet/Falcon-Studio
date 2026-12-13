/** 应用入口（组合根）：创建服务 → 外壳 → 视图 → 设备面板；不做业务逻辑。
 *  本切片 = Mock 驱动的前端垂直切片（工作台 + 全局设备面板）；校准页待布局验收，见 pending.js。
 *  UI 不得直连传输：所有数据/命令只经 session（未来替换为 Typed Client SDK，见架构宪章 §2）。 */

import { createBus } from './core/bus.js';
import { createI18n } from './core/i18n.js';
import { createTheme } from './core/theme.js';
import { format } from './core/format.js';
import { icons } from './core/icons.js';
import { createMockSession } from './session/mock-session.js';
import { createPrefs } from './core/prefs.js';
import { createShell } from './views/shell.js';
import { createWorkbenchView } from './views/workbench/workbench.js';
import { createPendingView } from './views/pending.js';
import { createDevicePanel } from './views/device-panel.js';
import { createBottomPanel } from './views/bottom-panel.js';

const diagnostics = { errors: [], ready: false, view: null };

const bus = createBus();
const i18n = createI18n();
const theme = createTheme();
const session = createMockSession();
const prefs = createPrefs(typeof localStorage !== 'undefined' ? localStorage : null);
const devMode = new URLSearchParams(location.search).has('dev');
const ctx = { bus, i18n, theme, format, icons, session, prefs, dev: devMode };

const viewHost = document.getElementById('viewHost');
const panelHost = document.getElementById('panelHost');

function mountView(view) {
  viewHost.className = 'stage';
  viewHost.replaceChildren();
  if (typeof view.mount === 'function') view.mount(viewHost);
  else viewHost.append(view.root);
}

let activeView = null;
function switchView(id) {
  if (activeView) activeView.dispose();
  if (id === 'calibration') {
    activeView = createPendingView(ctx);
  } else {
    activeView = createWorkbenchView(ctx);
  }
  mountView(activeView);
  shell.setActiveView(id === 'calibration' ? 'calibration' : 'workbench');
  diagnostics.view = id;
  // 切走视图不重建设备会话（design-system §4）
}

const shell = createShell(ctx, { onViewChange: (id) => switchView(id) });

const panel = createDevicePanel(ctx);
panelHost.append(panel.root);
bus.on('device-panel:open', ({ trigger } = {}) => panel.open(trigger));
bus.on('tab:calibrate', () => switchView('calibration'));

// 底部「事件 / 记录」面板：状态栏入口经 bus 打开（诊断与记录 P0 形态）
const bottom = createBottomPanel(ctx);
document.body.append(bottom.root);
bus.on('bottom-panel:open', ({ tab, trigger } = {}) => bottom.open(tab, trigger));
bus.on('bottom-panel:close', () => bottom.close());

switchView(location.hash === '#calibration' ? 'calibration' : 'workbench');

// 验证/调试入口：只读诊断 + 测试用控制面，不构成对外 API
window.__falcon = {
  get ready() {
    return diagnostics.ready;
  },
  errors: diagnostics.errors,
  session,
  prefs,
  bus,
  i18n,
  theme,
  switchView,
  getView: () => diagnostics.view,
  openDevicePanel: (trigger) => panel.open(trigger),
  closeDevicePanel: () => panel.close(),
  isDevicePanelOpen: () => panel.isOpen(),
  openBottomPanel: (tab) => bus.emit('bottom-panel:open', { tab }),
  closeBottomPanel: () => bottom.close(),
  isBottomPanelOpen: () => bottom.isOpen(),
  getSnapshot: () => session.getState(),
};
diagnostics.ready = true;

// 未捕获错误必须可诊断（A10 Observable），不能静默
window.addEventListener('error', (event) => {
  diagnostics.errors.push({ message: event.message, source: event.filename, line: event.lineno });
});
window.addEventListener('unhandledrejection', (event) => {
  diagnostics.errors.push({ message: String(event.reason) });
});
