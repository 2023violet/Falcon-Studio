/** 工作台视图组合：左栏控制（写）+ 参数面板（配置面）+ 三轨波形（看）。
 *  布局 = 已批准 B 固定分屏（340 + 470 + 波形 flex，design-system §1）。
 *  参数面板三态：固定（默认，本切片）/ 收起 / 浮动（未实现，面板内禁用并给原因）。
 *  组合层只做布局与跨视图事件，不重复实现子视图逻辑。 */

import { createControlColumn } from './control-column.js';
import { createParamsPanel } from './params-panel.js';
import { createScopeView } from './scope.js';

export function createWorkbenchView(ctx) {
  const { bus } = ctx;
  const fragment = document.createDocumentFragment();

  const control = createControlColumn(ctx);
  const params = createParamsPanel(ctx);
  const scope = createScopeView(ctx);
  fragment.append(control.root, params.root, scope.root);

  let layoutMode = 'fixed';
  let host = null;

  function applyLayout() {
    if (!host) return;
    host.classList.toggle('no-params', layoutMode === 'collapsed');
    params.root.hidden = layoutMode === 'collapsed';
  }

  function setLayout(next) {
    if (next !== 'collapsed' && next !== 'fixed') return;
    if (next === layoutMode) return;
    layoutMode = next;
    applyLayout();
    // 通知子视图（波形工具栏「参数」钮的按压态）；workbench 不监听自己发出的事件，无回环
    bus.emit('params:mode', { mode: layoutMode });
  }

  const offLayout = bus.on('params:mode', ({ mode } = {}) => setLayout(mode));
  const offToggle = bus.on('params:toggle', () => setLayout(layoutMode === 'fixed' ? 'collapsed' : 'fixed'));

  return {
    root: fragment,
    /** 插入到 #viewHost（.stage 网格）；fragment 直接 append 到 host 后由 host 承担三列网格 */
    mount(hostEl) {
      host = hostEl;
      host.append(fragment);
      applyLayout();
    },
    getLayoutMode: () => layoutMode,
    dispose() {
      offLayout();
      offToggle();
      control.dispose();
      params.dispose();
      scope.dispose();
    },
  };
}
