# 2026-12 竞品实测与 Gen 2 再评审

> **评审日期**：2026-12-17（PST；实测与初稿约 07:20–08:10，同日自评修订；所有外部 URL 访问日期同）。
> **评审对象**：`design/studio-gen2` 上的 Gen 2 可运行预览，产品代码基线 `4834522`；本轮只改文档（未改产品代码、未重跑测试）。
> **性质**：以独立设计师 + 真实使用人视角做的竞品体验与产品再评审；由 Agent 在本机实操、读源码与既有验证，**不是人类可用性测试**，也不是统一基准测试、采购建议、市场预测或安全/合规验收。
> **配套阅读**：[独立评审](review-gen2-independent.md)、[验证记录](verification.md)、[无障碍审计](a11y-audit-2026-12-17.md)、[Gen 2 README](README.md)、历史[市场调研](../../research/market-research.md)。

## 0. 先读结论

1. **2026 年的竞争焦点已经不是“有没有波形和调参面板”，而是“校准 → 受约束的试验 → 可回查的记录 → 同等条件的对比 → 可带走的报告”这一整条闭环。** 工业工具把它做成验收流程；Duet Web Control、VESC Tool、Klipper 生态把它做成日常试验与历史；Rerun / PlotJuggler 把它做成数据与来源。Falcon 目前最完整的只是“一次 P-014：授权 → 运行 → 结果 → 导出”。
2. **本轮实测覆盖 ODrive Web GUI、Rerun 0.47.0、PlotJuggler Web 4.2.2 与 Falcon 首用**（ODrive、Rerun `animated_urdf` 与 Falcon 首用由我操作；Rerun MuJoCo 示例与 PlotJuggler 由协作子代理操作并留记录）；**Foxglove 被登录墙挡住；Mainsail / Fluidd / Duet 的公开 demo 域名均不可达；工业工具只有官方资料，没有实机体验。** 本报告按 §1.1 的操作归属，严格区分“本机实测”“读过官方资料”“未验证”，不把厂商宣传或文档条目写成实测。
3. **ODrive 是 Falcon 免硬件体验的反面证据**：没有设备时，Dashboard 的 Control Panel / Tuning 与 Firmware Update 都是 “No device selected”；Inspector 虽可浏览 22 个变量和刷新率，但图区只有 “Drag variable here to plot.”，`save_configuration` 的 Call 也禁用；它没有模拟模式。Falcon 的 Mock 台架、确定性读数与 P-014 结果，是调参类竞品给不了的首次体验——**Mock 边界是资产，不是缺陷**，不能为了追“更像真机”而丢掉。
4. **最尖锐的问题仍是“刷新即失忆”。** 我完成 P-014、看到 4/4 通过后刷新页面，回到连接页：本次运行 R-042、P-014 结果、采集和事件全部消失，没有重开、没有历史、没有对比。产品主张“每一步都有记录可查”，但当前“可查”只到下载文件为止。这不是新发现（[独立评审](review-gen2-independent.md) 已列），但对照本轮竞品后，它应从“下一轮可做”升为 **P0**。
5. **第二个尖锐问题是证据的“身份”与“可读性”。** 当前记录已有来源、设备、固件、协议、开始时间、采集、变更、结束状态、`runId` 与 `linkedPlan`，在同类工具里已属少见；但仍没有清单（manifest）、哈希、方法/版本、随机种子、校准与配置指纹、封存/追加语义；Canvas 仍无等价数据表与键盘 T1/T2。对照 PlotJuggler 的原始/派生分离、Rerun 的录制元数据、Fluidd 的指标浏览器，**“能被别人复核”比“看起来专业”更值得补**。
6. **第三个尖锐问题是准入与分诊。** 全新会话中 CAL-9（编码器 LUT）与 CAL-8（齿槽补偿）仍为 `ready`、本轮未运行，`baseline`/`inertia` 则是 `fromStored` 的 `done`；P-014 已能打开并运行。`canPlan` 只检查“校准未在运行 + 无故障 + 无待回执 + 计划未运行”，不检查校准是否完成或仍有效。故障时只有“保护已动作 · 故障位 9；`OVER_CURRENT`；输出已关闭。排除原因后清除故障，再重新使能并启动”，没有“可能原因 → 检查项 → 历史 → 下一步”。工业工具的验收判据、运动包线与故障分诊，在这里形成了明确差距。
7. **建议下一个交付只做三件事**（详见 §7）：① 本地可回查的运行集：持久化最近 N 次运行、记录重开与采集回放（同条件对比作为紧接的 P1，建立在 P0-1/P0-2 上）；② 证据身份与可下钻：manifest/来源条、选择联动、数据表、派生指标方法与版本；③ 准入与分诊：CAL 门禁、P-014 包线与时长、结构化故障/下一步。STOP 家族、频域 Bode 与 hold/冷却属于安全或固件边界，**本轮不建议动，先由负责人决策**；对应 D8–D12 见 §7.2。

## 1. 方法、时间与诚实边界

### 1.1 本轮实际做了什么

| 对象 | 操作者 / 方式 | 时间（PST） | 结果 |
| --- | --- | --- | --- |
| **Falcon Gen 2 预览** | **我**：本机 `apps/studio/tools/serve.mjs` + Chrome 158 headless（1440×900 窗口，1424×805 实际视口），全新 profile，DOM 点击与状态读取 | 约 07:30–07:40 | 完整走通“进入 → 使能 → 启动 3 rad/s → 观察 → P-014 → 结果 → 刷新”；未改产品代码、未重跑测试 |
| **ODrive Web GUI** | **我**：真实 Chrome 158 headless + CDP，Flutter 语义开启，点击 Welcome、Dashboard、Inspector、Firmware Update 与弹层关闭 | 约 07:24–07:35 | 成功；无设备，因此只能体验欢迎/空态、Inspector 列表与图表框架 |
| **Rerun Viewer** | **我**：浏览器打开 `app.rerun.io`，加载官方 `animated_urdf.rrd` 示例；**子代理**：加载 MuJoCo 示例并拖拽/悬停/时间擦洗 | 约 07:28–07:40 | 成功；元数据面板、时间轴与 3D 视口可交互 |
| **PlotJuggler Web** | **子代理**：headless Chrome 打开 `app.plotjuggler.io`，打开内置 filters 示例、播放、检查数据集树与 File 菜单 | 约 07:36–07:43 | 成功；Web 版无需登录；ANYmal 72 MB 示例未在时限内下完 |
| **Foxglove** | **子代理**：直接访问 Studio、官网示例链接与 `app.foxglove.dev`；记录由我复核 | 约 07:33、07:46 | 全部重定向到 `/signin`；仅能读官网与文档 |
| **Mainsail / Fluidd / Duet** | **子代理**：探测公开 demo 域名；阅读官方文档与发布页 | 约 07:24–07:47 | 三个 demo 域名均 NXDOMAIN / 不可用；功能只据官方文档与发布说明 |
| **VESC / moteus / SimpleFOC / 工业整定 / 其它证据工具** | **子代理**检索官方文档、GitHub API 与发布页，我复核关键引用与版本；未运行桌面软件、未装驱动、未接硬件 | 2026-12-17 | 只算“资料证据”，不算实测；详见 §4 与 §8 |

**对本地预览计时的一个诚实说明**：上述时间来自自动化或代理的界面操作记录（Falcon 由我以 DOM 点击计时），不含人阅读、犹豫、移动鼠标的时间，也不是性能基准；它只说明路径长度和 Mock 时序大致符合预期。

### 1.2 证据标记

为避免把不同强度的材料混在一起，正文使用：

- **【实测】**：本轮在本机 Chrome 中直接操作的界面与观察（我或协作子代理执行，分工见 §1.1；截图/JSON 记录在临时目录，**不入仓库**）。
- **【资料】**：官方文档、帮助页、产品页、手册；厂商自述只当**厂商声明**，不当作独立验证。
- **【发布】**：GitHub Release/API、PyPI 等版本与日期元数据。
- **【未验证】**：被登录、网络、硬件或时间挡住；或仅有二手线索。

