# Gen 2 验证记录 — 真实浏览器运行、缺陷与未验证项

日期：2026-12-16（America/Los_Angeles；第一轮约 09:34–09:36，第二轮精修最终运行 18:07–18:09）｜分支：`design/studio-gen2`｜实现：[apps/studio](../../../apps/studio/README.md)

状态：**真实 Chrome headless + CDP 自动化运行记录**。它证明本 Mock 原型在给定脚本/视口下按断言工作，**不是**人工体验验收、真实设备验证、安全验证或产品发布批准。设计概念与边界见 [README](README.md)。

## 0. 第二轮精修（最终证据，2026-12-16 18:07–18:09 PST）

本轮对文案、术语、冗余信息、数据精度、字号与对比度、若干布局做了精修，未改 IA 与核心状态机。最终一次真实运行：

```powershell
cd apps/studio
npm test                 # 38 tests · 38 pass · 0 fail
node tools/verify.mjs    # 298/298 assertions · 0 failed · 35 screenshots · 3 downloads
```

- `verify-report.json`：`generatedAt 2026-12-17T02:07:13Z` → `finishedAt 02:09:12Z`；`consoleErrors: []`；`httpErrors: []`；无 fatal；下载 3 个（plan 3,326 B；capture CSV 7,729 B；run JSON 44,192 B）；剪贴板真实读取 270 字符，以 `Falcon Studio — 设备信息摘要（Mock）` 开头；视口 1280×800 / 1440×900 / 1920×1080。
- i18n：zh/en 各 **876 键**完全对齐（`tests/parameters-i18n.test.mjs` 下限 800）；全站无 raw key（`scanText` 在连接/工作台/整定/校准/记录/覆盖层/设置等场景中英各扫一遍）；本文件下方的 1054 键、463 字符、`device dossier` 等描述均为第一轮记录，已由本节取代。
- 真实截图已全部重拍：35 张覆盖连接（浅/深/中/英）、工作台空闲/运行/1280/1920/故障/缺口/过流/清故障、整定手动/暂存/已写入/已保存、计划 setup/running/result/1280/STOP 取消、参数列表、校准 setup/running/done/CAL-8 被拒、记录示例/实时/停止、采集回放/实时、Falcon 观察/回答、设备信息、命令面板、设置。
- 本轮新增/修订的浏览器断言覆盖：连接页主卡为虚拟台架、UART 不可用、回放禁用且说明原因；STOP/使能/启动/清除/重连/保存/放弃等 toast 新文案；参数列表紧凑输入 + 完整 title；整定 `position-kp` 显示 47.120→47.124；设备信息三层条件、状态不重复；CAL-8 拒绝时不再出现保存行；计划运行态步骤折叠；英文工作台的 Live waveform / Falcon analysis；等等。
- 复扫旧词：`守卫 / 复核带 / 复核规则 / 参数台账 / 设备档案 / 故事线 / 协议回执 / 证据窗口 / 指令租约 / 包络 / 主站 / 标定 / 实验台 / Arm 输出 / Start 运行` 等不再出现在用户可见文案中（保留在历史文档或协议名 `ARM`/`START` 中）。已知残留见 §6 与 README §10.1：参数 `brief` 为固件英文原文（界面标注）、协议记录“说明”列为英文协议短语（已去 Mock/example）、Falcon 为例行规则回答。
- 精修后已知限制不变：仍为 Mock；无真实设备/后端/串口/模型；未做读屏/DPI/对比度实测/性能/跨浏览器；视觉方向与 IA 待批。

## 1. 环境与命令

```powershell
cd apps/studio
npm test
node tools/verify.mjs        # 等价于 npm run verify；复用/自行启动 http://127.0.0.1:4400/
```

- OS：Windows；Node `v24.24.0`；Chrome `158.0.8127.108`（`C:\Program Files\Google\Chrome\Application\chrome.exe`）。
- 验证使用 `Page.setDownloadBehavior` 落盘下载；CDP 端口 9347；Chrome profile 在 `.tmp-chrome-profile/`（gitignore）；服务复用已启动的 4400 实例。
- 证据由 `tools/verify.mjs` 生成：`evidence/*.png`、`evidence/verify-report.json`、`evidence/verify-run.log`；不要手改。`evidence/tmp/` 与浏览器 profile 不入库。
- 参数快照已固定在 Hollow-Gimbal @ `f528d65`（2026-12-16）；本轮最终验证**未重新执行** `tools/sync-parameters.mjs`。参数生成与字段权威见 [apps/studio/README.md](../../../apps/studio/README.md)。

