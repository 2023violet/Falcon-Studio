/** 工作台左栏「可修改区」（命令层）——已批准原型 workbench-b-split.html 332–391 行。
 *
 *  四卡：电机模式 / 控制参数（随模式重渲染）/ 电机状态 / 命令下发。
 *  语义红线（design-system §2.1/§2.3、CONTRACT §0/§2）：
 *  - 控制参数行 = `.prow` 单行 `label+单位 | MIN | 滑条 | MAX | 数值输入`，滑条 ↔ 输入双向同步，限值贴两端；
 *    数据来自原型 PARAMSETS（四模式各自字段/单位），是命令层瞬时值，不是参数层持久配置。
 *  - 状态 chip 显示**设备读回状态**（session 状态），互斥对按钮显示**操作意图**；两者可能不同，不得合并。
 *  - 所有命令走 session.commands；Mock 切片命令面 title 必须标「Mock：不接触真实传输」，不照抄原型「未接通路」。
 *  - 保存零点 / 清除故障属设备级动作：Mock 下禁用并给出**可见原因**（不只 tooltip），不伪造成功。
 *  - 温度 / 母线电压为遥测读数：session 未提供时显示「—」并明示 Mock 不提供，不填 0 冒充事实。
 */

import { PARAMSETS, PARAM_MODES } from '../../session/params-data.js';