外部截图、第三方源码与完整页面快照**没有**写入本仓库；正文只保留我实际观察到的事实、版本号与可核对的 URL。临时产物在本机 `%TEMP%\falcon-competitor-lab\`、`%TEMP%\falcon-lab\` 与 `%TEMP%\evidence-research\`，不入 Git。

### 1.3 这不是什么

- **不是统一环境横评**：不同工具的使用前提不同（有的要真机，有的要桌面软件，有的是数据文件查看器），所以不做“总分排名”。矩阵中的 `—` 表示“本轮资料未见/不提供”，不表示绝对不存在。
- **不是真实硬件验证**：我没有 ODrive、Klipper 打印机、伺服驱动器或示波器；ODrive 的调参、VESC 的电机检测、工业工具的自动整定都没有在真实设备上跑过。
- **不是人类可用性测试**：走查由 Agent 在本机 Chrome 中以 DOM 点击、截图与源码核对完成（部分操作由协作子代理执行，见 §1.1）；它能核对路径、文案、状态与可访问证据，不能替代真人首次上手、犹豫、误读、疲劳与视觉验收。真人任务测试、读屏与真实 DPI 留 §8。
- **不是采购、许可或价格结论**：不引用未核实的价格/授权条款；商业授权与开源许可未逐项核对。
- **“最新”以访问日为准**：例如 Rerun 0.47.0 在 2026-12-16 发布、PlotJuggler 4.2.2 在 2026-12-10 发布，访问时均为 GitHub 最新正式 release；其它仓库可能次日又有提交。
- **没有重跑产品验证**：`npm test` 50/50、`verify.mjs` 356/356、37 张截图与 3 个下载是上一轮（07:09–07:12）的结果，见 [verification.md](verification.md) 与 [verify-report.json](../../../apps/studio/evidence/verify-report.json)；本轮只做界面走查、资料/源码核对与文档。

## 2. 2026-12 竞品地图（截至 2026-12-17）

| 类别 | 产品与已验证版本 | 我的证据强度 | 一句话位置 |
| --- | --- | --- | --- |
| 开源/桌面电机工具 | **ODrive Web GUI**（托管 Flutter；资产含 0.6.3–0.6.12 描述文件；公开仓库最新 release 仍为 `fw-v0.5.6`, 2023-05-09）；**VESC Tool 7.00**（2026-07）；**moteus** 固件 1.2.1（2026-12-04）+ tview；**SimpleFOC Studio**（活跃社区 fork，最新提交 2026-01-16） | ODrive【实测】；其余【资料】【发布】 | 硬件优先、参数直给；调参与遥测强，证据/准入弱 |
| Klipper / 3D 打印界面 | **Klipper 0.14.0**（2026-11-20）；**Mainsail 2.19.0**（2026-08-27）；**Fluidd 1.38.2**（2026-12-10）；**Shake&Tune 6.0.0**（2026-01-16）；**Duet Web Control 3.7.1**（2026-12-08；3.7.0 2026-10-08） | 仅【资料】【发布】；公开 demo 不可达 | 历史、诊断、试验对比、保守停机已产品化 |
| 工业伺服整定 | **Kollmorgen WorkBench 2.20.0.12468**；**Yaskawa SigmaWin+ Ver.7**（手册为 2015 版）；**Elmo EASIII**；**Aerotech Automation1 Studio**；**Beckhoff TwinCAT 3 Scope/Analytics/Motion Designer**；**Siemens Startdrive V21**；**Mitsubishi MR Configurator2** | 仅【资料】；无实机 | 自动整定、验收判据、运动包线、故障分诊与报告最完整，也最重 |
| 证据/观察工具 | **Rerun 0.47.0**（2026-12-16）；**PlotJuggler 4.2.2**（2026-12-10）；**Foxglove** 3.8.0（2026-12-15）；**Saleae Logic 2**（2.4.51 发布页，未实装）；**JupyterLab 4.7.0 / Notebook 7.7.0**（2026-12-14） | Rerun、PlotJuggler【实测】；Foxglove 登录墙【实测阻断】；其余【资料】 | 数据模型、来源、时间对齐、可回放与导出最强；不承担运动安全与授权 |

**版本口径提醒**：

- ODrive 公开仓库里的旧 GUI（Vue2/Electron，2020 年基线）与托管的 Flutter Web GUI **不是同一实现**；不要把旧 GUI 的“向导/滑块/保存配置”能力直接归给托管版本。托管 GUI 的资产清单包含 0.6.3–0.6.12 描述文件，但这不等于“固件最新版本”；公开固件 release 仍停在 `fw-v0.5.6`，本报告不据此推断固件新版本。
- SimpleFOC Studio 原始 `simplefoc` 组织仓库长期未更新；活跃维护的是社区 fork `JorgeMaker/SimpleFOCStudio`。历史调研中把“SimpleFOC Studio”当作单一项目时，需要补这条版本事实。
- VESC Tool 官方站标注 7.00（2026-07-01）；其 GitHub 仓库无 release/tag 列表，因此版本只引官方站与 changelog。
- 没有把 Rockwell、Panasonic PANATERM、Galil、Zaber 写进结论：本轮它们要么 403、要么页面不可读、要么未深入，不能凭印象补齐。

## 3. 实测现场：三个工作台，一个登录墙

### 3.1 ODrive Web GUI：工程直给，但没有设备就没有调参

**URL**：`https://gui.odriverobotics.com/` → `/configuration`。**实测时间**：07:24–07:35 PST。Flutter Web，首次可见界面约 9–15 s（目测，非性能基准）；到约 25 s 时语义树仍为空，直到手动点击 “Enable accessibility” 后按钮/标签才进入 DOM——不开启语义时，可访问文本几乎为空。这不是 ODrive 独有，但它是本轮少数需要**手动开启无障碍语义**的工具之一。

**Welcome**：中央是 ODrive → USB isolator → GUI 接线示意；列出 Supported Devices（ODrive Pro / S1 / Micro / USB-CAN Adapter）；明确三条连接排障：不要与 `odrivetool` 等程序同时占用、固件需 0.6.4+、GUI 不兼容 v3.6 及衍生版；提醒 USB isolator 可防地环路。这一屏**以任务为中心**：告诉用户“为什么连不上、怎么连”，而不是讲品牌。顶部是 Configuration / Dashboard / Inspector / Firmware Update / Docs 五个页签，右上 “?” 与 “Send Feedback”。底部常驻红色 STOP 与 “No devices connected”，旁边 “+” 连接按钮带 tooltip “Connect ODrive and click here”。

**关闭 Welcome 后（无设备）**：

- **Dashboard**：Control Panel 与 Tuning 都是 “No device selected”；右侧固定三张空图 Position / Velocity / Current，带 “Save as CSV”。**调参界面在无硬件时完全不可用**，且没有示例数据或模拟模式。
- **Inspector**：左侧可搜索变量，中列是 22 个原始变量（`axis0.controller.config.vel_gain`、`pos_gain`、`Iq_setpoint`、`Iq_measured`、`effective_current_lim` 等）；刷新率 100 ms 滑到 5000 ms；右侧图区只有 “Drag variable here to plot.”；`save_configuration` 行带 Call（无设备时禁用），底部 Clear 与 Reset to defaults。**这是给已经知道变量名的专家的示波器**，但在无设备时只能浏览变量，不能读/画实时值。
- **Firmware Update**：同样 “No device selected”。
- **设置细节**：右下 “Allow anonymous collection of usage statistics” **默认勾选**；页面 `manifest.json` 名称仍是 `gui_flutter`、描述是 “A new Flutter project.”，顶栏仍是高饱和 Material 蓝。这些细节与“安全关键工具的信任感”不匹配，也说明这个领域的设计门槛目前并不高。

**我怎样看它**：

- **强**：零安装、打开即工作面；STOP 和设备状态常驻；连接排障写在首屏；原始变量、拖拽绘图、刷新率与 CSV 导出给专家足够自由；Send Feedback 与 Firmware Update 入口在顶栏；Docs 页签存在，但本次点击后的落点没有核实，不据此评价文档。
- **弱**：没有硬件就没有可用调参；没有模拟/示例数据；没有运行记录、判定或历史（Save as CSV 就是终点）；默认开启匿名统计；默认语义关闭、原生控件感重、原始变量名直出；Welcome 之外没有“下一步做什么”的引导。
- **对 Falcon**：Falcon 的 Mock 首跑和 P-014 “范围/排除/授权”比 ODrive 更接近“可评审的工作流”，但 ODrive 的常驻连接状态、STOP、排障清单、变量检查器和“Save as CSV”提醒我们：**专家入口要短，且导出必须一眼可见**。同时，ODrive 的无障碍/统计默认值提醒：Falcon 目前“无遥测、无账户、Mock 显式”的克制，是实打实的差异点，应该写进对外说明，而不只是没做。

### 3.2 Rerun 0.47.0：把“录制”当作一等对象

**URL**：`https://app.rerun.io/` + 官方示例；**版本**：0.47.0，GitHub release 发布时间 2026-12-16 16:14 UTC。**实测**：我打开 `animated_urdf` 示例；子代理另加载 `mujoco_policy_eval.rrd`，拖拽视角、悬停实体、擦洗时间轴、播放/暂停。

**我看到的**：

- 打开后左侧 SOURCES / BLUEPRINT / STREAMS，中央 3D 视口，底部时间轴，右侧 SELECTION 与 DATA。`animated_urdf` 的 DATA 面板显示 Recording ID、Application ID、Source（File via SDK）、Source RRD version **0.47.0**、Kind、Modified、Duration **2.21 s**、Size **4.9 MiB**、Entities **22**、Timeline columns **2**、Data columns **113**、Rows **5690**、Data source URL。**这些不是宣传页，是界面里可直接读到的来源信息。**
- MuJoCo 示例中，同一个时间光标同步驱动三维姿态、 commanded vs measured 的 “Forward velocity”、Upright 与 policy actions；悬停机器人会显示实体路径与属性；`?url=` 深链可直接打开具体录制。画布应用几乎没有可访问 DOM 文本，这一点也不应被浪漫化。

**我怎样看它**：

- **强**：录制/blueprint/实体/时间线是模型，不是附件；来源、版本、规模、时间对齐都在界面里；blueprint 把视图定义与数据分开（资料）；回放与跨视图联动是默认能力。
- **弱**：面向机器人/多模态开发者；3D、URDF、点云、视频与数据库/目录超出 Falcon 的边界；Canvas/egui 的文本可访问性很弱；首次访问提示默认收集使用数据（明说首次访问不发送、可先关闭），不是“零遥测”；它不提供调参决策、授权或安全语义。0.47.0 在前一天刚发布，说明这个领域迭代很快，但“最新”不等于“适合”。
- **对 Falcon**：最值得抄的不是 3D，而是 **DATA 面板式的“证据身份”**：录制 ID、来源、版本、规模、时间、行数/列数；以及 `?url=` 式的可分享定位（对本地工具即“可重开的本地记录链接”，不需要云）。