## 2. 实际结果

### 2.1 单元测试

`npm test`（`node --test`，2026-12-16）：

```
tests 38
pass  38
fail  0
duration_ms ~342
```

文件与覆盖：

| 文件 | 覆盖内容 |
| --- | --- |
| `tests/sim.test.mjs` | 80 Hz 推导数值、60 Hz 等效带宽、允许上限规则、P-014 2/4→4/4 Mock 评估、确定性 100 Hz 轨迹、阶段轨迹/CAL 拒绝与正常路径数据、模拟器确定性 |
| `tests/parameters-i18n.test.mjs` | 122 项参数、ID/名称唯一、分组计数求和 122、Hollow-Gimbal f528d65/schema 1、关键 ID（16/17/18/68/69/70/71/72/73/104/108/152/155/156/157/158）、变更日志格式化、876 个 i18n 键中英对齐/无空值/占位符一致、切换与插值、负零格式化 |
| `tests/session.test.mjs` | 均匀 100 Hz 采样与 tick 粒度无关；ARM/START 回执与门禁；STOP supersede pending ARM；2.08 s 观察窗；apply/save 的输出/草稿/恢复门禁与 seq；108→69/70/71 派生与 80 Hz 数值；非法/越界/只读；P-014 授权/运行/4 项写入 RAM/不保存；STOP 取消计划；故障取消计划与清除；CAL-9 成功/中止/保存；CAL-8 拒绝（0.49、旧表、不置未保存、save 返回 noChanges）与 Mock 成功；校准前置拒绝；180 ms 缺口；重连新连接代次不续跑；采集与 gapCount；Dossier 快照 |
| `tests/export.test.mjs` | CSV 头部/单位/来源/逐行 mock/时间戳单调；缺口在 CSV 中为真实时间跳变；运行 JSON 的来源/故事/协议/变更/采集；实时导出含采集；计划 JSON 的授权/边界/排除项/评估/Mock 声明；安全文件名 |

这些测试断言的是 **Mock 语义**（例如 80 Hz 4/4、CAL-9 成功、CAL-8 默认成功）；它们不构成硬件事实。硬件对照见 [audit-hollow-gimbal.md](audit-hollow-gimbal.md)。

### 2.2 真实浏览器验证

`node tools/verify.mjs`（最终一轮 2026-12-16 18:07–18:09 PST，约 2 分钟）：

```
SUMMARY  298/298 assertions passed · 0 failed · 35 screenshots · 3 downloads
REPORT   apps/studio/evidence/verify-report.json
```

- 报告：`generatedAt 2026-12-17T02:07:13Z` → `finishedAt 02:09:12Z`；`fatal: null`；`consoleErrors: []`；`httpErrors: []`；下载模式 `Page.setDownloadBehavior`；服务复用已有实例。
- 视口：默认 1440×900；额外 1280×800、1920×1080；每个场景断言无横向溢出、关键控件/区域在视口内、STOP 可见、overlay 面板在视口内。
- 运行时：整场无未捕获异常/console error；无 HTTP ≥400；所有截图尺寸符合预期（1440×900、1280×800、1920×1080）。
- 下载（真实文件，非 mock 字符串）：

| 文件 | 大小/内容 |
| --- | --- |
| `falcon-P-014-mock-plan.json` | 3,326 B；schema、授权、bounds（含 15 rad/s 排除）、4 项 changes、4/4 评估、simulation-only 说明 |
| `falcon-R-042-capture-1-mock.csv` | 99 行 / 7,729 B；`source=mock` 头部与每行、单位、采样率、窗口、samples、gaps；86 个样本、gap=0、时间戳递增；回放 Scope Canvas |
| `falcon-R-042-mock-run.json` | 44,192 B；schema、mock 来源 note、story=6、traffic=8、captures=1、changes、notes；实时采集样本未丢失 |

另：剪贴板（设备信息摘要）真实读取成功（granted，270 字符，以 `Falcon Studio — 设备信息摘要（Mock）` 开头；界面语言为中文）；剪贴板不可用时的失败提示未在本次权限授予环境下触发。

### 2.3 断言覆盖（按主题）

