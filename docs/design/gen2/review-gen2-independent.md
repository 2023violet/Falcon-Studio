# Gen 2 独立评审 — 从“看得见”到“敢下结论”

日期：2026-12-17（America/Los_Angeles）｜分支：`design/studio-gen2`｜基线：`92c6ee9`（全部改动未提交）｜实现：[apps/studio](../../../apps/studio/README.md)

**评审身份与边界**：应负责人要求，我以**独立设计师 + 真实使用人**的双重身份评审现状并直接实施优化，不等待方向输入。本评审由 Agent 在同一会话内切换视角完成，**不是外部人类评审、不是负责人验收、不是真实工程师可用性测试**；所有“优秀”判断都是设计判断，所有数字来自本机可复现运行或机器审计。范围仅 `apps/studio` 设计预览、`docs/design/gen2` 与本文件引用的证据；未改 `apps/frontend`、Hollow-Gimbal、后端，未加依赖，未 push。

---

## 1. 什么才算优秀

### 1.1 一句话标准

> **一台校准过的实验仪器 + 一本会自己写实验记录的实验笔记。**

工程师敢据此下结论，不是因为界面“高级”，而是因为三件事同时成立：**数字可信、证据可追、久看不累**。对一个低速纹波调试台来说，“优秀”的最低门槛不是好看，而是**不必再另开一份笔记、另截一张图、另算一次数据，才能相信屏幕上的结论**。

### 1.2 五个“不用想”

1. **不用怀疑读数精度与单位。** 每个数字知道自己的来源、精度、单位与比较对象；表格里的 `σ` 就是稳态窗标准差，不是另一个“σ”。
2. **不用怀疑当前观察属于哪次运行。** 运行结束、STOP 或故障后，旧观察立刻退役；读数、偏差、Annotation、Falcon 状态点必须一起变化，不能一部分归零、一部分还亮着“正常”。
3. **不用找证据在哪。** 结论旁边就有可核对的证据：速度点、前后对比、允许上限、样本窗口；导出物之间能按 ID 对上，而不是靠时间戳猜。
4. **不用怕 STOP 抢不到或被浮层挡住。** STOP 永远可见、可聚焦、在键盘循环内，且不因故障锁存而被“禁用”；浮层不能把 Tab 放进被遮住的背景。
5. **不用先读说明书才知道下一步。** 运行中能准备下一次整定（本地草稿），但 Apply/Save 会被明确锁住；看懂“哪些可改、为什么不能写、怎样才算完成”不需要翻文档。

### 1.3 我用来判分的五个问题

| # | 问题 | 不合格的样子 | 本轮判分 |
| --- | --- | --- | --- |
| Q1 | 结论能否由界面上的数字直接支撑？ | 只有“2/4 → 4/4”，没有逐速度点前后值、允许上限与图 | 基本达到（P-014 结果新增证据图 + `σ` 表） |
| Q2 | 每个数字是否说明来源、时间、窗口、样本、限值？ | 结果表说不清单位；Annotation 与读数相互矛盾 | 基本达到（Mock 限定、窗口、样本、限值可见） |
| Q3 | 停止/故障后，旧观察是否立即失效？ | STOP 后 Annotation 仍显示旧 RMS；故障后 Falcon 点仍是绿/灰 | 达到（STOP/fault 退役 observation，故障点变红） |
| Q4 | 高 stakes 动作是否始终可达且不被误触？ | 浮层里 Tab 跑到背景；STOP 对比度 < 4.5:1；运行中保存语义自相矛盾 | 达到可见/可聚焦/对比度；语义已对齐（Mock 内） |
| Q5 | 约 30 分钟连续使用是否不累？ | 57% 可见文字 < 11px；9px 单位/ID；整块 opacity 压暗锁定值 | **部分达到**：最差的 9px 级功能元信息抬到 10–10.5px；未做全站 11–13px 重排 |

**结论先行**：本轮之后，这个原型在 **Mock 范围内**已经能支撑“读一个速度点 → 看计划结果 → 导出/复核”的完整结论链，且关键安全入口可用；但**还不能称为体验验收通过**——系统性字号、Canvas 非视觉等价物、真实记录结构与真实硬件仍是缺口。

---

## 2. 诊断：哪些已经好，哪些必须修

