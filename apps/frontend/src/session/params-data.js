/** 参数事实数据（只读）——参数面板与控制栏共用的唯一来源。
 *
 *  零虚构边界：
 *  - PARAM_ROWS 只收「已批准原型中已核对过固件 schema 的行」（原型：docs/product/design-01c2/workbench-b-split.html，
 *    权威 schema：Hollow-Gimbal `parameters.json` @ f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf）。
 *    ID / 名称 / 单位 / 范围 / 权限 / 初始读回值均逐字来自原型行 title 与单元格，未新增任何参数。
 *  - 全仓共 113 项；本切片只内置已核对的 16 行，UI 必须显示「已核对 16 / 113」，不得假装全量。
 *  - 组树计数来自 docs/product/design-01c2/README.md「工作台探索轮」与 design-system §2.6：
 *    官方七组 = 电机模型 7 / 换相组 5 / 用户档案 4 / 控制设置 15 / 保护阈值 9 / 通信 16 / 机械零点 1；
 *    派生三组 = 热管理 15 / 补偿与校准 14 / 启动与状态读回 27；合计 57 + 56 = 113（无重叠全覆盖）。
 *  - 原型组树缺「机械零点」，本文件按文档补齐；原型树计数与文档一致（控制设置 15 / 电机模型 7 / 换相组 5 /
 *    用户档案 4 / 保护阈值 9 / 通信 16 / 热管理 15 / 补偿与校准 14 / 启动与状态读回 27）。
 *  - 行级归属推导（原型的静态演示表未逐行给组）：已核对 16 行中，控制设置官方组恰好 15 行
 *    （64–74 共 11 项 + 104/106/107/108 共 4 项，其中 104/108 是「已派生」带宽），
 *    因此 #87 dead-time-comp 归入契约未覆盖的语义派生组「补偿与校准」。该归属是**推导**而非固件回执；
 *    若后续 parameters.json 提供分组字段，以生成表为准（设备基线原则）。
 *
 *  PARAMSETS 来自同一已批准原型的左栏「控制参数」数据（MIT / 速度 / 位置 / eMIT 四模式各自字段与单位），
 *  属于**命令层**瞬时下发值，与上面的参数层（持久配置）是两层不同对象（design-system §2.6）。
 *  Mock 切片：这些值只驱动本地控件与 Mock 命令，不接触真实传输。
 */

/** 全仓参数总数（固件 schema @ f93e47a） */
export const PARAM_TOTAL = 113;

/** schema 溯源（参数面板页脚必须显式标注，design-system §2.6「来源标注」） */
export const PARAM_SCHEMA_SOURCE = Object.freeze({
  repo: 'Hollow-Gimbal',
  file: 'parameters.json',
  commit: 'f93e47a',
  commitFull: 'f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf',
  firmwareLabel: 'FalconFOC v2',
  total: PARAM_TOTAL,
  /** 固件参数修订号（原型页脚「修订 #12」来自会话状态 session.getState().revision；此处为实例缺省值） */
  revision: 12,
});

/**
 * 组树。kind：
 *  - `all`   ：全部 113 项（不是固件分组）
 *  - `smart` ：UI 构造的「整定」置顶智能视图 = 官方控制设置的调参子集（不是固件分组）
 *  - `group` ：固件契约设计 §3 官方分组（official）或契约未覆盖新增参数的语义归组（derived）
 */
export const PARAM_GROUPS = Object.freeze([
  Object.freeze({ id: 'all', kind: 'all', labelKey: 'ppTreeAll', count: PARAM_TOTAL, showCount: true }),
  Object.freeze({ id: 'tuning', kind: 'smart', labelKey: 'ppTreeTuning', count: 15, showCount: false }),
  // ── 官方七组（固件契约设计 §3；顺序按文档枚举）──
  Object.freeze({ id: 'motor-model', kind: 'group', official: true, labelKey: 'ppGrpMotorModel', count: 7 }),
  Object.freeze({ id: 'commutation', kind: 'group', official: true, labelKey: 'ppGrpCommutation', count: 5 }),
  Object.freeze({ id: 'user-profile', kind: 'group', official: true, labelKey: 'ppGrpUserProfile', count: 4 }),
  Object.freeze({ id: 'control', kind: 'group', official: true, labelKey: 'ppGrpControl', count: 15 }),
  Object.freeze({ id: 'protection', kind: 'group', official: true, labelKey: 'ppGrpProtection', count: 9 }),
  Object.freeze({ id: 'communication', kind: 'group', official: true, labelKey: 'ppGrpCommunication', count: 16 }),
  Object.freeze({ id: 'mechanical-zero', kind: 'group', official: true, labelKey: 'ppGrpMechanicalZero', count: 1 }),
  // ── 契约未覆盖新增参数的语义归组 ──
  Object.freeze({ id: 'thermal', kind: 'group', derived: true, labelKey: 'ppGrpThermal', count: 15 }),
  Object.freeze({ id: 'compensation', kind: 'group', derived: true, labelKey: 'ppGrpCompensation', count: 14 }),
  Object.freeze({ id: 'startup-status', kind: 'group', derived: true, labelKey: 'ppGrpStartupStatus', count: 27 }),
]);