const dict = {
  zh: {
    ccAria: '可修改区',
    ccMotorMode: '电机模式',
    ccModeAria: '电机模式',
    ccModeVel: '速度',
    ccModePos: '位置',
    ccCpMit: '控制参数（MIT）',
    ccCpVel: '控制参数（速度）',
    ccCpPos: '控制参数（位置）',
    ccCpEmit: '控制参数（eMIT）',
    ccSlider: '滑条',
    ccValue: '数值输入',
    ccPpPos: '位置 θ',
    ccPpVel: '速度 ω',
    ccPpKp: '刚度 KP',
    ccPpKd: '阻尼 KD',
    ccPpTq: '转矩 Tq',
    ccPpVelTarget: '目标速度',
    ccPpVelLimit: '速度限幅',
    ccPpVelGain: '速度增益',
    ccPpIntGain: '积分增益',
    ccPpPosTarget: '目标位置',
    ccPpPosLimit: '位置限幅',
    ccPpPosGain: '位置增益',
    ccPpVelLimit2: '速度限幅',
    ccMotorStatus: '电机状态',
    ccEnableGroupAria: '使能状态',
    ccEnable: '使能',
    ccDisable: '失能',
    ccStEnabled: '电机已使能',
    ccStDisabled: '未使能',
    ccStUnknown: '读回未知',
    ccChipTitle: '设备读回状态；左侧按钮显示操作意图，两者可能不同',
    ccIntentMismatch: '按钮意图：{intent} · 设备读回：{readback}',
    ccIntentEnable: '使能',
    ccIntentDisable: '失能',
    ccUnknown: '未识别',
    ccMotorTemp: '电机温度',
    ccDriverTemp: '驱动温度',
    ccBusVoltage: '母线电压',
    ccNoThermal: 'Mock 会话无温度 / 母线电压遥测（显示 —，不填 0）',
    ccThermalTitle: 'Mock 遥测不提供该读数；不显示 0 冒充事实',
    ccThermalMockTitle: 'Mock 合成读数（仿真），非设备实测',
    ccSaveZero: '保存零点',
    ccClearFault: '清除故障',
    ccNoDeviceActionTitle: 'Mock 不提供设备级动作：需固件权限与显式授权，本切片不伪造回执',
    ccMockNoDeviceAction: 'Mock：设备级动作不可用',
    ccCmdOut: '命令下发',
    ccSendMit: '单发 MIT 帧',
    ccSendTitle: 'Mock：不接触真实传输',
    ccContinuous: '连续',
    ccContTitle: '连续下发：Mock 按 UI tick 仿真节流且不接触真实传输；真实租约 2500 μs 由固件执行',
    ccLeaseNote: '租约 2500 μs · 由固件执行',
    ccReadback: '读回',
    ccActivityIdle: 'Mock 会话：命令仅记录意图',
    ccActivitySent: 'Mock：已记录命令意图（未发送）',
    ccActivityRejected: 'Mock：命令未被会话接受——{reason}',
    ccModeRejected: 'Mock：模式切换未被会话接受——{reason}',
    ccEnableRejected: 'Mock：使能命令未被会话接受——{reason}',
    ccReasonUnknown: '原因未知',
  },
  en: {
    ccAria: 'Modifiable column',
    ccMotorMode: 'Motor mode',
    ccModeAria: 'Motor mode',
    ccModeVel: 'Velocity',
    ccModePos: 'Position',
    ccCpMit: 'Control parameters (MIT)',
    ccCpVel: 'Control parameters (Velocity)',
    ccCpPos: 'Control parameters (Position)',
    ccCpEmit: 'Control parameters (eMIT)',
    ccSlider: 'slider',
    ccValue: 'value input',
    ccPpPos: 'Position θ',
    ccPpVel: 'Velocity ω',
    ccPpKp: 'Stiffness KP',
    ccPpKd: 'Damping KD',
    ccPpTq: 'Torque Tq',
    ccPpVelTarget: 'Velocity target',
    ccPpVelLimit: 'Velocity limit',
    ccPpVelGain: 'Velocity gain',
    ccPpIntGain: 'Integral gain',
    ccPpPosTarget: 'Position target',
    ccPpPosLimit: 'Position limit',
    ccPpPosGain: 'Position gain',
    ccPpVelLimit2: 'Velocity limit',
    ccMotorStatus: 'Motor status',
    ccEnableGroupAria: 'Enable state',
    ccEnable: 'Enable',
    ccDisable: 'Disable',
    ccStEnabled: 'Motor enabled',
    ccStDisabled: 'Not enabled',
    ccStUnknown: 'Readback unknown',
    ccChipTitle: 'Device readback state; the pair buttons show operator intent, which may differ',
    ccIntentMismatch: 'Button intent: {intent} · device readback: {readback}',
    ccIntentEnable: 'enable',
    ccIntentDisable: 'disable',
    ccUnknown: 'Unidentified',
    ccMotorTemp: 'Motor temp',
    ccDriverTemp: 'Driver temp',
    ccBusVoltage: 'Bus voltage',
    ccNoThermal: 'Mock session has no temperature / bus-voltage telemetry (shows —, never 0)',
    ccThermalTitle: 'Not provided by the Mock telemetry; 0 is never substituted for an unknown fact',
    ccThermalMockTitle: 'Mock synthetic reading (simulated), not a device measurement',
    ccSaveZero: 'Save zero',
    ccClearFault: 'Clear fault',
    ccNoDeviceActionTitle: 'No device-level actions in Mock: requires firmware permission and explicit authorization; this slice never fakes an ACK',
    ccMockNoDeviceAction: 'Mock: device-level actions unavailable',
    ccCmdOut: 'Command output',
    ccSendMit: 'Send MIT frame',
    ccSendTitle: 'Mock: no real transport',
    ccContinuous: 'Continuous',
    ccContTitle: 'Continuous send: Mock throttles on the UI tick and never touches a real transport; the real 2500 μs lease is enforced by firmware',
    ccLeaseNote: 'Lease 2500 μs · enforced by firmware',
    ccReadback: 'Readback',
    ccActivityIdle: 'Mock session: commands record intent only',
    ccActivitySent: 'Mock: command intent recorded (not sent)',
    ccActivityRejected: 'Mock: command not accepted by the session — {reason}',
    ccModeRejected: 'Mock: mode change not accepted — {reason}',
    ccEnableRejected: 'Mock: enable command not accepted — {reason}',
    ccReasonUnknown: 'unknown reason',
  },
};