### 2.1 应保留的强项

1. **双表面分工有效。** 深色台架承载动作（使能/启动/目标/限值/故障），暖纸承载观察与文档；扫一眼就知道“哪里会改变状态”。截图：[03-bench-idle](../../../apps/studio/evidence/03-bench-idle-1440.png)、[25-bench-dark](../../../apps/studio/evidence/25-bench-dark-1440.png)。
2. **波形是主体，不是缩略图。** 42px 级读数带、三轨 100 Hz 波形、稳态窗 Annotation、缺口断线带与时间标注；实时/回放/校准共用 Scope。截图：[04-bench-running](../../../apps/studio/evidence/04-bench-running-1440.png)、[29-bench-gap](../../../apps/studio/evidence/29-bench-gap-1440.png)。
3. **证据链已经成形。** Annotation → Falcon → 计划 → 结果 → 记录 → JSON/CSV；Record 把运行写成文档，协议记录与采集回放可核对。截图：[18-record-example](../../../apps/studio/evidence/18-record-example-1440.png)、[10-plan-result](../../../apps/studio/evidence/10-plan-result-1440.png)。
4. **诚实边界是产品质感的一部分。** “Mock · 虚拟台架”“仿真、不是硬件证据”“CAL-8 真实被拒 0.49”“CAL-9 未上板”“80 Hz 4/4 仅 Mock”在 UI、导出与文档中一致；没有把“跑完/保存”写成“已验证”。
5. **运行中可准备下一次整定。** 输出激活时字段仍可编辑并暂存在本地，Apply/Save 锁定；这符合工程师“趁机器在跑，把下一组参数想清楚”的真实工作流。

### 2.2 必须修的问题（按影响排序）

下表是本轮接手时确认的问题；除标注“未修”外均已在本次改动中处理并验证。

