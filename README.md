# Falcon Studio

**Precise, Performant, Extensible Motion Engineering.**

新一代运动控制工程工作站 / Motion Engineering Workspace.

Falcon Studio 面向电机驱动器、机器人执行器及伺服系统的开发、调试与测量。阅读 [产品宣言](docs/product/vision.md) 了解不可偏离的产品基调。

## 当前状态

见 [项目状态与下一步](docs/status.md)。首个前端工程已可运行（Mock 切片，零第三方依赖）：[apps/frontend](apps/frontend/README.md)（`node tools/serve.mjs` 后打开 `http://127.0.0.1:4399/apps/frontend/`；不连接真实设备，不是产品发布）。后端、桌面壳与正式技术栈尚未落地，不提供虚构的安装或发布命令。

## 文档导航

| 权威文档 | 职责 |
| --- | --- |
| [产品宣言](docs/product/vision.md) | 长期使命、价值、定位、产品边界 |
| [PRD](docs/product/prd.md) | 用户、用例、功能优先级、产品验收 |
| [UX 规范](docs/product/experience.md) | 界面与交互原则、关键操作语义 |
| [DESIGN.md](DESIGN.md) | 已确认视觉基调、浅深主题与候选 token |
| [设计提案](docs/product/design-brief.md) | 待评审布局、功能分组、控件与交互方案 |
| [架构宪章与系统设计](docs/architecture/constitution.md) | 强制边界、依赖、数据与进程模型 |
| [设计系统](docs/product/design-system.md) | 组件形态、布局骨架、图标集、i18n 规则、反模式（DESIGN-01 收敛基线） |
| [核心行为契约](docs/architecture/behavior-contract.md) | 非 UI 业务、状态、数据与安全语义（提案） |
| [验收矩阵](docs/engineering/acceptance.md) | 需求至阶段/证据追踪 |
| [Skill 接入](docs/engineering/skill-integration.md) | 指定版本、执行门禁与接手 |
| [设备与协议基线](docs/architecture/device-compatibility.md) | 已核实固件能力及限制 |
| [研发与验证规范](docs/engineering/workflow.md) | Agent 协作、质量门禁、性能验证 |
| [开发计划](docs/engineering/roadmap.md) | 里程碑、依赖、并行任务、退出条件 |
| [Gen 3 工作台](apps/workbench/README.md) | 正式方向的总工作台原型，接固件自带的虚拟电机：运行与验证命令 |
| [Rust 核心](crates/falcon/README.md) | 连接、运行、停止、标定的核心与命令行工具；真板只读 |
| [前端工程](apps/frontend/README.md) | 首个可运行前端（Mock 切片）：运行/测试/验证命令与边界 |
| [技术路线决定](docs/decisions/2026-12-22-rust-core-web-ui.md) | Rust 核心、网页界面、Tauri 外壳：理由、顺序、未决项 |
| [初始技术决策](docs/decisions/2026-11-26-foundation.md) | 最初的候选与未验证假设 |
| [AGENTS.md](AGENTS.md) | Agent 必读规则 |

## 研究资料（非权威）

[竞品与技术调研归档](docs/research/README.md)：历史市场、产品、UI/UX、交互及固定源码研究，明确区分已知事实、线索与未验证项，不替代 PRD 或 ADR。

关联固件：[FalconFOC / Hollow-Gimbal](https://github.com/2023violet/Hollow-Gimbal)。两项目独立演进，通过版本化协议与测试向量集成。

License: 尚未选择；公开可读不等于已授权再分发。发布前须明确许可与第三方来源。
