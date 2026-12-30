# Falcon Studio — Gen 2 前端设计预览

> 状态（2026-12-18）：**设计提案 + 可运行原型，待负责人评审**。分支 `design/studio-gen2`；2026-12-18 本地运行集/证据 manifest 窄切片在独立分支 `feat/gen2-evidence-loop` 执行（未合并 `main`），仍待负责人确认是否契约化。
> 仅 Mock 数据；不连接真实设备、不打开串口、不产生物理输出；不是产品 Alpha，不构成体验或安全验收。浏览器本地 IndexedDB 记录只在当前浏览器 profile 内，不是后端持久化。
> 设计概念、信息架构与评审边界见 [Gen 2 设计提案](../../docs/design/gen2/README.md)；命令、截图与未验证项见 [验证记录](../../docs/design/gen2/verification.md)。

Falcon Studio Gen 2 是一次前端重设计：把一次调试变成**可复现的工程记录**。工作台把动作放在**阳极氧化深色控制台**（使能 / 启动 / 目标 / 限值 / 故障），把观察放在**暖纸信号场**（实时三轨 Scope、读数带、Annotation），把证据留在 Record 与可下载的 CSV / JSON 中。视觉与组件细节见 [设计系统提案](../../docs/design/gen2/design-system.md)。

本目录**零第三方运行时依赖**：原生 ES Modules、手写 CSS、Canvas 2D Scope、内联 SVG 图标、Mock 会话。无构建步骤。

## 运行

环境：Windows + Node.js ≥ 22（本次验证使用 Node v24.24.0）、Chrome（默认 `C:\Program Files\Google\Chrome\Application\chrome.exe`）。无需 `npm install`。

```powershell
cd apps/studio
npm run serve          # 或 node tools/serve.mjs [port]；默认 http://127.0.0.1:4400/
```

打开 `http://127.0.0.1:4400/`。也可以直接打开 `index.html`？**不可以**：它是 ES Module，需要静态服务器。

### 测试与验证

```powershell
npm test               # node --test；68 项单元测试（Mock 仿真、参数/i18n、会话状态机、导出、证据/归档/运行集）
npm run verify         # 真实 Chrome headless + CDP 验证；写 evidence/ 与 evidence/verify-report.json
```

`tools/verify.mjs` 可用 `node tools/verify.mjs [baseUrl]` 指定已启动的服务；环境变量 `CHROME_PATH` 可替换 Chrome 路径，`CDP_PORT` 可替换调试端口（默认 9347）。若 4400 上没有服务，脚本会自行启动一个并在结束时关闭；若已有服务则复用。验证包含截图、10 个真实下载、剪贴板读取、IndexedDB 刷新/重开/损坏/不可用路径、断言与运行时错误检查。

**最近一次真实运行**（2026-12-18；本地运行集 + 证据 manifest 窄切片，同日「留白 · 克制」视觉打磨与 UI 文案减负后最终复验；浏览器验证 10:03–10:06 PST，Chrome 159.0.8154.110 headless，单测同日）：`npm test` **68/68** 通过；`node tools/verify.mjs` **545/545** 断言通过、**55 张截图**（原 37 张重拍 + 18 张新增；视觉打磨与文案减负后均全部重拍）、**10 个下载**（P-014 计划 JSON、R-046 运行 JSON ×2、采集 CSV ×2、证据 manifest r1/r2/r3、可读报告 r3）、剪贴板真实读取、0 控制台错误、0 HTTP ≥400。详见 [verification.md](../../docs/design/gen2/verification.md)、[本轮执行记录](../../docs/design/gen2/round-2026-12-18-persistence-evidence.md)、[verify-report.json](evidence/verify-report.json) 与 [独立评审](../../docs/design/gen2/review-gen2-independent.md)。

## 目录