| 主题 | 代表断言（完整见 report） |
| --- | --- |
| 连接页 | 主来源 Virtual Motor；UART Board 禁用且标注 NOT IN PREVIEW；Replay 为 EXAMPLE 且点击提示不可用；浅/深/EN；Enter 进入；焦点落在工作区视图而非品牌按钮 |
| Bench | 空闲/运行布局（1440/1280/1920）；使能→armed、启动→running 均经 pending 回执；模式锁定；目标/读数/偏差；Scope 有数据且 Annotation 出现；STOP 常驻；故障场景/清除/重新禁能；缺口场景（maxGap 0.18 s、无故障、观察仍在 bad） |
| Tune / Plan | 手动带宽 0 / 自动 80 Hz 滑块联动；4 项 diff；写入 RAM/保存/seq 16/放弃；保存阻塞；P-014 授权→运行→4/4→已写入 RAM/未保存→导出 JSON；1280 布局；STOP 取消计划保持 60 Hz、不保存 |
| Ledger | 122 行/组；搜索 `velocity` 命中 7–12 行且含 108/69/72；无效输入行内错误；编辑 108=60 派生 69/70/108；保存禁用且写入可用；展开详情/锁定/待写入；放弃/保存/写入 |
| Calibrate | CAL-9 前置确认、运行进度（含头部百分比同步）、阶段轨迹、完成 0.88、写入 RAM、保存 seq 17；CAL-8 拒绝场景（0.49、状态寄存器 3、旧表保留、Save 禁用、未置未保存、头部进度 `—`）；默认 Mock CAL-8 成功/保存；中止不产生结果 |
| Record / 导出 | 三条运行/示例只读/导出禁用；R-041 4 事件与 1 采集；搜索/筛选；采集抽屉只读/无发送通路/示例 CSV 禁用；实时录制→停止→采集保存→回放→CSV 下载/内容；运行 JSON；变更日志保留精度；Falcon 与计划可从记录入口打开 |
| Device / Falcon / Palette / Settings | 设备信息身份/Mock/固件 2.0.0/UART/三层门禁/首屏操作/复制摘要（真实剪贴板）；重连 pending→连接代次 +1→disabled→后续 tick 仍 disabled；Falcon 观察/证据/建议 P-014/问答/上下文/关闭图标；命令面板搜索/键盘/场景/CAL-8 场景/Esc；设置主题/语言/快捷键/声明 |
| 横切 | 中/英关键屏与覆盖层 raw key/占位符/`undefined`/`NaN`/负零扫描；深/浅/跟随系统；`localStorage` 主题语言；布局与截图尺寸 |

> 自动化验证由本设计任务的 Agent 编写与运行；它不能证明“好用”，只能证明这些行为在脚本和 Chrome 下成立。

## 3. 视觉评审记录（35 张截图）

全部截图由验证生成于 [apps/studio/evidence/](../../../apps/studio/evidence/)；本 Agent 在 1440×900 原生尺寸与 1280/1920 缩放下逐张检查。**这是设计自查，不是负责人或真实用户验收。**

### 3.1 截图索引

