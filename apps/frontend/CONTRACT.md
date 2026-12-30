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

## 7. 第二轮接口（2026-12-13：设备面板压挤 / 波形键盘 / 事件·记录底部面板）

### 7.1 会话事件与记录（lead 实现，`mock-session.js`）

```js
session.events = {
  list(): EventRecord[],          // 按发生顺序（旧→新），最多 200 条（有界）
  subscribe(fn): () => void       // 新事件时回调 fn(record)
}
EventRecord = {
  seq: number,
  kind: 'transport'|'device'|'control'|'command'|'recording'|'data'|'system',
  severity: 'info'|'warn'|'error',
  key: string,                    // i18n key（由视图翻译，如 'evTransportOpen'）
  params?: object,                // 占位符参数
  mockTimeS: number,              // Mock 回放时间（用于点击跳到波形）
  wallIso: string,
  generation: number,
  code?: string                   // 协议结果码（BAD_STATE / OUTPUT_LOCKED / …），可选
}

session.recordings = {
  list(): RecordingRecord[],      // 旧→新，最多 50 条
  subscribe(fn): () => void
}
RecordingRecord = {
  id: string, startedMockS: number, endedMockS: number|null,
  status: 'recording'|'completed'|'cancelled',
  samples: number, gapCount: number,
  written: false                  // Mock 不写盘，UI 必须如实呈现
}
```

事件产生点（最低要求）：会话启动、连接请求/握手完成/断开、模式切换、使能/失能（含拒绝与原因码）、单发命令、STOP 被拒绝、设备级动作被拒绝、记录开始/结束、回放结束、已知数据缺口（启动时各一条 info）。

### 7.2 新增 bus 事件

| 事件 | 载荷 | 发出者 | 处理者 |
| --- | --- | --- | --- |
| `bottom-panel:open` | `{tab:'events'\|'records'}` | shell 状态栏按钮 | main → bottom-panel.open(tab) |
| `bottom-panel:close` | — | bottom-panel | main/shell 同步 aria-expanded |
| `scope:seek` | `{timeS:number}` | bottom-panel 事件行 | scope：暂停跟随 + 窗口居中到该时刻 |

### 7.3 视图契约

```js
createBottomPanel(ctx) -> { root: HTMLElement, open(tab), close(), isOpen(), dispose() }
```

- 底部面板固定在状态栏之上（`bottom:26px`），高度 240px，`z-index:45`（低于菜单 50、设备面板 60）；两页签「事件 / 记录」；Esc 关闭；关闭后焦点回到触发按钮。
- 事件行可点击（带 `mockTimeS`）→ `bus.emit('scope:seek', {timeS})`；记录行动作（打开/导出/定位）在 Mock 下禁用并给出**可见**原因（不写盘、无文件）。
- 文案全部 i18n；来源与「Mock 不写盘/不上传」必须显式；颜色不作唯一级别载体（级别配文字）。

### 7.4 第二轮文件所有权

| Owner | 文件 |
| --- | --- |
| D（底部面板） | `src/views/bottom-panel.js`、`styles/bottom-panel.css`、`tests/bottom-panel.test.mjs` |
| E（波形键盘） | `src/views/workbench/scope.js`、`src/views/workbench/scope-math.js`、`tests/scope-math.test.mjs`（追加） |
| Lead | `src/session/mock-session.js`（事件/记录）、`src/views/shell.js`（状态栏入口）、`src/main.js`（接线）、`src/views/device-panel.js`（压挤切换）、`styles/device-panel.css`、`styles/shell.css`、`tools/verify.mjs`、文档 |

### 7.5 集成约束（第二轮落地，2026-12-13）

- **状态栏稳定 DOM**：7 个条目在启动时建一次，之后只就地改文本/tone/title/aria-expanded；禁止 `innerHTML` 整体重建（每 100ms 重建会摧毁焦点与 aria-expanded，导致"关闭后焦点回触发按钮"失败）。入口按钮 `[data-panel]` 点击时 emit `{tab, trigger}`。
- `bottom.open(tab, trigger?)` 第二参用于关闭后焦点回退；`window.__falcon.openBottomPanel(tab)` 走 `bus.emit('bottom-panel:open')`（与状态栏同路径），保证 aria-expanded 同步。
- **压挤布局**：`body.dp-docked` + `#devicePanel.dp-docked`；仅 `innerWidth ≥ 1440` 可用；压挤时 `aria-modal=false`、遮罩隐藏、Tab 不劫持；关闭/窗口变窄自动复位。默认仍是覆盖（路线 α）。
- **缺口时间格式**：`evGapKnown` 的 from/to 以 2 位小数显示（41 样本 ≈ 0.041 s，1 位小数会显示成「30.5–30.5」看似零宽缺口）。
- **波形键盘**：键位表见 design-system §2.9；`scope:seek` 载荷接受 number 或纯数字字符串，非法载荷忽略不抛错；键盘缩放/平移/seek 均暂停跟随（`control.paused=true`）。轨道容器带 `aria-keyshortcuts`；Esc 优先级见 design-system §2.9（先退轨道焦点，再关面板）。