| 路径 | 内容 |
| --- | --- |
| `index.html`、`src/main.js` | 入口；`window.__falconStudio` 仅作验证与评审句柄 |
| `src/app.js` | 应用状态、会话安装、事件委托、覆盖层、命令面板、场景、下载/剪贴板、渲染与定时刷新 |
| `src/session/mock-bench.js` | MockBench：可确定性推进的状态机（ARM/START/STOP、模式、故障、缺口、校准、P-014 计划、重连、采集、存储序号） |
| `src/session/sim.js`、`seed-runs.js` | 确定性 Mock 被控对象/采样、80 Hz 推导、阶段波形、两条示例记录 |
| `src/data/parameters.js` | 由 `tools/sync-parameters.mjs` 生成的 122 项参数模块（Hollow-Gimbal @ f528d65，**勿手改**） |
| `src/data/mock-readback.js` | Mock 读回初值（Store seq 15、手动 60 Hz 增益、锁定镜像状态等；**不是**设备默认值） |
| `src/core/` | 格式化、i18n（zh/en 各 1,090 键对齐）、事件文本、图标、主题、导出（含 `runId`/`linkedPlan` 互链）；`evidence.js`（canonical JSON/SHA-256、manifest、报告/摘要）、`run-archive.js`（自动草稿/标注修订/封存）、`run-store.js`（IndexedDB/内存后端、20 条保留、损坏与降级） |
| `src/ui/evidence.js` | 记录页证据块与连接页/记录页本地存储、损坏、内存降级提示条 |
| `src/views/` | `connect`、`bench`、`tune`、`calibrate`、`record` |
| `src/overlays/` | 设备信息、参数列表、P-014 计划、采集回放、Falcon 助手、命令面板、设置 |
| `src/ui/scope.js` | 自绘 Canvas Scope：实时/回放/校准三用；缺口断线并标注；光标、缩放、平移 |
| `styles/` | `tokens.css` → `base.css` → `shell.css` / `scope.css` / `views.css` / `overlays.css` |
| `tools/` | `serve.mjs`、`verify.mjs`、`sync-parameters.mjs` |
| `tests/` | `node --test` 单元测试（`sim`、`parameters-i18n`、`session`、`export`、`evidence`、`run-archive`、`run-store`；共 68 项） |
| `evidence/` | 真实验证生成的 55 张截图（2026-12-18 全部重拍并新增 30–44；视觉打磨与文案减负后再次全量重拍）、`verify-report.json`、运行日志；不要手改 PNG/report |

`evidence/tmp/`、`.tmp-chrome-profile/` 被忽略；`evidence/` 顶层 PNG 与 report 是提交的证据。改动 UI 后请重新运行验证，勿只替换单张图。第二轮精修清理了 220 个未使用键、各页重复的眉标/副标/Mock 脚注与无用保存行；后续自评审轮补齐了计划动态基线/取消语义、计划只读停止视图与重新计划、CAL-9 结果保存与重跑取消、记录页宽列布局、整定单位缩放、IME/键盘和视口裁切感知断言；独立评审收尾轮补齐计划结果证据图、观察退役、Tune 运行中草稿合同、P-014 常驻入口、浮层焦点循环、关键对比度与导出互链；2026-12-18 切片补齐本地运行集、只读重开、采集标注修订/封存、证据 manifest/报告/摘要、删除/清空与损坏/内存降级；同日「留白 · 克制」视觉打磨把证据块改为开放发丝线带、统一每面一个主操作、收紧记录页预算并清理连接页/确认条/采集标注/空态视觉与重复文案（见 §5.2）；同日 UI 文案减负继续删除重复脚注、持续解释与说教式提醒、压缩校准/Falcon/记录短句并简化 Tune 确认卡（见 §5.3）。证据与修复记录见 [verification.md](../../docs/design/gen2/verification.md) 与 [本轮记录](../../docs/design/gen2/round-2026-12-18-persistence-evidence.md)。

## 场景与操作指南

打开即连接页。`Enter` 进入虚拟台架；无真实设备选项（UART Board 如实标注不可用；回放卡为「暂未开放」禁用态，不再弹不可用提示）。设置里集中说明「真实设备与预览边界」。

**命令面板**：`Ctrl / ⌘ + K` 打开；`↑ ↓` 移动、`Enter` 执行、`Esc` 关闭。面板内「场景」可快照式加载：

| 场景 | 加载后的状态 | 用途 |
| --- | --- | --- |
| 运行中 / 60 Hz | 使能 + 启动已回执，目标 3 rad/s，稳态观察为 bad | 观察实时 Scope、Annotation、Falcon |
| 过流故障 | 输出锁存 `OVER_CURRENT`（bit 9），目标保留，启动/使能不可用 | 故障与 STOP/清除 |
| 手工增益 | 进入 Tune，`velocity-bandwidth = 0`，手动 60 Hz 增益 | 手动/自动推导对照 |
| CAL-8 补偿表被拒绝 | CAL-8 已完成但被拒绝（一致度 0.49，旧表保留），停留 Calibrate | 展示真实 Board1 的拒绝语义 |
| CAL-9 运行中 | CAL-9 编码器线性化中途 | 阶段进度/取消/中止 |
| 遥测缺口 | 运行中注入 180 ms 缺口 | 断线不桥接、无故障、Annotation 仍在 |
| 计划 P-014 已完成 | 80 Hz 已写入 RAM、未保存，进入 Tune | 计划结果/未保存状态 |
| 重置 | 新 Mock 会话，回 Bench | 清空待写入修改/序号回到 15 |