| 组 | 文件 | 检查要点 |
| --- | --- | --- |
| 连接 | [01-connect-light](../../../apps/studio/evidence/01-connect-light-1440.png) · [02-connect-dark](../../../apps/studio/evidence/02-connect-dark-1440.png) · [02b-connect-en](../../../apps/studio/evidence/02b-connect-en-1440.png) | 编辑式首屏、来源卡层级、不可用/示例标注、EN 排版、底部事实条 |
| Bench | [03-idle](../../../apps/studio/evidence/03-bench-idle-1440.png) · [04-running](../../../apps/studio/evidence/04-bench-running-1440.png) · [04b-1280](../../../apps/studio/evidence/04b-bench-running-1280.png) · [04c-1920](../../../apps/studio/evidence/04c-bench-running-1920.png) | 主画布占比、控制台密度、波形连续/阶跃/三轨、Readout、1280 让宽、1920 扩展 |
| | [05-fault](../../../apps/studio/evidence/05-bench-fault-1440.png) · [29-gap](../../../apps/studio/evidence/29-bench-gap-1440.png) · [25-dark](../../../apps/studio/evidence/25-bench-dark-1440.png) · [26-en](../../../apps/studio/evidence/26-bench-en-1440.png) | 故障锁存/清除、缺口断线+标注、暗色对比、英文排版与长文案 |
| Tune / Plan | [06-manual](../../../apps/studio/evidence/06-tune-manual-1440.png) · [07-auto-staged](../../../apps/studio/evidence/07-tune-auto-staged-1440.png) · [11-applied](../../../apps/studio/evidence/11-tune-auto-applied-1440.png) · [12-saved](../../../apps/studio/evidence/12-tune-saved-1440.png) | 手动/自动、派生值、4 项 diff、Apply/Save 状态与序号、空态/已写/已保存 |
| | [08-plan-setup](../../../apps/studio/evidence/08-plan-setup-1440.png) · [09-plan-running](../../../apps/studio/evidence/09-plan-running-1440.png) · [10-plan-result](../../../apps/studio/evidence/10-plan-result-1440.png) · [10b-plan-result-1280](../../../apps/studio/evidence/10b-plan-result-1280.png) · [18-plan-stopped](../../../apps/studio/evidence/18-plan-stopped-1440.png) | 计划边界/授权/步骤、运行进度、结果表与已写入变更、1280 完整可见、STOP 取消 |
| Ledger / Palette / Settings | [13-ledger](../../../apps/studio/evidence/13-ledger-1440.png) · [23-palette](../../../apps/studio/evidence/23-palette-1440.png) · [24-settings](../../../apps/studio/evidence/24-settings-1440.png) | 参数列表密度/展开/锁定/搜索/输入宽度、命令面板键盘提示、设置快捷键与声明 |
| Calibrate | [14-cal9-setup](../../../apps/studio/evidence/14-cal9-setup-1440.png) · [15-cal9-running](../../../apps/studio/evidence/15-cal9-running-1440.png) · [16-cal9-done](../../../apps/studio/evidence/16-cal9-done-1440.png) · [17-cal8-refused](../../../apps/studio/evidence/17-cal8-refused-1440.png) | 阶段轨/前置/确认、实时百分比与阶段轨道、结果/保存/序号、被拒不产生可保存结果与头部 `—` |
| Record | [18-record-example](../../../apps/studio/evidence/18-record-example-1440.png) · [19-capture-example](../../../apps/studio/evidence/19-capture-example-1440.png) · [27a-recording](../../../apps/studio/evidence/27a-record-recording-1440.png) · [27-live](../../../apps/studio/evidence/27-record-live-1440.png) · [28-capture-live](../../../apps/studio/evidence/28-capture-live-1440.png) | 文档式记录、示例只读、采集只读回放、实时录制、采集保存/导出、轴说明 |
| Agent / Device | [20-falcon](../../../apps/studio/evidence/20-falcon-1440.png) · [20b-answer](../../../apps/studio/evidence/20b-falcon-answer-1440.png) · [22-device](../../../apps/studio/evidence/22-device-1440.png) | Falcon 观察/建议/脚本问答/只读声明；设备信息身份/门禁/首屏操作/重连 |

截图命名：`18-` 前缀同时用于 `18-plan-stopped-1440.png` 与 `18-record-example-1440.png`（按工作流命名，无冲突）。`05-fault` 在验证顺序中于设备后拍摄，文件名按主题编号。

### 3.2 逐图结论

- 连接页：首屏层级清楚、三张来源卡主次分明；浅/深/EN 均无溢出或孤字；主 CTA 与不可用状态可辨。
- Bench：1440 下 Scope 占主宽，控制台在 1280 收窄至 ~340 px 仍可用；1920 下 Scope 自然扩展；波形阶跃、纹波、电流响应、位置斜坡可读；故障状态红色专属且不遮蔽 STOP；缺口带与「数据缺失 0.18 s」在浅色与波形上清楚；暗色对比较层级明确；EN 文案在按钮/注释/状态条中无截断。
- Tune：手动/自动与带宽滑块、派生字段、模型上下文、diff、保存/写入状态均可一眼分辨；写入后 `已写入 RAM·未保存` 与保存后 `当前存储序号 16·无未保存变更` 不混淆。
- Plan：模态居中，1280 完整可见；结果表、已写入变更、Mock 声明、导出/记录/完成行动清晰；停止态与未授权态不再误示可执行。
- Calibrate：阶段轨/前置/确认、运行进度与阶段轨迹、CAL-9 结果/保存、CAL-8 被拒 0.49/旧表保留/不产生保存均清楚。第二轮已移除 CAL-8 被拒时的保存行，整张拒绝结果卡在 1440×900 完整可见；较长结果仍可在右列滚动。
- Record：文档式层级、示例只读标注、采集/变更/协议记录、实时录制与采集回放、CSV/JSON 来源说明均清楚；示例导出按钮禁用并有原因。
- 覆盖层：设备信息操作在首屏；参数列表搜索/分组/行展开/锁定/待写入修改可读；命令面板与设置层级克制；Falcon 只读声明/证据/建议计划清楚。