### 3.3 PlotJuggler Web 4.2.2：无需登录的本地分析器，原始与派生并列

**URL**：`https://app.plotjuggler.io/`；**版本**：4.2.2，release 2026-12-10。`app.plotjuggler.io` 无需账号、无需安装；本次由子代理实测（约 07:36–07:43）。

**我看到的（子代理操作记录）**：欢迎页直接给三个示例（Built-in filters / ANYmal GrandTour / Self-driving car）。Built-in filters 示例打开 `nissan_leaf_drive.mcap`，同一时间光标驱动三张图：原始 Yaw rate、Moving Average、Integral（Heading change）；数据集树清楚列出原始通道与派生通道 `[Moving Average]` / `[Integral]`；播放/暂停与光标联动；File 菜单有 Load Layout、Save Layout、**Save Layout with Sources**。ANYmal 示例 72 MB 的下载体积在卡片上未预先标出，30 s 只到 68/72 MB，未完成加载。

**我的判断（基于子代理操作记录与截图）**：

- **强**：**原始数据只读，过滤/积分/滑动平均产生新的派生序列**，不覆盖原始值；多图共享时间光标；布局可保存并绑定数据源；本地/浏览器都可运行；无需账户。它是 Falcon 最接近的“分析器”参照，而不是 ODrive 那种设备工具。
- **弱**：官方文档明确 Web 版没有录制、源缓存、Python filters 与 `export_series`/`about` 工具，数据只活在该标签页，内置插件集也更小；布局/派生/标记超出基础使用后仍显复杂；ANYmal 的隐藏体积暴露了“示例体验”的加载风险；图表点击不跳光标（左键只给焦点框）、右键无菜单；布局资源 URL 只出现在控制台，不在界面里。
- **对 Falcon**：① 在 Scope/读数带里明确区分“原始采样”与“派生指标”，并为每个派生值给出方法、窗口与版本；② 时间光标跨所有视图联动，比多画一条曲线更有用；③ “Save Layout with Sources” 提示我们：布局/视图状态可以保存，但**必须与数据身份绑定，且不能等同于证据**。

### 3.4 被挡住的：Foxglove 登录墙，以及死掉的 demo 站

- **Foxglove**：`studio.foxglove.dev` → `app.foxglove.dev/signin?returnTo=%2Fdashboard`；官网示例的 `~/view?...` 链接也全部跳到 `/signin`。`foxglove.dev` 现在的定位是 “The data platform for Physical AI”：除了可视化，还有 agents、automations、semantic search、datasets、remote access。`foxglove/studio` 开源仓库已归档，最新 v2.9.0（2024-07-18）。**因此 Foxglove 只能作为“云端/平台化方向”的资料参照，不能作为本轮实测的桌面对手；它的登录墙本身就是产品边界差异。**
- **Mainsail / Fluidd / Duet**：`demo.mainsail.xyz`、`demo.fluidd.xyz`、`dwc.duet3d.com`、`demo.duet3d.com` 均不可达（DNS NXDOMAIN）；官方文档站可读，但未找到可用的公开在线 demo。`mainsail-crew/virtual-klipper-printer` 是 Docker 模拟，需要本机安装，本轮未运行。**因此 §4 中关于这三个 UI 的结论全部来自官方文档/发布说明，不是我的操作体验。**
- **VESC / SimpleFOC**：没有浏览器 demo；VESC Tool 是桌面/移动端，SimpleFOC Studio 是 PyQt5 桌面程序。SimpleFOC 的旧 WebSerial 控制器是社区非官方项目，不能当作当前产品能力。

### 3.5 四个瞬间：把竞品放回“第一次用”的设计视角

- **第一眼**：ODrive 先问“连哪块板、为什么连不上”；PlotJuggler 先给三条可运行的示例；Rerun 先讲“物理 AI 数据层”，再给示例卡；Falcon 先给品牌宣言与来源选择——视觉气质最强，但首屏只有一张卡能行动，两个禁用卡占据了“开始”的位置。
- **第一次做成事**：Falcon 用约 4.3 s 看到第一个读数（无硬件、自动化点击）；PlotJuggler 的 Built-in filters 也是打开即图；Rerun 的 URDF 与 MuJoCo 让人立刻理解“时间轴驱动多视图”。ODrive 无设备时没有任何可读数据；Foxglove 连门都进不去。任务可完成性不是功能列表，而是“打开后很快有没有一件事能做成”。
- **信任如何建立**：Falcon 把 Mock、范围、排除、授权与“写入 RAM ≠ 保存”写在操作里；PlotJuggler 的数据留在标签页（资料）；Rerun 的来源与版本在 DATA 面板里，但首次访问默认开启使用统计（可关）；Foxglove 的审计日志被限定为企业版且不完整；ODrive 默认勾选匿名统计、manifest 仍是模板描述。信任来自“限制可见 + 默认克制”，不是极简配色。
- **在哪里失去耐心**：Falcon 刷新即清空、1424×805 首屏截断；ODrive 的空态与模板痕迹；Rerun/PlotJuggler 的 Canvas 文本与隐藏加载体积；Foxglove 的登录墙。它们共同说明：证据型产品的信任不是“当场好看”，而是“事后能回来、能复核”。

## 4. 资料证据里的闭环：别人把什么做成了“制度”

### 4.1 开源电机/运动工具：校准门禁、试验台与保守停机

| 产品 | 资料验证的闭环/能力 | 对 Falcon 的启示 | 明显短板 |
| --- | --- | --- | --- |
| **ODrive**（旧公开 GUI + 托管 GUI） | 旧 GUI（2020 基线）有向导分步、`calStatus` 通过/失败、滑块调参、保存配置、位置/速度跟踪与可搭建仪表盘；托管 GUI 则把变量检查器、拖拽绘图、CSV、固件更新做成工作面 | 校准/配置状态要可见、可保存；但“今天的新 GUI”在无设备时什么都不能做 | 托管 GUI 无模拟、无运行记录/判定；旧 GUI 与托管 GUI 能力不能混谈 |
| **VESC Tool 7.00** | FOC 预设（Generic / Fast Start / Propeller / Heavy Inertial / Hall / Encoder / HFI / VSS）、Measure Offsets；Experiments（Duty/Current/ERPM 扫掠，FROM/TO/STEP）、Log Analysis、FFT/filter、Motor Comparison（PNG/PDF）；STOP/ESC 会禁用电机命令约 5 s（6.06 起） | 用“预设 + 测量”降低门槛；试验是命名对象；导出可直接进报告；停机后需要冷却/重新使能 | 无自动整定；范围扫掠没有 Falcon 式的授权与排除；无 CAL/verdict 证据链 |
| **moteus** | `moteus_tool --calibrate` 有明确安全警告、有限转角选项与带宽参数；tview 的遥测树/配置树/实时图/诊断控制台；文档有故障码目录与 “What not to tune”（电流环 `servo.pid_dq_hz` 由校准参数自动算出） | 校准先于调参；**明确标出哪些值是派生的、不应手调**；故障要有可查目录 | 手动 PID；无运行记录/导出/历史；无自动整定 |
| **SimpleFOC Studio** | 手动加设备/COM 口；FormView 快速调 PID/LPF、TreeView 深层参数；实时图、串口终端与自定义命令；**生成 Arduino 代码**把调好的值写回固件 | 调参结果要能“带走”（代码/配置导出），而不只是留在图里 | 无校准流程、无 STOP/故障模型、无记录/回放/证据 |
| **Klipper + Mainsail / Fluidd / Shake&Tune** | Klipper 用宏/控制台做 `PID_CALIBRATE`、`TEST_RESONANCES`、`SHAPER_CALIBRATE`；Shake&Tune 保留最近 10 次结果、比较皮带响应、提示“打印结果优先于漂亮图表”；Mainsail 有打印历史与统计（状态、时长、耗材、开始/结束、筛选/搜索、按选中任务生成统计）；Fluidd 有可配置诊断面板（用户 JS collector 在隔离 worker 中只读打印机状态，1 s/250 ms 采样，指标浏览器映射 Klipper 状态）、打印历史 CSV、快捷键、通知；Duet Web Control 3.7.0 的 Motor Analysis 做恒速振动扫掠、逐次摘要与 findings、同频比较；3.7.1 有 feed hold `M25.1`、保持/恢复/中止与急停旁的保持/停止 | 历史与统计是桌面级 UI 的**基本盘**；诊断指标要可配置、可扩展但有隔离；试验结果要留最近 N 次；SA 对比必须“同条件/同频”；停机不只有“停”，还有保持/恢复/中止家族 | UI 只负责展示与下发，校准/判定仍靠宏与配置；Klipper/Fluidd 没有统一的“证据记录”对象；DWC 的保持语义依赖固件；三者都没有 Falcon 式 Mock/真机证据边界 |

两个值得单独抄的细节：

- **Shake&Tune 的“最近 10 次 + 图表不是结论”**：它明确提醒用户信任打印结果而不是完美曲线——这与 Falcon “Mock 结果不是真机证据”的诚实同源。
- **Fluidd 的诊断面板**：用户可配置指标、布局可拖动、API 浏览器映射状态；但 collector 运行在隔离 worker、不能联网。Falcon 若开放派生指标，应走**声明式公式 + 方法注册表**，而不是在证据界面执行任意 JS/插件；既保持零依赖，也不牺牲可复核性。

### 4.2 工业伺服：把“敢下结论”做成验收制度

> 以下均为官方资料/厂商页面，**没有实机操作**。版本、日期与未验证点见 §8；不引用未核实的授权、价格或性能排名。