### 1. 观察与运动（Bench）

1. 连接页按 `Enter`（或点击「进入虚拟台架」）。
2. 在左侧深色控制台点击 **使能输出**：先出现 pending，300 ms 后回执 `armed`；此时才出现 **启动运行**。
3. 点击 **启动运行**：pending 后进入 `running`，Scope 出现阶跃、电流响应与位置斜坡；约 2.08 s 稳态窗后出现读数与 Annotation。
4. 开关：`暂停视图` 只暂停绘制/显示，不停止采样；`3s/5s/10s` 切换窗口；`光标` 后在图上单击放置 T1/T2（第三次重置），Shift 单击可只放 A；`← →` 平移、`+ / -` 缩放、`P` 暂停/恢复视图（输出继续运行）、`Home` 复位到最新窗口；`采集` 开始/停止采集。
5. 故障场景：控制台出现 `OVER_CURRENT` 锁定卡片，使能/启动与模式切换被禁，STOP 仍可用；清除故障需 pending 回执，回到 disabled 后必须重新使能/启动。
6. 缺口场景：Scope 在缺口处断线并显示「数据缺失 0.18 s」标记；无故障、Annotation 仍基于剩余稳态样本计算。
7. 重连（设备信息 → 重新连接）：进入 pending；约 520 ms 后连接代次 +1，输出强制 disabled，**不会自动恢复运动**，计划/校准取消，记录被收尾；之后必须重新使能/启动。

### 2. 整定与 P-014 计划（Tune / Plan）

- **手动 ⇄ 自动**：Tune 左侧切换模式。手动时 `velocity-bandwidth = 0` 生效，使用手动增益字段；自动时拖动带宽（例如 80 Hz）即推导 kp/ki/position-kp 并形成待写入修改（当前 4 项：108、69、70、71）。手动/自动互转会按规则保留或清除对应待写入项。
- **字段显示与精度**：`command-lease-us` 在 Tune 中按显示单位 **ms** 输入（`100.0 ms`，一位小数，范围 `2.5–500 ms`、步进 `10 ms`），写入草稿与 RAM 时换算回原始 µs（如 `74.5 ms → 74,500 µs`；低于下限夹取到 `2.5 ms / 2,500 µs`）；计划边界说明按 `ms` 只读显示（`100 ms`）。参数列表、变更日志与 diff 仍按参数原始单位 µs 列精确值。位置环 Kp 字段与 diff 使用 3 位小数（`47.120 → 47.124`）；锁定/只读原因按当前状态动态说明。
- **运行中编辑**：仅当锁定来自输出（`armed`/`running`）时，字段/滑条/带宽仍可编辑并**暂存在本地**（模式切换、Tab、Apply、Save 仍锁）；plan/calibration/fault/pending 下字段禁用。提示与实际一致：“修改暂存在本地；取消使能或停止输出后才能写入或保存。”放弃可用。
- **写入 RAM**：只有 `disabled` 且无 pending、无运行中计划/校准时可用（运行中本地草稿不能 Apply）；先看到「待写入的变更」diff，再「写入 RAM」。**写入 RAM ≠ 保存到设备**。
- **保存到设备**：输出必须 disabled；保存后存储序号递增（15 → 16…），状态栏与 Tune/Calibrate/Device 中的序号同步。
- **计划 P-014**：入口在 Bench/Tune 的 **Falcon 分析条**——`canPlan`（校准 idle、无计划运行、无故障、无待写入修改）时显示次级「计划 P-014」，bad 状态保留原主按钮；也可从 Falcon 助手或命令面板打开；故障/校准运行/计划运行/待回执时入口不出现。阅读边界（0.5/1/3/6 rad/s；不含 15 rad/s 高速段验证；计划不保存）、勾选授权后执行。运行约 5.6 s，共 5 步（运行态只展开当前步骤，已完成步骤折叠）。**基线取自当前配置的速度带宽，不是硬编码 60 Hz**：首次从手动 60 Hz 运行时显示 60 Hz 基线 `2/4`、80 Hz 候选 `4/4`（**仅 Mock 仿真**）；80 Hz 已应用后再跑同候选，则显示 `80 Hz → 80 Hz`、`4/4 → 4/4` 的「无变化」比较（`alreadyAtCandidate`，不写 RAM、无变更、不产生未保存标记）。应用后结果模态列出实际写入 RAM 的 4 项变更与未保存状态，并在结果表下方给出**证据图**（4 速度点 × before/after 柱、允许上限、超限红/通过绿、柱顶值、图例、`2/4 → 4/4 通过`）；可导出 `falcon-P-014-mock-plan.json`（带 `runId`）或在记录中查看；结果/导出同时记录 `applied`、`cancelled`、`cancelReason`、基线与候选及 notes。
- **STOP 取消计划**：运行中按 STOP（或计划弹层内的取消）会取消计划。**应用前**取消：保持原 60 Hz RAM、输出 disabled、不写入任何变更、不保存；**应用后**取消：已写入的 80 Hz RAM 参数保留且标为未保存（不保存到设备），输出回到 disabled，结果与提示说明保留的是哪组参数；`applied=true`、`cancelReason=stop`。计划运行中故障/重连同样取消计划：故障锁存且保留已应用的 RAM 修改；重连使新连接代次输出 disabled，已应用的 80 Hz 修改保留在 RAM 但未保存，不会自动恢复运动。取消后弹层改为**只读停止视图**（不回到“待授权”表单）：顶部 `已停止` 标签与取消前/后提示，列出实际 4 项变更（应用后 `已写入 RAM 的变更` 为 60→80、当前 80（等效 ≈80 Hz）；应用前 `原计划写入的变更（未写入）`），提供 `导出计划 JSON`、`重新计划`（清空已停止 run、不改 RAM/未保存状态、回到未授权 setup；运行中清空返回 `busy` 且不提供该动作）以及应用后的 `去整定页保存`。