### 3.3 视觉修正（本轮）

- 模态/面板居中（`modalIn` 动画与 `translateX(-50%)` 冲突导致整体右移）。
- 所有 `×` 关闭图标真实可见（`.btn` 水平 padding 把 29–32 px 图标钮内容压成 0 宽）。
- 移除视图切换后误落在品牌按钮上的焦点环。
- 缺口可视化：先仅断线不易察觉，增加琥珀数据缺失带 + 标签。
- 计划结果长浮点尾巴 → 名称/单位/有效位；结果标题从「将写入」改为「已写入 RAM 的变更」。
- 记录变更日志从 3 位/科学计数改为增益/位置有效位；手持/贪心读者可核对。
- 故障卡与下方提示去重；`−0.00` 归一为 `0.00`；直尺/浏览器原生搜索清除蓝叉隐藏；设备头部重复 Mock 去除；设置页 STOP/Scope 文案去重。

## 4. 验证中发现并修复的缺陷

按影响排序。均为真实运行/代码审查发现，不是仅改断言。

| # | 缺陷 | 根因与修复 | 回归证据 |
| ---: | --- | --- | --- |
| 1 | **Scope 波形几乎不显示/成批尖刺，缺口语义不可信** | `MockBench.tick(50)` 在每批 5 个样本上复用同一 `clockMs/1000` 作 `t`，导致同批时间戳重复、批间跳 0.05 s，Scope 每批断线；改为统一 `_sampleClockMs` 每 10 ms 采样，`_pushLiveSample/_updateObservation` 使用样本时钟；模式/计划/重连重置点同步；补 10 ms/50 ms tick 等价与缺口测试 | 单元测试“均匀 100 Hz 采样/采样与 tick 粒度无关”；浏览器 04/29 波形连续与数据缺失带；CSV 时间戳单调 |
| 2 | **CAL-8 被拒后仍可保存校准** | `_completeCalibration` 无条件 `calUnsaved = true`，一致度 0.49 的失败也被当成可保存结果，Save 可用；改为仅成功置 `calUnsaved`；拒绝时 Save 禁用、`saveToDevice` 返回 `noChanges`；新增单测与浏览器断言 | 单测“CAL-8 被拒…不置未保存”；`17-cal8-refused` 底部“存储序号 15 · 已载入”、Save 禁用；浏览器断言 `unsaved=false && saveDisabled=true` |
| 3 | **Record 选择 R-041 后仍显示 R-042** | `record.js` 读取不存在的 `app.ui.selectedRunId`，回退到 filtered[0]（实时运行）；改为 `app.state.selectedRunId` | 浏览器断言 R-041 active、4 事件、1 采集；截图 `18-record-example` |
| 4 | **关闭按钮/图标钮不可见** | `.btn` 的 `0 14px` padding 与 `.btn-icon` 固定 29–32 px 宽度冲突，图标被 flex 压成 0 宽；`.btn-icon { padding: 0 }` | 浏览器断言 `falcon-close`、`device-close` 的 SVG 宽 >8；截图 20/22/23/24/18-plan-stopped 均见 X |
| 5 | **视图切换焦点落在品牌按钮** | `_afterRender('view')` 用 `[data-view]` 命中顶栏品牌；改为 `#workspace [data-view]`，禁用视图容器 outline | 浏览器 `focus: Enter moves focus to workspace view, not brand button`；全部截图无品牌蓝框 |
| 6 | **计划/模态整体偏右** | `modalIn` 动画的 `transform` 覆盖 `translateX(-50%)`；改 `left:0; right:0; margin:auto` + 宽/最大宽 | 截图 08/09/10/10b/18-stopped；布局断言面板在视口内与居中视觉复核 |
| 7 | **设备信息操作在 900 高首屏外** | 重连/断开/复制位于长身份/门禁之后；把操作区移到状态带之后 | 布局断言 `device-reconnect`/`device-copy` 在视口内；截图 22 |
| 8 | **缺口不可见** | 数据已断线但缺少视觉标记；增加数据缺失带、虚线边与「数据缺失 0.18 s」标签 | 截图 29；浏览器断言 maxGap=0.18、无故障、Observation 仍 bad；CSV 断言 #gaps |
| 9 | **CAL 头部进度运行中停在 0% / 拒绝显示 0%** | 头部百分比仅在渲染时计算；运行中实时更新，失败/拒绝显示 `—` | 浏览器断言运行中 headerPct 非 0% 且为合法百分比；CAL-8 拒绝 headerPct === '—' |
| 10 | **计划结果标题仍显示“将写入”** | 结果态继续复用 setup 的 eyebrow；新增 `plan.result.changes`（已写入 RAM 的变更 / Changes written to RAM） | 浏览器断言 appliedEyebrow 含“已写入”；截图 10 |
| 11 | **变更日志精度丢失（增益被显示成科学计数/低精度，如 0.016114 → 0.016、47.12 → 47.12）** | `formatParamValue` 按参数显示位数 + 科学计数；新增 `fmtChangeValue`（69:6、70:4、71:3，其余走原格式），计划/记录/导出共用 | 单测“change-log formatting”；浏览器断言 R-041 含 0.002686/0.016114/15.708/47.120；截图 18 |
| 12 | **故障卡/提示重复、语句不成立** | 「保护动作于 — s」「故障位」重复两次、卡片内外重复“输出已抑制”；重写 eyebrow/正文并去重；状态提示改为“存在锁存故障，先清除故障。” | 浏览器断言卡片含“保护已锁存/OVER_CURRENT”；截图 05 |
| 13 | **负零显式显示 `−0.00`** | `toFixed` 保留 -0.00；`fmtNum` 对取整为零的负数去符号；扫描器加入负零检测 | 单测负零；全局 i18n/文本扫描；截图 17 速度 0.00 |
| 14 | **Settings/Falcon/Device 文案重复与错位** | 设置 STOP 与 Scope 文案、设备头部重复 Mock、Falcon 标注 meta 重复“Mock 波形 · 演示态”；逐处收敛 | 截图 20/24/22；中文/英文扫描 |
| 15 | **实时采集横轴（0–1 s）与绝对窗口（4.95–5.80 s）不说明** | 事实条给绝对窗口，Scope 相对采集起点；脚注改为“图表与悬停读数以采集起点为 0；上方给绝对窗口与缺口数。”并去掉重复 Mock 注 | 截图 28；浏览器断言 capture meta 含 4.95–5.80 s 与 86 样本 |
| 16 | **参数列表输入截断 / 原生蓝叉** | 输入宽度 102→132（含长浮点）、单位 32→42；隐藏 `input[type=search]` 原生清除按钮 | 截图 13 搜索/行值复核 |
| 17 | **场景加载时间被 tick clamp 截断** | `_loadScenario` 单次 `tick(5400)` 只推进 500 ms；改为 `advance` 50 ms 分步（Session 与验证脚本一致） | CAL-8/计划场景断言与截图 |
| 18 | **Tune 手动/自动草稿陈旧** | 滑条 input 时同步推导并 stage 69/70/71；change 时重渲染；手动回切时若 108 读回为 0 则移除 108 草稿，仅保留手动增益草稿；补断言 | 单测 108 派生；浏览器 4 项→3 项草稿及回切断言 |
| 19 | **测试基座自身缺陷** | `shot()` 未写 `.png`；错误选择器（`captures` 过滤、`[data-action]`、空闲时本不存在的启动按钮）；错误期望（R-041 事件数/采集数、CAL-8 读回 ID、负零/完成态）。修正脚本并清理无扩展名旧截图后重跑 | 最终 298/298；仓库只保留 `.png` 证据 |