### 7.6 第三轮补充（2026-12-13）

- 记录「定位」语义：`locateEnabled = Number.isFinite(record.startedMockS)`；点击 `bus.emit('scope:seek', { timeS: startedMockS })`，不关闭面板、不依赖记录文件。`打开/导出` 仍因 `written=false` 禁用，可见原因只解释文件类动作。
- 录制中数据以 1Hz 就地刷新（`renderRecords()` 签名未变时只更新数字单元格），不得随 10Hz tick 重建 DOM。
- 底部面板回归覆盖：英文无中文残留、深色主题、1280×800 几何（左右 12 / 底 26 / 高 240 / 无溢出）。

### 7.7 第四轮补充（2026-12-13）

- 底部面板**覆盖/压挤**切换：默认覆盖（`body.bp-squeezed` 不存在）；压挤需 `innerHeight ≥ 720`，通过 `body.bp-squeezed .stage{padding-bottom:252px}` 让内容上移，不覆盖波形/数据条；关闭面板或高度不足自动复位。面板仍为 fixed 底部抽屉，两模式几何相同。
- 回归断言：默认覆盖、压挤后 Iq 轨与数据条 bottom ≤ 面板 top、stage 高度 ≥400、切回恢复。

### 7.8 第五轮补充：偏好持久化（2026-12-13）

```js
// ctx.prefs（core/prefs.js，零依赖）
createPrefs(storage) -> { get(key, fallback), set(key, value): boolean, clear(), onChange(fn), all() }
```

- **只存 UI 布局/视图偏好**，白名单：`paramsMode('fixed'|'collapsed')`、`deviceDock(boolean)`、`bottomSqueeze(boolean)`、`bottomTab('events'|'records')`；存储键 `falcon.prefs.v1`。**禁止**存设备事实、安全状态、草稿值、命令/记录数据。
- 非法值/未知 key 拒绝写入；损坏 JSON、无 storage、写入抛错（隐私模式/配额）一律退化为默认，不抛错、不阻塞页面。
- 持久化时机：只在**用户显式操作**时写（参数面板切换、设备面板压挤切换、底部面板压挤切换/页签切换）；窗口变窄等被动复位**不覆盖**偏好。
- 响应式优先级：`innerWidth < 1366` 时参数面板一律收起（波形优先），该形态不持久化；`bottomTab` 只在面板已打开时持久化（初始化默认 events 不得覆盖用户选择）。
- 设备面板/底部面板打开时按偏好恢复（设备压挤需宽 ≥1440、底部压挤需高 ≥720，否则回退覆盖）。

### 7.9 第六轮补充：事件筛选/搜索（2026-12-13）

```js
export function filterEvents(list, {severity:'all'|'info'|'warn'|'error', query:string}, textOf?) -> EventRecord[]
```

- 纯函数，视图把 `textOf(record)` 传入（已翻译文案）；匹配字段 = 翻译文案 + `code` + `params` 值 + `seq` + `generation`，**不含内部 key/kind/severity**（避免 `evRecordingStopped` 被 "stop" 误命中）。
- 筛选只影响渲染：数据源（`session.events.list()`）不变，计数显示筛选后条数；无匹配时显示独立空态 `bpEmptyEventsFiltered`，与"本会话尚无事件"区分。
- 筛选激活时禁用增量插入路径（强制全量重渲染），避免与过滤后的 seq 序列不一致；筛选状态为会话内状态，不持久化。

### 7.10 第七轮补充：面板键盘/焦点（2026-12-13）