| # | 问题 | 证据/位置 | 本轮处理 |
| --- | --- | --- | --- |
| P1 | **STOP 后旧观测不退役**：输出停了，Annotation 仍显示上一次的 RMS 与 bad/good 判断；Falcon 点可能仍是绿色 | 修复前 operator 走查；`src/session/mock-bench.js` stop 分支；`src/ui/parts.js` | STOP 与故障均置 `observation=null`；故障时 Falcon 点 `data-tone="danger"`，标题“故障已锁定，请先处理”；验证断言“STOP 后 observation 为 null、无 `.annotation--bad`、读数保留但不再生成新结论” |
| P2 | **计划结果缺少可核对的证据图**：只有 2/4 → 4/4；表头 `Σ` 与正文 `σ` 不一致；标题显示 `≈60 Hz` 长浮点 | 旧 [10-plan-result](../../../apps/studio/evidence/10-plan-result-1440.png) 与 operator 记录 | 结果表下方左侧新增零依赖 SVG 柱状图：4 速度点 × before/after 两柱、4 条允许上限、超限红/通过绿、柱顶数值、图例、“2/4 → 4/4 通过”；表头修正为 `σ`；标题用 `≈60 Hz`；新的 [10-plan-result](../../../apps/studio/evidence/10-plan-result-1440.png) 可见 |
| P3 | **Tune 运行中编辑合同自相矛盾**：提示说“修改暂存在本地”，但字段全部禁用，运行中无法准备下一次整定 | `src/views/tune.js`（`locked` 与 `editLocked`）；README/提示文案 | 拆开“模式/tab/Apply/Save 锁”与“字段编辑锁”：仅当输出锁（armed/running）时字段可编辑并暂存；plan/calibration/fault/pending 下仍禁用；运行中 Apply/Save 禁用、放弃可用；验证实测 72 改 11.5 后 RAM 仍 12、草稿 1、放弃后 0 |
| P4 | **Tune 没有 P-014 入口**，而 README 声称“从 Tune 打开计划” | `src/ui/parts.js` `annotationMarkup`；旧 Tune 截图 | Bench/Tune 的 Falcon 分析条在 `canPlan` 时提供次级常驻按钮“计划 P-014”；bad 状态保留原主按钮“计划 P-014”；fault/校准中/计划运行中/有 pending 时不出现；[03-bench-idle](../../../apps/studio/evidence/03-bench-idle-1440.png)、[06-tune-manual](../../../apps/studio/evidence/06-tune-manual-1440.png) 可见 |
| P5 | **浮层无焦点陷阱、背景未 inert**：36 次 Tab 只有 4–7 次留在 device/settings/falcon/capture/plan 内；Shift+Tab 6/6 逃出；`Ctrl+K` 面板 25 个 option 进 Tab 且 Enter 执行错项 | 独立 a11y 审计 §1（[a11y-audit](a11y-audit-2026-12-17.md)） | overlay 打开时对背景导航/工作区/状态条/跳过链接设 `inert`，保留 STOP；通用 Tab 陷阱把“面板可聚焦项 + STOP”作为循环；palette option `tabindex="-1"`、焦点留输入框、`aria-activedescendant` 与 Enter 一致；验证实测 Tab 从输入框到 STOP 再回输入框、25 个 option 全部 `tabIndex=-1` |
| P6 | **对比度失败（安全相关）**：深色 STOP 3.92/hover 3.14；deck STOP 3.99/hover 3.14；深色 warn toast 1.57；浅色计划步骤 tag 2.37；校准空通道图例 2.39–3.84；bench 锁定目标框整块 opacity 后 3.88 | 独立 a11y 审计 §2、§3、§6 | 深色 STOP 与 deck STOP 统一 `#b92d28` / hover `#9f2420` / 字 `#fff6f2`；深色 warn toast 字/图标 `#1b1a12`；计划步骤 tag 改默认 `tag`（实测 5.70:1）；删除图例与锁定目标框整块 opacity，改空心点/虚线边/降一级墨色（目标数字按 token 计算约 7.37:1）；验证新增 `contrastReport` 实测深色 STOP 5.68、deck STOP 5.68、warn toast 10.89、计划 tag 5.70 |
| P7 | **字号过小**：4 主屏 57.1% 可见文本 < 11px、31.2% < 10px；ledger `.ledger-id` 9.5、`.ledger-unit` 9、`.field-label .mono` 8.8、`.traffic-id` 9、`.plan-change-id` 9 | a11y 审计 §1.7、§7 | 本轮只做**功能元信息下限**：上述字段与模型标签、记录 ID/时间/类型、计划变更号、设置 tag、palette 提示等抬到 10–10.5px；未做全站 11–13px 重排（见 §6） |
| P8 | **记录事件重复显示同一 actor**（“FALCON Falcon”“操作员 操作员”），计划/运行导出不能直接按 ID 互链 | [18-record-example](../../../apps/studio/evidence/18-record-example-1440.png)；`src/core/export.js` | 记录头仅在作者补充了类型之外的信息时显示作者；运行导出新增 `run.linkedPlan`、计划导出新增 `runId`（实测 `R-042`）；导出单测与 verify 断言均覆盖 |
| P9 | 故障锁存时点 STOP 只弹红色错误 toast，容易被读成“STOP 操作失败” | `src/app.js` `_doStop`；operator 走查 | 改为 warn toast“故障已锁定，输出已关闭；请先清除故障。”；验证实测 `toast--warn` 出现且无 `toast--error`，输出仍 fault |

### 2.3 仍然存在、本轮未修的问题

这些问题不应被上面的修复掩盖：

- **系统性小字号**没有解决：a11y 审计的 57.1% 是**改前**基线；本轮只提升了一组最差的功能元信息，未逐项重测新比例，也未把正文/控件整体推到 11–13px。高密度表格（ledger/device/plan/record）仍需一次真实的字号与密度取舍。
- **Canvas 非视觉等价物缺失**：`role="img"` 的静态 aria-label 不随暂停/窗口/光标更新；无 min/max/RMS/采样率/缺口摘要的数据表；T1/T2 只能鼠标放置，无键盘等价操作；唯一 `aria-live` 仍只有 `#toasts`。
- **记录结构仍是 UI 语义**：事件没有结构化 `actor/trigger/approvedBy`；导出的 `story` 是扁平事件列表，不是可审计账本；刷新即丢，无 append-only 持久化。本轮补的 `runId` / `linkedPlan` 只解决“两个导出如何对上”，不解决“谁批准了什么”。
- **参数显示精度与存储精度**：ledger 中 2.7 显示 vs 2.7000 存储、部分值 13 位尾零的取舍未做产品裁决；本轮保持参数定义精度，未改显示规则。
- **CAL-8 / CAL-9 产品契约**：Mock 允许 CAL-8 在未先跑 CAL-9 时单独运行，而审计指出真实流程要求 CAL-9 在前；这是场景设计，不是本轮可擅自改的状态机。校准页仍有混合语义的 tablist、ledger 行内错误无 `aria-invalid/describedby`、双展开按钮同名。
- **破坏性/离开流程**：断开当前 Mock 会话（丢弃运行/录制）没有二次确认；重连已有“不自动恢复运动”的硬验证，但“断开”仍可误触。本轮未加确认，避免改变既有流程与断言。
- **观察浮层并排侧舱、结果下钻**（点某个速度点看窗口/样本/波形对照）未做；当前结果图是静态 SVG，不能点选联动。
- **真实设备/读屏/真实 DPI/触屏/Chrome 之外**均未验收；见 §6。

