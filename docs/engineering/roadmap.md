# Development Roadmap — Falcon Studio

版本：2026-11-26。阶段顺序是建议执行基线；不承诺日历工期，不把未执行阶段标记完成。当前进度见 [项目状态](../status.md)。需求 ID 来自 [PRD](../product/prd.md)，门禁与基准来自 [研发规范](workflow.md)。

## 1. 总体顺序与依赖

    FOUNDATION-00 -> TECH-01 -> ARCH-01 -> FOUNDATION-01 -> SLICE-01
                                  |             |             |
                                  +-> DESIGN-01-+             |
                                                              v
                     DEVICE-01 -> FEATURE-01 / SCOPE-01 / CAL-01
                                     |        |       |
                                     +--------+-------+ -> INTEG-01 -> ALPHA-01
                                                                       |
                                            Hardware qualification -> BETA-01 -> RELEASE-01

TECH-01 和 DESIGN-01 的非共享原型可并行；ARCH-01 冻结共用技术与契约边界后才进入正式代码地基。DEVICE-01 的 UART/CAN 适配与业务模块可在 SLICE-01 契约通过后并行；任何危险物理操作仍受独立硬件门禁。

## 2. 分阶段交付

| 阶段 | 工作及产物 | 退出门禁 |
| --- | --- | --- |
| FOUNDATION-00 | 产品宣言、PRD、UX、架构宪章、协议基线、研发规范、路线、Agent 入口 | 文档权威明确、无虚构实现、链接和规则检查、用户可接手 |
| TECH-01 | 独立 Lab；uPlot/Canvas、WebGPU、Native wgpu 参考；IPC、schema 生成、数据缓冲、MCAP 小样 | 同负载正确性、兼容性、性能证据；未测目标环境不得做最终裁决 |
| ARCH-01 | 决定生产技术、依赖预算、进程与 crate/package 边界；ADR、API/错误/时间/批次契约 | 负责人批准选择与依赖；跨语言向量、边界规则、风险和回退方案 |
| DESIGN-01 | 2–3 个可操作高保真工作区；Scope、Parameters、连接、故障、锁定状态；设计 token | 完整任务体验、键鼠及尺寸/DPI、真实操作反馈；确认视觉方向 |
| FOUNDATION-01 | 最小 Cargo workspace、独立前端、Mock SDK、生成契约、Desktop Shell、自动检查 | 前后端独立构建，lint/测试、架构检查、可复现锁文件、实际文档命令 |
| SLICE-01 | 真实 Virtual Motor → wire codec → session → telemetry → SDK → UI；只读身份及波形 | 与固件向量一致；断线、迟到回执、缺口、资源测试；不发送真实运动 |
| DEVICE-01 | UART、CAN 适配与设备会话、状态、报文诊断；DEV-01/02、DIA-01 | 模拟/实物证据区分，CRC/碎片/超时、总线/节点/单位、故障回执、权限 |
| FEATURE-01 | 参数、配置、Motion、诊断；PAR-01/02、MOT-01 | 读回、状态/保存、未知结果、重连不续跑、STOP、虚拟执行 |
| SCOPE-01 | 实时波形、测量、历史、记录、回放/CSV；SCO-01/02、REC-01 | 极值、缺口、时间域、原始值、记录完整性及负载门禁 |
| CAL-01 | 基础校准流程、阶段结果、取消与报告；CAL-01 | 固件依赖、拒绝、状态、报告、显式保存；无真实输出声明 |
| INTEG-01 | P0 集成，故障注入、跨模块事务、完整用户体验、8 h 长跑 | 所有适用软件门禁，无 P0/P1 软件缺陷；明确未支持项 |
| ALPHA-01 | 无硬件软件 Alpha 包、用户指南、示例、复现材料 | 安装/启动/卸载与软件验收；不称物理产品合格 |
| BETA-01 | 目标物理 UART/CAN、驱动器、安全、实际运动/校准及 Windows 安装验证 | 独立物理门禁、设备版本矩阵、故障/断线/STOP；无硬件则 BLOCKED |
| RELEASE-01 | 1.0 范围冻结、许可、分发与升级策略、支持文档、发布证据 | 所有发布范围的门禁通过、无 P0/P1 缺陷、明确支持矩阵 |