- `nextFilterIndex(currentIndex, key, count)`（导出纯函数）：ArrowLeft/Right/Up/Down 循环，Home/End 到两端，非导航键返回 -1；非法下标按 0 处理。
- 级别 chips 为 **roving tabindex 单选组**：选中项 `tabindex=0` 其余 `-1`；方向键切换即选中并聚焦（`aria-pressed` 同步）。
- `/`（无 Ctrl/Meta/Alt、焦点不在 input/textarea/contenteditable）→ 聚焦事件搜索框；搜索框 `aria-keyshortcuts="Slash"`。
- 面板内 Esc 优先级：搜索框有内容 → 清空搜索（不关面板）；否则关闭面板并回焦触发按钮（与设备面板/轨道 Esc 策略一致：先处理更局部的语义）。

### 7.11 第八轮补充：参数面板键盘（2026-12-13）

- 焦点在参数面板内、非输入框、无 Ctrl/Meta/Alt 时按 `/` → 聚焦参数搜索（`aria-keyshortcuts="Slash"`）。
- 参数搜索框内 Esc → 清空搜索并恢复列表（`stopPropagation`，不关闭其它面板）。
- 行是 `role=button`（Enter/Space 展开详情），`Ctrl+Enter` 批量提交草稿（既有）；键盘流不改变任何写入门禁。

### 7.12 第十轮补充：roving 导航共用实现（2026-12-13）

- 新增 `core/roving.js`：`nextRovingIndex(currentIndex, key, count)`——左右/上下循环、Home/End 到两端、非导航键返回 -1、非法下标按 0；零依赖、纯函数（单测）。
- 使用方：底部面板筛选 chips（`nextFilterIndex` 作为兼容别名继续导出）、参数面板组树（↑/↓/Home/End 移动并选中，roving tabindex：选中项 0 其余 -1）。
- 行为约束：键盘选中即生效（等价点击），重绘后把焦点还给新选中项；不改变数据/门禁语义。

### 7.13 第十一轮补充：诊断摘要复制（2026-12-13）

- 新增 bus 事件 `toast:show` `{text:string, kind:'ok'|'warn'}`：视图请求外壳 toast；shell 统一渲染（4.2s 自动隐藏）。
- `buildDiagnosticsSummary(state)`（device-panel 导出纯函数）：返回 `{mock:true, lines:[{labelKey, value, ok?}]}`；只使用会话快照真实字段，未知一律 `value:null`（视图显示「未识别」，不填 0）；门禁层保留协议结果码 + `ok`（false 时视图附 `FAIL`）。
- 复制摘要：优先 `navigator.clipboard.writeText`；成功/失败都经 `toast:show` 给**可见**反馈（失败不静默、不假装已复制）；摘要首行标注「Mock · 仿真，非设备实测」，末行标注事实来源。

### 7.14 第十二轮补充：游标键盘（2026-12-13）

- `moveCursor(cursors, which, deltaS, durationS, minGapS=0.001)`（scope-math 导出纯函数）：`which='t1'|'t2'`，夹取 `0..durationS`，保持 `T1 < T2`（最小间隔 1ms），结果保留 6 位小数避免浮点尾差。
- 轨道键位：`[`/`]` → T1 ∓/±10ms；`;`/`'` → T2 ∓/±10ms；Shift 变体（`{`/`}`/`:`/`"`）为 ±100ms。
- 任意游标移动视为检视：自动脱离实时跟随（与平移/缩放一致），刷新游标读数条与波形；不改变记录/事件/设备事实，不移动 DOM 焦点。
- 轨道 `scope.kbTitle`（title/aria）同步补充键位说明。

### 7.15 第十三轮补充：边界/压力回归（2026-12-13）

- 数据上限（session 侧事实）：事件 **200**、记录 **50**；UI 不假设更多，面板行数/计数随上限收敛，不无限增长。
- 渲染预算（headless 实测，非产品承诺）：200 行事件全量渲染 <800ms、50 条记录 <400ms（当前实测各约 5ms）；满载下筛选结果精确（行数 = 该级别事件数）且计数同步。
- 游标边界：`T1` 夹取 `0`，`T2` 夹取 `[T1+1ms, 60s]`；键盘连续越界按键不抛错、不破坏 `T1 < T2`。
- 回归位置：`tools/verify.mjs`「边界/压力回归」段；仅用会话真实事件（Mock STOP 拒绝）与真实记录，不伪造数据。

### 7.16 第十四轮补充：i18n 完整性审计（2026-12-13）

