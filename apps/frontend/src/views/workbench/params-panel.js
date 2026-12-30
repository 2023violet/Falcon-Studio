/** 工作台参数面板（参数层 / 持久配置面）——已批准原型 workbench-b-split.html 394–412 行。
 *
 *  语义依据：design-system §2.6（行三态 / 列结构 / 写入门槛 / 来源标注 / 数值列不放单位）。
 *  数据依据：params-data.js（只含已核对的 16/113 行；UI 必须写「已核对 16 / 113」，不得假装全量）。
 *
 *  红线：
 *  - 三态：读回一致 ok / 已编辑未提交 warn / 已提交待读回 brand；草稿值 warn 加重，无草稿「—」。
 *  - 数值列纯数字 mono 右对齐，单位贴参数名（数值列不放单位）。
 *  - 写入门槛：session.getState().control.enabled === true（或门禁未知）→ 提交 / 默认 / 保存禁用，
 *    且原因在**行内详情与页脚**可见（不只 tooltip）；读回始终可用；本地草稿编辑不受限。
 *  - 提交 / 读回 / 默认 / 保存均为 Mock 本地模拟（状态变化 + 明确标注 Mock），不接触设备。
 *  - 面板形态：固定 / 收起可用（emit bus 'params:mode'），浮动本切片未实现 → 禁用并给可见原因。
 *  - 组树计数来自文档（113 = 官方七组 57 + 派生三组 56）；未核对组不显示虚构行。
 */

import {
  PARAM_GROUPS,
  PARAM_MOCK_INITIAL_STATE,
  PARAM_ROWS,
  PARAM_SCHEMA_SOURCE,
  PARAM_VERIFIED_COUNT,
  PARAM_TOTAL,
} from '../../session/params-data.js';
import { nextRovingIndex } from '../../core/roving.js';