/** HTML 属性转义（i18n 文案进入 aria-label / title 时用，防止引号破坏模板） */
function esc(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function createControlColumn(ctx) {
  const { i18n, session, format, icons } = ctx;
  i18n.extend(dict);

  const root = document.createElement('aside');
  root.className = 'col';
  root.setAttribute('aria-label', i18n.t('ccAria'));

  root.innerHTML = `
    <section class="mod">
      <div class="mod-h" data-i="ccMotorMode"></div>
      <div class="mod-b">
        <div class="seg" role="group" data-role="modeSeg" data-i-aria="ccModeAria">
          <button aria-pressed="true" data-mode="mit">MIT</button>
          <button aria-pressed="false" data-mode="vel" data-i="ccModeVel"></button>
          <button aria-pressed="false" data-mode="pos" data-i="ccModePos"></button>
          <button aria-pressed="false" data-mode="emit">eMIT</button>
        </div>
      </div>
    </section>
    <section class="mod grow">
      <div class="mod-h"><span data-role="paramTitle"></span></div>
      <div class="mod-b" data-role="paramRows"></div>
    </section>
    <section class="mod">
      <div class="mod-h"><span data-i="ccMotorStatus"></span>
        <span class="statechip" data-role="stateChip"><span class="led" data-role="enLed" aria-hidden="true"></span><span data-role="enTxt" data-i="ccStDisabled"></span></span>
      </div>
      <div class="mod-b">
        <div class="pairseg" role="group" data-role="pairSeg" data-i-aria="ccEnableGroupAria">
          <button class="pair en" data-enable="1" aria-pressed="false" data-i="ccEnable"></button>
          <button class="pair dis" data-enable="0" aria-pressed="false" data-i="ccDisable"></button>
        </div>
        <div class="readback" data-role="intentNote" hidden></div>
        <dl class="kv">
          <dt data-i="ccMotorTemp"></dt><dd data-role="motorTemp" data-i-title="ccThermalTitle">—</dd>
          <dt data-i="ccDriverTemp"></dt><dd data-role="driverTemp" data-i-title="ccThermalTitle">—</dd>
          <dt data-i="ccBusVoltage"></dt><dd data-role="busVoltage" data-i-title="ccThermalTitle">—</dd>
        </dl>
        <div class="readback" data-role="thermalNote" data-i="ccNoThermal" hidden></div>
        <div class="actrow">
          <button class="act" data-role="saveZero" disabled aria-describedby="cc-action-reason" data-i-title="ccNoDeviceActionTitle">
            ${icons.svg('zero', 13)}<span data-i="ccSaveZero"></span>
          </button>
          <button class="act danger" data-role="clearFault" disabled aria-describedby="cc-action-reason" data-i-title="ccNoDeviceActionTitle">
            ${icons.svg('warn', 13)}<span data-i="ccClearFault"></span>
          </button>
        </div>
        <div class="readback" id="cc-action-reason" data-i="ccMockNoDeviceAction"></div>
      </div>
    </section>
    <section class="mod">
      <div class="mod-h" data-i="ccCmdOut"></div>
      <div class="mod-b">
        <div class="row">
          <button class="tbtn" data-role="sendMit" data-i-title="ccSendTitle"><span data-i="ccSendMit"></span></button>
          <button class="tgl" data-role="continuous" aria-pressed="false" data-i-title="ccContTitle">
            <span class="knob" aria-hidden="true"></span><span data-i="ccContinuous"></span>
          </button>
        </div>
        <div class="row"><span class="lbl mono" data-i="ccLeaseNote"></span></div>
        <div class="row">
          <span class="readback"><span data-i="ccReadback"></span> <b class="mono" data-role="readback">—</b>
            <span class="mono" style="color:var(--text2)">rad/s</span></span>
        </div>
        <div class="row"><span class="lbl" data-role="activity"></span></div>
      </div>
    </section>`;

  const el = (role) => root.querySelector(`[data-role="${role}"]`);
  const els = {
    modeSeg: el('modeSeg'),
    paramTitle: el('paramTitle'),
    paramRows: el('paramRows'),
    stateChip: el('stateChip'),
    enLed: el('enLed'),
    enTxt: el('enTxt'),
    pairSeg: el('pairSeg'),
    intentNote: el('intentNote'),
    motorTemp: el('motorTemp'),
    driverTemp: el('driverTemp'),
    busVoltage: el('busVoltage'),
    thermalNote: el('thermalNote'),
    saveZero: el('saveZero'),
    clearFault: el('clearFault'),
    sendMit: el('sendMit'),
    continuous: el('continuous'),
    readback: el('readback'),
    activity: el('activity'),
  };

  const ac = new AbortController();
  const { signal } = ac;

  /** 每模式本地命令值（不因语言/布局重渲染丢失；切模式各自保留） */
  const valuesByMode = new Map();
  let mode = 'mit';
  let enabledIntent = false;
  let readbackEnabled = null; // null = 未知（不显示 0 冒充）
  let continuous = false;
  /** 命令面最近一次 Mock 活动：{key, reasonKey?} */
  let activity = { key: 'ccActivityIdle' };
  /** 最近一次使能命令被会话拒绝的原因（设备拒绝时 chip 不变绿，按钮保持意图） */
  let enableRejectReasonKey = null;

  const state = () => {
    try {
      return session?.getState?.() ?? {};
    } catch {
      return {};
    }
  };
  const reasonText = (reasonKey) => (reasonKey ? i18n.t(reasonKey) : i18n.t('ccReasonUnknown'));

  function ensureValues(nextMode) {
    if (valuesByMode.has(nextMode)) return valuesByMode.get(nextMode);
    const rows = PARAMSETS[nextMode].rows;
    const values = rows.map((row) => row.value);
    valuesByMode.set(nextMode, values);
    return values;
  }

  const fixed = (value, digits) => (Number.isFinite(value) ? value.toFixed(digits) : '—');

  function renderParams() {
    const set = PARAMSETS[mode];
    const values = ensureValues(mode);
    els.paramTitle.dataset.i = set.titleKey;
    els.paramTitle.textContent = i18n.t(set.titleKey);

    els.paramRows.innerHTML = set.rows
      .map((row, index) => {
        const value = values[index];
        const step = ((row.max - row.min) / 200).toFixed(3);
        const label = i18n.t(row.labelKey);
        return `<div class="prow" style="--accent:var(--${row.accent})">
          <span class="plabel">${esc(label)}<span class="u">${esc(row.unit)}</span></span>
          <span class="pmm">${fixed(row.min, row.decimals)}</span>
          <input type="range" class="cslider" data-idx="${index}" min="${row.min}" max="${row.max}" step="${step}"
            value="${value}" aria-label="${esc(label)} ${esc(i18n.t('ccSlider'))}">
          <span class="pmm">${fixed(row.max, row.decimals)}</span>
          <input class="cval" data-idx="${index}" value="${fixed(value, row.decimals)}"
            aria-label="${esc(label)} ${esc(i18n.t('ccValue'))}">
        </div>`;
      })
      .join('');

    els.paramRows.querySelectorAll('input.cslider').forEach((slider) => {
      slider.addEventListener(
        'input',
        () => {
          const index = Number(slider.dataset.idx);
          const row = set.rows[index];
          const value = Number(slider.value);
          values[index] = value;
          const input = els.paramRows.querySelector(`input.cval[data-idx="${index}"]`);
          if (input) input.value = fixed(value, row.decimals);
        },
        { signal },
      );
    });
    els.paramRows.querySelectorAll('input.cval').forEach((input) => {
      input.addEventListener(
        'change',
        () => {
          const index = Number(input.dataset.idx);
          const row = set.rows[index];
          const parsed = Number.parseFloat(input.value);
          const value = Number.isFinite(parsed) ? format.clamp(parsed, row.min, row.max) : values[index];
          values[index] = value;
          input.value = fixed(value, row.decimals);
          const slider = els.paramRows.querySelector(`input.cslider[data-idx="${index}"]`);
          if (slider) slider.value = String(value);
        },
        { signal },
      );
    });
  }

  function renderModeSeg() {
    els.modeSeg.querySelectorAll('button[data-mode]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    });
  }

  function setMode(nextMode) {
    if (!PARAM_MODES.includes(nextMode)) return;
    mode = nextMode;
    renderModeSeg();
    renderParams();
  }

  function renderStateChip() {
    // chip = 设备读回状态（不显示 0/未知值冒充事实）
    const key = readbackEnabled === true ? 'ccStEnabled' : readbackEnabled === false ? 'ccStDisabled' : 'ccStUnknown';
    els.enTxt.dataset.i = key;
    els.enTxt.textContent = i18n.t(key);
    els.enLed.className = readbackEnabled === true ? 'led ok' : 'led';
    els.stateChip.className = readbackEnabled === true ? 'statechip ok' : 'statechip';
    els.stateChip.title = i18n.t('ccChipTitle');
  }

  function renderPairIntent() {
    // pairseg = 操作意图（可能与读回不同；设备拒绝时按钮保持意图，LED 不变）
    els.pairSeg.querySelectorAll('button[data-enable]').forEach((button) => {
      button.setAttribute('aria-pressed', String((button.dataset.enable === '1') === enabledIntent));
    });
    const differs = readbackEnabled !== null && enabledIntent !== readbackEnabled;
    els.intentNote.hidden = !differs;
    // 文案始终按当前语言生成（切语言后不残留旧语言）；差异时才显示
    els.intentNote.textContent = enableRejectReasonKey
      ? i18n.tf('ccEnableRejected', { reason: reasonText(enableRejectReasonKey) })
      : i18n.tf('ccIntentMismatch', {
          intent: i18n.t(enabledIntent ? 'ccIntentEnable' : 'ccIntentDisable'),
          readback: i18n.t(readbackEnabled ? 'ccIntentEnable' : 'ccIntentDisable'),
        });
  }

  function renderThermal(stateSnapshot) {
    // Mock 会话提供显式标注的合成读数（用于演示观察面）；无读数时仍显示「—」+ 可见说明，禁止 0 冒充。
    const thermal = stateSnapshot?.thermal ?? stateSnapshot?.device?.thermal ?? null;
    const readings = [
      [els.motorTemp, thermal?.motorTempC],
      [els.driverTemp, thermal?.driverTempC],
      [els.busVoltage, thermal?.busVoltageV],
    ];
    const titleKey = thermal?.simulated || thermal?.source === 'mock' ? 'ccThermalMockTitle' : 'ccThermalTitle';
    let any = false;
    for (const [node, value] of readings) {
      if (Number.isFinite(value)) {
        any = true;
        node.textContent = `${value.toFixed(1)} ${node === els.busVoltage ? 'V' : '℃'}`;
        node.setAttribute('title', i18n.t(titleKey));
      } else {
        node.textContent = '—';
        node.setAttribute('title', i18n.t('ccThermalTitle'));
      }
    }
    els.thermalNote.hidden = any;
  }

  function renderActivity() {
    const text = activity.reasonKey
      ? i18n.tf(activity.key, { reason: reasonText(activity.reasonKey) })
      : i18n.t(activity.key);
    els.activity.textContent = text;
    if (activity.reasonKey) els.activity.removeAttribute('data-i');
    else els.activity.dataset.i = activity.key;
  }

  function refreshReadback() {
    const telemetry = session?.telemetry;
    const series = telemetry?.series?.['vel.feedback'];
    const playhead = telemetry?.getPlayhead?.() ?? state().data?.playheadS;
    if (!series || !Number.isFinite(playhead)) {
      els.readback.textContent = '—';
      return;
    }
    const sampleRate = telemetry.sampleRateHz || 1000;
    const index = Math.round(playhead * sampleRate);
    const value = series[Math.min(series.length - 1, Math.max(0, index))];
    els.readback.textContent = Number.isFinite(value) ? format.num(value, 2) : '—';
  }

  function currentCommandValues() {
    const set = PARAMSETS[mode];
    const values = ensureValues(mode);
    const params = {};
    set.rows.forEach((row, index) => {
      params[row.field] = values[index];
    });
    return { mode, params };
  }

  function sendSetpoint() {
    const result = session?.commands?.sendSetpoint?.(currentCommandValues());
    if (result && result.accepted === false) {
      activity = { key: 'ccActivityRejected', reasonKey: result.reasonKey };
    } else {
      activity = { key: 'ccActivitySent' };
    }
    renderActivity();
    return result;
  }

  // ── 事件 ─────────────────────────────────────────────────────────────────
  els.modeSeg.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest('button[data-mode]');
      if (!button) return;
      const nextMode = button.dataset.mode;
      const result = session?.commands?.setMode?.(nextMode);
      // 本地意图先行：Mock 会话接受后由 state 订阅再校准；若拒绝则如实提示（不假装切换成功）
      if (result && result.accepted === false) {
        activity = { key: 'ccModeRejected', reasonKey: result.reasonKey };
        renderActivity();
        return;
      }
      setMode(nextMode);
    },
    { signal },
  );

  els.pairSeg.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest('button[data-enable]');
      if (!button) return;
      const next = button.dataset.enable === '1';
      if (next === enabledIntent) return;
      enabledIntent = next;
      enableRejectReasonKey = null;
      renderPairIntent();
      const result = session?.commands?.setEnabled?.(next);
      if (result && result.accepted === false) {
        // 按钮保持操作意图、chip 保持设备读回——两者差异由可见提示说明（design-system §2.3）
        enableRejectReasonKey = result.reasonKey ?? 'ccReasonUnknown';
        renderPairIntent();
      }
    },
    { signal },
  );

  els.sendMit.addEventListener('click', () => sendSetpoint(), { signal });

  els.continuous.addEventListener(
    'click',
    () => {
      continuous = !continuous;
      els.continuous.setAttribute('aria-pressed', String(continuous));
      if (continuous) sendSetpoint(); // 打开即先发一帧，后续由 tick 驱动（Mock 仿真节流）
    },
    { signal },
  );

  function renderFromState(stateSnapshot) {
    const gates = stateSnapshot?.device?.gates;
    readbackEnabled = typeof gates?.enabled === 'boolean' ? gates.enabled : typeof stateSnapshot?.control?.enabled === 'boolean' ? stateSnapshot.control.enabled : null;
    renderStateChip();
    renderPairIntent();
    renderThermal(stateSnapshot);
    return stateSnapshot;
  }

  // ── 初始化 ───────────────────────────────────────────────────────────────
  const initial = state();
  if (PARAM_MODES.includes(initial?.control?.mode)) mode = initial.control.mode;
  enabledIntent = Boolean(initial?.control?.enabled);
  ensureValues(mode);
  renderModeSeg();
  renderParams();
  renderFromState(initial);
  refreshReadback();
  renderActivity();
  i18n.localize(root);

  const offState = typeof session?.subscribeState === 'function' ? session.subscribeState((snapshot) => renderFromState(snapshot)) : () => {};
  const offTick =
    typeof session?.subscribeTick === 'function'
      ? session.subscribeTick((snapshot) => {
          refreshReadback();
          if (continuous) sendSetpoint();
          // tick 也带状态快照：读回/门禁可能变化，刷新 chip（不重建控制参数，避免打断滑条拖动）
          renderFromState(snapshot);
        })
      : () => {};
  const offLang = i18n.onChange(() => {
    root.setAttribute('aria-label', i18n.t('ccAria'));
    renderModeSeg();
    renderParams();
    renderStateChip();
    renderPairIntent();
    renderThermal(state());
    renderActivity();
    refreshReadback();
    i18n.localize(root);
  });

  return {
    root,
    dispose() {
      ac.abort();
      offState();
      offTick();
      offLang();
    },
  };
}