- `tests/i18n-audit.test.mjs`（node:test，零依赖）：静态扫描 `src/` 下 .js/.html：
  - 引用侧：`data-i`/`data-i-aria`/`data-i-title`/`data-i-placeholder`、`t()`/`tf()`/`tr()`、视图与参数数据的静态 `labelKey`、事件 key（`ev*`）、`scope.*` 字面量；
  - 定义侧：按行首 `key:` 约定 + 字符串感知括号匹配提取各模块 `zh`/`en` 字典块。
- 断言：引用 key 在 zh 与 en 都存在；每个字典块 zh/en key 集合一致；跨模块重复 key 的值不冲突（`extend` 是 `Object.assign`，冲突会静默覆盖）；并检查解析覆盖度（≥7 个字典块、≥300 词条、≥150 引用），防止审计空转。
- 已知边界：模板表达式（含 `${}`）与运行时拼接 key 不参与静态审计；此类 key 必须来自静态映射表（scope LEGEND_KEYS / TRACK 标题映射等）。telemetry 的 `labelKey` 是间接映射，不按 i18n key 审计。

### 7.17 第十五轮补充：参数草稿安全与可见性（2026-12-13）

- 面板头新增「未提交 {n}」chip（amber，`data-role="draftChip"`，`hidden` 当 n=0）：只反映本地草稿数，不进入设备事实；`renderFooter()` 统一刷新（编辑/提交/读回/默认/放弃/语言切换都会走到）。
- 草稿安全不变量（headless 验证）：面板收起→展开、切语言、打开/关闭设备面板后草稿值不丢；**不会**因这些操作被自动提交（`pending` 计数不变）；放弃草稿后 chip 消失。
- 草稿编辑仍不受写入门槛限制（本地内存），提交/保存仍受 DISABLED+INHIBIT 门禁；面板头只显示计数，不提供"一键提交"（避免误操作）。

### 7.18 第十六轮补充：跟随暂停/恢复（2026-12-13）

- 轨道键盘新增 `F`：切换实时跟随（`session.commands.setPaused(!paused)`），与点击「实时 / 已暂停」chip 等价；已加入轨道 `aria-keyshortcuts` 与 `scope.kbTitle`。
- 「实时 / 已暂停」chip 是按钮：`aria-pressed` 同步，title 与 aria-label 均宣告**动作**（恢复实时跟随 / 暂停显示），不是纯状态词。
- 语义不变：暂停只停**显示跟随**，采集/记录继续；平移/缩放/游标移动仍会自动暂停跟随；恢复后播放头继续推进（headless 验证 `playhead` 前进 >50ms）。

### 7.19 第十七轮补充：图例显示/隐藏（2026-12-13）

- 轨头图例为按钮（`aria-pressed` = 显示中，`aria-label` = 通道名 + 动作提示），点击/Enter/Space 切换通道可见性；会话内状态，不持久化。
- 隐藏语义：曲线 `visibility=hidden`（不删除 DOM/数据）、图例 `.off` 变淡、轨头当前值显示 `—` 且 title 说明「已隐藏」，**不把隐藏伪装成无数据**；恢复后读数与曲线一起回来。
- 数据来源不变：`telemetry.series` 只读，隐藏只影响绘制与读数展示；`data-channel` 属性用于测试/诊断定位（非业务契约）。
- 语言切换时 aria-label 随 i18n 刷新（`refreshLegendA11y()` 由 `updateScopebarLabels()` 调用）。

### 7.20 第十八轮补充：面板共存与 Esc 层级（2026-12-13）

- 布局：`body.dp-docked` 时 `#bottomPanel{right:624px}`——底部面板只占 stage 宽度，不压住设备面板；底部自身压挤（`body.bp-squeezed`）与设备压挤可叠加。
- Esc 层级（同一 document keydown 注册顺序不再导致"一次 Esc 关两个"）：
  - 设备面板**压挤**且底部面板打开 → 底部面板（浮层 z 45）先关，设备面板不动；
  - 设备面板**覆盖**（z 60）打开 → 设备面板先关，底部面板不动；
  - 仅一个面板打开 → 各自关闭并回焦触发元素。
- 关闭面板时 `resetSqueezed()` 清除 `bp-squeezed`，不留下"无面板却仍让出底部空间"的布局残留。

### 7.21 第十九轮补充：偏好持久化矩阵回归（2026-12-13）