---

## 3. 本轮改了什么

改动只围绕一个目标：**让已有的正确数据能被相信、被追溯、被安全地操作**。未改 IA、视觉方向、Mock 边界或后端。

### 3.1 数字可信

- **计划结果证据图**（`src/overlays/plan.js` `rippleEvidence`）：4 个速度点各两根柱（基线/候选）、4 条允许上限、超限红/通过绿、柱顶值、图例与通过计数；数据来自 `evaluation.rows`，不是示意。实测：0.5/1.0/3.0/6.0 rad/s；before `0.050 / 0.091 / 0.241 / 0.404`，after `0.029 / 0.053 / 0.145 / 0.253`；允许上限 `0.10 / 0.10 / 0.15 / 0.30`；2/4 → 4/4；改善约 37–42%。**未含 15 rad/s 高速段**。
- **表头与标题**：结果表 `σ` 不再被 CSS 转成 `Σ`；运行标题变量插值后显示“当前配置基线扫描（≈60 Hz）”；基线不再出现长浮点。
- **字号下限**（`styles/views.css`、`styles/overlays.css`）：模型标签、字段单位、记录/采集/协议/故事/计划变更/设置/命令面板等 8.8–9.5px 的功能元信息抬到 10–10.5px；装饰性 eyebrow 未动。见 [13-ledger](../../../apps/studio/evidence/13-ledger-1440.png)、[18-record-example](../../../apps/studio/evidence/18-record-example-1440.png)。

### 3.2 观察有归属

- STOP 与故障均退役 `observation`；故障时 Falcon 点转危险红并显示锁存原因。[05-bench-fault](../../../apps/studio/evidence/05-bench-fault-1440.png) 可见红点与故障卡，STOP 保持可用。
- 故障锁存时按 STOP 明确是“状态提醒”而非操作失败（warn toast）。
- 记录事件去重 actor（`src/views/record.js`）：同类型即同一作者时不再重复；系统/采集事件仍显示 `Mock`，配置/校准仍显示 `操作员`。

### 3.3 证据可追

- 计划结果 = 数值表 + 图 + 实际变更清单 + 未保存/未含高速段声明；导出的计划 JSON 带 `runId`，运行 JSON 带 `linkedPlan`，两者可按 `R-042` 直接对上。验证下载实测：计划 JSON 3,860 B（`runId=R-042`）、运行 JSON 44,219 B（`linkedPlan` 字段存在）。
- 计划结果仍是“已写入 RAM、未保存”；`重新计划` 不改 RAM/未保存；应用后 STOP/故障/重连保留 80 Hz RAM 且不续跑（上一轮已验证，本轮回归通过）。

### 3.4 安全可达

- **STOP 永远在焦点循环里**：所有浮层打开时，背景被 `inert`，Tab/Shift+Tab 在“面板控件 + STOP”内循环；`.stop-btn` 不因 overlay 失效。
- **palette 键盘一致**：选项不再进入 Tab 序列；输入框保持焦点，`aria-activedescendant` 与 Enter 执行同一项；Tab 从输入框到 STOP 再回输入框；STOP 聚焦时 Enter 不再被 palette 劫持。
- **Tune 运行中合同**：输出锁（armed/running）下字段/滑条/带宽可编辑并暂存本地；Apply/Save 禁用、discard 可用；plan/cal/fault/pending 仍整块禁用；运行中改 72=11.5 后 RAM 仍读回 12，放弃后草稿清零。
- **P-014 入口**：Bench/Tune 的 Falcon 分析条常驻次级“计划 P-014”；bad 时为原主按钮；不可能在故障/校准/计划运行/待回执时误开计划。

