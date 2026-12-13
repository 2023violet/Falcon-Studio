/** 参数事实数据测试（node --test，零依赖）。
 *
 *  数据来源：已批准原型 docs/product/design-01c2/workbench-b-split.html 中已核对过的固件 schema 行
 *  （Hollow-Gimbal parameters.json @ f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf）；组计数来自
 *  docs/product/design-01c2/README.md「工作台探索轮」与 docs/product/design-system.md §2.6。
 *
 *  计数推导记录（原型树 vs 文档）：
 *  - 原型组树列出：全部 113 / 控制设置 15 / 电机模型 7 / 换相组 5 / 用户档案 4 / 保护阈值 9 /
 *    通信 16 / 热管理 15 / 补偿与校准 14 / 启动与状态回读 27——**缺机械零点 1**（文档官方七组含该组）。
 *  - 以文档为准补 机械零点 1：官方七组 7+5+4+15+9+16+1 = 57；派生三组 15+14+27 = 56；57+56 = 113，
 *    与「全部 113」自洽且无重叠全覆盖。
 *  - 行级归属：已核对 16 行中控制设置官方组恰好 15 行（64–74 共 11 + 104/106/107/108 共 4，其中 104/108
 *    为已派生带宽），故 #87 dead-time-comp 归契约未覆盖的语义派生组「补偿与校准」。该推导若与后续
 *    parameters.json 生成表冲突，以实现表为准（测试会随数据一起更新）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PARAM_GROUPS,
  PARAM_MOCK_INITIAL_STATE,
  PARAM_MODES,
  PARAM_ROWS,
  PARAM_SCHEMA_SOURCE,
  PARAM_TOTAL,
  PARAM_VERIFIED_COUNT,
  PARAMSETS,
} from '../src/session/params-data.js';

const groupRows = PARAM_GROUPS.filter((g) => g.kind === 'group');
const sum = (list) => list.reduce((acc, item) => acc + item.count, 0);
const byId = new Map(PARAM_ROWS.map((row) => [row.id, row]));

test('组计数总和 = 113，官方七组 57 + 派生三组 56 自洽', () => {
  assert.equal(PARAM_TOTAL, 113);

  const official = groupRows.filter((g) => g.official);
  const derived = groupRows.filter((g) => g.derived);
  assert.equal(official.length, 7, '官方七组');
  assert.equal(derived.length, 3, '派生三组');
  assert.equal(sum(official), 57);
  assert.equal(sum(derived), 56);
  assert.equal(sum(groupRows), 113, '组计数总和必须等于 113');
  assert.equal(sum(groupRows), PARAM_TOTAL);

  // 文档逐组计数（README 工作台探索轮 + design-system §2.6；原型树缺机械零点，这里以文档为准补齐）
  const expected = {
    'motor-model': 7,
    commutation: 5,
    'user-profile': 4,
    control: 15,
    protection: 9,
    communication: 16,
    'mechanical-zero': 1,
    thermal: 15,
    compensation: 14,
    'startup-status': 27,
  };
  for (const g of groupRows) {
    assert.equal(expected[g.id], g.count, `组 ${g.id} 计数须与文档一致`);
  }
  assert.equal(Object.keys(expected).length, groupRows.length);

  const all = PARAM_GROUPS.find((g) => g.kind === 'all');
  assert.equal(all?.count, PARAM_TOTAL, '「全部」计数必须是 113');
});

test('组 id 唯一且组条目字段合法', () => {
  const ids = new Set();
  for (const g of PARAM_GROUPS) {
    assert.equal(typeof g.id, 'string');
    assert.ok(g.id.length > 0);
    assert.ok(!ids.has(g.id), `组 id 重复：${g.id}`);
    ids.add(g.id);
    assert.ok(['all', 'smart', 'group'].includes(g.kind));
    assert.equal(typeof g.labelKey, 'string');
    assert.ok(g.labelKey.length > 0);
    assert.equal(typeof g.count, 'number');
    assert.ok(Number.isInteger(g.count) && g.count > 0);
  }
  // 官方 + 派生组 id 集合与文档枚举一致
  assert.deepEqual(
    [...groupRows.map((g) => g.id)].sort(),
    ['communication', 'commutation', 'compensation', 'control', 'mechanical-zero', 'motor-model', 'protection', 'startup-status', 'thermal', 'user-profile'],
  );
});

test('PARAM_ROWS id 唯一、行数 = UI 标注常量、且每组归属存在', () => {
  const ids = new Set(PARAM_ROWS.map((row) => row.id));
  assert.equal(ids.size, PARAM_ROWS.length, '参数行 id 必须唯一');
  assert.equal(PARAM_ROWS.length, PARAM_VERIFIED_COUNT, '已核对行数必须与 UI 标注常量一致');
  assert.equal(PARAM_VERIFIED_COUNT, 16, '本切片只核对 16 行');
  assert.ok(PARAM_ROWS.length < PARAM_TOTAL, '不得假装全量：16 < 113');

  const groupIds = new Set(groupRows.map((g) => g.id));
  for (const row of PARAM_ROWS) {
    assert.ok(groupIds.has(row.groupId), `行 ${row.id} 的组 ${row.groupId} 不在组树内`);
    assert.ok(Number.isInteger(row.id) && row.id >= 1);
  }

  // 已核对行集合与原型已核对的 16 行逐 id 一致（不新增、不遗漏）
  assert.deepEqual(
    [...ids].sort((a, b) => a - b),
    [64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 87, 104, 106, 107, 108],
  );

  // 组内已核对行数不得超过该组总数；控制设置恰好 15（推导依据），补偿与校准只核对 1 行
  const countByGroup = new Map();
  for (const row of PARAM_ROWS) countByGroup.set(row.groupId, (countByGroup.get(row.groupId) ?? 0) + 1);
  for (const [groupId, n] of countByGroup) {
    const group = groupRows.find((g) => g.id === groupId);
    assert.ok(n <= group.count, `组 ${groupId} 已核对 ${n} 行超过组总数 ${group.count}`);
  }
  assert.equal(countByGroup.get('control'), 15);
  assert.equal(countByGroup.get('compensation'), 1);

  // 「整定」智能视图 = 官方控制设置的调参子集（UI 构造，非固件分组）
  const tuning = PARAM_GROUPS.find((g) => g.id === 'tuning');
  assert.equal(tuning?.kind, 'smart');
  assert.equal(tuning.count, countByGroup.get('control'));
});

test('行字段非空：id / name / unit / range / perm，且数值范围自洽', () => {
  for (const row of PARAM_ROWS) {
    assert.equal(typeof row.name, 'string');
    assert.ok(row.name.length > 0, `行 ${row.id} name 为空`);
    assert.equal(typeof row.unit, 'string');
    assert.ok(row.unit.length > 0, `行 ${row.id} unit 为空`);
    assert.equal(typeof row.range, 'string');
    assert.ok(row.range.length > 0, `行 ${row.id} range 为空`);
    assert.equal(typeof row.perm, 'string');
    assert.ok(row.perm.length > 0, `行 ${row.id} perm 为空`);
    assert.equal(row.perm, 'H0', '已核对行权限均为 H0（DISABLED 写入）');
    assert.equal(typeof row.readback, 'number');
    assert.ok(Number.isFinite(row.readback), `行 ${row.id} 读回值必须是有限数`);
    assert.equal(typeof row.decimals, 'number');

    if (Number.isFinite(row.min) && Number.isFinite(row.max)) {
      assert.ok(row.min < row.max, `行 ${row.id} min 必须小于 max`);
      const below = row.readback < row.min;
      const above = row.readback > row.max;
      if (!(row.allowZero && row.readback === 0)) {
        assert.ok(!below && !above, `行 ${row.id} 初始读回值 ${row.readback} 必须在 ${row.min}…${row.max} 内`);
      }
    } else {
      assert.ok(row.maxRef, `行 ${row.id} 无数值上限时必须给 maxRef 语义来源（禁止编造上限）`);
    }
    if (row.maxRef === 'boardMax') assert.equal(row.max, null);
    if (row.maxRef === 'param68') assert.equal(row.max, null);
    if (row.allowZero) assert.equal(row.readback, 0, 'accel/decel 官方初始值 0（0 = 不启用限制）');
  }

  // 原型逐字核对过的关键事实（防止手滑改动）
  assert.deepEqual([byId.get(104).min, byId.get(104).max], [10, 235]);
  assert.deepEqual([byId.get(108).min, byId.get(108).max], [0, 100]);
  assert.deepEqual([byId.get(74).min, byId.get(74).max], [2500, 500000]);
  assert.equal(byId.get(74).unit, 'μs');
  assert.equal(byId.get(104).derived, true);
  assert.equal(byId.get(108).derived, true);
  for (const id of [64, 65, 66, 67, 69, 70, 71]) {
    assert.equal(byId.get(id).override, true, `#${id} 属手动增益覆盖组`);
  }
});

test('schema 来源标注 = parameters.json @ f93e47a，修订号 #12', () => {
  assert.equal(PARAM_SCHEMA_SOURCE.file, 'parameters.json');
  assert.equal(PARAM_SCHEMA_SOURCE.commit, 'f93e47a');
  assert.equal(PARAM_SCHEMA_SOURCE.commitFull, 'f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf');
  assert.equal(PARAM_SCHEMA_SOURCE.total, 113);
  assert.equal(PARAM_SCHEMA_SOURCE.revision, 12);
  assert.equal(typeof PARAM_SCHEMA_SOURCE.firmwareLabel, 'string');
  assert.ok(PARAM_SCHEMA_SOURCE.firmwareLabel.length > 0);
});

test('四模式 PARAMSETS 非空且每行字段带单位', () => {
  assert.deepEqual([...PARAM_MODES], ['mit', 'vel', 'pos', 'emit']);
  for (const mode of PARAM_MODES) {
    const set = PARAMSETS[mode];
    assert.ok(set, `模式 ${mode} 缺失`);
    assert.equal(typeof set.titleKey, 'string');
    assert.ok(set.titleKey.length > 0, `模式 ${mode} 标题 key 为空`);
    assert.ok(Array.isArray(set.rows) && set.rows.length > 0, `模式 ${mode} 参数行不得为空`);
    for (const row of set.rows) {
      assert.equal(typeof row.labelKey, 'string');
      assert.ok(row.labelKey.length > 0, `模式 ${mode} 行 labelKey 为空`);
      assert.equal(typeof row.field, 'string');
      assert.ok(row.field.length > 0, `模式 ${mode} 行命令字段 field 为空`);
      assert.equal(typeof row.unit, 'string');
      assert.ok(row.unit.length > 0, `模式 ${mode} 行单位为空`);
      assert.ok(Number.isFinite(row.min) && Number.isFinite(row.max));
      assert.ok(row.min < row.max, `模式 ${mode} 行范围必须 min < max`);
      assert.ok(row.value >= row.min && row.value <= row.max, `模式 ${mode} 行初值必须在范围内`);
      assert.equal(typeof row.decimals, 'number');
      assert.equal(typeof row.accent, 'string');
    }
  }
  // 四模式标题 key 互不相同（切换时标题必须随模式更新；eMIT 不冒充 MIT 标题）
  const titleKeys = new Set(PARAM_MODES.map((m) => PARAMSETS[m].titleKey));
  assert.equal(titleKeys.size, PARAM_MODES.length);
});

test('Mock 初始演示状态引用真实行且展示三态（仅 UI 演示，非设备事实）', () => {
  const draftIds = Object.keys(PARAM_MOCK_INITIAL_STATE.drafts).map(Number);
  const pendingIds = Object.keys(PARAM_MOCK_INITIAL_STATE.pending).map(Number);
  assert.ok(draftIds.length > 0);
  assert.ok(pendingIds.length > 0);
  for (const id of [...draftIds, ...pendingIds]) {
    assert.ok(byId.has(id), `演示状态引用了不存在的参数行 #${id}`);
  }
  for (const id of draftIds) {
    const row = byId.get(id);
    const value = PARAM_MOCK_INITIAL_STATE.drafts[id];
    assert.notEqual(value, row.readback, `草稿 #${id} 需与读回不同才能展示 warn 三态`);
    assert.ok(value >= row.min && value <= row.max, `草稿 #${id} 必须在 schema 范围内`);
  }
  assert.equal(new Set([...draftIds, ...pendingIds]).size, draftIds.length + pendingIds.length, '草稿与待读回不得重叠');
});