- 存储：`localStorage['falcon.prefs.v1']`，白名单 4 键——`paramsMode('fixed'|'collapsed')`、`deviceDock(boolean)`、`bottomSqueeze(boolean)`、`bottomTab('events'|'records')`；其余键/类型一律丢弃。
- 回归矩阵（headless）：
  1. 显式设为非默认组合 → 再显式改回默认 → 重载后按**最后一次**用户选择恢复；
  2. 1280 重载：参数面板按响应式收起（<1366），但 `paramsMode` 偏好仍保留 `fixed`；回 1440 重载恢复固定分屏（窄屏不覆盖偏好）；
  3. 损坏 JSON → 静默退化为默认、无未捕获错误、无布局类残留；
  4. 部分非法值 → 逐键清洗（合法键保留、非法键丢弃、非白名单键不进入）。
- 语义边界：只持久化布局/视图偏好，不持久化设备事实、安全状态、草稿或数据。

### 7.22 第二十轮补充：文档一致性审计（2026-12-13）

- `tests/docs-consistency.test.mjs`（node:test，零依赖）锁定文档漂移：
  1. evidence 报告 `## N.` 章节号连续（1..N，无跳号/重号）；
  2. evidence **最后一个**「复验（实际运行）」的 `node --test` 与 `verify.mjs` 计数，必须与 `docs/status.md` 声明一致（status 是项目状态事实源）；
  3. evidence 引用的截图文件必须存在于 `apps/frontend/evidence/`（无坏链；简写如 `a.png / -1280x800.png` 不作为独立文件）；
  4. CONTRACT §7.x 与 §8.x 小节号连续，且 §8 草案存在。
- 约定：每轮改动后若计数变化，先更新 evidence 最新小节与 status，再跑 `node --test`（审计会直接失败，防止"文档说 90、实际 86"这类漂移）。

### 7.23 第二十一轮补充：双语布局回归（2026-12-13）

- 英文文案长于中文，布局按语言微调（不改变结构）：
  - `html[lang="en"] .pp-tree{width:124px}`（中文 104px）；`.pp-g` 行高自适应（min-height 25px、最多两行、`overflow-wrap:break-word`），不重叠不横向溢出；
  - 参数状态列 88→100px；英文状态词缩短为 `Consistent` / `Awaiting ack` / `Unsaved`（完整语义仍由行 title 承载）。
- headless 回归：英文 1440 下工具栏/状态栏/参数头/设备面板/底部面板无横向溢出、无截断（`scrollWidth > clientWidth+2` 检测，忽略 `.sr-only`）；1280 英文工具栏不横滚、轨道标题不竖排；新增英文/深色证据截图。

### 7.24 第二十二轮补充：可访问性收口（2026-12-13）

- **状态播报**：新增 `#srStatus`（`role=status`、`aria-live=polite`、`aria-atomic=true`，视觉隐藏）；只播报状态**迁移**（传输/设备/世代/记录/回放结束），不随 100ms 刷新刷屏；状态栏本身不设 `aria-live`。文案 `srAnnounce`（zh/en）+ 变更项可见文本拼接。
- **减少动效**：`@media (prefers-reduced-motion: reduce)` 全局关闭 `transition` 与 `animation`（此前只关 transition，靠各面板单独补 animation:none）；headless 用 CDP 模拟 reduce 断言 `animation-name:none`、`transition-duration:0s`。
- **焦点可见**：全局 `:focus-visible` 2px 实线轮廓（含工具栏按钮、行、图例、搜索框），headless 断言聚焦后 `outline-style:solid`、宽度 ≥2px。

### 7.25 第二十三轮补充：主题对比度（2026-12-13）

- 新增文本专用 token（填充/描边仍用 `--brand`/`--ok`，避免改变已批准视觉基线）：
  - 浅色 `--brand-text:#B8420A`（on surface 5.49、on canvas 5.12）、`--ok-text:#17795A`（5.36 / 4.99）；
  - 深色 `--brand-text:#FF8A4C`（7.30 / 7.68）、`--ok-text:#4AD8A6`（9.47 / 9.96）。
- 文本场景切换到文本 token：记录按钮、状态栏记录/已识别、参数状态（`pp-st.ok/brand`）、压挤/筛选按钮选中态、派生参数标记。
- 审计工具 `tools/contrast.mjs`（仅测试用，不进入运行时）：`parseColor` / `relativeLuminance` / `contrastRatio`，单测覆盖 hex/rgb/rgba 与已知灰阶；`verify.mjs` 读取浅/深主题实际计算样式，断言文本 ≥4.5、图形（t1/t2/t3）≥3.0，并验证品牌文字实际使用 `--brand-text`。
- 边界：对比度按 token 静态计算（不覆盖渐变/半透明叠加场景）；修改颜色 token 仍属设计基线变更，需负责人确认（本轮仅新增文本 token，未改基线值）。