| 工具 | 资料验证的整定/验收闭环 | 关键细节 |
| --- | --- | --- |
| **Kollmorgen WorkBench 2.20.0.12468** | Performance Servo Tuner：在位置模式、离开限位、允许运动的前提下注入激励，拟合 FRF 与增益/滤波器；开环/闭环 Bode；目标 GM 8 dB、PM 45°（可放宽并查看代价） | 新手指引区分 Slider Tuning 与专家 PST；正弦激励可能移动至 ±2 rev；自动整定可能因机械特性失败；文档明确列出“过度去调”的不稳定区；工程文件保存机器结构、参数、调参/示波器/宏设置 |
| **Yaskawa SigmaWin+ Ver.7** | 惯量辨识（会动电机）→ 用给定输入自整定 → 必要时 Custom Tuning；可在线改参数并重测；教程示例把调节时间从 128 ms → 55 ms → 39 ms | 示波器有触发、预触发、光标、重叠、历史、保存；**故障页按原因/处置/已调查动作组织，保留最近 10 次报警**；调参窗口前置急停、超程、断电防坠落、安全区域注意事项（本轮读到的手册为 2015 版） |
| **Elmo EASIII** | Advanced Wizard Tuning 固定顺序：轴配置 → 电机/反馈 → 限值与保护 → I/O → 电流环辨识与验证 → 换相 → 速度/位置辨识、控制器设计与验证；System Analysis 注入宽频谱信号，给出 Bode/Nichols、开/闭环与阶跃/正弦 | “向导固定顺序”本身就是安全与可教学性；频域与时域放在同一分析面 |
| **Aerotech Automation1 Studio** | EasyTune 厂商称从系统辨识开始，先建稳定基线，再逐步 loop shaping 到可行带宽；Studio 可在**不接控制器**时使用；提供 Machine Setup、安全区域、条件光标与性能改进建议 | EasyTune 的“几分钟”“最高带宽”属**厂商声明**，未独立验证；其安全区/故障/E-stop/制动输出说明值得作为“运动包线”参照 |
| **Beckhoff TwinCAT 3 Scope / Analytics** | 集成示波器、YT/XY/数字图、多核采集；Reporting Server 可按需或**触发驱动**生成 PDF/HTML/JSON 报告；TC Drive Manager 负责固件/ESI 调试；Motion Designer 做选型与负载惯量 | 没有在已读页面确认自动整定向导；其报告与触发采集是“从记录自动生成文档”的标杆 |
| **Siemens Startdrive V21** | 变频/伺服参数、集成 trace、系统诊断（故障/报警送控制器）、**安全验收测试**（图形化掩码）、DCC；S200 页面提到 DriveSim 仿真 | “一键整定”未在本轮资料中确认，不写；验收测试是 Falcon 目前完全缺失的一层 |
| **Mitsubishi MR Configurator2** | 官方页仅能确认调参、监视、参数读写、试运行；Motorizer 用于选型 | 资料太薄，不用于结论 |

**工业资料给出的五条硬教训**：

1. **验收判据要贴着曲线显示**。Kollmorgen 的重点不是 Bode 图本身，而是 GM/PM/带宽/闭环增益的“通过/边界/失败”边界，以及把参数放宽后的代价。Falcon 的 P-014 已有 `σ ≤ max(目标×5%, 0.1 rad/s)` 与 4 个速度点，这是好开始；Bench 的实时观察已有规则判定、实测/上限与稳态窗口，但还没有趋势、根因/检查建议、候选参数对比或频域指标。
2. **试验前给运动包线，并让用户确认**。Kollmorgen 明说正弦激励可能到 ±2 rev、不能在不能双向运动的轴上用；Yaskawa 把急停/超程/防坠写在调参窗口前；Aerotech 用安全区与制动输出。Falcon 的 P-014 setup 已有测试速度、判定规则、Iq 限幅、指令超时、排除项（15 rad/s 高速段）与不保存说明、运行环境（仅 Mock）与显式授权——这比多数开源工具严谨；**还缺预计时长/行程/位置变化与“真实硬件会动”的前置说明**（Mock 下可后置，真机前必须）。
3. **把自动整定当作“可能失败的测量试验”**。Kollmorgen 主动说明自动整定会失败，Yaskawa 保留 Custom Tuning，Aerotech 的“验证”是厂商说法。Falcon 的 P-014 即使只支持 80 Hz 一个候选，也应把“未通过/需手动调整/基线不适用”作为合法结果；不能让结果页只演示成功路径（当前内置的 `CAL-8 被拒` 场景与 STOP 停止视图，这是正确的方向）。
4. **故障要按“原因—处置—已查项—历史”组织**，不是一条 toast。Yaskawa 的报警页与 moteus 的故障目录都证明：工程师要的是下一步可执行的检查，而不是“出错了”。Falcon 当前只有“保护已动作 · 故障位 9；`OVER_CURRENT`；输出已关闭。排除原因后清除故障，再重新使能并启动”，方向对但信息不足。
5. **保存工程 ≠ 写入设备**；**报告要从记录生成**。WorkBench 把机器结构、参数、调参/示波器/宏设置放进工程文件；Beckhoff 可触发式生成 PDF/HTML/JSON；Siemens 把安全验收测试纳入工具。Falcon 已有“写入 RAM ≠ 保存到设备”、计划/运行 JSON 互链与结果证据图，但还没有“一次试验的完整报告/清单”。

**工业工具自身的弱点**也很清楚：安装与授权重（TwinCAT/TIA/专业版 Scope 等）、整定/示波器/报告/选型分散在多个工具、关键安全提示常埋在手册与知识库、自动整定的能力声明缺少独立验证。Falcon 的机会不是变成另一个 WorkBench，而是把“轻量、可解释、可复核、本地优先”做到工业工具做不到的程度。

### 4.3 证据/观察工具：从“看着方便”到“能被复核”

| 工具 | 资料/实测确认的可借鉴机制 | 边界/反模式 |
| --- | --- | --- |
| **Rerun 0.47.0**【实测】 | 录制/实体/时间线模型；界面直接显示来源、RRD 版本、时长、实体数、行/列数；时间轴、3D 与曲线共享光标；`?url=` 可打开具体录制；SOURCES / BLUEPRINT / STREAMS 分区 | 3D/多模态/DB/catalog 远超 Falcon；Canvas/egui 可访问文本弱；不提供授权/安全/验签 |
| **PlotJuggler 4.2.2**【实测】 | 原始数据只读，Filter 生成新派生序列并保留原始；多图共享时间光标；布局 `.pj4.xml` 可保存并绑定数据源；Marker rules 可导出 JSON 并离线/CI 重算；Source Info/数据集来源；源时间与显示偏移分离 | 浏览器版无录制、无源缓存、无 Python filters、无 `export_series`/`about` 工具；布局 URL 不在界面；无授权/安全；示例包体积未提示；不以“证据清单/签署”为目标 |
| **Foxglove**（登录墙；文档/发布）【实测+资料】 | 类型化、可归属的 Events（creator/createdAt、设备作用域、可吸附时间范围）；comparison mode 中事件锚定源时间、跨设备时禁止编辑；布局 JSON 与深链（layoutId、时间戳、数据源、时间范围、设备过滤）；MCAP/时间范围导出；**审计日志为 Enterprise 且明确不完整**（部分动作仅在 PAT 请求下记录） | 账号/组织/云平台/权限/审计保留/agents/MCP 等超出本地优先边界；官方示例也需登录；审计日志不是完整证据 |
| **Saleae Logic 2**（资料；发布页 2.4.51，未实装） | 捕获与导出分离：`.sal` 原始捕获、原始数据导出、Data Table、分析器 CSV/TXT；Measurement / Bookmark / Timing Marker Pair / Capture Notes（无独立 Note 类型）附着于捕获；**Demo Mode** 明确模拟；打开捕获不需要硬件 | 无原生多捕获对比（需多开或导出 CSV）；`.sal` 格式不公开、模拟量未校准；无签署/审批模型；本轮未上手 |
| **JupyterLab / Notebook**（资料） | 可执行叙述 + 输出 + 执行计数；workspace 与 notebook 内容分离；代码单元可带可选执行时间戳（nbformat 4.5）；导出 HTML/PDF/Markdown 等 | 无 clean-state/环境锁/审批；旧输出可能过期；没有原生签署；本轮未上手，只作“可重算叙述 ≠ 可签署证据”的反例 |

**综合得到的证据模型（对 Falcon 最低成本版）**：

1. **原始层**：不可变采样、时间基、采样率、缺口、窗口；不因绘图/过滤而改写。
2. **派生层**：每个派生事实带 `metric`、`methodId`、`methodVersion`、参数、输入窗口/样本引用、计算时间、单位；不要只留一个“RMS 0.24”。
3. **事件/标注层**：类型、作者、时间、窗口、关联 claim/run；不把备注塞进错误的容器。
4. **声明/判定层**：判定规则、通过/不通过/不适用、排除项与理由、适用范围（Mock / 真机、未验证区）。
5. **清单/封存层**：schema/app/method 版本、随机种子、配置与校准指纹、产物 SHA-256、修订历史；本地“封存”只是本地完整性声明，**不是**法律电子签名。
6. **呈现层**：Scope、表、图、报告、布局都是视图；布局/截图不能替代内容。