const dict = {
  zh: {
    ppPanelAria: '参数面板',
    ppTitle: '参数',
    ppModeAria: '面板形态',
    ppModeFixed: '固定',
    ppModeFixedTitle: '固定分屏（本切片默认）',
    ppModeCollapsed: '收起',
    ppModeCollapsedTitle: '收起面板：全宽波形（由工作台布局处理）',
    ppModeFloat: '浮动',
    ppFloatReason: '浮动形态本切片未实现：需要独立浮层与拖动定位，本切片只交付固定 / 收起两态',
    ppFloatUnavailable: '浮动未实现',
    ppSearchAria: '搜索参数',
    ppSearchPlaceholder: '搜索名称 / ID / 单位…',
    ppTreeAria: '参数组',
    ppTreeAll: '全部',
    ppTreeTuning: '整定',
    ppColParam: '参数',
    ppColReadback: '读回',
    ppColDraft: '草稿',
    ppColStatus: '状态',
    ppStOk: '读回一致',
    ppStEdit: '已编辑 · 未提交',
    ppStPending: '已提交 · 待读回',
    ppRange: '范围',
    ppPerm: '权限',
    ppPermH0: 'H0（DISABLED 写入）',
    ppRangeBoardMax: '板子上限',
    ppRangeRefParam: 'ID',
    ppRangeOr: '或',
    ppDerived: '已派生',
    ppOverride: '手动覆盖',
    ppDerivedNote: '已派生：带宽由固件自动推导；本切片只展示派关系，不重算、不冒充官方分组',
    ppOverrideNote: '手动增益覆盖：默认值由派生 / 电机模型决定；此组为手动覆盖（派生 / 覆盖状态不得混淆）',
    ppGateRowReason: '已使能：写入需 DISABLED + INHIBIT 确认 —— 提交 / 默认禁用，读回可用，草稿编辑不受限',
    ppGateRowOpen: '未使能：提交 / 默认可用；写入门槛仍以固件回执为准',
    ppGateLocked: '已使能 · 提交 / 默认 / 保存禁用：写入需 DISABLED + INHIBIT 确认',
    ppGateOpen: '未使能 · 本地门槛满足（写入仍以固件回执为准）',
    ppGateUnknown: '门禁未知 · 禁止写入（无回执不猜）',
    ppSubmit: '提交',
    ppSubmitMockTitle: 'Mock：本地模拟提交，不写入设备',
    ppReadback: '读回',
    ppDefault: '默认',
    ppDefaultMockTitle: 'Mock：本地模拟恢复 schema 初始值，不读取 / 写入设备',
    ppNoDraftHint: '无草稿可提交',
    ppGateDisabledTitle: '写入门槛：已使能或门禁未知',
    ppReadbackMockTitle: 'Mock：本地模拟读回，不读取设备',
    ppDiscardDrafts: '放弃草稿',
    ppNoDrafts: '无草稿',
    ppDraftChip: '未提交 {n}',
    ppDraftChipTitle: '草稿只保存在本地内存；未提交前不会写入设备（Mock 切片也不接触设备）',
    ppSaveDevice: '保存设备',
    ppSaveDisabledTitle: '已使能 / 门禁未知：保存禁用（需 DISABLED + INHIBIT 确认）',
    ppDraftLabel: '草稿',
    ppDraftEditHint: '本地草稿编辑不受写入门槛限制；提交 / 保存仍受门禁约束',
    ppDraftInvalid: '非法数值，已忽略（请输入数字）',
    ppDraftClamped: '超出范围，已夹取到 {min} – {max}',
    ppDraftPlaceholder: '草稿值',
    ppMetaSchema: 'schema parameters.json @ {commit} · 草稿 {n} 项',
    ppRevision: '修订 #{n}',
    ppMockLocal: 'Mock：提交 / 读回 / 默认 / 保存均为本地模拟',
    ppActivityIdle: 'Mock：本地模拟，无真实写入',
    ppMockSubmit: 'Mock：草稿已标记「已提交 · 待读回」（本地模拟，未写入设备）',
    ppMockReadback: 'Mock：已本地模拟读回（未读取设备）',
    ppMockDefault: 'Mock：草稿已置为 schema 初始值（本地模拟）',
    ppMockDiscard: 'Mock：本地草稿已放弃',
    ppMockSave: 'Mock：本地模拟保存完成（未持久化到设备）',
    ppEmptyGroup: '本组 {count} 项均未在本切片核对——不显示虚构行',
    ppEmptySearch: '无匹配的已核对参数',
    ppVerifiedNote: '已核对 {verified} / {total}',
    ppVerifiedTitle: '本切片只内置固件 schema @ f93e47a 中已核对的 {verified} 行；其余 {missing} 项不显示虚构行',
    ppBatchHint: 'Ctrl+Enter：提交全部草稿（仍受写入门槛约束）',
    ppGroupVerified: '{verified} / {total} 已核对',
    ppTuningHeader: '整定（官方控制设置的调参子集）· 已核对 {n} 项',
    ppOfficialNote: '官方组：固件契约设计 §3 正式分组',
    ppDerivedGroupNote: '派生组：契约 §3 未覆盖的新增参数按 parameters.md 语义归组',
    ppGrpMotorModel: '电机模型',
    ppGrpCommutation: '换相组',
    ppGrpUserProfile: '用户档案',
    ppGrpControl: '控制设置',
    ppGrpProtection: '保护阈值',
    ppGrpCommunication: '通信',
    ppGrpMechanicalZero: '机械零点',
    ppGrpThermal: '热管理',
    ppGrpCompensation: '补偿与校准',
    ppGrpStartupStatus: '启动与状态读回',
  },
  en: {
    ppPanelAria: 'Parameters panel',
    ppTitle: 'Parameters',
    ppModeAria: 'Panel form',
    ppModeFixed: 'Docked',
    ppModeFixedTitle: 'Docked split (default in this slice)',
    ppModeCollapsed: 'Collapse',
    ppModeCollapsedTitle: 'Collapse the panel: full-width waves (handled by the workbench layout)',
    ppModeFloat: 'Float',
    ppFloatReason: 'Floating form is not implemented in this slice: it needs a separate overlay and drag positioning; only Docked / Collapse ship here',
    ppFloatUnavailable: 'Float not implemented',
    ppSearchAria: 'Search parameters',
    ppSearchPlaceholder: 'Search name / ID / unit…',
    ppTreeAria: 'Parameter groups',
    ppTreeAll: 'All',
    ppTreeTuning: 'Tuning',
    ppColParam: 'Parameter',
    ppColReadback: 'Readback',
    ppColDraft: 'Draft',
    ppColStatus: 'Status',
    ppStOk: 'Consistent',
    ppStEdit: 'Unsaved',
    ppStPending: 'Awaiting ack',
    ppRange: 'Range',
    ppPerm: 'Permission',
    ppPermH0: 'H0 (write while DISABLED)',
    ppRangeBoardMax: 'board max',
    ppRangeRefParam: 'ID',
    ppRangeOr: 'or',
    ppDerived: 'derived',
    ppOverride: 'override',
    ppDerivedNote: 'Derived: bandwidth is auto-derived by firmware; this slice only exposes the relationship and never fakes an official group',
    ppOverrideNote: 'Manual gain override: defaults come from derivation / the motor model; this group overrides gains manually (derived vs override must never be blurred)',
    ppGateRowReason: 'Enabled: writing requires DISABLED + INHIBIT confirmation — submit / default are disabled, readback stays available, draft editing is not gated',
    ppGateRowOpen: 'Not enabled: submit / default are available; the write gate still follows firmware ACKs',
    ppGateLocked: 'Enabled · submit / default / save disabled: writing requires DISABLED + INHIBIT confirmation',
    ppGateOpen: 'Not enabled · local gate satisfied (writes still follow firmware ACKs)',
    ppGateUnknown: 'Gate unknown · writes disabled (no guessing without an ACK)',
    ppSubmit: 'Submit',
    ppSubmitMockTitle: 'Mock: local submit simulation, no device write',
    ppReadback: 'Read back',
    ppDefault: 'Default',
    ppDefaultMockTitle: 'Mock: local reset to the schema initial value, no device read/write',
    ppNoDraftHint: 'No draft to submit',
    ppGateDisabledTitle: 'Write gate: enabled or unknown',
    ppReadbackMockTitle: 'Mock: simulated readback, the device is not read',
    ppDiscardDrafts: 'Discard drafts',
    ppNoDrafts: 'No drafts',
    ppDraftChip: '{n} unsaved',
    ppDraftChipTitle: 'Drafts live in local memory only; nothing is written to the device until submitted (this Mock slice never touches hardware)',
    ppSaveDevice: 'Save to device',
    ppSaveDisabledTitle: 'Enabled / gate unknown: save disabled (requires DISABLED + INHIBIT confirmation)',
    ppDraftLabel: 'Draft',
    ppDraftEditHint: 'Local draft editing is not gated; submit / save remain gated',
    ppDraftInvalid: 'Invalid value ignored (enter a number)',
    ppDraftClamped: 'Out of range, clamped to {min} – {max}',
    ppDraftPlaceholder: 'Draft value',
    ppMetaSchema: 'schema parameters.json @ {commit} · {n} drafts',
    ppRevision: 'Revision #{n}',
    ppMockLocal: 'Mock: submit / readback / default / save are local simulations',
    ppActivityIdle: 'Mock: local simulation, no real write',
    ppMockSubmit: 'Mock: draft marked submitted-awaiting-readback (local only, not written to a device)',
    ppMockReadback: 'Mock: readback simulated locally (the device was not read)',
    ppMockDefault: 'Mock: draft reset to the schema initial value (local simulation)',
    ppMockDiscard: 'Mock: local drafts discarded',
    ppMockSave: 'Mock: local save simulated (not persisted to a device)',
    ppEmptyGroup: 'None of this group’s {count} parameters are verified in this slice — no fabricated rows',
    ppEmptySearch: 'No matching verified parameters',
    ppVerifiedNote: 'Verified {verified} / {total}',
    ppVerifiedTitle: 'Only {verified} verified rows from firmware schema @ f93e47a are bundled; the other {missing} are never fabricated',
    ppBatchHint: 'Ctrl+Enter: submit all drafts (still subject to the write gate)',
    ppGroupVerified: '{verified} / {total} verified',
    ppTuningHeader: 'Tuning (tuning subset of official control settings) · {n} verified',
    ppOfficialNote: 'Official group: formal grouping from firmware contract design §3',
    ppDerivedGroupNote: 'Derived group: params not covered by contract §3, grouped by parameters.md semantics',
    ppGrpMotorModel: 'Motor model',
    ppGrpCommutation: 'Commutation',
    ppGrpUserProfile: 'User profiles',
    ppGrpControl: 'Control settings',
    ppGrpProtection: 'Protection limits',
    ppGrpCommunication: 'Communication',
    ppGrpMechanicalZero: 'Mechanical zero',
    ppGrpThermal: 'Thermal',
    ppGrpCompensation: 'Compensation & calibration',
    ppGrpStartupStatus: 'Startup & status readback',
  },
};

