# Frontend module contract — FOUNDATION-01F · Mock slice v0

状态：本切片内部实现契约（不是产品对外契约）。零依赖 ES modules，无构建步骤，直接用 Chrome / Edge / WebView2 打开。
权威设计来源：`DESIGN.md`、`docs/product/design-system.md`、`docs/product/experience.md`、`docs/architecture/behavior-contract.md`。
已批准布局：工作台 = `docs/product/design-01c2/workbench-b-split.html`（B 固定分屏，负责人确认的默认态）；全局设备面板 = `docs/product/design-01c2/device-panel.html`（路线 α，D1–D9 待负责人逐条验收）。校准页布局**尚未验收**，本切片不实现（页签显示明确原因）。

## 0. 硬约束

- **不引入任何第三方依赖**：无 framework、无 UI 库、无图标库、无构建工具、无测试框架依赖（用 Node 内置 `node --test`）。这是遵守 AGENTS.md「未批准依赖不得引入」与 ARCH-01/D-02 未决的临时边界，不是生产栈决定。
- **Mock 必须显式**：数据来源 chip 显示 `Mock · 仿真`；所有命令面 title 标注「Mock：不接触真实传输」；不把 Mock 说成 Virtual Motor（Virtual Motor = 真实 wire 协议进程，本切片没有）。
- **零虚构**：设备身份/能力位/门禁/参数事实只能来自 `docs/architecture/device-compatibility.md`、`docs/product/design-01c2/device-research.md`、`docs/product/design-01c2/calibration-research.md`，以及已批准原型中已核对的固件 schema 行（parameters.json @ f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf）。参数表若只内置已核对行，UI 必须写「已核对 N / 113」，不得让用户以为全量。
- **不发明布局**：沿用原型 CSS 类与几何（340px 左栏 / 470px 参数面板 / 波形 flex / appbar 40 / tabs 34 / status 26）。
- **i18n**：所有用户可见文案走 `i18n.t(key)` 或 `data-i`（只挂叶子节点，带子元素时用独立 span）；每个视图用 `i18n.extend({zh:{},en:{}})` 注入自己的 key；不得在 JS/DOM 硬编码中文或英文。
- **状态语义**：颜色不作唯一载体（配文字/图标）；禁用必须带原因（title 与可聚焦文本）；不显示 0 代替"未识别/未知"；缺口必须断线，禁止跨缺口连线。
- **清理**：每个 `addEventListener`/订阅在 `dispose()` 中解除；不留定时器；切换语言/主题不得重建会话或复位草稿。

## 1. Core services（由 lead 实现，视图只消费）

```js
ctx = { session, i18n, theme, bus, format, icons }

i18n  = { lang: 'zh'|'en', t(key), setLang(l), onChange(fn) -> off, extend(dict), localize(root) }
theme = { mode: 'system'|'light'|'dark', effective: 'light'|'dark', set(mode), onChange(fn) -> off }
bus   = { on(type, fn) -> off, emit(type, payload) }
format= { num(v, d=2), numOrDash(v, d=2), time(sec), clamp(v, a, b), percent(v) }
icons = { svg(name, size=14) } // -> '<svg class="ic" ...><use href="#i-NAME"/></svg>'
```

可用图标（index.html sprite）：`gear sun moon monitor chevd chevr link check clock rec pulse layer zero warn play reset scale expand stop github`。

## 2. Session API（`src/session/mock-session.js`，由 lead 实现与维护）