> 表中 Rerun / PlotJuggler 的界面行为为实测（PlotJuggler 由子代理操作并留记录）；跨运行对齐/比较、Marker rules、CI 重算、布局格式、Web 版限制与 schema 来自官方文档；Saleae/Jupyter 的细项来自官方文档；Foxglove 的条目全部来自文档与资料（登录墙）。Rerun 的原始表视图/导出未在本轮逐项打开，未写入结论。

**五个工具都不解决的事**：它们都是观察/分析（或数据平台），不承担“操作员授权、运动许可、固件能力门禁、参数写入审计、断线不自动恢复、物理调试签署”。Falcon 必须自己拥有这条安全/授权边界；**绝不能因为证据页做得漂亮，就暗示 Mock 的 P-014 结果可用于真机或安全验收**。

## 5. 能力对照：Falcon 当前预览 vs 四类竞品

> 符号：✓ 具备；◐ 部分/有保留；— 本轮资料未见或不提供；“证据工具”列不承担运动授权。此表用于定位，不做总分；具体限定见正文与 §8。

| 能力 | Falcon Gen 2（当前） | ODrive Web GUI | VESC / DWC / Klipper 生态 | 工业整定 | 证据工具（Rerun / PlotJuggler / Foxglove） |
| --- | --- | --- | --- | --- | --- |
| 无硬件/无账号首次体验 | ✓ Mock 台架（实测） | — 无设备即空 | ◐ 需设备/本地；demo 不可达；Docker 模拟未测 | ◐ 桌面软件；Aerotech 可无控制器 | ✓ Rerun/PlotJuggler 示例；Foxglove 需登录 |
| 引导式校准/整定 | ◐ 固定 P-014 + 手动/自动推导；无校准门禁 | ◐ 旧 GUI 有向导；托管版无设备不可用 | ✓ FOC 预设/offsets、DWC profile、Klipper 宏 | ✓ 顺序向导、Slider/PST、EasyTune | — |
| 自动整定/参数优化 | —（P-014 是固定 80 Hz 候选验证，不是自动整定/优化） | —（托管版）；旧 GUI 手动滑块 | ◐ DWC Tune Motor、Shake&Tune 输入整形；VESC 试验非优化 | ✓ 自动整定/频域设计（部分为厂商声明） | — |
| 试验准入与运动包线 | ◐ 授权、Iq/超时/速度点/排除项；缺 CAL 门禁、时长/行程、真机前置 | ◐ STOP 常驻；无试验包线/模拟 | ◐ 停机/故障/5 s 锁定/DWC feed hold；无 Falcon 式授权 | ✓ 运动警告、安全区/制动、安全验收测试 | — |
| 实时 trace / 光标 / 回放 | ✓ T1/T2、平移、缩放、采集回放；**无数据表、无键盘 T1/T2** | ◐ 实时变量图（需设备，未验）；无运行历史/回放 | ✓ 实时图/历史/回放；DWC 图表+表格 | ✓ 触发、预触发、光标、重叠、历史 | ✓ 多视图联动、回放、拖动时间轴 |
| 频域/回路健康（Bode、GM/PM） | —（只有时域与带宽） | — | ◐ FFT/振动/共振（VESC、Klipper、DWC）；非回路裕度 | ✓ Bode/Nichols/FRF/GM/PM（PST、EAS 等） | ◐ 通用绘图/分析 |
| 持久化、历史、重开 | —（刷新清空；仅下载） | ◐ 实时配置保存（`save_configuration` 需设备，未验）；无运行历史 | ✓ VESC 日志/实验；Klipper 历史；DWC；Shake&Tune 最近 10 次 | ✓ 工程/轨迹/报告 | ✓ 文件/布局；Foxglove 云平台 |
| 跨运行对比 / A-B | — | — | ✓ Shake&Tune 比较、DWC 同频比较、VESC 电机比较 | ✓ 叠加/比较/历史 | ✓ PlotJuggler 对齐/叠加（资料）；Foxglove compare（资料）；Rerun 跨录制对齐未验（仅时间轴实测） |
| 数据下钻 / 等价表 / 导出 | ◐ 结果表+SVG、采集 CSV、运行/计划 JSON；无 Scope 表、无选择联动 | ✓ 原始变量+CSV；无判定/记录 | ✓ 表格/历史 CSV/图表数据/日志；DWC 图表+表 | ✓ 表/光标读数/报告 | ✓ 元数据/选择/时间联动（Rerun 实测）、数据集树与导出（PlotJuggler）；原始表未验；Saleae 表格（资料） |
| 证据来源 / 方法 / 完整性 | ◐ runId、linkedPlan、Mock、排除项、来源/设备/固件；无 manifest/哈希/方法版本/CAL 指纹 | —（无运行记录） | ◐ 日志/配置；未绑定 CAL、判定与排除理由 | ◐ 工程/验收报告；不开放为通用证据 | ✓ Rerun 元数据、PlotJuggler 来源/方法、Foxglove 事件/深链；审计不完整 |
| 本地优先 / 无云 / 无账户 | ✓ 零依赖浏览器；无遥测 | ◐ 托管网页、无账号、无模拟；需网络加载；默认匿名统计 | ✓ 本地/LAN 或桌面 | ✓ 本地桌面（安装重） | ✓ PlotJuggler 数据留在标签页、无账号；◐ Rerun 本地查看但首次访问默认使用统计（可关）；Foxglove ✗ 云/登录 |
| Mock / 真机边界 | ✓ 界面、计划、记录、导出均显式；无自动恢复 | — 无模拟；真实硬件 | ◐ 真机为主；无模拟证据边界 | ◐ 离线工程/DriveSim 存在，但非证据边界 | ✓ 数据不声称安全；Saleae Demo Mode 显式模拟（资料）；不承担授权 |

## 6. 对当前 Gen 2 的再评审

**总评**：Gen 2 在单次任务上已经是“能被评审的工作流”：诚实边界、P-014 的范围/授权/结果组合与视觉叙事在本轮竞品里最鲜明；但跨会话可回查、证据身份/下钻、校准准入与故障分诊仍不完整，字号/密度与 805 px 首屏又折损了一截体验。设计上最值得保留的是“暖纸信号场 + 深色台架 + 衬线标题”；最该补的不是更多图表，而是让“这一次”沉淀为“下一次可比”。

### 6.1 新一轮首次任务走查（实测）

环境：本机 `http://127.0.0.1:4411/`，全新 Chrome profile，1440×900 窗口（1424×805 视口），DOM 点击。步骤、相对时间与观察：

| 步骤 | 相对起始 | 我看到的 | 判断 |
| --- | --- | --- | --- |
| 打开 `/` | 0.95 s 可交互 | 暖纸色编辑式首屏：“让每一次运动，都有据可循。”+ 三个来源卡；**只有虚拟台架可进入**；UART 板卡“不可用”、回放示例“暂未开放”；右下“按 Enter 进入工作台” | 视觉气质与叙事在本轮所有工具中最鲜明；但首屏是品牌页，不是任务页；没有“查看示例记录/从哪里开始”的直接入口，两个禁用卡占用了首屏选择位 |
| 点击“进入工作台” | 1.38 s | Bench 空闲态：深色速度环控制台 + 暖纸 Scope；读数/分析条在下方 | 主次清楚；Mock 标签与“无真实输出”常驻 |
| 使能 → 启动 | 1.87 s / 2.20 s | 使能先 pending 再 `armed`；启动后进入 `running`，目标 3.00 rad/s；Scope 出现阶跃/电流响应/位置斜坡 | 状态机与回执可信；按钮禁用原因明确 |
| 观察出现 | 4.34 s | 分析条判 bad：“低速纹波超出允许范围”；滚动稳态窗（本次读数约 1.1–3.0 s，`walk.json` 抓取时为 1.2–3.2 s）、201 样本；**P-014 入口常驻**（bad 时为主按钮） | 从打开到有读数约 4.3 s（自动化点击，不含阅读）；P-014 入口在分析条里，但见下一条 |
| 首屏可见性 | — | 在 1424×805 视口，分析条从底边露出，标题可见，但右侧操作/次级入口被窗口底部和 toast 截断；在既有 1440×900 截图中完整 | 常见笔记本浏览器高度下，**“结论 + 下一步”需要滚动或等 toast 消失**；核心行动不应依赖滚动 |
| P-014 设置 | 约 5–6 s | 五步流程、当前 ≈60 Hz、候选 80 Hz、测试速度 0.5/1/3/6 rad/s、判定规则、Iq 限幅、指令超时、**不包含 15 rad/s 与保存**、运行环境“仅 Mock”；授权复选框未勾时按钮禁用 | 这是当前产品最成熟的一段：把范围、排除项、判定与授权写进操作，竞品里很少见；但**没有预计时长/行程**，也没有显示本次校准状态 |
| 授权并运行 | 至 11.3 s 完成 | 运行中逐步展开当前步骤；完成后结果模态：Mock 4 速度点表（2/4 → 4/4）、允许上限、红/绿标记、纹波对比图、4 项 RAM 变更、未保存提示、导出计划 JSON / 在记录中查看 / 去整定页保存 / 完成 | 结果页的信息层次、表+图+变更+边界说明，在开源/轻量工具里是第一梯队；不是“只有一张漂亮图” |
| 刷新页面 | — | 回到连接页；`sessionPresent=false`；R-042、P-014 结果、采集与事件全部消失；没有重开/历史入口，本次运行不可再打开 | **与“每一步都有记录可查”直接冲突**；没有本地持久化/重开/历史/对比 |
| 校准前置（源码/既有证据） | — | 全新会话中 `encoder`（CAL-9）与 `cogging`（CAL-8）仍为 `ready`，`baseline`/`inertia` 为 `fromStored` 的 `done`；本轮未运行 CAL-9/CAL-8，P-014 仍可打开并运行。校准页注明“基线/惯量结果来自已存配置”，但 P-014 设置/授权页没有显示该来源或 CAL 状态 | `canPlan` 只看 `calibration.state === 'idle'`、无故障、无待回执、计划未运行；**不检查 CAL 是否完成或仍有效**。在 Mock 里可接受为演示，但授权页既未说明依据，也未提示或阻止 |