未在本次修复但需注意：`apps/studio/README.md` 中的 Mock 边界说明（例如 Mock 允许 ARM/START、CAL-8 默认成功）是对真实 Board1 的有意差异；它们是演示需要，不是缺陷修复可以消除的约束。

## 5. 未验证项与不可声称

以下均**未执行**或**未获证据**，不得从 298/298 或 38/38 推断通过：

1. **真实设备/后端**：无 Rust 后端、真实串口/UART/CAN/WebSocket、真实固件读写/保存/擦除/重启、Host Virtual Motor、WebView2 壳、打包/签名/更新。全部为浏览器内 Mock。
2. **硬件事实**：不验证 Board1 当前状态、CAL-8 拒绝/补偿效果、CAL-9 未上板、60/80 Hz 低速性能、36 次/转残差、失稳边界、FAST_RECORD、CAN/IMPEDANCE、保护阈值/热行为等。相关结论仅来自审计（上游证据）；本原型中的数值（含 80 Hz 4/4、CAL-9 0.88、CAL-8 0.82）是 Mock 场景。
3. **人工可用性**：未由工程师/负责人执行任务式评审；未测首用理解、效率、误操作、疲劳、命名理解、学习成本。
4. **无障碍**：未做读屏（NVDA/讲述人/VoiceOver）、完整键盘-only 流程、焦点陷阱/顺序审计、对比度数值计算、150%/200% 浏览器/系统缩放、高对比度/强制色彩全量、触摸、动态文本/长中英文压力、减少动效全量；仅做了基础语义、aria、焦点与减少动效实现及截图目检。
5. **性能/稳定性**：未做 CPU/内存/长时间运行/高采样/大量事件/泄漏/弱机基准；Scope 为 100 Hz Mock 重绘，未代表真实高吞吐记录/回放。
6. **浏览器/平台**：只测 Chrome 158 headless（Windows）；未测 Edge/Chromium WebView2/Firefox/Safari、macOS/Linux、不同 GPU/缩放/字体缺失环境。
7. **响应式**：只测 1280×800、1440×900、1920×1080；未支持/未测 <1280、竖屏、移动端、触摸、超宽屏。
8. **Agent/账本**：无 LLM、无工具调用、无 Agent run/审批/权限后端、无持久 append-only ledger、无多用户/多 run 并发；Falcon 问答为脚本化；导出是内存快照；刷新/重开丢会话（仅主题/语言在 localStorage）。
9. **安全/合规**：授权勾选、门禁、fault、STOP 是 UI 语义模拟，不构成真实安全控制、不可作为物理安全或合规证明；未见真实功率级/硬件关断证据。
10. **生态/依赖与许可**：未引入新依赖/字体/模型/商标审查；`DESIGN.md` 与现有已批准设计系统未被本分支修改；颜色/字体/IA 为待批提案；未做法务/品牌审查。
11. **次要路径未逐一覆盖**：设备信息的「断开」、剪贴板权限拒绝分支、Scope 键盘缩放/平移/T1-T2 的逐键 E2E 断言、触摸/长按、极端窗口尺寸与异常输入压力未在本次浏览器运行中逐一断言（部分路径仅代码审查/截图覆盖）；不因此视为已验证。