P1 的高级分析、触发、校准、固件升级按 PRD 独立进入后续里程碑；FW-01 依赖已验证 bootloader，不能提前承诺。P2 多厂商、多轴高级功能与 Agent 自动化按实际需求立项。

## 3. 下一轮直接执行任务：TECH-01

目标：尽快将理论候选缩小为可以批准的生产技术，不写正式电机控制逻辑。仅建立可抛弃的实验实现，避免把原型当产品骨架。技术依赖安装前列清单并获得批准。

| Task | 范围 | 产物与验收 |
| --- | --- | --- |
| T01 Environment | 明确运行环境与参考机器、工具可用性 | 工具版本、OS/GPU/WebView、依赖许可与执行限制 |
| T02 Fixtures | 共享确定性样本及 oracle | 研发规范 D01–D05；尖峰、缺口、时间域独立测试 |
| T03 Canvas | uPlot/Canvas 候选 | 相同数据/交互/记录工作量与测量方法 |
| T04 GPU | WebGPU 候选 | 同等工作量，WebView 兼容、设备丢失、恢复 |
| T05 Native | Native wgpu 对照 | 同等工作量的可解释性能，不省略原始数据正确性 |
| T06 Bridge | Tauri 二进制 IPC 与结构化命令 | 批大小、背压、吞吐、延迟、跨语言边界和失败模式 |
| T07 Data | 有界 Chunk 缓冲与 MCAP 小样 | 内存上限、缺口、重放/索引、磁盘错误测试 |
| T08 Review | 整理证据与取舍 | 保留原始日志；推荐方案、淘汰原因、缺失项、是否可推进 |

执行顺序 T01→T02，T03–T07 可按独立边界进行，T08 依赖前述证据。若 Linux/浏览器可测而 Windows WebView 无法实测，交付可运行实验及复现说明、标记相关门禁待定；不得假定桌面 GPU 性能。

## 4. 正式开发的并行工作包

SLICE-01 通过后冻结 SDK、设备会话契约、批次模型与 fixtures：
- Backend owner：设备会话、参数/运动与领域状态，协调共享 API。
- Adapter owner：UART/CAN、实际协议、golden vectors，不能改 UI。
- Scope owner：数据存储、记录、分析及 Renderer 契约；Renderer/交互可再独立。
- Frontend owner：设计系统、页面与 Mock，不能直连硬件。
- Calibration owner：流程编排与报告，遵守设备能力/前置条件。
- Integrator/QA：组合入口、CI、独立异常验收及证据。多人或 Agent 可兼任，但关键验收要用独立 oracle 与证据，不是自我打分。

每个工作包提交限定范围、测试、依赖关系、变更契约与交接。集成者按门禁合并，避免全仓同时重构。

## 5. 风险与决策节点

| 风险 | 缓解 / 退出条件 |
| --- | --- |
| 版本最新但生态不兼容 | TECH-01 固定可构建组合，选择稳定且达标的版本 |
| WebView GPU 差异 | 真 Windows 环境测量，Canvas 可作为回退候选 |
| UART/CAN 吞吐低于 Host 压测 | 按设备真实能力呈现，Host 压测独立 |
| 固件物理锁定、无硬件 | 只做软件可验证范围，BETA 保留 BLOCKED |
| 多 Agent 契约漂移 | 生成类型、唯一 owner、合并前自动契约检查 |
| 未许可代码或品牌冲突 | 依赖/许可与商标单独审查，未批准不发布 |
| 范围膨胀 | P0 优先、非目标明确；新需求经过产品取舍 |
| 文档与实现漂移 | closing-out 同步，以证据改变状态 |

不提前承诺上线时间、硬件性能、第三方支持及许可。正式发布前确定目标 OS（Windows-first 为当前建议）、发行许可、安装/签名、商标与物理测试资源。