```js
session.source = { kind: 'mock', label: 'Mock', simulated: true }

session.getState() -> {
  transport: { status: 'open' },                    // closed | opening | open | closing | failed
  device: {
    status: 'identified',                           // unidentified | handshaking | identified
    identity: { name, protocolVersion: 1, firmware: '0.1.0', algorithmMode: 15, node: 0 },
    capabilities: { raw: '63 + 64 + 128', source: 'CAPABILITY_READ', bits: [{ bit, key, on }] },
    gates: {
      enabled, inhibitConfirmed, commutationValid, adcZeroReady, outputLocked,
      layers: [                                     // 三层门禁，各带协议码与 i18n 原因键
        { id: 'enable', ok, labelKey, source: 'STATUS_READ', code, reasonKey },
        { id: 'arm',    ok, labelKey, source: 'STATUS_READ', code, reasonKey },
        { id: 'output', ok, labelKey, source: 'STATUS_READ', code, reasonKey },
      ],
    },
    storage: { status, sequence, statusSource: 'ID 48-51' }
  },
  control: { mode: 'mit'|'vel'|'pos'|'emit', enabled: bool, paused: bool },
  data: { playheadS, durationS: 60, freshMs, sampleRateHz: 1000 },
  recording: { status: 'idle'|'recording' },
  generation: 2,
  revision: 12
}

session.subscribeState(fn) -> off          // fn(state)，控制/设备/记录状态变化
session.subscribeTick(fn) -> off           // ~10 Hz，播放头推进后

session.telemetry = {
  sampleRateHz: 1000, durationS: 60,
  gaps: [[900, 951], [30500, 30541]],      // 样本索引区间 [i0, i1)，渲染必须断线
  tracks: [
    { id: 'pos', labelKey: 'trPos', unit: 'rad',   y0: -2, y1: 46 },
    { id: 'vel', labelKey: 'trVel', unit: 'rad/s', y0: -8, y1: 10 },
    { id: 'iq',  labelKey: 'trIq',  unit: 'A',     y0: -6, y1: 6  }
  ],
  channels: [                              // 5 通道（pos 实测 / vel 目标+反馈 / iq 目标+实测）
    { id: 'vel.target',   trackId: 'vel', labelKey: 'target',   unit: 'rad/s', colorToken: '--t1' },
    { id: 'vel.feedback', trackId: 'vel', labelKey: 'feedback', unit: 'rad/s', colorToken: '--t2' },
    { id: 'pos.measured', trackId: 'pos', labelKey: 'measured', unit: 'rad',   colorToken: '--t2' },
    { id: 'iq.target',    trackId: 'iq',  labelKey: 'target',   unit: 'A',     colorToken: '--t1' },
    { id: 'iq.measured',  trackId: 'iq',  labelKey: 'measured', unit: 'A',     colorToken: '--t2' }
  ],
  series: { ['channelId']: Float64Array(60000) },
  getPlayhead() -> number,
  isAtEnd() -> bool
}

session.commands = {
  setMode(mode), setEnabled(bool), setPaused(bool), setRecording(bool),
  sendSetpoint(values) -> { accepted: true, mock: true },
  clearFault() -> { accepted: false, reasonKey: 'mockNoDeviceAction' },
  saveZero()  -> { accepted: false, reasonKey: 'mockNoDeviceAction' },
  connect(), disconnect()
}
session.dispose()
```

## 3. View contract

```js
export function createXView(ctx) -> { root: HTMLElement, dispose(): void }
```

- `root` 为脱离文档的节点，由调用方插入；工厂函数内完成订阅。
- 视图不得操作 `root` 之外的 DOM（document 级监听必须在 `dispose()` 移除）。
- 优先复用 `styles/app.css` 中已批准的类；新增样式只写自己的 CSS 文件。
- 视图形如：`<aside class="col">`（控制栏）、`<aside class="parampanel">`（参数面板）、`<section class="mod scope">`（波形）。

## 4. 跨视图事件（bus）

| 事件 | 载荷 | 发出者 | 处理者 |
| --- | --- | --- | --- |
| `params:toggle` | — | 波形工具栏「参数」钮 | workbench（开/合参数面板） |
| `params:mode` | `{mode:'fixed'\|'collapsed'}` | 参数面板形态分段钮 | workbench |
| `device-panel:open` / `device-panel:close` | — | appbar 设备 chip / 面板关闭 | main / device-panel |

## 5. 文件所有权（禁止越界写）

| Owner | 文件 |
| --- | --- |
| Lead | `index.html`、`styles/tokens.css`、`styles/app.css`、`styles/shell.css`、`src/core/*`、`src/session/mock-session.js`、`src/session/telemetry.js`、`src/views/shell.js`、`src/views/workbench/workbench.js`、`src/views/pending.js`、`src/main.js`、`tools/*`、`tests/format.test.mjs`、`tests/i18n.test.mjs`、`tests/session.test.mjs`、`README.md`、`CONTRACT.md` |
| A（scope） | `src/views/workbench/scope.js`、`src/views/workbench/scope-math.js`、`tests/scope-math.test.mjs` |
| B（控制栏+参数面板） | `src/views/workbench/control-column.js`、`src/views/workbench/params-panel.js`、`src/session/params-data.js`、`tests/params-data.test.mjs` |
| C（设备面板） | `src/views/device-panel.js`、`styles/device-panel.css` |