### 7.26 第二十四轮补充：焦点管理（2026-12-13）

- 全局无正 `tabindex`（Tab 顺序 = DOM 顺序）；面板/轨道/行等可聚焦元素均显式管理。
- 设备面板（覆盖式）为模态抽屉：打开聚焦关闭按钮；Tab 从末尾回首个、Shift+Tab 从首个回末尾（焦点陷阱）；压挤（非模态）不陷阱。
- 参数面板收起时若焦点在面板内（行/搜索/组树），焦点移到工具栏「参数」按钮，避免随 `hidden` 丢失（`scope.js` 的 `params:mode` 订阅）。
- 底部面板打开聚焦当前页签、关闭回焦触发元素；设备面板关闭回焦触发元素（既有，回归断言）。

### 7.27 第二十五轮补充：空态/错误态（2026-12-13）

- **记录空态**：新会话记录页显示「本会话尚无记录」，0 行、计数与汇总均为「共 0 条」；不渲染占位行。
- **参数搜索空态**：无匹配时显示「无匹配的已核对参数」，不显示虚构行；清空搜索恢复列表。
- **未识别态**：断开后设备面板显示「未识别」，协议/固件等未知字段不显示 0；数据面（波形）同时横幅+降饱和失效，重连恢复。
- **事件空态**：本会话尚无事件时显示独立文案；筛选无匹配时使用另一条空态（与"无事件"区分，见 §7.9）。
- 原则：空态文案必须说明"为什么没有"（无记录/无匹配/未识别/未连接），禁止用 0 或空表冒充事实。

### 7.28 第二十六轮补充：窄屏组合与 Esc 同节点监听（2026-12-13）

- 1280×800 × 深色 × 英文组合回归：设备面板只能覆盖（压挤按钮 disabled + title 原因）、面板右锚不溢出；底部面板覆盖几何 240px 正确；底部压挤可用且无水平溢出。
- 修复真实缺陷：设备面板与底部面板都在 `document` 上以 capture 监听 Esc，`stopPropagation()` 不会阻止**同一节点**的后续监听 → 一次 Esc 关两个面板。关闭路径改用 `stopImmediatePropagation()`；设备面板覆盖式时只关设备，压挤共存时只关底部（§7.20 语义不变）。
- 组合断言：1280 下先开设备再开底部，第一次 Esc 后 `deviceOpen=false / bottomOpen=true`，第二次 Esc 后两者皆关；新增深色英文 1280 证据截图。

### 7.29 第二十七轮补充：禁用原因对读屏可达（2026-12-13）

- 禁用控件除可见原因与 `title` 外，必须有 `aria-describedby` 指向**可见**原因节点（title 对读屏/触屏不可靠）：
  - 记录「打开/导出」→ `#bp-reason-<recordId>`（每行可见原因 span）；
  - 参数行「提交/默认」（门禁锁定时）→ `#pp-gate-<paramId>`（行内门禁说明）；
  - 设备来源「Virtual Motor / 物理设备」→ `#<uid>-src-note`（来源说明段落）。
- 回归：headless 断言禁用按钮的 `aria-describedby` 目标存在且文本非空；并修正测试自身因 renderList 重建 DOM 导致的 stale row 引用问题（按 id 重新查询）。

### 7.30 第二十八轮补充：重复/并发操作幂等（2026-12-13）

- `connect()`：已在 `open`/`opening` 时重复调用返回 `{unchanged:true}`，不重置握手、不重复记 `evConnectRequested`、不重复递增世代（双击重连 = 一次连接）。
- `disconnect()`：已 `closed` + `unidentified` 时重复调用返回 `{unchanged:true}`，不重复记 `evDisconnected`。
- `setRecording` / `setEnabled` / `setPaused` 本就按状态比较幂等；`sendSetpoint` 同值 1s 内去重。
- 回归：事件订阅计数（不依赖有界缓冲长度）断言双击重连只 1 次请求、重复断开只 1 次事件、重复开始/停止记录各只生效一次；面板快速开关 6 次后最终关闭、无重复 toast 节点、无水平溢出、传输状态一致。

### 7.31 第二十九轮补充：文本与术语一致性（2026-12-13）