const esc = (value) =>
  String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

/** 三态 → CSS 类 / i18n key（ok 绿 / edit 琥珀 warn / brand 品牌橙） */
const STATUS = {
  ok: { cls: 'ok', key: 'ppStOk' },
  edit: { cls: 'edit', key: 'ppStEdit' },
  pending: { cls: 'brand', key: 'ppStPending' },
};

/** 面板形态（本切片只实现 fixed / collapsed；float 禁用并给原因） */
const PANEL_MODES = ['fixed', 'collapsed'];

export function createParamsPanel(ctx) {
  const { i18n, session, format, bus } = ctx;
  i18n.extend(dict);

  const root = document.createElement('aside');
  root.className = 'parampanel';
  root.setAttribute('aria-label', i18n.t('ppPanelAria'));

  root.innerHTML = `
    <div class="pp-h">
      <span data-i="ppTitle"></span>
      <span class="pp-draftchip" data-role="draftChip" data-i-title="ppDraftChipTitle" hidden></span>
      <div class="seg pp-states" role="group" data-role="modeSeg" data-i-aria="ppModeAria">
        <button data-pmode="fixed" aria-pressed="true" data-i="ppModeFixed" data-i-title="ppModeFixedTitle"></button>
        <button data-pmode="float" aria-pressed="false" disabled data-i="ppModeFloat" data-i-title="ppFloatReason" aria-describedby="pp-float-reason"></button>
        <button data-pmode="collapsed" aria-pressed="false" data-i="ppModeCollapsed" data-i-title="ppModeCollapsedTitle"></button>
      </div>
      <span class="sr-only" id="pp-float-reason" data-i="ppFloatReason"></span>
    </div>
    <div class="pp-body">
      <div class="pp-tree" role="group" data-role="tree" data-i-aria="ppTreeAria"></div>
      <div class="pp-table">
        <div class="pp-search"><input data-role="search" data-i-aria="ppSearchAria" aria-keyshortcuts="Slash"></div>
        <span class="pp-meta" data-role="verifiedNote"></span>
        <div class="pp-cols">
          <span data-i="ppColParam"></span><span data-i="ppColReadback"></span><span data-i="ppColDraft"></span><span data-i="ppColStatus"></span>
        </div>
        <div data-role="list"></div>
      </div>
    </div>
    <div class="pp-foot">
      <span class="pp-gate" data-role="gateChip"><i aria-hidden="true"></i><span data-role="gateText" id="pp-gate-text"></span></span>
      <div class="pp-acts" style="display:flex;gap:6px;justify-content:flex-end">
        <button class="pp-act" data-role="discardDrafts" data-i="ppDiscardDrafts"></button>
        <button class="pp-act" data-role="saveDevice" data-i="ppSaveDevice" aria-describedby="pp-gate-text"></button>
      </div>
      <span class="pp-meta"><span data-role="schemaMeta"></span><span data-role="revisionMeta"></span></span>
      <span class="pp-meta"><span data-i="ppMockLocal"></span><span data-role="footerActivity"></span></span>
    </div>`;

  const el = (role) => root.querySelector(`[data-role="${role}"]`);
  const els = {
    modeSeg: el('modeSeg'),
    tree: el('tree'),
    search: el('search'),
    verifiedNote: el('verifiedNote'),
    list: el('list'),
    gateChip: el('gateChip'),
    gateText: el('gateText'),
    discardDrafts: el('discardDrafts'),
    draftChip: el('draftChip'),
    saveDevice: el('saveDevice'),
    schemaMeta: el('schemaMeta'),
    revisionMeta: el('revisionMeta'),
    footerActivity: el('footerActivity'),
  };

  const ac = new AbortController();
  const { signal } = ac;

  // ── 本地状态（Mock 仿真；语言切换不重建、不清草稿） ───────────────────────
  const drafts = new Map(Object.entries(PARAM_MOCK_INITIAL_STATE.drafts).map(([id, value]) => [Number(id), value]));
  const pending = new Map(Object.entries(PARAM_MOCK_INITIAL_STATE.pending).map(([id, value]) => [Number(id), value]));
  const readbacks = new Map(PARAM_ROWS.map((row) => [row.id, row.readback]));
  /** 草稿输入反馈：非法/夹取原因（可见，不只 tooltip）；有效输入或放弃草稿后清除 */
  const draftHints = new Map();
  const expanded = new Set();
  let selectedGroup = 'tuning';
  let query = '';
  let panelMode = 'fixed';
  /** 'open' | 'locked' | 'unknown' —— 未知不等于未使能，禁止写入 */
  let gateState = 'unknown';
  let revision = PARAM_SCHEMA_SOURCE.revision;
  let activity = { key: 'ppActivityIdle' };

  const rowById = new Map(PARAM_ROWS.map((row) => [row.id, row]));
  const groupById = new Map(PARAM_GROUPS.map((group) => [group.id, group]));
  const state = () => {
    try {
      return session?.getState?.() ?? {};
    } catch {
      return {};
    }
  };

  function rangeText(row) {
    const min = format.num(row.min, row.decimals);
    if (row.maxRef === 'boardMax') return `${min} … ${i18n.t('ppRangeBoardMax')}`;
    if (row.maxRef === 'param68') return `${min} … ${i18n.t('ppRangeRefParam')} 68`;
    const max = format.num(row.max, row.decimals);
    return row.allowZero ? `0 ${i18n.t('ppRangeOr')} ${min} … ${max}` : `${min} … ${max}`;
  }

  function statusOf(row) {
    if (pending.has(row.id)) return 'pending';
    if (drafts.has(row.id)) return 'edit';
    return 'ok';
  }

  // ── 组树 ─────────────────────────────────────────────────────────────────
  function renderTree() {
    els.tree.innerHTML = PARAM_GROUPS.map((group) => {
      const count = group.showCount === false ? '' : `<b>${group.count}</b>`;
      const titleKey = group.official ? 'ppOfficialNote' : group.derived ? 'ppDerivedGroupNote' : '';
      const title = titleKey ? ` title="${esc(i18n.t(titleKey))}"` : '';
      const selected = group.id === selectedGroup;
      return `<button class="pp-g" data-group="${group.id}" aria-pressed="${selected}" tabindex="${selected ? 0 : -1}"${title}>
        <span>${esc(i18n.t(group.labelKey))}</span>${count}
      </button>`;
    }).join('');
  }

  /** 选中参数组（点击/键盘共用）：重绘组树与列表；键盘触发时把焦点还给新选中项。 */
  function selectGroup(groupId, { focus = false } = {}) {
    if (selectedGroup !== groupId) {
      selectedGroup = groupId;
      expanded.clear();
      renderTree();
      renderList();
    }
    if (focus) {
      const target = els.tree.querySelector(`button[data-group="${groupId}"]`);
      if (target && typeof target.focus === 'function') target.focus();
    }
  }

  // ── 行过滤（搜索跨全部已核对行；无搜索时按选中的组过滤） ───────────────────
  function visibleRows() {
    const normalized = query.trim().toLowerCase();
    if (normalized) {
      return PARAM_ROWS.filter(
        (row) =>
          row.name.toLowerCase().includes(normalized) ||
          String(row.id).includes(normalized) ||
          row.unit.toLowerCase().includes(normalized),
      );
    }
    if (selectedGroup === 'all') return PARAM_ROWS;
    if (selectedGroup === 'tuning') return PARAM_ROWS.filter((row) => row.groupId === 'control');
    const group = groupById.get(selectedGroup);
    return group?.kind === 'group' ? PARAM_ROWS.filter((row) => row.groupId === selectedGroup) : PARAM_ROWS;
  }

  function groupHeaderHtml(group) {
    const verified = PARAM_ROWS.filter((row) => row.groupId === group.id).length;
    return `<div class="pp-group-h">${esc(i18n.t(group.labelKey))} · ${esc(
      i18n.tf('ppGroupVerified', { verified, total: group.count }),
    )}</div>`;
  }

  function rowHtml(row) {
    const status = statusOf(row);
    const statusMeta = STATUS[status];
    const hasDraft = drafts.has(row.id);
    const draftValue = hasDraft ? format.num(drafts.get(row.id), row.decimals) : '—';
    const readback = format.num(readbacks.get(row.id), row.decimals);
    const markers = [
      row.derived ? `<span style="margin-left:4px;font-size:10px;color:var(--brand-text)">${esc(i18n.t('ppDerived'))}</span>` : '',
      row.override ? `<span style="margin-left:4px;font-size:10px;color:var(--text2)">${esc(i18n.t('ppOverride'))}</span>` : '',
    ].join('');
    const title = `${row.id} ${row.name} · ${row.unit} · ${i18n.t('ppRange')} ${rangeText(row)} · ${i18n.t('ppPerm')} ${i18n.t('ppPermH0')}${
      row.derived ? ` · ${i18n.t('ppDerived')}` : ''
    }${row.override ? ` · ${i18n.t('ppOverride')}` : ''}`;
    return `<div class="pp-row${hasDraft ? ' draft' : ''}" data-id="${row.id}" role="button" tabindex="0"
      aria-expanded="${expanded.has(row.id)}" title="${esc(title)}">
      <span class="pp-name mono">${row.id} ${esc(row.name)}<span class="u">${esc(row.unit)}</span>${markers}</span>
      <span class="pp-rb">${readback}</span>
      <span class="pp-dr ${hasDraft ? 'warn' : 'idle'}">${draftValue}</span>
      <span class="pp-st ${statusMeta.cls}"><i class="${statusMeta.cls}"></i>${esc(i18n.t(statusMeta.key))}</span>
    </div>${expanded.has(row.id) ? detailHtml(row) : ''}`;
  }

  function detailHtml(row) {
    const locked = gateState !== 'open';
    const hasDraft = drafts.has(row.id);
    const draftValue = hasDraft ? format.num(drafts.get(row.id), row.decimals) : '';
    const submitDisabled = locked || !hasDraft;
    const defaultDisabled = locked;
    const gateLine = locked
      ? `<span class="warnline" id="pp-gate-${row.id}">${esc(i18n.t('ppGateRowReason'))}</span>`
      : `<span id="pp-gate-${row.id}">${esc(i18n.t('ppGateRowOpen'))}</span>`;
    const derivedLine = row.derived ? `<span>${esc(i18n.t('ppDerivedNote'))}</span>` : '';
    const overrideLine = row.override ? `<span>${esc(i18n.t('ppOverrideNote'))}</span>` : '';
    const rangeLine = `${i18n.t('ppRange')} ${rangeText(row)} ${row.unit} · ${i18n.t('ppPerm')} ${i18n.t('ppPermH0')}`;
    const submitTitle = submitDisabled ? esc(i18n.t(locked ? 'ppGateDisabledTitle' : 'ppNoDraftHint')) : esc(i18n.t('ppSubmitMockTitle'));
    const defaultTitle = defaultDisabled ? esc(i18n.t('ppGateDisabledTitle')) : esc(i18n.t('ppDefaultMockTitle'));
    const minAttr = Number.isFinite(row.min) ? ` min="${row.min}"` : '';
    const maxAttr = Number.isFinite(row.max) ? ` max="${row.max}"` : '';
    return `<div class="pp-detail">
      <span>${esc(rangeLine)}</span>
      ${derivedLine}${overrideLine}${gateLine}
      <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <span>${esc(i18n.t('ppDraftLabel'))}</span>
        <input type="number" step="any" data-draft-id="${row.id}" value="${draftValue}"
          placeholder="${esc(i18n.t('ppDraftPlaceholder'))}"${minAttr}${maxAttr}
          aria-label="${esc(i18n.t('ppDraftLabel'))} ${row.id} ${esc(row.name)}"${draftHints.has(row.id) ? ` aria-describedby="pp-drafthint-${row.id}"` : ''}
          style="height:22px;width:96px;padding:0 7px;background:var(--surface);border:1px solid ${draftHints.has(row.id) ? 'var(--warn)' : 'var(--border)'};border-radius:4px;text-align:right;font-family:ui-monospace,Consolas,monospace;font-size:11px">
        ${draftHints.has(row.id) ? `<span class="pp-drafthint" id="pp-drafthint-${row.id}" role="status">${esc(draftHints.get(row.id))}</span>` : ''}
        <span>${esc(i18n.t('ppDraftEditHint'))}</span>
      </span>
      <span class="pp-acts">
        <button class="pp-act" data-act="submit" data-id="${row.id}"${submitDisabled ? ' disabled' : ''}${submitDisabled ? ` aria-describedby="pp-gate-${row.id}"` : ''}${
          submitTitle ? ` title="${submitTitle}"` : ''
        }>${esc(i18n.t('ppSubmit'))}</button>
        <button class="pp-act" data-act="readback" data-id="${row.id}" title="${esc(i18n.t('ppReadbackMockTitle'))}">${esc(
          i18n.t('ppReadback'),
        )}</button>
        <button class="pp-act" data-act="default" data-id="${row.id}"${defaultDisabled ? ' disabled' : ''}${defaultDisabled ? ` aria-describedby="pp-gate-${row.id}"` : ''}${
          defaultTitle ? ` title="${defaultTitle}"` : ''
        }>${esc(i18n.t('ppDefault'))}</button>
      </span>
    </div>`;
  }

  // ── 列表 ─────────────────────────────────────────────────────────────────
  function renderList() {
    const rows = visibleRows();
    if (!rows.length) {
      const empty = query.trim()
        ? i18n.t('ppEmptySearch')
        : i18n.tf('ppEmptyGroup', { count: groupById.get(selectedGroup)?.count ?? 0 });
      els.list.innerHTML = `<div class="pp-detail"><span>${esc(empty)}</span></div>`;
      return;
    }

    let html = '';
    const searching = query.trim().length > 0;
    if (searching || selectedGroup === 'all') {
      // 按组头分段（只列有已核对行的组；计数标注 已核对 / 总数）
      for (const group of PARAM_GROUPS) {
        if (group.kind !== 'group') continue;
        const groupRows = rows.filter((row) => row.groupId === group.id);
        if (!groupRows.length) continue;
        html += groupHeaderHtml(group) + groupRows.map(rowHtml).join('');
      }
    } else if (selectedGroup === 'tuning') {
      html += `<div class="pp-group-h">${esc(i18n.tf('ppTuningHeader', { n: rows.length }))}</div>`;
      html += rows.map(rowHtml).join('');
    } else {
      html += groupHeaderHtml(groupById.get(selectedGroup)) + rows.map(rowHtml).join('');
    }
    els.list.innerHTML = html;
  }

  // ── 页脚 / 门禁 ──────────────────────────────────────────────────────────
  function renderFooter() {
    if (els.draftChip) {
      const draftCount = drafts.size;
      els.draftChip.hidden = draftCount === 0;
      els.draftChip.textContent = draftCount > 0 ? i18n.tf('ppDraftChip', { n: draftCount }) : '';
    }
    const gateKey = gateState === 'locked' ? 'ppGateLocked' : gateState === 'open' ? 'ppGateOpen' : 'ppGateUnknown';
    els.gateText.dataset.i = gateKey;
    els.gateText.textContent = i18n.t(gateKey);
    const tone = gateState === 'open' ? 'var(--ok)' : 'var(--warn)';
    els.gateChip.style.color = tone;
    const dot = els.gateChip.querySelector('i');
    if (dot) dot.style.background = tone;

    const locked = gateState !== 'open';
    els.discardDrafts.disabled = drafts.size === 0;
    els.discardDrafts.title = drafts.size === 0 ? i18n.t('ppNoDrafts') : '';
    const saveDisabled = locked || (drafts.size === 0 && pending.size === 0);
    els.saveDevice.disabled = saveDisabled;
    els.saveDevice.title = saveDisabled ? i18n.t('ppSaveDisabledTitle') : '';

    els.schemaMeta.textContent = i18n.tf('ppMetaSchema', { commit: PARAM_SCHEMA_SOURCE.commit, n: drafts.size });
    // 动态文本（含 {n} 插值）不走 data-i：data-i 会被 localize 用原始模板覆盖
    els.revisionMeta.removeAttribute('data-i');
    els.revisionMeta.textContent = i18n.tf('ppRevision', { n: revision });
    els.footerActivity.textContent = i18n.t(activity.key);
  }

  function renderVerifiedNote() {
    const vars = {
      verified: PARAM_VERIFIED_COUNT,
      total: PARAM_TOTAL,
      missing: PARAM_TOTAL - PARAM_VERIFIED_COUNT,
    };
    els.verifiedNote.textContent = i18n.tf('ppVerifiedNote', vars);
    els.verifiedNote.title = i18n.tf('ppVerifiedTitle', vars);
    els.list.title = i18n.t('ppBatchHint');
  }

  function renderModeSeg() {
    els.modeSeg.querySelectorAll('button[data-pmode]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.pmode === panelMode));
    });
  }

  function renderAll() {
    renderTree();
    renderList();
    renderFooter();
    renderVerifiedNote();
    renderModeSeg();
    i18n.localize(root);
  }

  // ── 门禁同步（session 是唯一事实源；未知 ≠ 未使能） ───────────────────────
  function syncGate(stateSnapshot) {
    const enabled = stateSnapshot?.control?.enabled;
    gateState = typeof enabled === 'boolean' ? (enabled ? 'locked' : 'open') : 'unknown';
    const nextRevision = stateSnapshot?.revision;
    if (Number.isFinite(nextRevision)) revision = nextRevision;
  }

  function refreshFromSession() {
    const snapshot = state();
    syncGate(snapshot);
    renderList();
    renderFooter();
  }

  // ── Mock 本地动作（明确不接触设备） ───────────────────────────────────────
  function setDraft(id, raw) {
    const row = rowById.get(id);
    if (!row) return;
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed)) {
      // 非法输入：丢弃并回显真实草稿状态，同时给出可见原因（不只静默回弹）
      draftHints.set(id, i18n.t('ppDraftInvalid'));
      renderList();
      renderFooter();
      return;
    }
    let value = parsed;
    if (Number.isFinite(row.min)) value = format.clamp(value, row.min, Number.isFinite(row.max) ? row.max : value);
    if (Number.isFinite(row.max)) value = format.clamp(value, Number.isFinite(row.min) ? row.min : value, row.max);
    if (value !== parsed) {
      draftHints.set(id, i18n.tf('ppDraftClamped', {
        min: format.num(Number.isFinite(row.min) ? row.min : parsed, row.decimals),
        max: format.num(Number.isFinite(row.max) ? row.max : parsed, row.decimals),
      }));
    } else {
      draftHints.delete(id);
    }
    if (value === readbacks.get(id)) drafts.delete(id);
    else drafts.set(id, value);
    renderList();
    renderFooter();
  }

  function handleAction(action, id) {
    const row = rowById.get(id);
    if (!row) return;
    const locked = gateState !== 'open';
    if (action === 'submit') {
      if (locked || !drafts.has(id)) return;
      pending.set(id, drafts.get(id));
      drafts.delete(id);
      activity = { key: 'ppMockSubmit' };
    } else if (action === 'readback') {
      // 读回始终可用（只读操作）；Mock 下仅本地状态变化
      if (pending.has(id)) {
        readbacks.set(id, pending.get(id));
        pending.delete(id);
      }
      activity = { key: 'ppMockReadback' };
    } else if (action === 'default') {
      if (locked) return;
      const initial = row.readback; // schema 初始读回值（原型「默认」语义）
      if (initial === readbacks.get(id)) drafts.delete(id);
      else drafts.set(id, initial);
      activity = { key: 'ppMockDefault' };
    }
    renderList();
    renderFooter();
  }

  // ── 事件 ─────────────────────────────────────────────────────────────────
  els.modeSeg.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest('button[data-pmode]');
      if (!button || button.disabled) return;
      const next = button.dataset.pmode;
      if (!PANEL_MODES.includes(next)) return;
      panelMode = next;
      renderModeSeg();
      bus.emit('params:mode', { mode: panelMode, user: true });
    },
    { signal },
  );

  els.tree.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest('button[data-group]');
      if (!button) return;
      selectGroup(button.dataset.group);
    },
    { signal },
  );

  // 组树方向键（roving tabindex）：↑/↓/Home/End 移动并选中参数组，与底部面板筛选 chips 同一实现
  els.tree.addEventListener(
    'keydown',
    (event) => {
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      const buttons = Array.from(els.tree.querySelectorAll('button[data-group]'));
      const current = buttons.indexOf(document.activeElement);
      const nextIndex = nextRovingIndex(current, event.key, buttons.length);
      if (nextIndex < 0) return;
      event.preventDefault();
      selectGroup(buttons[nextIndex].dataset.group, { focus: true });
    },
    { signal },
  );

  els.search.addEventListener(
    'input',
    () => {
      query = els.search.value;
      renderList();
    },
    { signal },
  );

  // 面板键盘：焦点在面板内时 "/" 聚焦搜索；搜索框内 Esc 先清空搜索（不关闭面板/不误关其它面板）
  root.addEventListener(
    'keydown',
    (event) => {
      const target = event.target;
      const editable =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !editable) {
        event.preventDefault();
        els.search.focus();
        return;
      }
      if ((event.key === 'Escape' || event.key === 'Esc') && target === els.search && els.search.value) {
        event.preventDefault();
        event.stopPropagation();
        els.search.value = '';
        query = '';
        renderList();
      }
    },
    { signal },
  );

  els.list.addEventListener(
    'click',
    (event) => {
      const actionButton = event.target.closest('button[data-act]');
      if (actionButton) {
        event.stopPropagation();
        handleAction(actionButton.dataset.act, Number(actionButton.dataset.id));
        return;
      }
      const rowEl = event.target.closest('.pp-row[data-id]');
      if (!rowEl) return;
      const id = Number(rowEl.dataset.id);
      if (expanded.has(id)) expanded.delete(id);
      else expanded.add(id);
      renderList();
    },
    { signal },
  );

  els.list.addEventListener(
    'change',
    (event) => {
      const input = event.target.closest('input[data-draft-id]');
      if (input) setDraft(Number(input.dataset.draftId), input.value);
    },
    { signal },
  );

  els.list.addEventListener(
    'keydown',
    (event) => {
      // 键盘流：Ctrl/Cmd+Enter 提交全部草稿（逐项仍受写入门槛约束）
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        for (const id of [...drafts.keys()]) handleAction('submit', id);
        return;
      }
      const input = event.target.closest('input[data-draft-id]');
      if (input) {
        if (event.key === 'Enter') {
          setDraft(Number(input.dataset.draftId), input.value);
          input.blur();
        }
        return;
      }
      if (event.target.closest('button[data-act]')) return;
      const rowEl = event.target.closest('.pp-row[data-id]');
      if (!rowEl) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      const id = Number(rowEl.dataset.id);
      if (expanded.has(id)) expanded.delete(id);
      else expanded.add(id);
      renderList();
    },
    { signal },
  );

  els.discardDrafts.addEventListener(
    'click',
    () => {
      if (drafts.size === 0) return;
      drafts.clear();
      activity = { key: 'ppMockDiscard' };
      renderList();
      renderFooter();
    },
    { signal },
  );

  els.saveDevice.addEventListener(
    'click',
    () => {
      if (gateState !== 'open') return; // 兜底：禁用态不执行（可见原因在页脚 / 行内详情）
      // Mock 本地模拟：草稿视为已读回一致，不持久化到任何设备
      for (const [id, value] of [...drafts]) {
        readbacks.set(id, value);
        drafts.delete(id);
        pending.delete(id);
      }
      pending.clear();
      activity = { key: 'ppMockSave' };
      renderList();
      renderFooter();
    },
    { signal },
  );

  // ── 初始化 ───────────────────────────────────────────────────────────────
  els.search.placeholder = i18n.t('ppSearchPlaceholder');
  syncGate(state());
  renderAll();

  const offState =
    typeof session?.subscribeState === 'function'
      ? session.subscribeState((snapshot) => {
          // 门禁 / 使能变化必须刷新（含行内禁用与页脚 chip）；不清草稿、不重建会话
          const before = gateState;
          syncGate(snapshot);
          renderFooter();
          if (before !== gateState) renderList();
        })
      : () => {};
  // CONTRACT §4：params:toggle 的显隐由 workbench 处理，面板只监听并刷新门禁/列表（不重复改布局）
  const offToggle = bus.on('params:toggle', () => refreshFromSession());
  // 形态分段由 workbench 以 params:mode 回发规范值：面板同步按压态（含外部收起/恢复）
  const offMode = bus.on('params:mode', ({ mode } = {}) => {
    if (!PANEL_MODES.includes(mode)) return;
    if (panelMode === mode) return;
    panelMode = mode;
    renderModeSeg();
  });
  const offLang = i18n.onChange(() => {
    root.setAttribute('aria-label', i18n.t('ppPanelAria'));
    els.search.placeholder = i18n.t('ppSearchPlaceholder');
    renderAll();
  });

  return {
    root,
    dispose() {
      ac.abort();
      offState();
      offToggle();
      offMode();
      offLang();
    },
  };
}