## 6. 实现期偏差与补充（集成后回填，均经实际运行验证）

| # | 事项 | 实际约定 |
| --- | --- | --- |
| 1 | 工作台组合 | `createWorkbenchView(ctx)` 返回 `{ root: DocumentFragment, mount(host), getLayoutMode, dispose }`；`mount` 把三个子视图插入 `#viewHost`（`.stage` 网格），fragment 不能直接当 root 插入网格。 |
| 2 | 参数面板三态 | `fixed`/`collapsed` 由 workbench 应用（`.stage.no-params` + `parampanel[hidden]`）；`float` 未实现，面板内禁用并给原因。`params:mode` 由面板发出、workbench 应用后回发，scope 用其同步「参数」钮按压态。 |
| 3 | 设备面板 | 视图 emit `device-panel:open/close`；appbar chip → `bus.emit('device-panel:open', {trigger})` → main 调 `panel.open(trigger)`。遮罩不覆盖 appbar（STOP 常驻可点，experience.md 要求），面板内「打开校准页签」emit `tab:calibrate`（main 切页）。 |
| 4 | 会话暂停语义 | **暂停只停视图跟随，不停止采集/记录**：`mock-session` 在传输 open 且未到缓冲区末尾时持续推进 `playheadS`（`control.paused` 只影响 scope 的跟随与 UI 文案）。 |
| 5 | 验证辅助 | `session.commands.restartReplay()` 仅用于截图/回归时复位播放头（Mock 开发辅助，不改变使能/记录状态）。 |
| 6 | i18n 命名空间 | 各模块 `i18n.extend` 注入自己的 key（`scope.*`、参数面板/控制栏各自前缀、设备面板 `dp*`）；`i18n.tf` 支持 `{n}` 占位符。STOP 拒绝原因等会话 reasonKey 归 shell 词条。 |
| 7 | 窄宽自适应 | 波形视图用容器查询（`container-type:inline-size`，容器=波形列宽）：<520px 时工具栏换行、轨道读数收纳；不引入 JS 断点，依赖 Chromium ≥105（Chrome/Edge/WebView2 evergreen）。 |
| 8 | 依赖边界 | 全程零第三方依赖；`node:test` 为 Node 内置、Chrome 为验证工具，不是产品依赖。Future React/Vite/Tauri 属 ARCH-01 决定，本切片不预判。 |
| 9 | 评审辅助门控 | `?dev=1` 时 `ctx.dev = true`；设备面板「状态（演示）」分段与说明只在该模式显示（`.dp-no-demo` 隐藏），产品界面不得出现 D/Q 评审编号。 |
| 10 | Mock 遥测 | `state.thermal = {motorTempC, driverTempC, busVoltageV, source:'mock', simulated:true}`；控制栏优先展示并标注「Mock 合成读数（仿真），非设备实测」，无读数才显示「—」+ 原因。 |
| 11 | 颜色语义 | 红色专属 STOP/危险动作；记录/录制用品牌橙（`.tbtn.recbtn.on`），状态栏记录项同色。禁止两者共用危险红。 |
| 12 | 光标读数条 | `.cursor-chip` 为轴与数据条之间的静态 22px 读数条（CSS `order:4`，数据条 `order:5`），不得再用绝对定位浮层覆盖绘图区；容器 <520px 时仅保留 T1/T2/Δt。 |
| 13 | 响应式默认 | 视口 ≥1366 默认固定分屏（B 基线）；<1366 默认收起参数面板；用户手动切换（`params:mode` 带 `user:true` / `params:toggle`）后 `manual=true`，resize 不再自动覆盖；监听在 dispose 移除。 |
| 14 | hidden 权威 | 全局 `[hidden]{display:none!important}`（shell.css）。组件类里的 `display` 不得覆盖 hidden；收起/隐藏状态必须真正不占位、不可读。 |
| 15 | i18n 动态文案 | 含插值的文案（如「按钮意图…设备回读…」）必须在每次语言切换时按当前语言重新生成，不能只在状态变化时生成；`data-i` 只用于静态叶子。 |