const DEF = (row) => Object.freeze(row);

/**
 * 已核对参数行（16/113）。顺序沿用原型的演示顺序（带宽/限幅置顶 → 手动增益覆盖 → 运动规划）。
 * `min`/`max` 为可用数值（null 表示范围由板子/其它参数决定，禁止编造上限）；
 * `maxRef` 说明非数值上限的语义来源；`decimals` 只影响显示小数位，不改数值事实。
 */
export const PARAM_ROWS = Object.freeze([
  // 整定置顶：自动推导带宽（已派生）
  DEF({ id: 104, name: 'current-bandwidth', unit: 'Hz', groupId: 'control', perm: 'H0', range: '10…235', min: 10, max: 235, decimals: 0, readback: 150, derived: true }),
  DEF({ id: 108, name: 'velocity-bandwidth', unit: 'Hz', groupId: 'control', perm: 'H0', range: '0…100', min: 0, max: 100, decimals: 0, readback: 10, derived: true }),
  // 限幅与租约
  DEF({ id: 68, name: 'current-limit', unit: 'A', groupId: 'control', perm: 'H0', range: '0.05…boardMax', min: 0.05, max: null, maxRef: 'boardMax', decimals: 2, readback: 8 }),
  DEF({ id: 72, name: 'velocity-limit', unit: 'rad/s', groupId: 'control', perm: 'H0', range: '0.1…1000', min: 0.1, max: 1000, decimals: 1, readback: 12 }),
  DEF({ id: 73, name: 'iq-limit', unit: 'A', groupId: 'control', perm: 'H0', range: '0.05…id68', min: 0.05, max: null, maxRef: 'param68', decimals: 2, readback: 6 }),
  DEF({ id: 74, name: 'command-lease-us', unit: 'μs', groupId: 'control', perm: 'H0', range: '2500…500000', min: 2500, max: 500000, decimals: 0, readback: 2500 }),
  // 手动增益覆盖（派生/覆盖状态必须可见，不得与自动推导混淆）
  DEF({ id: 64, name: 'current-kp-d', unit: 'V/A', groupId: 'control', perm: 'H0', range: '0…20', min: 0, max: 20, decimals: 2, readback: 1.88, override: true }),
  DEF({ id: 65, name: 'current-kp-q', unit: 'V/A', groupId: 'control', perm: 'H0', range: '0…20', min: 0, max: 20, decimals: 2, readback: 1.88, override: true }),
  DEF({ id: 66, name: 'current-ki-d', unit: 'V/(A·s)', groupId: 'control', perm: 'H0', range: '0…20000', min: 0, max: 20000, decimals: 0, readback: 3297, override: true }),
  DEF({ id: 67, name: 'current-ki-q', unit: 'V/(A·s)', groupId: 'control', perm: 'H0', range: '0…20000', min: 0, max: 20000, decimals: 0, readback: 3297, override: true }),
  DEF({ id: 69, name: 'velocity-kp', unit: 'A/(rad/s)', groupId: 'control', perm: 'H0', range: '0…1000', min: 0, max: 1000, decimals: 3, readback: 0.18, override: true }),
  DEF({ id: 70, name: 'velocity-ki', unit: 'A/rad', groupId: 'control', perm: 'H0', range: '0…100000', min: 0, max: 100000, decimals: 3, readback: 1.4, override: true }),
  DEF({ id: 71, name: 'position-kp', unit: '1/s', groupId: 'control', perm: 'H0', range: '0…1000', min: 0, max: 1000, decimals: 3, readback: 4, override: true }),
  // 运动规划（官方控制设置内；0 = 不启用加速限制）
  DEF({ id: 106, name: 'accel', unit: 'rad/s²', groupId: 'control', perm: 'H0', range: '0…0.1…100000', min: 0.1, max: 100000, allowZero: true, decimals: 0, readback: 0 }),
  DEF({ id: 107, name: 'decel', unit: 'rad/s²', groupId: 'control', perm: 'H0', range: '0…0.1…100000', min: 0.1, max: 100000, allowZero: true, decimals: 0, readback: 0 }),
  // 契约未覆盖的语义派生组：补偿与校准
  DEF({ id: 87, name: 'dead-time-comp', unit: 'V', groupId: 'compensation', perm: 'H0', range: '0…1', min: 0, max: 1, decimals: 2, readback: 0.35 }),
]);

/**
 * 本切片内置的已核对行数 —— UI「已核对 N / 113」标注的唯一常量。
 * 只允许与 PARAM_ROWS 同步增长；测试断言 PARAM_ROWS.length === PARAM_VERIFIED_COUNT（禁止假装全量）。
 */
export const PARAM_VERIFIED_COUNT = 16;

/**
 * Mock 面板的初始演示状态（**仅 UI 三态演示，不是设备事实、不是测试结果**）：
 *  - 2 项本地草稿（已编辑 · 未提交，warn）
 *  - 1 项已提交 · 待读回（brand）
 *  - 其余读回一致（ok）
 * 与已批准原型初始态一致；允许用户通过「读回 / 放弃草稿」等本地 Mock 动作改变。
 */
