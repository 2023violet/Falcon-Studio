/** 工作台视图组合：左栏控制（写）+ 参数面板（配置面）+ 三轨波形（看）。
 *  布局 = 已批准 B 固定分屏（340 + 470 + 波形 flex，design-system §1）。
 *
 *  响应式默认（2026-12-12，负责人按 P0 修改指示批准）：
 *  - 视口 ≥1366：默认固定分屏（B 基线，1440×900 参考尺寸不变）；
 *  - 视口 <1366（如 1280×800）：默认收起参数面板，让波形占宽（UX-01 最低尺寸下波形是主视图）；
 *  - 用户手动切换后不再自动覆盖（manual 标记），除非再次跨阈值时用户仍手动选择过。
 *
 *  参数面板三态：固定 / 收起可用；浮动未实现（面板内禁用并给原因）。
 *  组合层只做布局与跨视图事件，不重复实现子视图逻辑。 */

import { createControlColumn } from './control-column.js';
import { createParamsPanel } from './params-panel.js';
import { createScopeView } from './scope.js';

/** 低于该视口宽度时，参数面板默认收起（保留手动切换能力）。 */
const COMPACT_BREAKPOINT = 1366;

export function createWorkbenchView(ctx) {
  const { bus } = ctx;
  const prefs = ctx.prefs;
  const fragment = document.createDocumentFragment();

  const control = createControlColumn(ctx);
  const params = createParamsPanel(ctx);
  const scope = createScopeView(ctx);
  fragment.append(control.root, params.root, scope.root);

  // 偏好恢复：仅在宽视口（≥1366）应用用户选择；窄视口保持"波形优先"的响应式默认
  const savedMode = prefs && typeof prefs.get === 'function' ? prefs.get('paramsMode') : null;
  const savedApplies = (savedMode === 'fixed' || savedMode === 'collapsed') && window.innerWidth >= COMPACT_BREAKPOINT;
  let host = null;
  let layoutMode = savedApplies ? savedMode : window.innerWidth < COMPACT_BREAKPOINT ? 'collapsed' : 'fixed';

  function applyLayout() {
    if (!host) return;
    host.classList.toggle('no-params', layoutMode === 'collapsed');
    params.root.hidden = layoutMode === 'collapsed';
  }

  function setLayout(next, { fromUser = false } = {}) {
    if (next !== 'collapsed' && next !== 'fixed') return;
    if (next === layoutMode) return;
    if (fromUser) {
      // 只在宽视口记住参数面板形态；窄视口是"波形优先"的响应式默认，不做持久化
      if (prefs && typeof prefs.set === 'function' && window.innerWidth >= COMPACT_BREAKPOINT) {
        prefs.set('paramsMode', next);
      }
    }
    layoutMode = next;
    applyLayout();
    // 通知子视图（波形工具栏「参数」钮的按压态）；workbench 不重复处理自己发出的事件，无回环
    bus.emit('params:mode', { mode: layoutMode });
  }

  const offLayout = bus.on('params:mode', ({ mode, user } = {}) => setLayout(mode, { fromUser: Boolean(user) }));
  const offToggle = bus.on('params:toggle', () => setLayout(layoutMode === 'fixed' ? 'collapsed' : 'fixed', { fromUser: true }));

  function onResize() {
    // 响应式优先级：窄视口一律收起（波形优先）；宽视口按用户偏好（默认固定）
    const next = window.innerWidth < COMPACT_BREAKPOINT
      ? 'collapsed'
      : prefs && typeof prefs.get === 'function' && prefs.get('paramsMode') === 'collapsed'
        ? 'collapsed'
        : 'fixed';
    if (next !== layoutMode) setLayout(next);
  }
  window.addEventListener('resize', onResize);

  return {
    root: fragment,
    /** 插入到 #viewHost（.stage 网格）；fragment 直接 append 到 host 后由 host 承担三列网格 */
    mount(hostEl) {
      host = hostEl;
      host.append(fragment);
      applyLayout();
      // 初始形态回发：波形「参数」钮等子视图据此同步按压态
      bus.emit('params:mode', { mode: layoutMode });
    },
    getLayoutMode: () => layoutMode,
    dispose() {
      window.removeEventListener('resize', onResize);
      offLayout();
      offToggle();
      control.dispose();
      params.dispose();
      scope.dispose();
    },
  };
}
