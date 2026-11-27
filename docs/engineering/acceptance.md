# Product Acceptance & Traceability

2026-11-27 · 非 UI 验收设计基线（待负责人审阅）。需求和优先级唯一来源为 [PRD](../product/prd.md)；语义见 [行为契约](../architecture/behavior-contract.md)，环境与性能目标见 [研发规范](workflow.md)。本表是追踪关系与退出条件，不是通过记录。UI 设计/交互验收仍由原 [体验规范](../product/experience.md) 与设计负责人管理。

| Requirement | Stage | Minimum independent evidence | Software / physical boundary |
| --- | --- | --- | --- |
| DEV-01 | SLICE-01, DEVICE-01 | 固定固件向量、真实 Virtual 进程握手；碎片/CRC/超时/旧世代；端口拒绝 | 真 UART 单独验证 |
| DEV-02 | DEVICE-01 | 模拟 CAN 向量、节点与单位、无回执语义；适配器断开 | 真实适配器、OS、设备组合单独测试 |
| PAR-01 | FEATURE-01 | schema 与固件向量对照；合法/非法/只读/未知 ID | 不支持时拒绝；实机读写另验 |
| PAR-02 | FEATURE-01 | 草稿/提交/部分结果/读回/保存/快照；过期回执与超时未知 | 物理 Flash 持久化另验 |
| SCO-01 | SCOPE-01 | 独立极值/缺口/时间 oracle；真实渲染和交互、暂停时继续采集 | 合成负载不代表设备带宽 |
| SCO-02 | SCOPE-01 | 原始采样索引、时间/幅差独立计算、无效/跨域拒绝 | 真实设备时间精度另验 |
| REC-01 | SCOPE-01 | 原始数据/计数/缺口对照；回放、CSV 复算；写失败、不完整、路径保护、长跑 | 记录格式和吞吐须实测 |
| MOT-01 | FEATURE-01 | Virtual 控制模式及回执，授权/锁定/超时/旧回执/STOP/重连 | 物理输出与停止效果须独立验收 |
| CAL-01 | CAL-01 | 固件能力、前置条件、阶段、取消、结果/保存/报告；真实 Virtual/SIL 或注明未验证 | 实际转子动作和校准质量另验 |
| DIA-01 | DEVICE-01, FEATURE-01 | 请求关联、原始帧、错误来源、新鲜度、导出材料 | 真实故障注入另验 |
| SIM-01 | SLICE-01, INTEG-01 | Mock/Virtual/Replay 数据来源明确，隔离真实传输与授权；回放无命令 | 不将 Lab 数据生产器当 Virtual |
| UX-01 | DESIGN-01, INTEG-01 | 按体验规范的设计及真实操作证据 | 本轮不改 UI |
| DEV-03 | P1 | 双设备/总线/路由/命令所有权与资源预算 | 实测支持组合 |
| ANA-01 | P1 | 指标定义/单位/窗口、独立合成 oracle | 不承诺 P0 自动分析 |
| SCO-03 | P1 | 触发时间/采样源、FFT/XY/派生参考向量 | 设备触发不等于 Host 触发 |
| CAL-02 | P1 | 校准依赖、结果质量、范围与固件版本 | 实机质量独立 |
| FW-01 | P1 条件 | 已验证 bootloader、目标核对、校验、失败恢复 | 无协议不得启用 |
| ADP-01 | P2 | 第二种设备验证复用与契约隔离 | 不是通用兼容承诺 |
| AUT-01 | P2 | 只读默认、授权/审计、非幂等拒绝 | 不自动操作实机 |

## Cross-cutting gates

每个任务记录需求 ID、目标、非目标、固定提交、命令及退出码、输入/环境、证据位置、未验证项。PRD 的所有适用 P0 需求均有独立证据、无 P0/P1 软件缺陷，才可申请软件 Alpha。真实 UART/CAN、设备锁定与物理安全证据单独进入 Beta；未具备硬件为 BLOCKED，不影响可独立的软件任务。发布需兼容矩阵、安装生命周期、许可、品牌、签名与发布渠道决定。实际数值性能使用研发规范的固定负载和参考机器；不能以 Lab CPU P95 或管道吞吐替代真实产品门禁。

状态词：PASS 仅限对应代码/环境下的实际证据；FAIL 为执行失败；NOT_VERIFIED 为尚无足够证据；BLOCKED 为明确外部前置条件；不适用须说明范围。每次阶段审查通过 deciding-and-executing coverage 映射编号成功标准，并由独立复核者按固定版本核对；没有命令的证据保留文件哈希及观察条件。此矩阵不重复当前状态，见 [status](../status.md) 与阶段证据。
