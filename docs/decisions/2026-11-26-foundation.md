# ADR-000 — Product and architecture foundation

日期：2026-11-26。状态：产品名与用户明确要求已记录；技术方向 Proposed，须通过 TECH-01 与 ARCH-01，尚未实施。

## 背景与结论

产品负责人明确要求 Falcon Studio 独立产品、前后端完全分离、面向未来 Agent 协同、先进且优雅的技术架构，并直接开始研发而非模型比较。采用单独仓库是为了使软件独立发布、设备协议可版本化、不同维护者可以独立接手。

## 候选选择及原因

| 候选 | 理由 | 最终状态 |
| --- | --- | --- |
| Rust 后端 + React/TypeScript 前端 | 原生资源控制、成熟 UI 生态、浏览器独立体验与自动化 | Proposed |
| Tauri 2 + Vite/Rolldown | 本地桌面容器及独立 Web UI，较低集成复杂度；依赖实际 WebView | Proposed |
| Rust DTO 生成 TS、独立 SDK | 避免 Tauri 绑定领域逻辑及重复类型 | Proposed |
| 单体模块化 + Ports/Adapters | 初期不需要分布式部署，职责边界可机械验证 | Proposed |
| uPlot / WebGPU / native wgpu | 用同一基准确定成熟实现与 GPU 技术收益 | 未决 |
| MCAP | 已有遥测容器与工具生态，可减少专用格式维护 | 未决 |
| Tokio 等工具与测试设施 | 仅在有必要的边界引入，须审批依赖和许可证 | 未决 |

不锁定前几轮讨论中的具体版本号；选择时重新核实官方稳定版本、可构建性与依赖生态。优先采用新且已证明有收益的技术，不能以版本号取代验证。Tauri 3、Dioxus Native、Arrow 等可在未来独立实验，不进入默认生产基线。Windows-first 属于待批准的初期支持假设；跨平台由实际测试决定。

## 研究证据（固定源码入口）

| 来源 | 设计借鉴与限制 |
| --- | --- |
| [oxifoc host library](https://github.com/okhsunrog/oxifoc/tree/100833b0cf570396245e6734c9d64a89a1c8a501/oxifoc-host-lib) | 共用 Host 核心、多 UI、遥测质量与会话 |
| [MotorDev channel buffer](https://github.com/tschin-futschi/MotorDev/blob/5ff8761d5503344e09c812ae08d9f3a2e654d92a/src/models/channelbuffer.cpp) | 双层缓存；桶末值抽稀可能遗漏尖峰，不直接采用 |
| [PlotJuggler datastore](https://github.com/PlotJuggler/PlotJuggler/blob/f300b96b2e7541dc8daaea572dfdfc645cf33bdc/pj_datastore/docs/ARCHITECTURE.md) | 列式分块、时间域、独立存储 |
| [Rerun chunk store](https://github.com/rerun-io/rerun/blob/a0bf6789a26ed2210c19472b5768d161137c7c2e/crates/store/re_chunk_store/src/lib.rs) | 历史查询、回收、时序数据 |
| [moteus transport](https://github.com/mjbots/moteus/blob/adc80789fd9723c13d278740ef56f881687efd93/lib/python/moteus/transport.py) | 多总线、设备身份、路由 |
| [Serial Studio plot interaction](https://github.com/Serial-Studio/Serial-Studio/blob/fc75a868023956e0171e5c8c2bcfd398d7ca5951/app/qml/Widgets/PlotWidget/PlotInteraction.qml) | 交互与绘图分离；许可约束，不移植代码 |
| [MotorBridge Studio client](https://github.com/motorbridge/motorbridge-studio/blob/7ae5119bb216f3406c95af2791dd42b49baa8ff6/src/wsGatewayClient.js) | 请求关联、异步进度、超时 |
| [Harness Engineering](https://openai.com/index/harness-engineering/) | 仓库知识、反馈与 Agent 工程约束 |
| [MCAP spec](https://mcap.dev/spec) | 记录与回放候选 |

上表为前期专项源码/资料研究的参考，未完整审计、编译或基准测试，不授予复用许可。

## 尚未验证的假设

- 目标 Windows WebView 可满足 WebGPU 兼容性及性能。
- 二进制 IPC、分块历史及目标渲染器能达到预算。
- 类型生成方案覆盖 64 位、错误及运行时校验。
- MCAP 写入/回放性能和许可适合发行。
- 用户目标机型、实际 CAN 适配器、物理验收资源与许可证尚未确定。

## 结果与后续

本决策记录仅解释初始设计方向。实际状态与路线分别维护在 [状态](../status.md) 和 [开发计划](../engineering/roadmap.md)。后续裁决创建新的 ADR，不重写此处历史。