- `i18n.entries()`：只读词典快照（验证/审计用，不暴露内部引用）。
- 审计工具 `tools/i18n-lint.mjs`（仅测试用）：单位间距（`%` 前无空格，其余单位前恰好一个空格）、英文词条无 CJK、术语唯一（读回/回读、压挤/压缩、未识别/未辨识、缺口/断点、世代、草稿）。
- 修复：控制栏与参数组名统一为「读回」（原「回读」）；语言切换时清空 live region 旧语言播报（避免读屏残留/重复朗读）。
- 回归：headless 对**词典全量**审计（0 违规）+ 渲染抽检（英文界面无中文残留、中文界面无 undefined/NaN/占位符）。

### 7.32 第三十轮补充：波形交互性能预算（2026-12-13）

- 预算（headless 实测，headless 环境比真实浏览器保守）：
  - 平移（←/→）单次渲染 **<120ms**、连续 10 次合计 **<900ms**；
  - 缩放（+/-）、游标移动（`[`/`]`）、图例显隐单次 **<140ms**；
  - 波形 DOM 有界：路径元素 ≤40、路径 `d` 总长 <3,000,000 字符、刻度元素 ≤200。
- 计时口径：`performance.now()` → 派发交互 → 双 `requestAnimationFrame`（确保 rAF 渲染完成），覆盖 60 s 窗口满载数据。
- 说明：预算不是性能门禁（真实硬件/WebView2 待测，见 DESIGN-01E），用于防止"某次改动让交互从毫秒级退化到秒级"。

### 7.33 第三十一轮补充：草稿输入校验（2026-12-13）

- 草稿输入（`input[data-draft-id]`，`change` 触发）：
  - 越界：按行 `min`/`max` 夹取，并显示可见原因「超出范围，已夹取到 {min} – {max}」（`role=status`、输入框警告边框、`aria-describedby` 指向原因）；
  - 非法：丢弃并回显真实草稿状态，显示可见原因「非法数值，已忽略（请输入数字）」；
  - 有效输入或放弃草稿后清除提示；不改变写入门禁与草稿只存本地内存的语义。
- 回归：headless 选一个同时有 min/max 的参数行，验证越界被夹取且提示可见、非法输入被忽略且提示可见、清理后草稿 chip 不残留。

### 7.34 第三十二轮补充：Windows 高对比度（forced-colors）（2026-12-13）

- `@media (forced-colors: active)`：系统压平颜色时，圆点/色块（设备状态点、记录点、参数状态点、图例色块、记录状态点）补 `1px solid CanvasText` 边框；选中态（`aria-pressed=true`）补 `2px solid Highlight` 轮廓，保证"颜色不是唯一状态载体"。
- 回归：CDP 模拟 `forced-colors: active`，断言媒体查询命中、圆点边框 solid ≥1px、选中态轮廓 solid ≥2px；测试后复位媒体模拟。
- 说明：headless 模拟只验证 CSS 分支生效，真实 Windows 高对比度主题/DPI 仍需人工走查（DESIGN-01E 项）。

### 7.35 第三十三轮补充：用户旅程闭环与断开安全语义（2026-12-13）

- 修复安全语义缺陷：`disconnect()` 现在同时撤销使能（`enabled=false`）——此前断开后仍保留"已使能"，重连后会显示为已使能，违反 behavior-contract「重连和恢复不自动继续运动」。重连后必须由用户重新使能。
- 端到端用户旅程回归（单块断言）：连接 → 使能 → 记录 → 停止（written=false、样本 >0）→ 断开（stale 横幅）→ 重连（transport=open、stale 清除、**enabled 保持 false**）。
- 单测：`session-events.test.mjs` 新增"断开撤销使能，重连不自动恢复运动"。

### 7.36 第三十四轮补充：收口（2026-12-13）

- 第二轮 10 轮迭代完成；门禁：`node --test` 99/99、`node tools/verify.mjs` 123/123、审计 error 0/warn 0。
- 收口摘要见证据报告 §43；后续改动仍须满足：零第三方依赖、不实现未验收布局、不虚构设备事实、每轮文档与计数同步。

### 7.37 第三十五轮补充：状态转换稳定性（2026-12-13）

