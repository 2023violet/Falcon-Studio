# Architecture Constitution & System Design

本文件为长期架构约束的唯一权威。当前是设计基线而非现有代码结构。技术选择理由见 [决策记录](../decisions/2026-11-26-foundation.md)。

## 1. 强制不变量

A01 Agent-Native：仓库知识可定位，任务边界可验证；禁止依赖某模型的聊天记忆。
A02 Contract-First：跨边界接口、单位、错误、并发与兼容语义明确，单一事实源。
A03 Frontend Independence：不安装 Rust、不运行真实设备即可开发完整 UI。
A04 Backend Independence：无 Tauri、窗口、浏览器即可构建、测试核心。
A05 Headless-First：业务用例不依赖 UI，CLI/测试可调用同一核心。
A06 Performance by Design：控制、原始采集、记录、分析与渲染有明确隔离和资源预算。
A07 Deterministic Semantics：相同输入、状态与时序契约产生可预测结果；不把桌面调度称为硬实时。
A08 Explicit Ownership：设备会话、传输、状态、资源仅有明确所有者；多端操作须仲裁。
A09 Bounded Resources：队列、缓存、后台任务均有界，背压与溢出策略显式。
A10 Observable：结构化错误、状态、延迟、丢失与关联 ID 可查。
A11 Simulation-First：先以真实协议的 Virtual/SIL 软件证据开发，Mock 不替代协议验证。
A12 Machine-Enforced：架构依赖、契约、测试及许可门禁逐步实现自动化。
A13 Minimal Complexity：按实际功能引入模块与抽象，不做空壳、微服务或通用插件平台。
A14 Replaceable Technology：框架仅位于边界，替换技术不重写领域逻辑。
A15 Safety by Authority：固件是物理安全与实际运行状态权威；主机不能越权。
A16 Evidence-Driven：所有性能、兼容性与完成度由可复现实验支撑。

违反任何不变量必须停止并提出决策，不以阶段赶工为理由绕过。

## 2. 逻辑架构

    UI / Component Lab -> Typed Client SDK -> Contract <- Desktop IPC Adapter
                                                      -> Application -> Domain + Ports
                                                                           ^
                                                                           |
                                                        Protocol / Transport / Storage Adapters
    CLI ------------------------------------------------> Application
    Composition Root -----------------------------------> Application + Adapters

箭头表达依赖/使用关系，具体适配器实现核心定义的 Ports；Domain 不依赖具体实现。首版建议模块化单体、Rust 核心进程内运行，Tauri 仅组合入口与平台桥。前后端完全分离指独立开发、构建、测试及契约，不强制两个服务进程。未来存在远程控制、常驻采集或隔离需求时再论证独立服务。

| 边界 | 负责 | 不负责 |
| --- | --- | --- |
| Domain | 类型、不变量、状态语义 | OS、异步运行时、UI、具体通信 |
| Application | 设备会话、参数/运动/校准/诊断用例 | 具体渲染和串口驱动 |
| Protocol | Wire codec、设备能力映射、单位转换 | 窗口、全局会话策略 |
| Transport | 字节流、帧、连接资源 | 电机业务语义 |
| Telemetry/Analysis | 批次、时域、质量、历史、计算 | UI 布局、物理控制 |
| Client SDK | 前端类型化端口、运行时校验边界 | 直接 UART/CAN 操作 |
| Frontend | 呈现、输入、工作区、交互、绘图 | 权威设备状态或安全策略 |
| Desktop Shell | 组合、IPC、平台权限及生命周期 | 业务实现 |

## 3. 三类契约

Firmware Wire Contract 由设备固件拥有；Host Domain/Client Contract 由本仓库定义；Presentation Contract 由 UI 模块拥有。不得把固件二进制布局直接等同于前端 API。

Host DTO 及 TypeScript 绑定从唯一源生成；版本、单位、错误、边界、序列化与跨语言向量均需验证。协议版本与 API 版本独立。候选 Rust DTO + 生成 TypeScript + 独立客户端，具体生成工具须经实验及依赖审批。前端业务不直接调用 Tauri invoke。

64 位整数和纳秒时间不得无条件转换为 JS Number；定义无损字符串/BigInt 或二进制表示，并测跨语言边界。可选与无效值、NaN、无回复、过期状态区分。错误模型包含分类、来源、操作/会话身份及结果是否已知。运行时验证不可由 TypeScript 类型代替。

## 4. 并发及会话

设备逻辑会话具有单一命令所有者；共享物理 CAN 总线具有独立总线所有者与调度预算。会话身份至少区分传输、节点、连接世代；迟到回执不得污染新会话。设备真实身份可用时读回校验，不猜测 UUID。

使用有界队列与请求截止时间；读请求、写入、生命周期操作的重试语义分开。非幂等请求不得因超时自动重试；结果未知需要读回或重新同步。STOP 优先，禁止普通请求无限阻塞；但已在链路上的帧与固件租约限制不可由 Host 优先级消除。断线、取消、关闭 GUI 不保证立即停止真实设备，必须由固件安全机制兜底。

多个客户端或 Agent 操作同一会话需要独占控制授权或明确仲裁。默认只读，不允许外部写操作绕过应用策略。

## 5. 数据平面

Control Plane 使用结构化低频命令/回执/状态。Telemetry Plane 使用批量二进制样本/事件，避免每个点进入 React 状态。Analysis/Recorder 消费原始数据或经验证的历史数据，不能反向阻塞控制。

数据模型：Session → Device → Stream → Chunk → Column。首版使用必要的有界分块，不引入全量数据库。每一批带 schema/信号标识、时间域、单位、连接世代、序列或可用性标记；同一时间域才可直接比较。MCU 时间、Host 单调时间、墙钟与回放时间分别表达；缺少设备时戳时标注 Host 到达时间，不伪造同步。

Recorder 保留设计吞吐范围内原始记录；溢出/写盘错误产生显式缺口与诊断，不能静默降采样。显示采用保极值分桶候选，支持缺口断线和原始点查询；显示抽稀不是工程分析输入。固定窗口内内存有界，旧历史按策略淘汰，历史回放与物理命令隔离。

## 6. 逻辑目录

首个可运行切片预计采用 apps/frontend、apps/desktop、crates/core、packages/contracts 等最小必要工作区；CLI、telemetry、protocol、transport、analysis 等在需要独立依赖或验收时再拆分。目录尚不存在；不得依据路线图创建空壳。实际命令、目录与依赖图在实现后同步到文档。

## 7. 安全、权限与演进

默认本地离线；桌面 IPC 最小权限，输入验证、无未经批准的远程接口、未批准第三方代码不得导入。用户授权不替代固件前提或硬件门禁。固件升级、擦除和真实运动有专门确认与能力校验。

重大契约、依赖、状态所有权、安全或进程模型变化，必须记录可逆性、迁移及验证方案并经负责人批准。技术候选与实现事实分离。质量门禁见 [研发规范](../engineering/workflow.md)。