export const PARAM_MOCK_INITIAL_STATE = Object.freeze({
  drafts: Object.freeze({ 65: 2.1, 67: 3600 }),
  pending: Object.freeze({ 104: 150 }),
});

/**
 * 左栏「控制参数」命令层数据（原型 PARAMSETS 原样搬运）。
 * 四模式：MIT / 速度 / 位置 / eMIT。accent 取信号色 token 名（t1/t2/t3/ok/text2），
 * 不发明新语义：颜色只区分滑条，不单独承载状态。
 */
export const PARAMSETS = Object.freeze({
  mit: Object.freeze({
    titleKey: 'ccCpMit',
    rows: Object.freeze([
      Object.freeze({ field: 'position', labelKey: 'ccPpPos', unit: 'rad', min: -12.5, max: 12.5, value: 1.0, accent: 't2', decimals: 3 }),
      Object.freeze({ field: 'velocity', labelKey: 'ccPpVel', unit: 'rad/s', min: -12.5, max: 12.5, value: 6.0, accent: 't3', decimals: 3 }),
      Object.freeze({ field: 'kp', labelKey: 'ccPpKp', unit: 'N/r', min: 0, max: 500, value: 5.0, accent: 't1', decimals: 3 }),
      Object.freeze({ field: 'kd', labelKey: 'ccPpKd', unit: 'N·s/r', min: 0, max: 50, value: 0.5, accent: 'ok', decimals: 3 }),
      Object.freeze({ field: 'torque', labelKey: 'ccPpTq', unit: 'N·m', min: -10, max: 10, value: 0.0, accent: 'text2', decimals: 3 }),
    ]),
  }),
  vel: Object.freeze({
    titleKey: 'ccCpVel',
    rows: Object.freeze([
      Object.freeze({ field: 'targetVelocity', labelKey: 'ccPpVelTarget', unit: 'rad/s', min: -12.5, max: 12.5, value: 6.0, accent: 't1', decimals: 3 }),
      Object.freeze({ field: 'velocityLimit', labelKey: 'ccPpVelLimit', unit: 'rad/s', min: 0, max: 200, value: 200.0, accent: 't2', decimals: 3 }),
      Object.freeze({ field: 'velocityGain', labelKey: 'ccPpVelGain', unit: 'N·s/rad', min: 0, max: 50, value: 0.15, accent: 't3', decimals: 3 }),
      Object.freeze({ field: 'integralGain', labelKey: 'ccPpIntGain', unit: 'N/rad', min: 0, max: 500, value: 8.0, accent: 'ok', decimals: 3 }),
    ]),
  }),
  pos: Object.freeze({
    titleKey: 'ccCpPos',
    rows: Object.freeze([
      Object.freeze({ field: 'targetPosition', labelKey: 'ccPpPosTarget', unit: 'rad', min: -12.5, max: 12.5, value: 3.142, accent: 't1', decimals: 3 }),
      Object.freeze({ field: 'positionLimit', labelKey: 'ccPpPosLimit', unit: 'rad', min: 0, max: 100, value: 50.0, accent: 't2', decimals: 3 }),
      Object.freeze({ field: 'positionGain', labelKey: 'ccPpPosGain', unit: '1/s', min: 0, max: 100, value: 20.0, accent: 't3', decimals: 3 }),
      Object.freeze({ field: 'velocityLimit', labelKey: 'ccPpVelLimit2', unit: 'rad/s', min: 0, max: 200, value: 200.0, accent: 'ok', decimals: 3 }),
    ]),
  }),
  // eMIT：扩展 MIT 帧，字段集与 MIT 相同（原型 PARAMSETS。emit 复用 MIT 行，但标题独立）
  emit: Object.freeze({
    titleKey: 'ccCpEmit',
    rows: Object.freeze([
      Object.freeze({ field: 'position', labelKey: 'ccPpPos', unit: 'rad', min: -12.5, max: 12.5, value: 1.0, accent: 't2', decimals: 3 }),
      Object.freeze({ field: 'velocity', labelKey: 'ccPpVel', unit: 'rad/s', min: -12.5, max: 12.5, value: 6.0, accent: 't3', decimals: 3 }),
      Object.freeze({ field: 'kp', labelKey: 'ccPpKp', unit: 'N/r', min: 0, max: 500, value: 5.0, accent: 't1', decimals: 3 }),
      Object.freeze({ field: 'kd', labelKey: 'ccPpKd', unit: 'N·s/r', min: 0, max: 50, value: 0.5, accent: 'ok', decimals: 3 }),
      Object.freeze({ field: 'torque', labelKey: 'ccPpTq', unit: 'N·m', min: -10, max: 10, value: 0.0, accent: 'text2', decimals: 3 }),
    ]),
  }),
});

/** 四模式顺序（左栏 seg 与测试共用） */
export const PARAM_MODES = Object.freeze(['mit', 'vel', 'pos', 'emit']);
