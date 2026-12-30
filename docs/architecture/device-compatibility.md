# FalconFOC Device & Protocol Baseline

核查日期 2026-11-26；固件 main 固定提交 f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf。此为源码文档核查，不是物理设备实测，也不是 Falcon Studio 已实现功能。

## 1. 权威来源

- [FalconFOC README](https://github.com/2023violet/Hollow-Gimbal/blob/f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf/README.md)
- [UART V1 / CANSimple / MIT protocol](https://github.com/2023violet/Hollow-Gimbal/blob/f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf/protocol/README.md)
- [UART golden vectors](https://github.com/2023violet/Hollow-Gimbal/blob/f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf/protocol/tests/vectors.tsv) / [CAN vectors](https://github.com/2023violet/Hollow-Gimbal/blob/f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf/protocol/tests/cansimple_vectors.tsv)
- [Python CLI / Virtual Motor](https://github.com/2023violet/Hollow-Gimbal/blob/f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf/tools/falconfoc-cli/README.md)
- [AT32F415 Board1](https://github.com/2023violet/Hollow-Gimbal/blob/f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf/firmware/at32f415/README.md)

在支持新固件版本时重新核对该版本的实际契约、参数 schema 及测试结果，不复制完整协议文档。FalconFOC 参数 schema 为固件权威，主机不得独立发明参数 ID、范围或持久化语义。

## 2. 当前事实与产品影响

| 设备能力 | 源码文档所示现状 | Falcon Studio 约束 |
| --- | --- | --- |
| UART V1 | COBS + 0 分隔符、CRC16/CCITT-FALSE、LE、16 字节 header，最大完整线帧 116 字节；Board1 115200 8N1 | 流解析处理分片、拼帧、CRC、长度、序列、会话与超时 |
| UART 遥测 | 支持轮询；0x41 TELEMETRY_STREAM 返回 NOT_SUPPORTED | 首版按轮询能力设计，不能宣称高速固件流已可用 |
| 参数 | 0x30 读、0x31 写、0x32 保存；保存依赖存储与状态前提 | 读写回执和持久化分开，未支持项禁用 |
| CANSimple | Classic CAN 11-bit ID，node<<5 OR command；默认 1 Mbit/s | 适配器、节点、帧、路由、单位与响应语义单独测试 |
| CAN MIT | 与 UART/CANSimple 共享控制状态 | 不能同时假设互不干扰；模式切换按固件契约 |
| 单位 | UART 输出端 rad/rad/s；CANSimple 输出端 turn/turn/s；MIT 以其协议为准 | 明确来源与转换，跨协议测试 |
| 控制租约 | ID 74 默认 2500 μs；115200 UART 一帧 setpoint 约 2.5 ms | 不自动放宽租约；显式评估通信预算与安全后果，硬件控制需批准 |
| Board1 | ARM/START OUTPUT_LOCKED，校准亦受能力与锁定限制 | 不绕过，不报告已运行或物理输出合格 |
| Virtual Motor | Host 进程可经 UART V1 二进制 stdin/stdout；含运动/故障等场景 | 使用真实协议验证，无需硬件；不是物理证据 |
| Board1 SIL | 生产路径对虚拟电机验证；物理 Board1 保持锁定 | SIL PASS 不得宣称物理安全或硬件通过 |
| 固件升级 | 本次未确认可用通用 bootloader/升级协议。2026-12-29 起固件方按[已批准的方案](../engineering/firmware-update.md)实现引导程序（`507e67f`），还没有合入其 `main`，也没有在芯片上运行过 | 工作台只对虚拟电机开放，真板不支持 |
| 许可 | FalconFOC README 表明根许可未选定，来源审查未完成 | 不直接移植固件源码；协议互操作与复用许可审查分开 |

UART 和 CAN 的回执能力不同，不得为 CAN 无回执命令构造等同 UART 的确认。CRC 和会话不是身份认证。

## 3. 首版连接策略

先做 Virtual Motor 的真实 wire 协议只读闭环，随后 UART 物理适配与 CAN 适配器矩阵。无硬件时采用独立测试向量和模拟适配器；明确区分真实协议、合成 Mock、记录回放、SIL 和物理测试。根据实际设备能力启用功能。

## 4. 版本兼容验收

每个支持版本必须记录固件 commit/release、协议版本、参数 schema 来源、传输适配器/OS、兼容功能及测试证据。未知设备允许只读探测，禁止危险操作；失败不得降级成未经校验的写入。软件不修改 Hollow-Gimbal 来使自身测试通过；若必须增加固件协议能力，提交独立需求并由固件负责人批准。