### 3.5 久看不累

- 深色 STOP 与 deck STOP 对比度 3.92/3.99 → **5.68:1**；深色 warn toast 1.57 → **10.89:1**；浅色计划步骤 tag 2.37 → **5.70:1**（均为 verify 内 `contrastReport` 实测计算值）。
- 取消整块 `opacity` 表达锁定/空态：目标框用虚线边 + `--deck-ink-2` 数字（按 token 计约 7.37:1）；空通道图例保留全对比文字，仅空心点和 `—` 表达空。
- 所有对比/焦点/字号改动均保留“颜色 + 文字/图标”双编码，不靠颜色单独传达状态。

### 3.6 改动的文件

代码：`src/app.js`、`src/core/export.js`、`src/core/i18n.js`、`src/overlays/palette.js`、`src/overlays/plan.js`、`src/session/mock-bench.js`、`src/ui/parts.js`、`src/views/record.js`、`src/views/tune.js`；样式：`styles/overlays.css`、`styles/scope.css`、`styles/shell.css`、`styles/views.css`；测试：`tests/export.test.mjs`、`tests/session.test.mjs`、`tools/verify.mjs`；文档与证据：`apps/studio/README.md`、`docs/design/gen2/*`、`docs/status.md`、`apps/studio/evidence/*`（37 张截图、报告、日志）。

---

## 4. 验证结果

### 4.1 命令与结果

```powershell
cd apps/studio
npm test                 # 50 tests · 50 pass · 0 fail
node tools/verify.mjs    # 356/356 assertions · 0 failed · 37 screenshots · 3 downloads
```

最终一次运行：2026-12-17 07:09:30–07:12:00 PST（Chrome 158.0.8127.108 headless + CDP；`generatedAt 2026-12-17T15:09:30.342Z` → `finishedAt 15:12:00.827Z`）。

- 断言：**356/356** 通过；运行时 `consoleErrors: []`、`httpErrors: []`、`fatal: null`。
- 证据：**37 张截图**全部重拍；**3 个真实下载**（计划 JSON 3,860 B、采集 CSV 99 行/7,715 B、运行 JSON 44,219 B；采集时长随实际录制略有浮动）；剪贴板真实读取 276 字符。
- 视口：1440×900、1280×800、1920×1080；`checkLayout` 按视口 ∩ 顶栏/状态栏 ∩ 祖先 overflow 裁切计算可见性。
- i18n：zh/en 各 **900 键**完全对齐（新增 8 对计划证据图 key）。
- 报告/日志：[verify-report.json](../../../apps/studio/evidence/verify-report.json)、[verify-run.log](../../../apps/studio/evidence/verify-run.log)。

### 4.2 本轮新增/加强的断言（节选）

- 结果证据图：4 柱组/8 柱、4 条上限、柱高与数值、通过/超限着色、图例、通过计数、`aria` 描述；结果表 `σ` 表头与 4 行数据。
- 观察退役：STOP 后 `observation=null`、无 `.annotation--bad`、Falcon 点 neutral、liveSamples 保留；故障时 `data-tone="danger"`、标题含“故障已锁定”；STOP 在故障锁存时为 warn 而非 error。
- Tune 运行中：字段可用、mode 锁定、Apply/Save 禁用、discard 可用；72 暂存 11.5、RAM 读回 12、放弃清空。
- P-014 入口：Bench/Tune 的 annotation 有次级计划按钮；故障/校准/计划运行/待回执时不出现。
- 键盘/浮层：背景 `inert`、STOP 不在 inert 内；25 个 palette option `tabIndex=-1`；`aria-activedescendant=palette-item-0`；Tab 从输入框到 STOP 再回输入框；Tab 陷阱不逃出面板。
- 对比度：深色 STOP 5.68、deck STOP 5.68、warn toast 10.89、计划 setup tag 5.70。
- 导出互链：计划 JSON `runId` 合法；运行 JSON 含 `linkedPlan` 字段；记录 actor 不重复。
- 布局/溢出/截图尺寸/下载内容/剪贴板/HTTP/console 的既有回归全部保持通过。