- **Resize**：设备面板在 1440 压挤状态下缩到 1280，自动释放为覆盖（`setDocked(false)`，非用户操作不写偏好），面板保持打开、不溢出、压挤按钮禁用；回宽屏后不自动重新压挤（以用户显式选择为准）。
- **语言/主题切换**：底部面板打开且搜索框聚焦/有查询词时切换 zh↔en、light↔dark，面板打开状态、页签、查询词与焦点保持不变；切换后可正常关闭。
- 回归：headless 用 CDP 实际改视口（1440→1280→1440）与真实 API 切换语言/主题，断言上述状态；测试结束清理本轮写入的布局偏好，避免污染后续"覆盖式默认"断言。

### 7.38 第三十六轮补充：Toast 反馈行为（2026-12-13）

- 单节点复用：重复触发只更新同一 `#toast`（不叠加、不重建），并重置 4.2s 计时器。
- 不抢焦点：toast 出现/刷新时焦点保持在触发控件（如设备面板「复制摘要」）。
- 几何：底部居中悬浮，位于 STOP 按钮下方，不遮挡 STOP、不超出视口。
- 语义：`role=status` + `aria-live=polite`；`data-kind=ok|warn` 仅改变边框/语气，图标与文案承载含义（颜色不作唯一载体）。
- 回归：headless 断言单节点、重复刷新、焦点保持、与 STOP 无重叠、视口内、4.6s 后自动隐藏。

### 7.39 第三十七轮补充：高频切换稳定性（2026-12-13）

- 视图（工作台↔校准）10 次、主题 10 次、语言 10 次快速切换后：波形仍为 3 轨、路径数有界（≤40）、状态栏与 toast 节点各 1 个、参数面板默认可见、页面无水平溢出；会话不重置（传输保持 open、事件流未清零）。
- 回归：headless 单块断言；视图切换走 `switchView` 真实路径（不是直接改 DOM）。

## 8. 记录文件格式（前端草案，**未批准**，2026-12-13）

状态：**候选草案**，需后端/协议负责人批准后才能实现；当前前端 Mock **不写盘**、不提供文件（`written` 恒 `false`，打开/导出禁用并给可见原因）。本节只定义将来接真实记录时的前端接口与文件字段，避免 UI 先造出假格式；未批准前不得实现写盘/导出。

### 8.1 候选文件格式（JSONL，schema v1）

- 第一行 header，随后每行一个样本（或小批次），最后一行 footer。
- header：
  ```json
  {"format":"falcon.record","version":1,"source":"mock|virtual|physical",
   "device":{"protocolVersion":1,"firmware":"0.1.0","algorithmMode":15,"node":0},
   "session":{"startedWallIso":"…","startedMockS":0.0,"sampleRateHz":1000,
     "channels":[{"id":"pos","labelKey":"chPos","unit":"rad"}],
     "gaps":[[900,951],[30500,30541]]},
   "provenance":{"firmwareCommit":"f93e47a","mock":true}}
  ```
- 样本行：`{"seq":123,"t":0.123,"values":{"pos":1.0,"vel":5.0,"iq":0.25}}`
- footer：`{"endedWallIso":"…","endedMockS":12.3,"samples":12300,"status":"completed|cancelled","gaps":2}`
- 规则：样本只来自会话事实（不补造/不插值）；缺口在 header 显式登记（渲染断线的同一事实）；Mock 文件必须 `source=mock` 且 `provenance.mock=true`；checksum v1 不强制。

### 8.2 前端会话接口（将来实现；当前仅契约）

| 接口 | 语义 | Mock 现状 |
| --- | --- | --- |
| `session.recordings.open(id)` | 返回 `{metadata, reader}`；无文件时拒绝 `{accepted:false, reasonKey}` | 无文件 → 拒绝（UI 打开禁用+可见原因） |
| `session.recordings.export(id, {format:'jsonl'})` | 导出到用户选择位置；返回 `{accepted, path?}` | 拒绝 `mockNoRecordFile`（UI 导出禁用+原因） |
| `session.recordings.locate(id)` | 返回记录起点 `timeS`（只读导航，不依赖文件） | **已实现等价行为**：UI 直接 `scope:seek(startedMockS)` |

记录页动作映射：打开=open、导出=export、定位=locate；`written=false` 时打开/导出禁用并显示原因（现状）。

### 8.3 未决（须协议/后端负责人决定，前端不得先行实现）

- 是否允许压缩/分片、checksum 算法、文件命名与存储位置、访问权限；
- 录制中是否允许只读尾随打开；
- 与固件存储（ID 48-51）/ DATA_LOG 能力的关系。

