/** 待验收页签视图：校准页布局（探索稿 v2）尚未获负责人逐区反馈，本切片不实现生产页面。
 *  依据：AGENTS.md「不得把待评审布局/组件或概念图当作已批准规范」+ design-brief §5 流程。
 *  这里只给出原因与去向，不伪造一个半成品页面（禁止空壳/占位 UI）。 */

const pendingDict = {
  zh: {
    calPendingTag: '待负责人验收',
    calPendingTitle: '校准页暂时没有生产实现',
    calPendingLead: '校准页的探索稿 v2（两块基线回归 + 校准波形 + 阶段时间线）已于 2026-11-29 交付，但布局仍待负责人逐区反馈；按项目规则，未验收的探索稿不能当作实现规范，因此本切片不实现页面。',
    calPendingFacts: '已批准、可直接进入实现的部分：校准 = 发起/前置/过程/结果/保存同页的状态机宿主（Idle → Running → Done/Failed）；前置条件与设备面板门禁同源；取消 ≠ 已停止；物理行为（会转动/通电）必须醒目标注。',
    calPendingNext: '下一步：负责人对探索稿逐区反馈并确认布局后，按设计系统语言实现本页；届时会替换这条说明。',
    calPendingLinks: '参考：',
    linkCalPrototype: '校准页探索稿 v2（HTML）',
    linkCalResearch: '校准页调研简报（§5 已批准）',
    linkDesignSystem: '设计系统基线',
  },
  en: {
    calPendingTag: 'Pending owner acceptance',
    calPendingTitle: 'Calibration page has no production implementation yet',
    calPendingLead: 'Exploration v2 for the calibration page (two-block baseline, calibration waveform, stage timeline) was delivered on 2026-11-29 but its layout is still awaiting per-section owner feedback. Project rules forbid treating an unaccepted exploration as an implementation spec, so this slice does not implement the page.',
    calPendingFacts: 'Already approved and implementable: calibration is a state-machine host where start / preconditions / progress / results / save live on one page (Idle → Running → Done/Failed); preconditions share the device-panel gate facts; cancel ≠ stopped; physical behaviour (rotation/energising) must be flagged.',
    calPendingNext: 'Next: after the owner confirms the layout per section, implement the page in the design-system language; this notice will then be replaced.',
    calPendingLinks: 'References: ',
    linkCalPrototype: 'Calibration exploration v2 (HTML)',
    linkCalResearch: 'Calibration research brief (§5 approved)',
    linkDesignSystem: 'Design system baseline',
  },
};

export function createPendingView(ctx) {
  const { i18n } = ctx;
  i18n.extend(pendingDict);

  const root = document.createElement('section');
  root.className = 'notice-view';
  root.setAttribute('role', 'note');

  root.innerHTML = `
    <span class="notice-tag">${i18n.t('calPendingTag')}</span>
    <h2 data-i="calPendingTitle"></h2>
    <p data-i="calPendingLead"></p>
    <ul>
      <li data-i="calPendingFacts"></li>
      <li data-i="calPendingNext"></li>
    </ul>
    <p><span data-i="calPendingLinks"></span>
      <a href="../../docs/product/design-01c2/calibration-page.html" target="_blank" rel="noopener" data-i="linkCalPrototype"></a> ·
      <a href="../../docs/product/design-01c2/calibration-research.md" target="_blank" rel="noopener" data-i="linkCalResearch"></a> ·
      <a href="../../docs/product/design-system.md" target="_blank" rel="noopener" data-i="linkDesignSystem"></a>
    </p>`;

  i18n.localize(root);
  const off = i18n.onChange(() => i18n.localize(root));

  return {
    root,
    dispose() {
      off();
    },
  };
}