### 4.3 人工目检

本轮目检了 [03-bench-idle](../../../apps/studio/evidence/03-bench-idle-1440.png)、[06-tune-manual](../../../apps/studio/evidence/06-tune-manual-1440.png)、[08-plan-setup](../../../apps/studio/evidence/08-plan-setup-1440.png)、[09-plan-running](../../../apps/studio/evidence/09-plan-running-1440.png)、[10-plan-result](../../../apps/studio/evidence/10-plan-result-1440.png)、[13-ledger](../../../apps/studio/evidence/13-ledger-1440.png)、[18-record-example](../../../apps/studio/evidence/18-record-example-1440.png)、[25-bench-dark](../../../apps/studio/evidence/25-bench-dark-1440.png)：新入口不挤压布局、结果图与数值/图例可读、`σ` 正确、字号上调后未出现截断或溢出、深色 STOP 明显更实。

### 4.4 这些验证不能证明什么

- 仍只验证 **Chrome 158 headless + Mock**；不是真实硬件、真实串口、真实模型或生产安全验收。
- `contrastReport` 只量了列出的选择器和祖先纯色背景（未计渐变、阴影、抗锯齿）；不是全站逐对对比度审计。
- 自动断言证明“脚本路径下行为正确”，不证明“工程师觉得好用”；字号/密度、Canvas 可读性、长时间使用疲劳仍需真人走查。
- a11y 审计是独立只读子任务的机器审计（不是读屏/真实 OS DPI/触摸验收）；其原始数据在会话临时目录，未入库，结论与数值见 [a11y-audit](a11y-audit-2026-12-17.md)。

---

## 5. 风险与边界

1. **字号是最主要的未解风险。** 改前 57.1% < 11px；本轮抬了一组最差的功能元信息，但没有重新统计比例、也没有把正文/表头整体推过 11px。1280 宽度下若全量放大，record/ledger/plan 需要重排（列宽、换行、内部滚动）——这是一次需要负责人确认的密度取舍，不应在收尾轮偷偷做。
2. **“P-014 入口”是入口，不是工作流融合。** 计划仍是模态：不能一边看波形一边调计划参数；结果图也不能点选速度点下钻到窗口/样本。工程上更理想的是结果旁并排可对照的观察证据，但需要新的布局与 Scope 状态管理。
3. **Mock 安全语义不等于安全。** STOP 的可达、焦点陷阱、`inert`、授权勾选与 5 个门禁断言都只在 Mock 状态机内成立；真实硬件需要固件/后端/审批链路，且本轮未验证任何物理安全属性。
4. **记录仍不是审计账本。** `actor` 显示已去重，但事件/变更没有结构化 actor/trigger/approvedBy；刷新丢状态；导出的互链只到 run/plan 级别。CAL-8 被拒、CAL-9 未上板、80 Hz 4/4 仅仿真仍然是不可越过的现实边界。
5. **无障碍只完成了“关键路径修复 + 量化基线”。** 读屏流程、T1/T2 键盘、错误公告、tablist 语义、触控下限、150%/200% 真实 DPI 都未验收；a11y 审计列出的禁用态与细线对比也仍待裁决。
6. **批准状态未变。** 视觉方向、IA、新 token 仍是待负责人批准的设计提案，本评审不构成批准或规范；`DESIGN.md` 与已批准基线未被本分支改写。

---

## 6. 没做 / 待产品与负责人决策