### 3. 参数列表与写入门禁

- 命令面板或 Tune →「参数列表」。122 项全部只读镜像 + 可写项待写入修改；搜索 `velocity`、`带宽` 或按分组筛选。输入框紧凑显示 6 位有效数字，悬停 title 保留全精度（例如 `velocity-kp` 显示 `0.021486`）；整定的变更 diff 使用与变更日志一致的精度（`47.120 → 47.124`），不再出现“看不出变化”的 `47.1 → 47.1`。
- 编辑值不会直接写设备；空白/非数值显示行内错误；越界按参数边界夹取并提示；只读/锁定项不可编辑（例如带宽 > 0 时自动推导的增益、电流环在电流带宽待写入修改下由 104 推导的 64–67）。
- 有待写入修改时 `保存到设备` 被禁并说明原因；`写入 RAM` 必须输出 disabled（且无其他阻塞），成功后清空、产生「已写入 RAM、未保存」状态；随后才能保存存储序号。
- 放弃修改不写 RAM。参数说明以英文原文展示并标注「固件说明（英文原文）」；元信息含权限/范围/保存方式，派生参数显示“推导”徽标。

### 4. 校准（Calibrate）

- 左侧阶段轨：CAL-1…5、CAL-7 为已完成；CAL-9（编码器线性化）与 CAL-8（齿槽补偿）为就绪。**顺序：先 CAL-9，后 CAL-8**。
- 开始前必须手动确认「转轴周围无障碍」；另要求输出未使能、有效换相组、本上电 ADC 零点等（CAL-8 还要求速度增益 > 0，CAL-9 要求 ≥ 2 对极）。不满足时 CTA 禁用并显示原因。
- 运行/暂停视图中可见进度百分比、阶段进度条、阶段物理行为说明、阶段轨迹（电流/转子行程或速度/Iq）、取消阶段。
- 结果：CAL-9 Mock 成功（128 节点、一致度 0.88）后写入 RAM 并产生「未保存的校准结果」；结果卡在 banner 与指标之间直接显示 `未保存` 与「保存到设备」行（1440×900 首屏可见），无需重跑确认即可保存；保存后变为「已保存到设备 · 序号 17」并禁用保存按钮。**重新运行**需重新勾选转轴周围无障碍确认：运行中重连/STOP 会取消重跑并恢复旧结果与其保存状态（已保存的旧表 `0.88 / 128` 与序号 17 保持，或未保存旧结果恢复为未保存），不会静默清除旧结果；首次运行被取消则回到就绪、无结果。仅写 RAM 不等于保存到设备。
- **CAL-8 默认 Mock 路径为成功**（一致度 0.82）；这是为演练“扫描-结果-保存”UI 的虚拟场景，**不是硬件结论**。加载「CAL-8 补偿表被拒绝」场景可体验真实 Board1 语义：一致度 0.49、峰值 `0.0445 A`、RMS `0.0133 A`、摩擦 `0.0292 A`；表被拒、旧表保留、状态读回 `status 3`、存储序号仍为 15，不产生可保存结果或未保存标记；此时保存行整行隐藏（旧版“保存保持禁用”已改为不显示无意义按钮），运行按钮显示「重新运行」且需重新确认，拒绝卡连同关键读数在 1440×900 完整可见。
- STOP/取消：中止当前阶段，不产生结果、不置未保存标记；阶段回 ready。注意：真实设备上 STOP 回执不等于功率级已物理关断；本预览只模拟 UI 语义。