末行“校准前置”来自 `canPlan`/初始状态源码核对与既有验证，不是本轮点击观察；记录页、故障、重连等现状同样引用源码/既有验证（§6.3）。其余行为本轮实走。

没有控制台错误；本轮未改代码、未重跑测试。现有 37 张截图与 356 项断言仍是上一轮结果，见 [verification.md](verification.md)；[04-bench-running-1440.png](../../../apps/studio/evidence/04-bench-running-1440.png)、[05-bench-fault-1440.png](../../../apps/studio/evidence/05-bench-fault-1440.png)、[10-plan-result-1440.png](../../../apps/studio/evidence/10-plan-result-1440.png)、[18-record-example-1440.png](../../../apps/studio/evidence/18-record-example-1440.png) 是本轮对照的主要截图。

### 6.2 应该保留的（不要为追竞品而丢）

1. **Mock 边界与诚实**：界面、计划、记录、导出都说清楚 Mock；无遥测/无账户/无云；结果页主动写“未包含 15 rad/s、未保存、非实测”。在 ODrive 没硬件就全空、Foxglove 不登录不让看、Rerun 默认使用统计的环境里，Falcon 的 Mock 显式、无遥测与无账户是真实的信任差异。
2. **授权与状态机**：先 pending 再回执、写入 RAM ≠ 保存、重连不自动恢复、STOP 不冒充硬急停、故障锁存、计划取消保留已应用参数并标未保存——这些是安全 UX 的硬骨架，不能为了“流畅”简化。
3. **P-014 的边界写法**：测试速度点、判定规则、Iq 限幅、超时、排除项、运行环境、显式授权；60 Hz 试验基线由当前配置计算（不是写死），而校准/惯量来自已存配置。这是比很多开源工具更专业的试验设计。
4. **结果页的证据组合**：表格 + 允许上限 + 超限红/通过绿 + 柱顶值 + 图例 + 2/4→4/4 + 实际写入 RAM 的 4 项变更 + 未保存提示；不是单纯图表。
5. **记录页的结构**：运行列表、元数据、事件时间线、采集、变更、协议记录；`runId` 与 `linkedPlan` 互链；事件作者去重与 Mock 标注。
6. **视觉与叙事**：暖纸信号场 + 深色阳极氧化控制台 + 衬线标题/等宽数字；在同一屏里让“控制/观察/证据”有空间分层。这是与工业工具“工程灰”和 ODrive“默认 Flutter”最直观的差异，应作为资产保留。
7. **本地零依赖与键盘意识**：无构建、无第三方运行时、无账号；Ctrl+K 命令面板、Enter、P、←→、+/-、Home 等键盘入口（T1/T2 仍只靠鼠标，见 P0-3）；这不是“顺带做的”，是产品承诺的一部分。

### 6.3 差距清单：按“对可复核证据的阻塞程度”排序

#### P0-1 · 刷新即失忆：运行、记录与回放没有持久化

**现状**：按 `getRuns()` 与既有验证，记录页会列出本次 R-042 与种子 R-041/R-040；本轮没有在刷新前重新打开记录页。刷新后回到连接页（`sessionPresent=false`），仅在内存中的 R-042、P-014 结果、采集与事件全部消失；种子示例是静态数据，重新进入仍可见，本次运行不保留。没有“最近运行”的本地存储、没有重开、没有回放、没有对比。证据只能靠用户自己下载 JSON/CSV。

**竞品依据**：Mainsail 有打印历史与统计（状态/时长/耗材/时间/筛选/搜索/自定义统计）；Fluidd 有打印历史 CSV 与重新打印；Shake&Tune 保留最近 10 次结果并支持比较；DWC 保留 Motor Analysis 摘要；Rerun/PlotJuggler 可从文件重开；工业工具保存工程与报告。**历史不是“高级功能”，是证据型工具的基本盘。**

**最小可验证改动（建议下一轮）**：浏览器本地持久化最近 N 次运行（如 20 次；IndexedDB 或等价的本地存储，不引入依赖、不上传）；每次运行在停止/故障/计划结束/重连时自动形成草稿，记录重开恢复数据、视图设置、T1/T2 光标与标注及关联计划，并重新打开采集回放；记录页按时间列出并可删除/清空；明确“仅保存在此浏览器”；刷新后仍能打开 R-042 与 P-014 结果。

**验收**：刷新后能重开本次记录；清空后不残留；无云请求；损坏数据有降级提示；导出与本地记录一致；不在未告知时覆盖已有记录。

#### P0-2 · 证据没有“身份清单”：版本、方法、种子、校准与哈希

**现状**：JSON 已有 schema、来源、故事、协议记录、变更、采集样本与 notes，计划/运行互链、`source=mock`、排除项；这些已优于很多工具。但缺少一个一等公民的 manifest：schema/app 版本、方法/版本、随机种子、配置与校准指纹、运行/采集/计划产物哈希、封存/修订状态；界面上也没有来源条与“复制摘要/封存”动作。**当前缺的是清单与封存，不是来源字段本身；`source=mock` 必须继续进入 manifest、运行/计划/采集导出与报告，不能只靠页面角标。**

**竞品依据**：Rerun 的录制元数据；PlotJuggler 的 Source Info / 源绑定布局 / 可重算 marker rules；Saleae 的 `.sal` 未公开格式与“导出到文档化格式”的边界；Foxglove 的审计日志被明确限定为企业版且不完整；Jupyter 的可选执行时间戳与无 clean-state 保证。**“有记录”不等于“可复核”；可复核要求身份、方法与不确定性。**

**最小可验证改动**：在记录页与结果页增加“证据身份”块（run/plan 关联、schema/app 版本、Mock/真机、随机种子、校准状态、配置指纹、窗口/样本/缺口、产物哈希、封存状态）；导出 `manifest.json` 与可读报告；提供“复制摘要”；任何派生值带 `methodId`/`methodVersion`/窗口/输入引用。哈希只是本地完整性检查，不宣称法律签署或防篡改证明。

**验收**：任取一个结果，能从 manifest 找到其窗口、方法、输入、参数与产物；重新运行可复现相同 Mock 结果；导出文件不丢失 Mock/排除/未保存等边界；修改记录只能作为新修订并保留前版。

#### P0-3 · 观察不可下钻：Canvas 没有等价数据表，派生指标无方法

**现状**：Scope 的曲线/测量区只有 Canvas；T1/T2 通过图面点击放置（详见 [无障碍审计](a11y-audit-2026-12-17.md)：无数据表、无键盘 T1/T2）；读数带与标注显示 RMS/σ 与窗口，但用户不能选中某段、查看逐样本、或把“这个 0.24 是怎么算的”带到导出里；计划结果表是静态汇总，不能从图/行跳到对应速度点或原始窗口。记录页虽有协议/事件，但看不到采集样本表。

**竞品依据**：Rerun 的选择联动、悬停实体与时间轴（实测）；PlotJuggler 的原始与派生通道、数据集树、共享时间光标（实测）；Fluidd 的指标浏览器与隔离 collector（资料）；DWC 的图表+表格（资料）；Yaskawa 的示波器具备触发/预触发/光标/重叠/历史，教程以 128→55→39 ms 展示整定收益（资料）。**对工程师，不能选中和读数的曲线只是图片。**

**最小可验证改动**：① Scope 的表格等价物（可见窗口/稳态窗/T1–T2 的逐样本或降采样表，支持键盘移动与复制）；② 从标注/计划行/记录事件选择时，联动高亮对应时间窗（Bench 与回放）；③ 最小派生指标注册表（当前读数带/结果表中的均值、RMS、σ、峰值、样本数），每个值带 `methodId`/版本/窗口/输入引用，并可在表格/CSV/JSON 中复算；④ 去掉“只能鼠标放 T1/T2”的限制。

**验收**：能用键盘完成一次 T1/T2 测量并复制读数；表格与图中数值一致；每个派生值可追溯到方法/窗口；不依赖 Canvas（键盘、读屏或导出）也能读到关键数据表。

#### P0-4 · 准入与包线：CAL 未完成也能跑 P-014；授权页缺时长/行程

**现状**：P-014 的授权页已经包含测试速度、判定规则、Iq 限幅、指令超时、排除项、仅 Mock 与显式授权；但 `canPlan` 只检查校准未运行，不检查 CAL-9/CAL-8 是否完成或仍有效。全新会话里 `encoder`/`cogging` 仍为 `ready`，P-014 可打开并运行；校准页虽注明“基线/惯量结果来自已存配置”，P-014 设置/授权页却没有显示该来源或 CAL 状态。setup 未显示预计时长/行程/位置变化，也未说明重连/故障对本次计划的影响。

**竞品依据**：ODrive 旧 GUI 的校准通过/失败门禁；VESC 的 Measure Offsets；moteus 的校准警告与“先校准后调参”；DWC 的 Record Motor Profile；Kollmorgen 的运动范围与可能移动提示、Yaskawa 的急停/超程/防坠前置；Aerotech 的安全区与制动。**“能跑”与“该跑”之间必须有一道可见的准入。**