## 6. 复现与变更控制

- 重新验证：`cd apps/studio; npm test; node tools/verify.mjs`；若 4400 被占用可 `node tools/serve.mjs <port>` 后 `node tools/verify.mjs http://127.0.0.1:<port>/`；Chrome 路径用 `CHROME_PATH`。
- 验证脚本会重写 `evidence/` 顶层截图与 report；截图名固定，勿手改；`evidence/tmp/` 为评审临时裁剪，已忽略。
- 任何视觉/行为修改后，应同步更新：本文件、[design-system.md](design-system.md)、[README](README.md) 与 [apps/studio/README.md](../../../apps/studio/README.md)，并重跑单测 + 浏览器验证；若改变 Mock/真实边界，先经负责人决策，不得只改文案掩盖差异。
- 相关证据：`apps/studio/evidence/verify-report.json`、`apps/studio/evidence/verify-run.log`、35 张 PNG。

## 7. 评审结论（当前）

- **可重复的机器证据**：Mock 原型在 Windows + Chrome headless 下通过 38 项单测与 298 项端到端断言；渲染、交互状态、下载、剪贴板、i18n、布局与运行时错误均按脚本通过。
- **不可替代的评审**：是否“好”、是否批准暖纸/深色台架/衬线方向、是否接受新 IA 与覆盖层模型、是否接受小字号密度，以及对真实固件/设备的适配——需负责人按 [README §10](README.md#10-待负责人决策与下一步) 做人工评审与后续决策。
- 当前状态保持：**设计预览，待批准；不合并为产品承诺；不改写既有权威文档；不将 Mock 结果作为硬件结论。**
