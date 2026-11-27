# RESEARCH-03A — 开源源码与技术架构研究

2026-11-27 历史调研恢复稿。以下 S 级条目为前期读取的固定提交；本轮核对 [ADR-000](../decisions/2026-11-26-foundation.md) 的引用及结论，没有重新编译、跑分、全面审计第三方项目或确认全部许可。不能据此冻结技术栈。

## 1. 七项核心源码研究

### oxifoc — 共用 Host 核心、遥测质量和适配层

固定提交 100833b0cf570396245e6734c9d64a89a1c8a501。[Host library](https://github.com/okhsunrog/oxifoc/tree/100833b0cf570396245e6734c9d64a89a1c8a501/oxifoc-host-lib)、[raw_telemetry.rs](https://github.com/okhsunrog/oxifoc/blob/100833b0cf570396245e6734c9d64a89a1c8a501/oxifoc-host-lib/src/raw_telemetry.rs)、[transport](https://github.com/okhsunrog/oxifoc/blob/100833b0cf570396245e6734c9d64a89a1c8a501/oxifoc-host-lib/src/transport/mod.rs)、[实验 Dioxus UI](https://github.com/okhsunrog/oxifoc/blob/100833b0cf570396245e6734c9d64a89a1c8a501/oxifoc-host-dioxus/README.md)。

前期观察：公共 Host library、CLI、Slint GUI、实验 Dioxus Native 及虚拟控制器；原始遥测报告区分会话、接收/交付、Host/producer 丢失、块数与采样率；暂停历史显示不停止接收；RAM 修订和 Flash 回执区分；不同传输的分帧与块尺寸不同。不能把整个项目等同于有界队列实现，历史抽查中见测试使用无界 mpsc。Slint/WGPU 绘图库 README 曾请求失败。Dioxus 分支为实验性参考，不直接推荐生产使用。

启发（I）：Headless 核心复用、传输端口独立、遥测质量作为一等数据；不能照搬所有框架。根仓库历史 API 显示 Apache-2.0，需检查实际文件和双许可。

### MotorDev — 模块职责、采集/显示分离与命令队列

固定提交 5ff8761d5503344e09c812ae08d9f3a2e654d92a。[设计概览](https://github.com/tschin-futschi/MotorDev/blob/5ff8761d5503344e09c812ae08d9f3a2e654d92a/docs/tech_overview.md)、[ChannelBuffer](https://github.com/tschin-futschi/MotorDev/blob/5ff8761d5503344e09c812ae08d9f3a2e654d92a/src/models/channelbuffer.cpp)、[CommandDispatcher](https://github.com/tschin-futschi/MotorDev/blob/5ff8761d5503344e09c812ae08d9f3a2e654d92a/src/services/commanddispatcher.cpp)。

Qt6 Widgets/C++17，UART 460800 到 STM32，再通过 I2C 操作特定电机 IC（AW86008/AW86100/DW9786/DW9788）。前期项目文档称 8 通道 60 FPS、OpenGL+QPainter、叠加/分层、缩放/游标/CSV；属于作者描述，未实测。

源码分工线索：serialmanager/frameparser/devicecontext、models/channelbuffer/scopechannelmodel、services/commanddispatcher/scopeservice/scoperecordservice/generatorservice/simulatorservice/fwflashservice、widgets/scopeplotwidget、tabs/oscilloscopetab。原始环与 UI 抽稀环独立，实际抽稀取桶末值，可能漏单点峰值；不是取均值。命令按优先级插入，ticket/seq 关联，取消仅影响尚在队列的请求。协议区分控制与数据流。层级分离有参考价值，不等于独立进程或完全前后端分离。

启发（I）：保留原始数据与独立显示查询、保极值且不跨缺口、命令期限和有界调度，超时未知不能盲重发。根仓库历史标记 Apache-2.0，董云等第三方 SDK 另行核查，不直接移植。

### PlotJuggler — 时序存储与视窗查询

固定提交 f300b96b2e7541dc8daaea572dfdfc645cf33bdc。[Datastore architecture](https://github.com/PlotJuggler/PlotJuggler/blob/f300b96b2e7541dc8daaea572dfdfc645cf33bdc/pj_datastore/docs/ARCHITECTURE.md)、[DatastoreCurveAdapter](https://github.com/PlotJuggler/PlotJuggler/blob/f300b96b2e7541dc8daaea572dfdfc645cf33bdc/pj_plotting/core/src/DatastoreCurveAdapter.cpp)。

4.x 重写研究中的 C++20、无 Qt datastore，dataset/topic/chunk/column、int64 纳秒时间、共享时间列与类型化数据列；尾块追加、封存及迟到数据处理。绘图适配器做视窗缓存、时间转换及绘图边界。前期曾记录作者自述 Intel Iris Xe/Linux 500 万点约 11 ms 重绘，不是统一基准，也不证明 Falcon Studio 性能。

启发（I）：独立存储与绘图层、列式分块、按视窗查询；首版不复制整套数据库。根项目历史 MPL-2.0，实际复用需核查文件级条款。

### Rerun — 时序块、索引和回收

固定提交 a0bf6789a26ed2210c19472b5768d161137c7c2e。[re_chunk_store](https://github.com/rerun-io/rerun/blob/a0bf6789a26ed2210c19472b5768d161137c7c2e/crates/store/re_chunk_store/src/lib.rs)。

前期观察：Arrow 数据块、entity/component/timeline 时间索引，处理乱序与压缩/回收；源码所述查询复杂度为设计声明，不是本轮实测。启发：有界历史、时间域和索引分离；不因先进就引入完整 Arrow/Rerun 存储。根仓库历史 API Apache-2.0，SDK/Viewer 实际许可及依赖需复核。

### moteus — 路由、总线与设备身份

固定提交 adc80789fd9723c13d278740ef56f881687efd93。[transport.py](https://github.com/mjbots/moteus/blob/adc80789fd9723c13d278740ef56f881687efd93/lib/python/moteus/transport.py)。

多个 CAN-FD 总线、设备 UUID 查询及路由线索。启发：总线所有权、节点与设备身份、会话和单位区分。不能直接以 moteus CAN-FD 推断 FalconFOC Classic CAN 能力。根仓库历史 Apache-2.0。

### Serial Studio — 绘图与交互职责

固定提交 fc75a868023956e0171e5c8c2bcfd398d7ca5951。[PlotInteraction.qml](https://github.com/Serial-Studio/Serial-Studio/blob/fc75a868023956e0171e5c8c2bcfd398d7ca5951/app/qml/Widgets/PlotWidget/PlotInteraction.qml)。

独立处理指针、缩放、平移、游标及触发的交互层。前期 GitHub 根许可元数据 NOASSERTION，所读文件为 GPL-3.0+ 或商业双许可；不得把该文件直接作为本项目代码。启发：Scope 视窗、交互、测量、数据与 Renderer 分离。

### MotorBridge Studio — WebSocket 网关客户端

固定提交 7ae5119bb216f3406c95af2791dd42b49baa8ff6。[wsGatewayClient.js](https://github.com/motorbridge/motorbridge-studio/blob/7ae5119bb216f3406c95af2791dd42b49baa8ff6/src/wsGatewayClient.js)。

请求 ID、pending map、超时、关闭后拒绝未完成请求、异步进度事件。启发：低频控制面采用结构化关联和结果分类，高频遥测独立批量传输。不是推荐首版增加 WebSocket 服务进程；根许可未确认，不复制代码。

## 2. FalconFOC 约束及自身产品差距

本项目与竞品不同，真实固件能力决定功能能否启用。见 [固定设备基线](../architecture/device-compatibility.md)：UART V1 COBS/CRC16、最大线帧 116 B、Board1 115200 8N1、轮询遥测、0x41 流式遥测不支持、Classic CAN/CAN MIT、单位差异及 Board1 输出锁定。原研究曾估算 20+103 B 请求/应答在 115200 8N1 下约 94 Hz 理论上限（假设连续无间隙、无处理开销）；不是已测吞吐，实际由协议、帧内容与往返时延决定。高频合成 Host 压测独立于 UART 带宽。不得通过 Host 假造已执行状态或绕过锁定，真实控制租约必须按固件核对。

Virtual Motor 的实际协议进程可用于软件集成；Mock 只用于呈现与交互，实验 producer 不等于真实 Virtual。升级功能受 bootloader 可用性限制。

## 3. 技术候选与取舍（I）

| 候选 | 研究意义 | 必须验证 |
| --- | --- | --- |
| Rust + Tauri 2 + React/TS/Vite | 可独立开发的 Web 前端、原生 Headless 后端、薄桌面壳 | Windows WebView2、IPC、构建、资源、真实 UI 性能 |
| Rust + Slint / egui / Dioxus Native | 原生 UI 或轻量工程对照 | 可维护性、交互、渲染能力及跨平台 |
| Qt6 C++ | 经典成熟桌面与工程绘图参考 | 开发效率、许可、部署与跨语言边界 |
| PySide/PyQt + PyQtGraph | 快速实验及成熟曲线基线 | 发布体积、CPU/内存、高负载 |
| C# WPF + ScottPlot | Windows 原生生态对照 | 跨平台目标、性能与发布 |
| uPlot / Canvas2D / WebGPU / native wgpu | 绘图对照，不因 GPU 新而默认获胜 | 同数据/正确性/视觉负载、目标平台、GPU 丢失及回退 |
| MCAP | [既有容器规范](https://mcap.dev/spec)，避免自创生产格式 | 写入/索引/回放、完整性、磁盘失败、许可 |
| DTO + 生成 TS | 单一契约源，候选 ts-rs/Specta 等 | 64 位、未知值、校验、版本和漂移 |

不保存前期讨论中未经复核的“最新版本号”。真正选型需重新核对稳定版、依赖锁定与实际证据。具体决定以 ADR、[路线](../engineering/roadmap.md) 和负责人批准为准。

## 4. 研究形成的架构原则（I）

共同 Host 核心、薄桌面桥、前后端独立构建与测试；控制/遥测平面分离；Session → Device → Stream → Chunk → Column；每个设备会话明确命令所有者，有界队列及显式失败；原始记录、分析、显示独立；时间域、缺口和有效性明确。优先模块化单体，独立前后端不意味着强行采用双进程或微服务。契约唯一源、共享 fixtures、真实 Virtual/SIL、Agent 独立任务和机器可验证门禁，参考 [Harness Engineering](https://openai.com/index/harness-engineering/)。

这些原则已进一步沉淀至 [架构宪章](../architecture/constitution.md) 与 [行为契约](../architecture/behavior-contract.md)，不在研究文件定义第二套权威。

## 5. 本项目实际实验记录（T）

| 实验 | 已记录证据 | 未完成边界 |
| --- | --- | --- |
| [TECH-01A](../evidence/2026-11-26-tech-01a.md) | 确定性数据、保极值几何及 CPU 查询 | 目标桌面渲染 |
| [TECH-01B](../evidence/2026-11-26-tech-01b.md) | 有界环、时间域、静态索引；D05 短窗退化、大窗收益 | 增量索引及实际并发数据 |
| [TECH-01C](../evidence/2026-11-26-tech-01c.md) | Python → Node 真管道、记录/回放、哈希 | Rust/Tauri/MCAP、实时资源验证 |
| [Canvas 复验](../evidence/2026-11-27-tech-01-canvas-probe.md) | Linux 离线 Chromium Canvas 实际运行 | Windows WebView2、WebGPU/native、完整延迟 |
| [地基复验](../evidence/2026-11-27-foundation-completion.md) | 18 项实验回归及源码匹配 | 原版 Skill、正式产品验收 |

不将竞品性能宣传或本项目局部实验当作整体产品性能证明。后续参考环境、真实技术验证和独立复核未改变。