| 编号 | 事项 | 现状 | 建议 / 需要的决定 |
| --- | --- | --- | --- |
| O1 | 全站字号与密度重排（正文/控件 11–13px，功能元信息 ≥11px） | 只做了 10px 级下限；改前 57.1% < 11px | 负责人先定“密度 vs 可读性”门槛，再做 1440/1280/1920 三档重排与逐屏目检 |
| O2 | Canvas 数据表与键盘等价物（极值/RMS/采样率/窗口/缺口/T1-T2、暂停状态） | 未做 | 把“图上看得见”变成“读屏/键盘也能得到”；建议改 `role=group` + 隐藏数据表 + 键盘光标 |
| O3 | 记录结构化证据（actor/trigger/approvedBy、不可变导出、事件 ID） | 仅 UI 语义 + 扁平 story；本轮加 run/plan 互链 | 下一个产品契约定义字段与审计要求；在此之前不把记录称为“审计账本” |
| O4 | 结果下钻（点速度点看 2 s 窗口/样本/波形） | 未做；静态 SVG | 需要结果 repr 保存每点窗口引用与 Scope 回放状态；值得作为下一轮 UI 工作 |
| O5 | CAL-8 前置 CAL-9 的真实契约 | Mock 允许单独跑 CAL-8；审计要求 CAL-9 在前 | 产品/固件确认后改场景与门禁，本轮不擅改 |
| O6 | 断开当前会话的确认；错误/禁用原因关联 | 未加确认；禁用态有 title 但非全部、非 aria-describedby | 与真实设备断连语义一起设计，避免对 Mock 误触过度加锁 |
| O7 | 参数显示精度（2.7 vs 2.7000、13 位尾零） | 保持参数定义精度；未裁决 | 负责人定“显示精度表”；否则不做静默四舍五入 |
| O8 | 真实硬件、读屏、真实 DPI、触屏、跨浏览器 | 未验证 | 进入实现/验收前按 `docs/product/experience.md` 补人工验收；本预览不能替代 |
| O9 | 视觉方向 / IA / token 批准 | D1–D3 待决 | 建议负责人先做一次真实桌面/键鼠走查，再决定 D1–D3；本评审只提供“敢下结论”的证据 |

---

## 7. 评审结论

- **按我定义的标准**：这个原型已经跨过“看起来像专业工具”的阶段，进入“在 Mock 内可以据此走完一次结论”的阶段；最关键的证据链（读数 → 观察 → 计划 → 结果 → 导出/记录）和三个安全相关点（STOP 可达、故障/停止不残留旧结论、浮层不困住/不泄漏焦点）在本轮被补强并实测。
- **我能说“优秀”的部分**：结果有图、有表、有允许上限、有样本窗口与 Mock 边界；STOP 与故障会退役旧观察；运行中可准备下一次整定；键盘与对比度的关键路径可核对。
- **我不能说“优秀”的部分**：系统性小字号与高密度仍未解决；Canvas 仍不是非视觉可读的；记录不是结构化审计账本；CAL-8/9 与真实设备契约仍未对齐；没有真人走查与读屏验收。
- **建议**：以本文件、[verification.md](verification.md) 与 37 张截图做一次负责人真实桌面走查，重点看 [10-plan-result](../../../apps/studio/evidence/10-plan-result-1440.png)、[25-bench-dark](../../../apps/studio/evidence/25-bench-dark-1440.png)、[18-record-example](../../../apps/studio/evidence/18-record-example-1440.png) 与 [13-ledger](../../../apps/studio/evidence/13-ledger-1440.png)；决定 D1–D3 与 O1–O3，再进入下一轮。

---

## 8. 证据索引

- 本评审：[review-gen2-independent.md](review-gen2-independent.md)
- 设计概念/IA/边界：[README.md](README.md)｜设计系统：[design-system.md](design-system.md)｜验证记录：[verification.md](verification.md)
- 无障碍量化审计（只读、机器）：[a11y-audit-2026-12-17.md](a11y-audit-2026-12-17.md)
- 运行报告/日志：[verify-report.json](../../../apps/studio/evidence/verify-report.json)、[verify-run.log](../../../apps/studio/evidence/verify-run.log)
- 关键截图：[10-plan-result](../../../apps/studio/evidence/10-plan-result-1440.png)、[09-plan-running](../../../apps/studio/evidence/09-plan-running-1440.png)、[03-bench-idle](../../../apps/studio/evidence/03-bench-idle-1440.png)、[06-tune-manual](../../../apps/studio/evidence/06-tune-manual-1440.png)、[25-bench-dark](../../../apps/studio/evidence/25-bench-dark-1440.png)、[18-record-example](../../../apps/studio/evidence/18-record-example-1440.png)、[13-ledger](../../../apps/studio/evidence/13-ledger-1440.png)
- 实现说明：[apps/studio/README.md](../../../apps/studio/README.md)｜项目状态：[docs/status.md](../../status.md)