### 5. 记录、采集与导出（Record）

- 运行列表：当前实时会话（每次进入/刷新新会话分配新的 `R-0NN`）+ 浏览器本地记录（最近 20 次）+ 两条只读示例（`R-040`/`R-041`）。左侧选择运行；中间宽列为事实/事件时间线，下方紧接协议记录（5 列 `t / 消息 / Seq / 结果 / 说明`，在约 658 px 宽列内完整显示，无内部横向滚动、表格右缘不越界）；右侧为采集与参数变更。1440×900 下示例与实时会话的协议表、关键区域通过裁切感知布局断言。2026-12-18 验证中的当前实时会话为 `R-046`、本地计划记录为 `R-043`（P-014 cancelled），ID 随录制轮次变化。
- 示例运行导出禁用并解释「示例记录为只读」。
- 实时会话中可在 Bench 或 Record 的工具栏点击「采集」开始/停止；片段保存为采集，可在 Record 右侧「查看」打开只读回放（含时间轴与缺口），并导出 CSV；实时采集回放 Scope 会填满抽屉。
- 下载均为真实浏览器下载：`falcon-R-042-capture-<n>-mock.csv`、`falcon-R-042-mock-run.json`、`falcon-P-014-mock-plan.json`。CSV 头部显式 `source=mock`、采样率、单位、窗口、样本与缺口数，行内 `source=mock`；JSON 包含 schema、来源、故事、协议记录、变更、采集样本与 notes。**导出互链**：计划 JSON 顶层带 `runId`（如 `R-042`），运行 JSON 的 `run.linkedPlan` 带 `planId/status/applied/cancelled/baselineBandwidthHz/candidateBandwidthHz/runId`；仅当计划属于当前运行时非空。事件头作者去重（`FALCON`/`操作员` 不重复；系统/采集仍显示 `Mock`）。
- 采集回放图的横轴以采集起点为 0；上方事实条给绝对窗口与缺口数。

### 5.1 本地运行集与证据（2026-12-18 窄切片）

- 自动成稿：停止、故障、计划结束/取消、重连、采集保存、写入/保存与校准完成等生命周期边界把当前会话写入浏览器 IndexedDB（`falcon-studio.gen2.local-run/1`）；运行中不逐 tick 写盘。刷新后连接页显示最近本地记录、条数/产物/标注计数与 manifest 摘要，可“打开最近记录”只读重开，也可照常进入新的工作台会话；不会自动恢复运行中的实时状态。
- 本地记录只读重开：故事、事件/协议、采集回放、变更与证据块可读；记录页右侧采集回放可保存 T1/T2 光标与标注，显式生成新修订并保留前版；封存（local seal）记录 `sealedAt`/`sealedHash`，不证明身份或未被篡改，不是法律签署。
- 证据：记录页证据块显示修订/封存状态、manifest SHA-256、Mock 边界（`source=mock`、`realHardware=false`、无设备写入/上传）、配置/校准来源、时间窗/样本/缺口、方法与版本、历史修订与产物哈希；可导出 manifest、可读 Markdown 报告、复制摘要，并封存修订。计划/运行/采集产物在快照时固定字节，重复导出复用同一产物并与 manifest SHA-256 对上；计划记录导出文件名按 `planId`（如 `falcon-P-014-mock-plan.json`）。
- 清理：单条删除与全部本地记录清空均有内联二次确认；示例 `R-040/R-041` 与当前实时会话不受影响。损坏 raw 记录会被跳过并计数、保留在后端直到显式清空；IndexedDB 不可用或读写失败时降级为页面内存并明确提示“刷新后会丢失”，不阻塞台架流程。
- 边界：数据只在当前浏览器 profile；不提供云同步/后端/跨设备/崩溃恢复/逐点持久化；本地哈希只作完整性/版本辅助，不替代真机证据或安全验收。详见 [本轮执行记录](../../docs/design/gen2/round-2026-12-18-persistence-evidence.md)。