**最小可验证改动**：在 P-014 设置顶部显示本次使用的校准状态（CAL-9/CAL-8 是否完成、是否来自存储、是否在本次配置下有效），并写明“60 Hz 试验基线由当前配置计算，校准/惯量来自已存配置”；按产品决策阻止或要求显式确认“在存储基线上运行”；增加预计时长与在测试速度下的最大角位移/行程（Mock 可计算；真机需固件/机械边界）；把“不包含 15 rad/s / 不保存 / 仅 Mock / 写入 RAM”放在授权同一屏；收起时保留摘要。

**验收**：未完成所需校准时，P-014 不能无提示运行（或明确显示“在存储基线上运行”的确认与后果）；授权页能在 900 px 高度内读完范围、代价、时长与排除项；没有伪造校准状态；不改变真实设备的安全边界。

#### P0-5 · 故障分诊：只有“保护已动作”，没有原因、检查项与历史

**现状**：故障时左侧显示“保护已动作 · 故障位 9；`OVER_CURRENT`；输出已关闭。排除原因后清除故障，再重新使能并启动。”；分析条写“故障已锁定，请先处理；排除原因并清除故障后再运行；期间不建议执行计划。”；STOP 仍可用（故障锁存时按 STOP 只给 warn 提醒），故障锁存。**安全状态正确，诊断信息不足**：没有“可能原因（按概率/可检查性）—检查项—已发生历史—下一步”；“清除故障”也不要求确认已检查。

**竞品依据**：Yaskawa SigmaWin+ 的故障原因/处置/已调查动作/报警时监视/最近 10 次；moteus 的故障码目录；ODrive 欢迎页的三条排障；DWC 的总线/状态警告与事件日志；VESC 的 FAULT 与停机锁定。**故障是工作流的分叉点，不是红色 toast。**

**最小可验证改动**：为当前 Mock 故障位建立可维护的“故障目录”（位号、含义、可能原因、检查项、安全下一步、相关文档链接），故障面板展示已知/未知、本次已检查项、历史（最近 N 次）与“清除后需重新使能/启动”；未知原因明确写“未确定”，不要编造诊断；清除动作保留但增加“我已排除/已阅读”确认（不改变硬件安全链路）。

**验收**：一个工程师不看手册，能从故障面板知道下一步该查什么、哪些是猜测；历史可回看；清除后不自动恢复运动；Mock 场景与导出 JSON 包含同一结构化数据。

#### P1 · 下一层：首屏与发现、对比、报告、校准生命周期

| 项 | 现状/问题 | 竞品参照 | 建议最小改动 |
| --- | --- | --- | --- |
| 首屏与新用户路径 | 首屏是品牌宣言 + 两个禁用卡；Replay “暂未开放”；无示例可看；805 px 高时分析条被截断；初始焦点在 `body` | Rerun/PlotJuggler 的 examples/samples；ODrive 的欢迎排障；Mainsail/Fluidd 的明确下一步 | 首屏增加“查看一条示例记录”只读入口（种子运行已存在），或 3 步“首次任务”；把 `Enter`/主按钮焦点与可见提示统一；在小高度把分析条固定/折叠到首屏 |
| 同等条件对比 | 无 A/B；无法判断两次 80 Hz 结果是否同条件 | Shake&Tune 比较、DWC 同频比较、PlotJuggler align、Foxglove compare | 仅允许在协议、速度点、判定规则、校准状态、限幅/超时一致时对比；差异列出；时间对齐显式记录 offset；不允许静默叠加 |
| 阅读舒适度（字号/密度） | a11y 审计改前 57.1% 可见文本 <11px（record 76.9%、ledger 66.5%、device 85.3%、plan 79.1%）；本轮只抬最差功能元信息到 10–10.5px、未重测；1280 仍紧；DPI/真实桌面未验（[a11y 审计](a11y-audit-2026-12-17.md)、[独立评审](review-gen2-independent.md)） | 工业工具用表格/面板承载判据与读数；Rerun 画布文本弱；PlotJuggler 先给可读图。暖纸/衬线是识别资产，不能拿密度换可读性 | 先定“功能元信息 ≥10.5–11px、正文/控件 11–13px”的密度门槛，再做 1440/1280 与 150%/200% 的阅读任务重排；以真实桌面/低视力用户验收 |
| 校准生命周期 | 校准状态不在每次 trace/导出上；配置变化后是否失效未说明 | ODrive 旧 GUI/VESC/moteus/DWC 的校准门禁；工业校准/验收 | 记录与导出增加 CAL 指纹/状态/日期；“当前校准是否有效”提示；变更配置后标记旧记录使用的校准与是否仍有效 |
| 帮助/反馈/报告 | 无 Docs 入口；无反馈；无“从记录生成报告”；导出为 JSON/CSV 与剪贴板摘要 | ODrive 的 Send Feedback 与 Firmware Update（Docs 落点未验）；Beckhoff 触发报告；Fluidd 系统/通知 | 从记录生成可读 Markdown/HTML 报告（含图、方法、边界）；帮助链接到权威文档；反馈给出可复制的摘要，不默认上传 |
| 工作区保存 | Scope 窗口/光标/布局不随记录保留（除导出） | PlotJuggler `Save Layout with Sources`；ODrive `save_configuration`（需设备，未验） | 保存“视图布局”与“数据身份”绑定；重开记录恢复视图；布局变化不改写数据 |
| 停止/保持（STOP/hold）家族 | 只有 STOP；无 hold/resume/abort、无重使能冷却 | DWC 3.7.1 feed hold；VESC 5 s 锁定 | **仅研究**：任何 hold/冷却都改变安全语义，需固件/Host 契约与负责人批准；不作为普通 UI 需求 |

#### P2 / 研究方向（不承诺为下一版）

- **频域回路健康**：Bode/FRF、GM/PM、闭环带宽、时域调节时间；这是资深伺服工程师的“桌边能力”，也是 WorkBench/EAS/Startdrive 的主场。Falcon 目前只有时域纹波与派生带宽；需要先确认 Hollow-Gimbal 固件/Host 是否具备激励与频响能力，以及激励授权的安全边界；在此之前不应在 UI 上画“假的 Bode”。
- **更多派生分析**：在 P0-3 的最小注册表上扩展调节时间、积分/微分、包络等，先定义方法/窗口/可复算；不做任意 JS/插件执行，保持零依赖与可复核。
- **证据互通**：CSV/JSON/manifest 优先；是否支持 MCAP 等开放格式导入/导出，需先定产品边界，不要为了“兼容”把 `.rrd`/`.sal`/`.ipynb` 当归档格式。
- **Agent 边界**：Foxglove 的 agents/semantic search 是平台化方向；Falcon 当前的规则匹配示例必须继续显式标注。若未来引入模型，回答需引用具体窗口/方法/记录，且不能发起运动或写参数（现有 D4 不变）。

## 7. 建议、决策与“只做三件事”

### 7.1 下一个交付（建议）：一个可回查的“证据闭环”垂直切片

如果负责人只批准一轮实现，建议把范围收在这 3 组（对应 §6.3 的 P0）：

1. **可回查**：本地保存最近 N 次运行；记录重开与采集回放；P-014 与运行互链；刷新不丢；清理可控；固定 Mock 边界。
2. **可复核**：证据身份条 + `manifest.json`；方法/版本/窗口/种子/校准与配置指纹；记录页选择联动 Scope/结果，Scope 有等价数据表与键盘 T1/T2；导出可带报告摘要。
3. **可判断**：P-014 顶部显示校准状态与门禁；授权页显示时长/行程/排除/代价；故障面板按“原因—检查—历史—下一步”组织；保持现有 STOP/不自动恢复/不虚构诊断。

不建议在同一轮塞入：频域 Bode、hold/resume、云/账户、任意脚本或插件、3D/多模态、完整 ELN/电子签名。这些要么改变安全/契约边界，要么与“本地优先、轻量、可复核”的定位冲突。

### 7.2 待负责人决策

| 编号 | 决策/问题 | 建议 | 影响 |
| --- | --- | --- | --- |
| **D8** | 是否批准“本地持久化运行集 + 证据 manifest/封存”为下一轮 P0？保留条数、清理规则、是否自动保存草稿、是否写入本地哈希 | 建议批准：默认保留最近 20 次；停止/故障/计划结束自动成稿；用户可删除/全部清空；只存此浏览器；哈希仅作本地完整性声明，不称法律签署 | 证据能否“可查”；涉及数据保留与隐私说明；不引入云端/依赖 |
| **D9** | 校准→整定的准入规则：在 CAL-8 仍被拒、CAL-9 尚未上板的现实下，Mock 的 P-014 是否应要求 CAL-9 完成？`fromStored` 的基线与惯量算不算可用？授权页是否同轮补齐时长/行程与来源说明？ | 建议先“显式显示状态 + 按产品决策门禁/确认”：不得伪造 CAL；若 Mock 允许在存储基线上运行，必须在授权页写清并记录，同时给出预计时长/行程；真机前需与固件/Host 契约一致 | 决定 P-014 的合法性、真实性边界与用户信任；触及校准能力/契约 |
| **D10** | 故障分诊与 STOP 家族：是否批准结构化故障目录与历史？是否研究 hold/冷却/重使能？ | 建议批准故障目录/历史/检查项（不改变安全链路、不自动清除）；hold/冷却只做研究，需固件/Host 安全评审后再议；不得因竞品有 feed hold 就照搬 | 安全 UX、故障处理一致性；可能触及安全边界与固件能力 |
| **D11** | 频域/FRF/Bode 与外部激励是否列入下一阶段研究？ | 建议列为 P2 研究：先做能力与安全审计（是否可注入、谁授权、Mock 如何区分、真机行程/包线），成功后再定 UI；不要先画图后补能力 | 资深用户预期与产品范围；涉及真机激励安全 |
| **D12** | 观察下钻与键盘等价（P0-3）：是否批准 Scope 数据表、键盘 T1/T2、选择联动与声明式派生指标注册表为下一轮 P0？ | 建议批准：先做表格/键盘/读屏可读与派生方法版本化；不做任意 JS/插件；与 D8 的 manifest 对齐 | 可复核性与无障碍；验收键盘/读屏/导出复算；范围与实现成本 |

**与 P0 的对应**：D8 → P0-1/P0-2；D9 → P0-4；D10 → P0-5；D11 → P2 频域；D12 → P0-3。P1 的阅读舒适度/字号重排回到 D3/D7 的下一轮范围；其余 P1 属下一层。

### 7.3 如果只做一件

先做 **P0-1（本地持久化 + 重开 + 回放）**。因为它是“每一步都有记录可查”的兑现点；没有它，后面的 manifest、报告、对比都只是每次重新开始。做完之后，再把 P0-2/P0-3 的身份与下钻接上，P0-4/P0-5 的准入与分诊放进同一条记录里，产品才会从“漂亮的单次演示”变成“可积累的调试资产”；同条件对比（P1）建立在这两者之上。

## 8. 未验证、边界与可能出错的地方

- **没有真实硬件**：ODrive 未连接，调参/Inspector 数据、CSV、固件更新流程未跑；Klipper 打印机、伺服驱动器、示波器均未接；Falcon 也仍是 Mock。所有关于真实运动、安全、校准、自动整定的结论都不能由本轮推出。
- **工业工具没有上手**：WorkBench、SigmaWin+、EASIII、Automation1、TwinCAT、Startdrive 只读官方资料；其中自动整定“几分钟/最高带宽”等为厂商声明；SigmaWin+ 所读手册为 2015 版；Startdrive 的“一键整定”未确认；Beckhoff 未确认自动整定；Rockwell、PANATERM、Galil、Zaber 未验证，本报告不引用。
- **演示站点阻断**：Mainsail/Fluidd/Duet 的公开 demo 域名不可达；PlotJuggler 的 ANYmal 示例未在时限内加载；ODrive 的 Docs 页签点击后未出现文档内容，落点未验证；Foxglove 的示例也被登录墙拦截，因此它的对比/事件/审计只来自文档与截图之外的资料。
- **Falcon 走查范围有限**：只走了一条 3 rad/s → P-014 主路径；没有覆盖校准、故障、重连、采集、对比/隐藏、设置、窄屏、读屏、真实输入法、150%/200% DPI；故障、校准、记录页、重连等现状来自源码与既有验证（§6.3、§9），不是本轮实走；既有 356 项断言覆盖其他路径，但本轮未重跑。走查用自动化 DOM 点击，时间为非人工耗时；1424×805 视口下的截断结论来自 headless 视口，不等同于 1440×900 完整视口（后者见既有截图）。
- **时间与版本**：所有“最新”以 2026-12-17 PST 访问为准；Rerun 0.47.0 是 12-16 发布，PlotJuggler 4.2.2 是 12-10；次日可能有更新。ODrive 托管 GUI 无公开版本号，资产描述文件 0.6.12 不等于固件版本；ODrive GitHub 旧 release 不能用来判断 Web GUI 的新旧。
- **子代理独有观察与资料复核**：PlotJuggler 的图表点击/右键/布局 URL、ANYmal 下载进度，以及 Rerun MuJoCo 的悬停联动，只来自子代理操作记录与截图，未由我独立重放；工业整定、Saleae/Jupyter、Foxglove 文档等由子代理阅读与摘录，我复核关键版本/链接与引用，未逐页复算所有厂商数字。Saleae 版本只据发布页/自动化包，未验证安装版；主结论不依赖这些单点。
- **产品判断**：P0/P1/P2 是我的设计/产品建议，不是已批准范围；涉及安全边界、校准准入、STOP/hold、真实激励的建议都需负责人和固件/Host 评审；本轮没有修改任何代码、契约或安全语义。

## 9. 来源与索引

**本轮直接观察（临时，不入库）**：`%TEMP%\falcon-competitor-lab\`（ODrive/Rerun/Foxglove 与 Falcon 走查的截图/JSON）、`%TEMP%\falcon-lab\`（ODrive、Rerun、PlotJuggler、Foxglove 实测截图）、`%TEMP%\evidence-research\`（文档摘录与检索记录）；外部页面访问日期均为 2026-12-17。

**产品内部**：[README](README.md)（§0.3 为上一轮最终证据、§0.4 为本次摘要）、[verification.md](verification.md)、[verify-report.json](../../../apps/studio/evidence/verify-report.json)、[review-gen2-independent.md](review-gen2-independent.md)、[a11y-audit-2026-12-17.md](a11y-audit-2026-12-17.md)；源码 [parts.js](../../../apps/studio/src/ui/parts.js)（`canPlan` 条件）、[mock-bench.js](../../../apps/studio/src/session/mock-bench.js)（初始校准状态）、[plan.js](../../../apps/studio/src/overlays/plan.js)（P-014 设置/授权）、[export.js](../../../apps/studio/src/core/export.js)（Mock/哈希字段）、[i18n.js](../../../apps/studio/src/core/i18n.js)（故障与提示原文）。

**竞品与资料（节选）**：

- ODrive：<https://gui.odriverobotics.com/>；<https://gui.odriverobotics.com/assets/AssetManifest.bin.json>；<https://github.com/odriverobotics/ODrive/releases/latest>；<https://github.com/odriverobotics/ODrive>。
- VESC Tool：<https://vesc-project.com/>；<https://vesc-project.com/changelog/>；<https://github.com/vedderb/vesc_tool>。
- moteus：<https://mjbots.github.io/moteus/guides/calibration/>；<https://mjbots.github.io/moteus/guides/pid-tuning/>；<https://github.com/mjbots/moteus/releases>。
- SimpleFOC Studio：<https://github.com/JorgeMaker/SimpleFOCStudio>；<https://docs.simplefoc.com/studio>。
- Klipper / 界面：<https://github.com/Klipper3d/klipper/releases/tag/v0.14.0>；<https://github.com/mainsail-crew/mainsail/releases/tag/v2.19.0>；<https://github.com/fluidd-core/fluidd/releases/tag/v1.38.2>；<https://github.com/Frix-x/klippain-shaketune/releases/tag/v6.0.0>；<https://github.com/Duet3D/DuetWebControl/releases/tag/v3.7.1>；<https://docs.mainsail.xyz/features/print-history-and-statistics/>；<https://docs.mainsail.xyz/features/macro-prompts/>；<https://docs.fluidd.xyz/features/diagnostics/>；<https://docs.fluidd.xyz/features/printing/>。
- 工业整定：<https://www.kollmorgen.com/en-us/developer-network/workbench-0>；<https://www.kollmorgen.com/en-us/developer-network/getting-started-akdakd2g-performance-tuner>；<https://www.yaskawa.com/products/motion/sigma-7-servo-products/software-tools/sigmawin-plus-7>；<https://www.elmomc.com/capabilities/servo-technology/servo-tools/advanced-wizard-tuning/>；<https://www.aerotech.com/automation1-studio-overview/>；<https://www.beckhoff.com/en-en/products/automation/twincat-3-scope/>；<https://www.siemens.com/en-us/products/selection-engineering-tools/sinamics-startdrive/>。
- 证据工具：<https://rerun.com/docs/>；<https://github.com/rerun-io/rerun/releases/tag/0.47.0>；<https://app.rerun.io/>；<https://app.plotjuggler.io/>；<https://github.com/PlotJuggler/PlotJuggler/releases/tag/4.2.2>；<https://plotjuggler.io/examples/>；<https://foxglove.dev/>；<https://docs.foxglove.dev/docs/visualization/comparison-mode>；<https://docs.foxglove.dev/docs/audit-logs>；<https://github.com/foxglove/studio>；<https://www.saleae.com/support/logic-software/>；<https://jupyterlab.readthedocs.io/en/stable/user/workspaces.html>；<https://github.com/jupyterlab/jupyterlab/releases/tag/v4.7.0>。

**历史对照**：[market-research.md](../../research/market-research.md) 与 [research README](../../research/README.md) 记录的是 2026-11 的目录式调研，明确未安装运行；本轮是 2026-12-17 的实测复核，不能反向当作旧文档的“验证结果”。后续补充竞品材料仍应遵守 research README 的“产品/版本、来源、日期、证据等级、观察与限制”要求。

**修订记录（2026-12-17 同日两轮自评）**：初稿后先按六维自评与独立只读审计修订：写清操作者归属与“Agent 代理走查、非人类可用性测试”；修正 ODrive Inspector/Dashboard、PlotJuggler Web 限制、故障与校准原文、稳态滚动窗、记录页证据口径；补 §3.5 四个瞬间、§6 总评与 P1 字号/密度行；收紧 Mock/下钻/对比措辞，新增 D12 并明确 P0 与 D8–D12 的映射；同步 README、research 与 status。第二轮按六维复评再改：把同条件对比明确归入 P1（避免 P0/P1 双写）、区分记录重开与采集回放、收紧 Rerun 跨录制对比与 Saleae 版本口径、补子代理独有观察与资料复核边界。未改产品代码、未重跑测试。