### 5.2 视觉打磨：留白 · 克制（2026-12-18 同日，仅视觉/文案）

- 记录页与计划结果的证据块去掉嵌套卡片/圆角/阴影/色边，改为发丝线分隔的开放带：标题优先、边界行、4×2（记录）或 2 列 3 行（计划）字段、虚线下划线的历史修订链接；计划结果 `封存修订` 为次级描边，唯一橙色主操作为页脚「去整定页保存」；记录头部保存/导出为 ghost，删除为末位描边危险。
- 连接页本地卡去嵌套盒：说明两行无孤字、元信息拆两行开放行（保留完整 manifest 哈希 tooltip）、底部按钮右对齐（含英文空态换行）；清空确认条改两行右对齐；采集标注表单去内盒改发丝线；示例/空态证据块去重复文案（本次新增 `rec.evidenceContentValue`，zh/en 各 1,090 键）。
- 不改功能/API/状态机/manifest 语义与断言；前后对照旧图在 [docs/design/gen2/assets/2026-12-18-before/](../../docs/design/gen2/assets/2026-12-18-before/)，取舍、逐文件改动、目检与边界见 [本轮记录 §10](../../docs/design/gen2/round-2026-12-18-persistence-evidence.md#visual-polish)。仅设计自查，未重测字号比例/全站对比度/真实 DPI/其他浏览器。

### 5.3 文案减负：去重复与说教（2026-12-18 同日，仅 UI 文案/局部容器）

- 连接页、Bench、Tune、Calibrate、Record、Falcon、设备、设置与命令面板删/压缩持续解释、重复 Mock/真机/边界声明与“请…”式提醒；保留操作事实、状态、错误、确认、STOP 非急停/断电、RAM 未保存、板卡未验证与封存非法律签署等边界。校准阶段摘要/拒绝原因/完成说明、Falcon 回答、记录归档摘要与计划结果 hint 改短句。
- 删重复 DOM/脚注与局部容器：连接页脚注与 enter hint、Bench 状态/控制台注脚、Calibrate 取消/缓存注、Capture mock/轴注、Record 头部/归档/记录中/空搜索注、Falcon `.falcon-hint` 与 footer、Device 边界注/footer、Settings 外观/语言说明、Evidence 示例/空态/重复边界行；Tune 确认卡只留状态 tag、差异/锁定原因与动作（去掉 `.review-state`/`.review-empty` 与带宽重复 hint）。
- 不改功能/API/状态机/manifest 语义与断言门槛；i18n 仍 1,090 键不删键，断言仅同步文案/选择器（记录页布局锚点改 `.rec-archive-controls` 等）。无新前后对照图；细节与复验数字见 [本轮记录 §11](../../docs/design/gen2/round-2026-12-18-persistence-evidence.md#copy-diet)。仅设计自查，未做人工可用性/读屏/真实 DPI/全站对比度/其他浏览器验收。

### 6. 其他覆盖层

- **Falcon 助手**（顶栏 ✦ Falcon）：只读的脚本化观察与建议；回答标「示例回答」，语境明确为规则匹配/Mock；可提问、查看证据、打开 P-014 计划；不发起运动、不写参数，不假装是模型。证据不足/边界在抽屉内说明。
- **设备信息**：身份/来源、输出、存储状态；操作按钮（重新连接/断开/复制摘要）在首屏；「能力声明 / 当前状态 / 启动前提」三层不再重复长门禁说明；断开结束采集（如有）并丢弃当前 Mock 会话、回到连接页（无自动续跑）；重连生成新连接代次并使输出 disabled；复制摘要使用真实剪贴板（按界面语言本地化，标题 `Falcon Studio — 设备信息摘要（Mock）`），失败有提示（若权限拒绝）。
- **命令面板 / 设置**：设置含浅色/深色/跟随系统、简体中文/English、快捷键、关于与「真实设备与预览边界」；快捷键左列只显示按键、右列只写动作；`Ctrl/⌘ + K` 调出命令面板；主题与语言写入 `localStorage`。
- **Falcon 标注**：基于最近 2.0 s 稳态窗的码值；bad 时提示「低速纹波高于允许上限」，可打开计划或 Falcon。STOP 与故障会**退役当前观察**（不再显示旧 RMS/旧好/坏判断，读数值保留但归零）；故障时 Falcon 点变红并提示「故障已锁定」。故障锁存时按 STOP 只以 warn 提示“故障已锁定，输出已关闭；先清除故障。”，输出保持 fault。

## 键盘与指针

- `Enter`（连接页）：进入虚拟台架。
- `Ctrl / ⌘ + K`：命令面板；`↑ ↓` 选择、`Enter` 执行、`Esc` 关闭；选项不进入 Tab 序列（`tabindex=-1`），焦点留在输入框，`aria-activedescendant` 与 Enter 一致。
- `Esc`：关闭面板或抽屉、清除 Scope 光标（左列按键，右列不复述）。
- **浮层焦点**：任何覆盖层打开时，背景导航/工作区/状态条/跳过链接为 `inert`；STOP 保持可用且可聚焦；`Tab`/`Shift+Tab` 在“面板控件 + STOP”内循环；关闭后焦点回到触发元素。
- Scope（获得焦点时）：`← →` 平移、`+ / -` 缩放、`P` 暂停视图、`Home` 复位。T1/T2 仅指针放置（键盘等价尚未实现）。
- 输入法（IME）组合期间以及带 `Ctrl / ⌘ / Alt` 修饰的 Scope 按键不会触发应用快捷键；组合结束后恢复（`Ctrl/⌘+K` 已验证在 `isComposing` 与 `compositionstart` 下不误开面板，`compositionend` 后恢复）。
- `T1 / T2`：光标模式下单击放置；Shift 单击只放 A；第三次单击复位。
- STOP：始终在顶栏，不随覆盖层变暗而失效。

## Mock 边界（务必阅读）

1. **所有数据都是 Mock**：设备、遥测、参数读回、回执、故障、校准结果、计划结果、示例记录、Falcon 回答、协议记录均为确定性生成。无真实串口/WebTransport/WebView2/Rust 后端/模型调用。
2. **设计预览不是设备证据**：80 Hz 的 4/4 是 Mock 被控对象仿真；真实 Board1 当前是**锁定镜像**（ARM/START 会被 `OUTPUT_LOCKED` 拒绝、不能驱动）、无故障、存储序号 15，保存的是 60 Hz 手动增益（kp 0.016114 / ki 1.5187 / pos 47.12，velocity-bandwidth 0），60/80 Hz 低速仍未达到目标（60 Hz 2/4，80 Hz 4/4 只是仿真），且 80 Hz 距 100 Hz 失稳仅 1.25 倍。Mock **有意允许使能/启动并默认让 CAL-8 成功**，以便演示运动、STOP、故障与校准结果 UI；设置页「真实设备与预览边界」与设备信息均标注此边界。这些不代表 Board1 可运动或 CAL-8 可用。详见 [固件/领域审计](../../docs/design/gen2/audit-hollow-gimbal.md) 与 [验证边界](../../docs/design/gen2/verification.md)。
3. **真实 CAL-8 被拒（一致度 0.49，峰值 44.5 mA；旧表保留，未写入新表），CAL-9 从未上板**。Mock 默认的 CAL-8 成功只是虚拟流程演练；被拒场景才是对真实语义的对齐。
4. **未实现**：FAST_RECORD（0x58/0x59）、基线/惯量重跑、CAN/MIT 页面、诊断/升级页、参数写回真实设备、任何形式的后端/云持久化、Agent 运行时/审批后端、append-only 持久账本、采集文件写盘（导出为浏览器下载快照）。2026-12-18 仅有浏览器本地 IndexedDB 运行记录（见 §5.1），不是后端持久化或崩溃恢复。
5. **未验证**：真实键鼠人因走查、读屏（NVDA/讲述人/VoiceOver）流程、Canvas T1/T2 键盘等价与随状态更新的数据表、真实中文/日文输入法与屏幕键盘、**全站逐对对比度审计**、真实 150%/200% DPI、<1280 窄窗、触摸、长中英文极端压力、性能/内存基准、Chrome 之外的浏览器、WebView2 壳内运行。本轮做了独立只读 a11y 机器审计（见 [a11y-audit](../../docs/design/gen2/a11y-audit-2026-12-17.md)）并实测了列出的关键对比度（深色 STOP/deck STOP 5.68、warn toast 10.89、plan tag 5.70）与焦点路径，但这不是读屏/真实 DPI/人工验收；IME 组合保护仅用合成事件验证；裁切感知布局断言只是几何检查，不替代可读性；所有截图来自 Chrome headless，不是人工验收。
6. **授权是 UI 语义演示**：P-014 勾选、校准确认、写入门禁用于展示产品原则，不构成安全控制或合规审批。真实运动授权需要固件/后端/硬件安全链路。

## 已知限制与设计风险

- 信息密度高，字号偏小：独立 a11y 审计（1440×900）改前测得 4 主屏 57.1% 可见文本 < 11px、31.2% < 10px（record 76.9%、ledger 66.5%、device 85.3%、plan 79.1% 的节点 <11px）；本轮只把最差的 8.8–9.5px 功能元信息抬到 10–10.5px，未重测比例、未做全站 11–13px 重排；仍不等同于通过无障碍验收。见 [design-system.md](../../docs/design/gen2/design-system.md) 的可读性风险、[README §10.1](../../docs/design/gen2/README.md#101-仍可改进项第二轮交付时已知至本轮仍保留) 与 [独立评审](../../docs/design/gen2/review-gen2-independent.md)。
- 暖纸 + 深色台架 + 衬线显示字体的方案偏离 DESIGN.md 的候选色值/neutral 方向，属于**待批准的设计提案**，不是已批准 token。
- 运行时状态不会自动恢复：刷新后进入新的 Mock 会话（主题/语言与已归档本地记录保留；实时运行、未落盘动作与边界间样本丢失）。本地记录默认最多 20 条，超过时淘汰最旧记录；清除浏览器存储/换 profile 会丢失；内存降级模式（无 IndexedDB/读写失败）刷新后丢失。没有真实账号、文件系统、云同步或崩溃恢复。
- 不提供 <1280 px 的移动/窄窗布局；1440、1280、1920 为已取证尺寸。
- 覆盖率不代表体验验收；体验质量仍待负责人按 `docs/product/experience.md` 用真实任务评审。

## 参数来源与再生成

`src/data/parameters.js` 由 `Hollow-Gimbal/firmware/at32f415/parameters.json` 单向生成：

```powershell
node tools/sync-parameters.mjs [--source <Hollow-Gimbal path>]
```

当前快照：`tune/velocity-loop` @ `f528d659bde9fb85ad61984bfe2b657580de70a7`（短 `f528d65`），122 项、schema 1、表指纹 `0xCD9961E4`。字段权威在固件 JSON；分组与显示元数据由脚本添加。**不要手改生成文件**；运行时不依赖上游仓库。Mock 读回单独在 `src/data/mock-readback.js`，不冒充设备默认值。

## 评审入口

- [Gen 2 设计提案](../../docs/design/gen2/README.md)：概念、IA、交互模型、Agent-native 原则、与 Hollow-Gimbal 对照、范围与未验证边界。
- [设计系统提案](../../docs/design/gen2/design-system.md)：tokens、双表面、组件、动效、可达性与偏离项。
- [验证记录](../../docs/design/gen2/verification.md)：命令、实际结果、截图索引、修复记录与未验证项。
- [2026-12-18 本地运行集与证据 manifest 执行记录](../../docs/design/gen2/round-2026-12-18-persistence-evidence.md)：本轮范围、实际实现、验证数字、未做项与待批准契约；含同日「留白 · 克制」视觉打磨（§10，含前后对照旧图）与 UI 文案减负（§11）。
- [独立评审](../../docs/design/gen2/review-gen2-independent.md)：以独立设计师/使用人视角定义“优秀”、诊断、本轮改动、未做项与待决策。
- [无障碍量化审计](../../docs/design/gen2/a11y-audit-2026-12-17.md)：独立只读机器审计（焦点/对比度/字号/触控目标；非读屏或人工验收）。
- [调研输入](../../docs/design/gen2/frontier-notes.md)、[Gen1 评审](../../docs/design/gen2/gen1-critique.md)、[领域审计](../../docs/design/gen2/audit-hollow-gimbal.md)。
- 证据：[verify-report.json](evidence/verify-report.json)、[截图目录](evidence/)。
