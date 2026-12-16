# Hollow-Gimbal 固件 / 领域审计 — Falcon Studio Gen2 事实基线

- 审计对象：`D:\study\Software\Hollow-Gimbal`（只读）。审计日期：**2026-12-16**；快照读取/撰写 06:30–06:53 -08:00；HEAD 提交时间 2026-12-16 06:21:35 -08:00。
- 快照锚点：分支 `tune/velocity-loop` @ `f528d659bde9fb85ad61984bfe2b657580de70a7`；`main` @ `f084b19`；分支领先 `main` 3 个提交；**工作树 clean**。该仓库正在被持续修改；本文件只锚定这个 HEAD，不追后续提交。
- 证据等级：只有 `docs/evidence/` 中的 Board1 实板记录算**硬件证据**（附日期）；Board1 SIL、Host Virtual Motor、单元测试、CLI/固件 Host 测试、fwinteg 是**软件证据**；源码/文档是声明，不等于实测。
- 用法：Gen2 信息架构、校准页、参数/遥测/安全设计的输入。不设计视觉 UI；只给事实、边界、陈旧点与设计含义。

## 0. 先读结论（8 条）

1. **不是 113 个参数、不是固件 0.1.0、不是轮询 1 kHz。** 当前是 122 项参数（ID 1–170 稀疏）、固件 2.0.0、参数表指纹 `0xCD9961E4`、29 条消息；轮询遥测约 83 次/秒（115200）或 160 次/秒（230400），主动推送周期下限 18/9 ms。
2. **工作树在快照时干净。** 最新 3 个提交是 `dfed8c3`（速度环专用 250 Hz 速度滤波）、`1683a3e`（Board1 速度环调参脚本）、`f528d65`（调参记录）；三者**没有新增参数或消息**。不要把早期“未提交改动”当成当前状态。
3. **最新证据下 Board1 是锁定镜像。** 输出锁住、无故障；存储序号 15；速度环手动保存了 60 Hz 增益（kp 0.016114 / ki 1.5187）、位置环 47.12、`velocity-bandwidth` 0、`trip-overspeed` 20；电流环 150 Hz。锁定 ≠ 只读：调参、参数写、保存、重启、换相组导入、SET_MODE 都可做，ARM/START 与驱动类校准仍被拒。
4. **只有带签名台架记录的功率级镜像才会驱动桥臂。** 每次台架结束都烧回锁定镜像；当前没有“常驻解锁”。锁定是软件锁，不是独立硬件安全证明；硬件安全门禁另行存在。
5. **校准不是“全部成功或全部不生效”。** 转子阶段在 APPLY 提交，即使后面的电气阶段失败/中止也会保留在 RAM，并可被 PARAM_SAVE 保存；电气/CAL-7 在 TUNE 提交；CAL-8/9 各自在结束处提交。UI 必须看 `CALIBRATE_READ` 的 committed/result 位。
6. **CAL-8 在板子上仍未学出可用表。** 2026-12-15 两次上板：第一次锁存前台心跳；修后扫描 59 s 跑完、无故障，但表被固件拒绝（正反一致性 0.49 < 0.5，峰值 44.5 mA；学到的 7 次分量约为实测 2.2 倍）。没有表被保存，也没有补偿效果数据。CAL-9 截至快照**从未上板**。
7. **保存已上板，擦除没有；锁定镜像的遥测也不是“测量值”。** PARAM_SAVE / REBOOT / 恢复在 2026-12-14 有板级证据，CONFIG_ERASE 只有 SIL 证据；保存会重开编码器会话、多圈从当前位置重启，且板上无电机身份（`store-calibration=1` 只表示“已恢复”）。锁定镜像的电流字段、电流目标、validity 位 0–2、ID 45 都为 0；位置/速度可用但标定未验证，Host 不能把 0 A 显示为“实测 0 A”。
8. **Host Virtual Motor、FCAL 校准/复用/可达性、控制调参研究都是 Host 侧模型/研究，不是 Board1 证据；固件余量也极小、没有 OTA。** 它们有自己的参数 ID 体系（如 `0x1001…`）和 Host 配置存储（FCFG format 1），与 Board1 的 UART 参数表（ID 1–170）和 FBP1 format 9 存储是两套东西；`physical_applied=false`、`PHYSICAL_CALIBRATION_NOT_VERIFIED`。解锁持久化镜像 124,656 B / 上限 124,928 B（余 272 B）；静态 RAM 21,116 B / 24,576 B；无已确认 bootloader，REBOOT 只是复位。

## 1. 快照

| 项 | 当前值 |
| --- | --- |
| 仓库/分支/HEAD | `Hollow-Gimbal` @ `tune/velocity-loop`，`f528d65`；`main` `f084b19`（+3）；工作树 clean；另有旧 worktree `Hollow-Gimbal-vm01a` @ `f93e47a`（只作为旧基线参考） |
| 固件/协议 | UART `foc_version.h` = **2.0.0**；UART V1 protocol = **1**；CANSimple Get_Version 报 protocol 2 / hardware 1.0 / firmware 2.0.0 (unreleased flag 1) |
| 参数 | **122** 项（ID 1–170 稀疏）；表指纹 **`0xCD9961E4`**；access：55 RO、36 tuning、30 RW、1 trim；saved 66；trip 7；group：tuning 36 / serial 32 / commission 17 / boot 14 / fast 8 / store 4 / status 4 / rotor 3 / receipt 3 / derived 1 |
| 消息 | **29** 条（0x01…0x59）；相对 f93e47a 新增 0x34/0x57/0x58/0x59（0x41 当时已存在但返回 NOT_SUPPORTED） |
| 能力/物理 | capability **0xFF**（位 0–7 全置位：输出锁、RAM 策略、轮询遥测、UART、远程模式、整定、持久化、片上校准）；algorithm modes 15；physical modes **0**（锁定镜像）；capability 帧 **13 B** |
| Board1 台架 | 最近记录（2026-12-16）：Board1 + 2804 裸转子（7 对极）+ 12 V，空载，DAP-Link COM3；**锁定**、无故障、存储序号 15；速度环手动 60 Hz（kp 0.016114 / ki 1.5187）、位置环 47.12、`velocity-bandwidth` 0；电流环 150 Hz、速度上限 12 rad/s、位置 cap 100 rad、超速关断 20 rad/s |
| 镜像体积 | 锁定持久化 **123,884 B**；解锁 **124,656 B**；budget **124,928 B**（`0x0801E800` 以下；解锁只剩 **272 B**）。静态 RAM 21,116 B / 24,576 B；FAST_RECORD 6 KiB 记录缓冲已接受（+6,160 B，2026-12-15）；capture 镜像只留 512 样本 |

### 1.1 相对旧 Falcon 基线（f93e47a，2026-11-26）的差异

| 旧文档/旧前端假设 | 当前事实 |
| --- | --- |
| 固件 0.1.0（串口写死，CAN 才 2.0.0） | 2.0.0，串口/CAN 共用；capability 追加参数表指纹 u32 |
| 113 项参数、7 组 | 122 项；新增 162–170（162–169 fast 诊断，170 `uart-baud`）；无删除/改名；分组应以 `parameters.json` 的 group 或重新推导为准 |
| capability 9 B | **13 B**：result + protocol + 3×version + algorithm mask + physical mask + capability u16 + fingerprint u32 |
| 最大线帧 116 B / payload 96 B | 最大 raw 210 B / wire **214 B** / payload **192 B** |
| 0x41 TELEMETRY_STREAM = NOT_SUPPORTED，仅轮询 | 推送已实现（role 04 event，type 41）；轮询仍可用；PARAM_READ_BATCH 已实现（一帧 32 项） |
| Board1 固定 115200 8N1 | 115200 或 230400，保存、下次启动生效；460800 不支持；`--baud auto` 依次试两档 |
| ARM/START OUTPUT_LOCKED；校准受限 | 仍默认锁定；但 SET_MODE、tuning、PARAM_WRITE/SAVE、REBOOT、COMMUTATION_WRITE、SET_ZERO、FAST_RECORD 等在锁定镜像可被接受；驱动类校准与 ARM/START 仍需功率级镜像 |
| 遥测 63/75 B、旧长度精确匹配 | TELEMETRY_READ 83 B；Host 应接受“更长回复”和未知 result code（新 Host 已放宽）；旧精确长度匹配会失败 |
| 轮询 1 kHz / 10 s@1 kHz 真实采样 | 轮询约 83/160 Hz；推送下限 18/9 ms；连续 1 kHz 不可用；只有 FAST_RECORD 单次 1024 样本达 10 kHz |
| 电流总是可测；0 A 是测量 | 锁定镜像电流/目标/validity/ID45 全 0；用 validity/fresh 标识“不可用” |
| “校准全部成功或全部不生效” | 两阶段提交 + committed bits；转子阶段可先保留并可保存；CAL-8/9 各自提交 |
| CAL-8 恒速扫一圈、CAL-9 同前 | CAL-8 是 0.25 rad/s 位置扫描、约 2.3 圈，需速度增益；CAL-9 是 1 rad/s 磁场扫描，代码不检查速度增益；先 CAL-9 后 CAL-8 |
| 有标定/有保存 = 对当前电机已验证 | 无电机身份；ID 51 只表示恢复；换电机/移动编码器会失配；CURRENT 模式错零位可反转转矩且无保护规则可检 |
| CAL-8/CAL-9 可在板上正常使用 | 当前 CAL-8 表被拒、CAL-9 未上板；不得作为可用功能承诺 |
| Host 校准/FCAL/研究可写回或代表板子 | Host-only；不同参数 ID/存储/时序；`PHYSICAL_CALIBRATION_NOT_VERIFIED`；Board1 标定只在 MCU |

### 1.2 最新三个提交与 Board1 速度环状态（2026-12-16）

- `dfed8c3`：速度/位置模式的速度环单独使用 250 Hz 低通；保护、遥测、阻抗、惯量辨识仍用 80 Hz；标定期间速度环保持 80 Hz。`1683a3e` 加 `scripts/board/tune_run.py` 与测试；`f528d65` 记录结果。**未改参数表、消息表、版本号。**
- 实板结果（裸转子空载）：60 Hz 档瞬时转速标准差 0.098 / 0.128 / 0.243 / 0.480 / 0.844 / 0.994 rad/s（0.5 / 1 / 3 / 6 / 15 / −30 rad/s）；6、15 rad/s 未达自定目标；80 Hz 在 6/15 也超标；100 Hz 失稳。最终**保存 60 Hz 而非 80 Hz**（80 Hz 距 100 Hz 失稳仅 1.25 倍）。
- 低速仍有可见波动与停顿改善：20 Hz 以上不再停顿（10 Hz 时 11–25% 时间停住）；残余主要是每转 36 次（约 0.0012 rad，像编码器误差）与每转 2 次。**CAL-9 只修 1–16 次谐波，修不到 36 次**；静止速度读数本身仍有 0.60 rad/s 标准差。因此“速度环已调好 / 速度读数精确”不能作为 UI 承诺。
- 板子 `velocity-bandwidth` 保存为 **0（手动增益）**：以后换电机跑 CAL-7 **不会自动重算**速度环；需要先写回 `velocity-bandwidth`。60 Hz 增益是在 250 Hz 滤波固件上调出的；版本号仍为 2.0.0，单靠 version+fingerprint 不能区分 12-14 与 12-16 的代码。超速误关断：旧增益/12 rad/s 时 0.2–0.3 s 内误关断；最终固件 60 Hz + 关断值 20 后 ±12 rad/s ×4 与位置 18 段 0 次关断（读数最高 16.1）。20 rad/s 是另行同意后在锁定镜像上保存的；保存后**未再通电**；若把速度上限提到 20 以上，固件会因关断值不足而拒绝。

## 2. 能力矩阵（诚实标注）

**H** = Board1 实板验证（日期）；**H\*** = 仅特定范围/条件；**S** = SIL / Host / 软件测试；**N** = 当前不可用或未实现。

| 能力 | 状态 | 证据与边界 |
| --- | --- | --- |
| UART V1 握手、读取、参数读写、状态/故障读 | H | 2026-12-13/14，锁定镜像；115200；单 adapter（DAP-Link 虚拟串口） |
| PARAM_READ_BATCH（0x34，32 项/帧） | H | 2026-12-14，锁定；与单独读取一致 |
| TELEMETRY_STREAM（0x41） | H\* | 2026-12-14，锁定、无驱动；20 ms 150 事件 0 丢失；18 ms 下限；230400 9 ms 222 事件 0 丢失；使能状态下未测 |
| PARAM_SAVE / REBOOT / 启动恢复 | H | 2026-12-14 save（seq 7→8→9）与 reboot 读回；2026-12-13 断电恢复；锁定镜像 |
| CONFIG_ERASE | S | 未在板上执行；与 save 共用 quiesce 包装，但擦除会清标定与增益 |
| 轮询遥测吞吐 | H | 115200：83.1 次/秒；230400：159.9 次/秒（1000 次 0 失败，锁定无驱动） |
| FAST_RECORD（0x58/0x59） | H | 2026-12-15；带电 16 次，无迟写/漏拍/故障；d 轴阶跃 9 次；1024 样本；锁定镜像为空 |
| CURRENT / 电流环 | H\* | d 轴阶跃 139–167 Hz（设计 150 Hz），2026-12-15；q 轴阶跃因裸转子超速未做；电流模式命令路径已用于记录 |
| VELOCITY / POSITION | H | 2026-12-13 通过；2026-12-15 复跑；2026-12-16 60 Hz 调参；均为空载裸转子 |
| IMPEDANCE（UART mode 3）/ MIT | S | SIL `mit` 场景、协议/测试；板级未跑；需要已识别 flux（ID 84 > 0） |
| CANSimple / CAN MIT | S | CANSimple 协议/向量/SIL 虚拟总线；**从未上板**（需第二个节点与 120 Ω 终端）；仅 python-can 后端未验证 |
| CAL-1/2（ADC 零点、转子映射） | H | 2026-12-13，3/3；7 对极、offset 0.557/0.561/0.560 rad、峰值 0.55 A；约 28 s（7 对极） |
| CAL-3/4/5（Rs/L、flux/Kt、电流 PI） | H | 2026-12-13，3/3；Rs 3.10–3.26 Ω、Ld 0.90–0.91 mH、Lq 0.85–1.07 mH、flux 0.0033–0.0034 Wb；后续固件未重跑 |
| CAL-7（惯量/阻尼） | H | 2026-12-13；J=1.53e-6 kg·m²、B=2.1e-4；当时推导出 kp 0.00269/ki 0.0422/pos 15.7；后被 60 Hz 手动增益取代 |
| CAL-8（齿槽表） | H\* | 2026-12-15 两次上板：先锁前台心跳；修后 59 s 扫完无故障，但表被拒（一致性 0.49）；**无有效表、无补偿效果数据** |
| CAL-9（编码器线性化） | S / N | **从未上板**；仅 SIL `encoder-lut`；当前 CAL-9 只到 16 次谐波 |
| 整定/推导增益 | H | 2026-12-13 CAL-7 推导；2026-12-16 45–80 Hz 梯度与保存；板级已确认带宽 0 为手动；回执 ID 60–62 为协议/SIL 证据，板级以读回/保存确认 |
| 保护 | H\* | 指令超时：2026-12-13，0.098 s 关断、仅 COMMAND_TIMEOUT、清除后恢复；超速：2026-12-13 实发、2026-12-16 误关断；其余跳闸（过流、欠/过压、持续电流、堵转、发散、驱动故障、过温、OVERLOAD）只有 SIL/软件证据；I²t 模型在 10 min soak 中有读数（0.001→0.004），但未触发 latch；NTC 无硬件通道 |
| 存储（FBP1 设置、恢复、序号） | H | save/restore/reboot 上板；erase 未上板；齿槽/编码器页从未在板上带有效表运行 |
| 输出坐标 / 齿轮 / 零点 | S\* | 协议与 SIL `frame` 场景；SET_ZERO/COMMUTATION_WRITE 未上板；位置读数有板级遥测，但零点写入无板级记录 |
| COMMUTATION_WRITE / 换相组导入 | S | SIL；锁定镜像允许且不需驱动，但无板级记录 |
| COGGING_READ / ENCODER_LUT_READ | S | 无有效表可读；SIL 场景 |
| FAULT_SNAPSHOT_READ / 保护快照 | S | 协议/软件；板上未触发并读取过快照（仅超时/超速故障有记录，驱动故障无快照） |
| Host Virtual Motor（`falconfoc-virtual-device`） | S | Host-only；平均模型 PMSM、H0 200 µs / H1 500 µs、4 对极研究机；不建模开关/死区/热漂移/真实 ADC 噪声/MCU WCET；`physical_applied=false` |
| Host 校准 / FCAL / 复用 / 可达性 | S | Host-only 虚拟夹具与审核流（preview→approve review ID→apply，FCAL v1 保存/重载）；复用会话可 plan/measure/review；可达性是稳态模型（`MODEL_FEASIBLE/INFEASIBLE/INDETERMINATE`，仅在 `range_valid` 时用区间），不初始化控制器；`PHYSICAL_CALIBRATION_NOT_VERIFIED`；不能当 MCU 标定或板级证据 |
| 控制调参研究 | S | Host-only 固定网格；`IMPROVEMENT_CONFIRMED` 仅指 Host 研究；Current reverse 仍 CONTROL_QUALITY_FAIL；不是生产参数 |
| 固件升级 / OTA | N | 无已确认 bootloader/升级协议；REBOOT 仅复位；无升级分区 |

### 2.1 锁定 / 功率级的分层含义（不能简化成“锁了就只能看”）

- **默认锁定镜像**：桥臂引脚未复用、TMR1 只计数/比较，PWM 不输出；ARM/START 回 `OUTPUT_LOCKED`；驱动类校准（CAL-2…CAL-9）回 `OUTPUT_LOCKED`（**仅 ADC 零点 mask 4 在代码上例外**：有有效换相组时可不驱动运行；无专门板级证据）。自动零点是“有效组安装后 100 ms 仅 CAL-1”，不驱动。
- **锁定镜像仍接受**：SETPOINT（可发布、但无物理 UPDATE）、SET_MODE（仅软件状态，需 DISABLED+INHIBIT）、tuning/参数写（H0 应用，需 DISABLED）、PARAM_SAVE、REBOOT、COMMUTATION_WRITE、SET_ZERO、FAST_RECORD（接受但无快速步，记录为空）。因此保存调参/换相组导入/保存零点在锁定板上可行；这次 60 Hz 与超速 20 就是在锁定镜像上保存的。**破坏性风险**：锁定板 CONFIG_ERASE 会清掉标定与增益，而解除后无法在锁定镜像重做驱动类校准，只能导入换相组或换解锁镜像；UI 必须把“擦除”与“能否重新校准”绑定提示。
- **功率级 PWR-01**：只有 `-DFALCONFOC_BOARD_POWER_STAGE=ON` 且带签名的台架记录才编译出驱动镜像；它清 capability bit0，physical modes 报 15；每次台架结束烧回锁定镜像。锁定是软件锁，**不是**独立硬件关断、Break/nFAULT/nSLEEP/R7/看门狗的硬件安全证明；硬件安全门禁仍独立。
- **能力位不能写死**：当前持久化锁定镜像 capability 0xFF（无存储构建会少 bit6）、physical 0；功率级镜像会清 bit0 并报 physical 15。UI 应按位解释：算法位 15 只说明“算法存在”，物理输出看 physical modes 与锁定标志；不要把 255 硬编码为常值。

## 3. 校准现实（Calibrate 屏幕的事实）

### 3.1 阶段、物理行为、依赖、结果

`CALIBRATE_START`（0x50）可带 1 字节 mask，或空（= 3）。接受：1、2、3、4、8、9、10、11、16、32；其余 `INVALID_ARGUMENT`。编号中没有 CAL-6（CAL-1..5、7、8、9）。`CALIBRATE_READ`（0x51）93 B 是唯一进度/结果/活动配置来源；`CALIBRATE_ABORT`（0x52）或 STOP 中止。

| 阶段（mask） | 做什么 / 物理行为 | 关键前置 | 结果/参数 | 板级 |
| --- | --- | --- | --- | --- |
| CAL-1 ADC 零点（1/3，或仅 4） | 256 帧采样；**不驱动**；噪声 >4 counts rms 在驱动前拒绝；静止：启动 >5 rad/s 拒绝，零点期间角位移 ≤0.05 rad | DISABLED + INHIBIT；仅零点需有效组；有效组安装后 100 ms 自动补测（0 状态、被拒 1 s 后重试） | ID 38–40；ID 90 状态 | H（随 CAL-1/2；自动零点） |
| CAL-2 转子映射（1/3） | 内部 CALIBRATION 模式，ARM/START；d 轴电压斜坡到 0.5 A；电角度正向/反向各**一整圈机械行程**，0.5 电转/秒；**转子转动**；7 对极约 28 s、14 对极约 56 s | DISABLED + INHIBIT + 轴静止；需驱动后端（解锁/功率级） | 极对数 16、电角偏置 17、方向 42/44；ID 88/89；CALIBRATION 模式 id≈+0.5 A、iq≈0 | H 2026-12-13（3/3） |
| CAL-3 Rs/Ld/Lq（2/3） | 电压模式 FOC：d 轴脉冲（无转矩）+ 零均值 q 脉冲（轴微抖/轻转）；768 H0 区间/项；d 轴捕获期间角位移 ≤0.2 rad；同时辨识死区电压 ID 95 | 本上电已有转子结果或已恢复标定；解锁；否则 BAD_STATE | ID 80–82、95 | H 2026-12-13 |
| CAL-4 磁链/Kt（2/3） | q 轴电压 a/2a/−a/−2a；每档 400 ms 稳态、最多 10 s；**转子起转/滑停**（12 V 约 200 rpm 量级）；无 CAL-7 时做 coast 检查 | 同 CAL-3；coast 需相电压读取；不改变失败的既有结果 | ID 83、84（Kt=1.5·pp·flux）；coast 91–94 | H 2026-12-13 |
| CAL-5 电流 PI（2/3） | 按 ID 104 带宽设计当前 PI（代码/板级现行周期 100 µs；协议 README 的“200 µs”已过时）；**不产生运动** | 同 CAL-3；H0 通过 tuning 邮箱应用并回 CURRENT | ID 64–67、104；回执 60–62 | H 2026-12-13 |
| CAL-7 惯量（8；或 9/10/11） | q 电压 bang-bang，转子在 ID 109 行程内往复；**转子摆动**；最多 12 s 捕获；探测 3 次换向，否则 TIMEOUT | 单独 CAL-7 要求 profile 的 Rs/Ld/Lq/flux 完整；解锁；随电气阶段则一起 TUNE | ID 85/86；ID 69–71 仅在 ID 108≠0 时自动推导 | H 2026-12-13 |
| CAL-8 齿槽（16） | 关闭补偿 → POSITION 模式 → 以 ID 150（默认 0.25 rad/s）走 lead-in + 正向一圈多 + 掉头 + 反向一圈；**转子慢转**，约 2.3 圈自由行程；需要无机械限位 | 有效换相组 + 本上电 ADC 零点 + **velocity-kp > 0** + motion enabled；解锁；单独运行 | 149–156、齿槽表（0x55） | H\* 2026-12-15：扫完但表被拒 |
| CAL-9 编码器线性化（32） | 关闭修正 → CALIBRATION 模式 → 0.5 A 保持 → 磁场以 1 rad/s 走与 CAL-8 相同路径；**转子慢转**；拟合 1–16 次/转、非极对数倍数的谐波，128 节点 | 有效换相组 + 本上电 ADC 零点 + motion enabled + **≥2 极对**；代码**不**检查 velocity-kp（协议称“同 CAL-8”，与实现冲突）；解锁；单独运行；**建议先 CAL-9 后 CAL-8** | 157–161、LUT（0x56） | N/S：**从未上板** |

结果码（CAL-8 ID 152 / CAL-9 ID 158 共用语义）：VALID 1（CAL-8 置 149=1；CAL-9 置 157=1 并重初始化）、NEGLIGIBLE 2（CAL-8 峰值 <3 mA 或 <0.3% ID 73；CAL-9 <4 counts；清表）、INCONSISTENT 3（正反相关 <0.5）、SAMPLES 4（>5% 空箱）、FAILED 5、RANGE 6（CAL-8 峰值 >0.5×ID 73；CAL-9 超出传感器限）。除 VALID/NEGLIGIBLE 外都保留旧表；NEGLIGIBLE 清表后 ID 149/157 不生效。CAL-8 的 `cogging-peak/rms/friction/consistency`（153–156）与 CAL-9 的 `peak/rms/consistency`（159–161）是结果质量，不是“成功”标志。

### 3.2 依赖、顺序与拒绝

- 默认 mask 3 顺序为 CAL-1→2（转子阶段）→ CAL-3→4→5（电气阶段）；CAL-7 可单独或并入 1–3（mask 9–11）。仅电气/仅 CAL-7 时，必须本上电已应用转子结果或启动时已恢复标定；仅电气恢复后 CAL-3 先做一次 d 轴斜坡找激励比例。
- CAL-8/CAL-9 必须**单独**运行，共用同一标定工作区（5 KB bins），不能与 1/2/3/8 组合；均要求有效换相组、本上电 ADC 零点、motion enabled。CAL-8 还要求速度增益 >0（否则 `NOT_CALIBRATED`）；CAL-9 代码只多要求极对数 ≥2，**不检查 velocity-kp**（协议“同 CAL-8”与实现冲突）。
- **先 CAL-9、后 CAL-8**：齿槽表应在编码器修正后的角度上测；CAL-9 改变 ID 157 会重初始化传感器，多圈位置从绝对角重启。CAL-8 表取决于电机与编码器安装；换电气零位可保留表，换电机必须重学。一次/转的负载（不平衡）会像编码器误差一样滞后，应空载或平衡状态下校准。
- `CALIBRATE_START` 在非 DISABLED、INHIBIT 未确认、轴在转、有 pending tuning 时 `BAD_STATE`；运行中/整定挂起 `BUSY`；无管理器 `NOT_SUPPORTED`；驱动阶段在锁定镜像 `OUTPUT_LOCKED`。运行期间 SETPOINT/ARM/START/SET_MODE/PARAM_WRITE/PARAM_SAVE/CONFIG_ERASE/FAULT_CLEAR/CALIBRATE_START 都 `BUSY`（`STOP`/`CALIBRATE_ABORT` 除外）。
- 中止语义：`CALIBRATE_ABORT`/STOP 被接受后，驱动在下一个 Foreground 轮次停止，运行以 FAILED(aborted) 结束。**校准在 MCU 上自主运行，上位机不在回路**：上位机掉线不会立即停；扫描会按剩余路径走完（CAL-8 约 1 分钟量级）再自行关断，保护仍有效；要立即停只有断电。UI 必须在发起前说明这一点。
- 拒绝/失败原因：启动时轴 >5 rad/s、零点噪声 >4 counts rms、轴不静止；CAL-2 角度误差 rms >0.2 rad 或最坏 >0.4 rad（板子磁铁偏心在 7 对极实测 0.13/0.29 rad，约 11 对极以上会被拒，直到磁铁居中）；CAL-3 对 d/q 残差限 50/100 mV，Lq 因编码器噪声约低 8%；残差界**不能**发现错误电气零位（CAL-2 负责拒绝）；CAL-7 重载/阻尼大时 10 s 内不足三次换向会 TIMEOUT；CAL-4 档位 10 s 不稳定 TIMEOUT。失败码：CALIBRATE_READ 1–3 为 state/failure/state at failure；4 为 admission failure 或估计器失败；8 offset、9 admission、10 apply、11 aborted、12 timeout、13–19 为 R/L、flux、tune、capture、inertia、cogging、encoder（CAL-8/9 为 18/19，原因看 ID 152/158）。

### 3.3 CAL-8 的最新实板证据（2026-12-15）

- 第一次：ARM/START 后约 2.6 ms 锁 `FOREGROUND_HEARTBEAT`（原“全速模式”让控制链每 200 µs 都跑，前台只剩约一成 CPU），转子没动。修复后才允许补跑；CAL-9 仍走时隙链，未上板。
- 补跑：扫描 **59 s** 完成、无故障、转子实际走 7.6 rad（参考行程约 2.3 圈，明显打滑）、峰值电流 0.062 A；表被拒：正反一致性 **0.49**（门槛 0.5），峰值 44.5 mA、rms 13.3 mA、摩擦 29.2 mA。之后编码器有效、无故障。
- 离线分析：反向扫描每格样本中位数 5、十分位 1、九十分位 39；1024 格中 7 格空、27 格顶到 255；低次谐波一致（2–8 次 0.89，2–16 次 0.62），全频段 0.51；每转 7 次电流正向 14.3 mA、反向 8.9 mA；学到的 7 次分量幅值 0.41 mN·m，而匀速记录测得 0.19 mN·m（2.2 倍，推测是挣脱静摩擦的电流）。**不放宽 0.5 门槛**：放宽或只留低次会得到补过头的表（推算 +3/+6/−6 rad/s 的 7 次分量反增 18%/16%/58%）。
- 结论：当前“0.25 rad/s 位置扫描”学法对这台空载 2804 不可用；需要新学法（如恒速下按转速波动逐次修正），是新功能、需另定。UI 必须能展示 **“扫描完成但表被拒 / 补偿未启用 / 无有效表”**，不能把“跑完”画成“成功”。

### 3.4 提交、结果、保存与擦除

- **提交位**：`CALIBRATE_READ` byte 71：bit0 转子、bit1 电气、bit3 CAL-7、bit4 CAL-8 表、bit5 CAL-9；byte 72：bit0 转子拟合、bit1 R/L、bit2 flux、bit3 PI 应用、bit4 惯量、bit5 表存在、bit6 编码器修正。byte 73 为活动来源（boot/run/storage/host/supply）；byte 74 为捕获环高水位；75/77 活动极对/偏置；81/85/89 活动 ADC 零点。
- **不是全有或全无**：CAL-1/2 在 APPLY 提交；后续电气阶段失败/中止时转子结果仍在 RAM、byte71 bit0 仍可置位；CAL-3/4/5 与 CAL-7 在 TUNE 提交；CAL-8 有效表在结束时提交并置 ID 149=1；CAL-9 有效表在结束时设置 ID 157=1 并重初始化。失败时保留旧表（除转子阶段已提交者）；“结果未保存”始终需要 PARAM_SAVE。
- **保存**：PARAM_SAVE（需 DISABLED + INHIBIT + 无 pending tuning）写 66 个 saved 参数 + 活动标定快照（ADC 零点、方向、极对、电角偏置）+ 若变化则重写齿槽/编码器页（0x0801E800，FBC1/FBE1 两块，检查极对/编码器身份）；返回 APPLIED + 序号。FBP1 format 9，两个 2 KiB 槽（0x0801F000/0x0801F800）+ commit word；1–8 旧格式不读（ID 48=3）。
- **恢复**：启动时仅在镜像 boot configuration 相同、所有值过同一检查、标定通过重初始化时应用；否则 ID 48 报原因、保留 boot 配置。ID 48：0 无存储、1 空、2 载入、3 无效、4 身份不匹配、5 值被拒、6 I/O 错；49/50 为载入/最新序号；51=1 表示“已恢复标定”，**不是**“对当前电机验证过”。恢复的 PI 按保存值应用，**不会**按模型重算；写 80–83/104/108 或跑 CAL 才会刷新。没有任何电机身份；换电机/移动编码器后应 CONFIG_ERASE 或重标定。`ID 149` 无表时恢复为 0；`ID 51` 不能证明物理正确。
- **擦除**：CONFIG_ERASE 清两槽与齿槽/编码器页，运行实例立即回 boot 配置、boot tuning、默认 RAM 策略（换相组无效；ID 99→1、124→0）；可在擦除后返回 BUSY，重发无害；**未在板上验证**；且擦除后需重新标定/导入换相组。`REBOOT` 是复位：未保存设置与 latch 故障消失，需 DISABLED 或 FAULT_LATCHED 下 INHIBIT；可在 FAULT_LATCHED 用来自救；保存失败锁故障时也是恢复路径（UART P1 后保存已不再锁故障）。
- 保存/擦除时 Flash 取指停顿约 40 ms（仿真值；实板未计时），固件挂起生产者、写后重开编码器会话；多圈位置从此重启。保存/擦除后应把位置坐标视为“新会话”，而不是连续历史。

## 4. 数据 / 遥测现实

### 4.1 节拍（不要把 Host 采样率当成固件回路频率）

| 域 | 频率 / 周期 | 说明 |
| --- | --- | --- |
| PWM 载波 | 20 kHz / 50 µs | 中心对齐；TMR1 3750 计数 |
| 快速电流步 | 10 kHz / 100 µs | 奇载波周期；运行驱动时由转换中断执行；编码器也在该中断读；最坏 29.89 µs（2026-12-15，3.3 V 影子计时；真实 12 V 使能未重测） |
| 时隙处理 | 5 kHz / 200 µs | H0 链、参数重建、记录观察；平均 40.1 µs、最大 126.5 µs（同一影子测量） |
| H0 链 | 1 kHz / 1 ms | 快速步驱动时；状态、租约、热、跟随误差、保护、参数导入；不是 2.5 kHz |
| H1（速度/位置外环） | 2.5 kHz / 400 µs | 编码器解码 + 外环；平均 45.4 µs |
| 电压模式标定 | 5 kHz 时隙链 | CAL-2/3/4/7/9 等；H0 仍 1 kHz；CAL-8 位置扫描走快速步；标定期间速度环保持 80 Hz |
| 标定记录环 | 5 kHz / 64 项 | CAL-3/4/7 的内部捕获；不是用户接口 |
| FAST_RECORD | 10 kHz ÷ decimation | 1–255；1 → 100 µs；最多 1024 样本（0.1 s @1，约 26 s @255；capture 镜像 512） |
| 轮询 / 推送 | 约 83 或 160 次/秒；事件下限 18/9 ms | 见 4.2 |

中断占用：锁定空闲约 40%（ID 166，2026-12-14，115200/230400）；快速步影子版约 58–61%（2026-12-15）。真实使能 + 12 V 的 CPU/最坏耗时没有单独量。Host Virtual Motor 的 H0 200 µs / H1 500 µs 是 Host 研究时序，不等于 Board1 的 H1 400 µs。

### 4.2 轮询 vs TELEMETRY_STREAM

- **轮询**：V1 是停等；一问一答。TELEMETRY_READ 请求 20 B + 响应 103 B 线上；实测 115200 约 83 次/秒、230400 约 160 次/秒（锁定、无驱动）；状态读约 7 ms 往返、约 139 次/秒（2026-12-13 旧评，当前固件相近）。`PARAM_READ_BATCH` 最多 32 项/帧；单参数读约 5.2 ms、遥测请求+响应约 10.7 ms 线时（115200）。**不存在 1 kHz 轮询**。
- **推送**：`TELEMETRY_STREAM` 请求 period u16 ms；0 停止；设备把 83 B TELEMETRY_READ body 作为 role 04、type 41 事件推出；事件有独立 u32 序号，每次 STREAM 请求从 0 起；缺口 = 丢失；事件从不重试/重放，不是响应。
- 周期下限 `ceil(2 060 000 / line baud)` ms：115200 → **18 ms**、230400 → **9 ms**；响应回报生效周期。实测 20 ms → 150 事件/3 s 0 丢失、间隔 20.000–20.080 ms；9 ms → 222 事件/2 s 0 丢失。不要默认 20 ms；Host 应显示设备回报的实际周期。
- **请求优先**：任何请求（被接收或拒绝）都让事件暂停 **3 s**；期间事件序号连续、不丢。已知流开着时，首个重复读请求约 40% 撞上正在发送的事件而被丢弃（实测 5/12 次；事件占线约 44%），Host 用 0.1 s 短超时重发，0.13 s 内拿到回复（否则要等 1 s）；其余请求约 25 ms。保存/写入/标定不能盲目重发，仍用长等待并读回状态。
- 新会话（HELLO）或 REBOOT 结束推送；接收环有字节时不推；只推遥测、不能选字段；使能状态下的流影响没有量；只在一个 USB 串口 adapter、短线上验证。事件周期下限与请求暂停是设备规则，Host 不能自己“加快到 1 kHz”。

### 4.3 状态、遥测、有效性与时间

- `STATUS_READ` 30 B；`TELEMETRY_READ` 83 B；`FAULT_READ` 返回同一状态；`LIFECYCLE_READ` 25 B；`CALIBRATE_READ` 93 B；`FAULT_SNAPSHOT_READ` 39 B。TELEMETRY 在状态后追加：d/q 电流（30/34）、输出位置/速度（38/42）、sensor source time（46）、CRC 错误（50）、丢帧（54）、RX overflow/error（58）、validity（62）、d/q 目标（63/67）、tuning revision（71）、转子侧角度/速度（75/79）。
- 状态 flags：bit0 LOCKED、bit1 software-output ack、bit2 fresh sensor、bit3 H0-observed command、bit4 inhibit pending、bit5 RAM dirty、bit6 Fast seen、bit7 sample seen。Safety state：0 BOOT / 1 DISABLED / 2 READY / 3 RUNNING / 4 FAULT_LATCHED；mode：0 CURRENT / 1 VELOCITY / 2 POSITION / 3 IMPEDANCE / 4 CALIBRATION；output action：0 INHIBIT / 1 UPDATE / 2 ZERO_DUTY / 3 ACTIVE_BRAKE（锁定镜像只确认 INHIBIT；UPDATE/ZERO_DUTY/ACTIVE_BRAKE 均被拒）。
- validity bit0 physical applied、bit1 calibrated current valid、bit2 sensor calibrated；**锁定镜像三者与电流字段恒 0**（ID 45 恒 0），功率级镜像在 UPDATE 应用时置 bit0；电流目标也恒 0（没有 UPDATE）。位置/速度保留 H0 消费的 source time，只在 fresh-sensor 置位时有效，且**编码器标定未验证**；温度在无读数时为 NaN。UI 必须用 validity/fresh flags，不得把 0 A、0 target、NaN 当测量。时间：MCU 32 位 µs 单调、允许 0 与回绕，半程内有序；状态/遥测带 sample source time、command source time、publication seq；事件另有自己的序号。Host 应使用设备时间/序号做采样与缺口，不用 host 接收时间冒充采样时间；要显示丢帧、CRC、RX 错误计数。
- 保护位：0 COMMAND_TIMEOUT、1 SAMPLE_TIMEOUT、2 SAMPLE_INVALID、3 FAST_HEARTBEAT、4 FOREGROUND_HEARTBEAT、5 INVALID_STATE、6 WDT、7 FLASH、8 FATAL_RESET_REQUIRED、9 OVER_CURRENT、10 OVER_VOLTAGE、11 UNDER_VOLTAGE、12 OVER_SPEED、13 SUSTAINED_CURRENT、14 STALL、15 TRACKING_DIVERGENCE、16 DRIVER_FAULT、17 OVER_TEMPERATURE_FET、18 OVER_TEMPERATURE_MOTOR、19 OVERLOAD。
- `FAULT_CLEAR` 只对 COMMAND_TIMEOUT、motor-protection 原因（9–15、17–19）与 DRIVER_FAULT(16) 进行条件重检后清除；其他 mask 回 BAD_STATE（通常需要 REBOOT/断电）。恢复后回 DISABLED、清除旧命令/采样有效性、清快照；清除结果可查。`FAULT_SNAPSHOT_READ` 记录首次保护跳闸的测量（模式、故障位、H0 时间、速度/参考、id/iq/q ref、最大相电流、VBUS）；DRIVER_FAULT 无快照。
- 热保护：I²t 用 ID 96 额定电流与 ID 135 τ（默认 30 s；0 关）；θ≥1 把电流向量上限折回额定，θ≥1.25 latch OVERLOAD(19)，ID 136/137 读 θ 与有效上限。NTC 代码就绪但 **Board1 没有通道**：ID 138/141 默认关，开了却没有读数会降额到零并 trip；ID 119/147 读数为 NaN；10 min soak 无温度读数，不是热测试。

### 4.4 FAST_RECORD（REC-01）

- 0x58 单次记录：decimation 1–255，0 停止并清除；0x59 读取，每块最多 30 样本（d/q i16，1/2048 A，满量程 16 A；raw encoder code u16），读时报告 state 0/1/2、decimation、samples kept、offset/count。允许记录中读取；offset 越界 `INVALID_ARGUMENT`。
- 首个运行中的快速步即首样本；每 decimation 步一个；100 µs @1，最长约 26 s @255；1024 样本（6 KiB；capture 镜像 512）；只有写了比较值的步才入样。锁定镜像/未驱动时为空；CAL-8/9 会用 bins 覆盖记录工作区，标定期间不可靠。
- 单次、会覆盖旧记录；Host 等待时仍需维持 SETPOINT 以保住租约；`fast-record` CLI 有 `--hold-setpoint`。d 轴阶跃对自由转子安全；q 轴阶跃会加速转子。没有触发前采样、没有逐样本时间戳（时间=样本序号×步长）。

### 4.5 输出坐标、齿轮与零点

- Host 位置/速度为**输出端**：SETPOINT 的 velocity/position、TELEMETRY 38/42、ID 3 位置 cap、ID 124 零点；Runtime 限值/保护/快照仍为**转子端**（ID 72、98、115、ID 73 等）。公式：output position = rotor position / gear ratio − zero offset；output velocity = rotor velocity / gear ratio。`gear-ratio`（ID 99）是“转子圈/输出圈”，默认 1；`output-zero`（ID 124）默认 0。速度目标 × gear 必须 ≤ ID 72；MIT P_MAX × gear ≤ Runtime 1024 rad 转子范围，V_MAX × gear 在速度限内；CANSimple 用 turn / turn/s / N·m；UART 用 rad / rad/s；MIT 用 rad / rad/s / N·m。位置模式无位置积分器，靠速度积分消稳态误差；速度/位置轨迹整形由 ID 106/107 决定（均 0 不整形）。
- Board1 UART **没有** Host Control Plane 的位置软限位/跟随误差那组参数（`0x100B…0x1013` 属 Host 控制面）；板级只有 ID 3 位置 cap、ID 72 速度限、ID 118 跟踪发散保护和 ID 73/112–117 保护阈值。UI 不要把 Host 软限位开关画成设备能力。
- 单圈绝对编码器：重新初始化（标定、COMMUTATION_WRITE、CONFIG_ERASE、重启）会把转子位置重置到单圈角；保存的零点只在**一个转子圈内**（2π/gear 输出 rad）让断电后的输出位置一致。多圈输出位置不是持久机器坐标；Host 必须处理坐标重置，不能把“坐标跳变”当成故障或把多圈绝对值当可靠。
- `SET_ZERO`（0x54）只在 DISABLED+INHIBIT、fresh sensor、非标定运行中可用；把当前输出位置变为 0 并写 ID 124；PARAM_SAVE 才持久化；CONFIG_ERASE 恢复 99→1、124→0。COMMUTATION_WRITE 导入极对 1–64、方向 ±1、offset [0,2π]（来源 HOST），不驱动；实测零点仍取本板自动零点。两个命令都只有 SIL/协议证据，未上板。

### 4.6 租约、命令、回执与未知结果

- 命令租约 ID 74 默认 **2500 µs**，范围 2500–500000；UART 一帧 setpoint 在 115200 约 2.5 ms、230400 约 1.3 ms——默认租约下**无法**稳定流控；Host 必须显式提高并显示生效值。台架脚本用 0.1 s；租约越长，Host 消失后关断越慢。租约到期锁 COMMAND_TIMEOUT 并 INHIBIT；不自动恢复。
- SETPOINT 被接受 = 已发布并带 publication u32；`ACCEPTED` 不等于 H0 应用、更不等于物理输出；撞上控制步更新回 BUSY 且不发布，Host 重发。STATUS 的 command source time / publication seq 与“H0-observed command”位用于证明 H0 看见；锁定镜像 physical applied 恒 false，没有逐次 setpoint 回执。载荷：CURRENT 9 B（mode + d/q）；VELOCITY/POSITION 5 B（mode + 单参考）；IMPEDANCE 21 B（mode + p/v/kp/kd/torque，输出端）；参考必须匹配当前 Runtime mode；默认 CURRENT；IMPEDANCE 以 τ = Kp(p−p_meas)+Kd(v−v_meas)+τ_ff 经 gear/Kt 换算到 q 电流，需 flux/Kt；锁定镜像可切模式但不产生物理输出。
- ARM/START/SET_MODE：`ACCEPTED` + lifecycle request u32；用 `LIFECYCLE_READ`（25 B）按 request identity 匹配 receipt（NONE/PENDING/APPLIED/REJECTED/CANCELLED）与 action/mode；H0 在 boot/STOP 后要有 fresh sensing 才接受 ARM/START，REJECTED 后可短等重试；pending STOP 或 latched fault 会取消请求；H0 时间与 Runtime result 说明拒绝。SET_MODE 仅 DISABLED + INHIBIT；ARM/START 还叠加锁与换相/速度增益 gate；Board1 **无出厂速度增益**，`velocity-kp=0` 时 VELOCITY/POSITION 的 ARM/START 与 CAL-8 回 `NOT_CALIBRATED`（由 CAL-7、写 model-inertia 或 Host 设定）。H0 处理后的 motion session 可用来区分会话。
- 整定（ID 64–74 等）：所有参数写都要求 DISABLED + INHIBIT + 无 pending stop；整定写入返回 ACCEPTED + 请求值（立即 RW 参数返回 APPLIED + 更新后的 typed 参数），H0 在下一个周期、仍为 DISABLED 且 INHIBIT 时应用；ID 61 receipt、ID 60 revision、ID 62 request identity；pending 时再写 BUSY。写 80–82/104 在 Rs/Ld/Lq 全设时重算 64–67（拒绝时 INVALID_ARGUMENT 且不改变）；83/85/104/108 重推 69–71（需 flux/J；拒绝时 INVALID_ARGUMENT 且不改变）；68 只能降低、不能超过 boot 值；97/98 会收紧 68/73/72；108 高于 min(100, 104/5) 拒绝；69–71 可手动覆盖直到下次推导；降低 ID 73 会把 ID 2 一起压低且不自动回升。永远不要把“写入接受”当成“已应用”，要等 receipt/revision 或读回。
- STOP：先撤销 reference，再请求 H0 确认 INHIBIT；`ACCEPTED` 只代表受理；用状态 `inhibit pending`/action/output ack/fresh 等确认。软件 ack 不证明物理桥臂已切换。STOP 需要当前 session 与更新序号（M4 放宽未做）；Host 重启后应先 HELLO（新 session 会撤销旧命令），不能直接裸发 STOP。
- 未知结果：丢回复的写可能已经执行，读回状态；CONFIG_ERASE 可能在擦除后回 BUSY，重发无害；调参 pending/丢失后用 ID 61/62 对账；FAULT_CLEAR 的结果在状态/恢复结果里；ARM/START 用 LIFECYCLE_READ 匹配。不要因超时自动重发不可重复的操作（保存/擦除/标定/启动），先对账。
- 重连/新会话：HELLO 用新 sequence 打开新 volatile session，撤销旧 Runtime 命令；session 是 boot-local 计数器，复位后可能重复，没有启动计数/认证（CRC/session 不是身份认证）。重连不自动恢复运动；必须显式重新 ARM/START；不要自动续跑。新 HELLO 也结束 TELEMETRY_STREAM。

## 5. 对 Gen2 设计的含义

### 5.1 Host 绝不能误导的事实

1. 不能把 `ACCEPTED`/`APPLIED`/“已发布”显示成“已使能/已输出”；physical applied 在锁定镜像永远 false；ARM/START 与 CALIBRATE_START 的锁定拒绝必须醒目。
2. 不能把锁定镜像的 0 A、0 target、0 validity 当测量；不能把位置/速度显示成“已标定”。
3. 不能把“保存成功/已恢复”说成“对当前电机验证过”；无电机身份，换电机/移动编码器需重标定/擦除；CURRENT 错零位可反转转矩且无检测规则。
4. 不能把 CAL-8“扫描跑完”或“表被拒”说成校准成功；不能承诺 CAL-9/CAN/NTC/带载/热/波形已有板级验证。
5. 不能把轮询/推送显示成 1 kHz；不能把 Host 接收时间当采样时间；缺口、丢帧、CRC、RX 错误必须可见；事件流不是保证送达。
6. 不能把 Host Virtual Motor、FCAL 校准/复用/可达性、控制调参研究当成 Board1 证据或可写入设备的配置；两套参数 ID、两套存储、两套时序。
7. 不能让用户以为“停止已确认”；STOP/ABORT 的 ACCEPTED 只表示受理；要靠 INHIBIT 确认、状态位与 fresh sensor；软件 ack 不等于物理桥臂已关断。
8. 不能自动续跑/自动重连使能/自动清故障；新 HELLO 撤销旧命令；FAULT_CLEAR 只覆盖有限原因，其余需要 REBOOT/断电；清故障后仍需重新 ARM/START。
9. 不能默认 2.5 ms 租约能串口流控；必须显式选择并显示租约与“Host 失联后多久关断”；长租约要提示更慢停车。
10. 不能把输出位置当持久多圈机器坐标；重初始化/保存/擦除/重启会重置单圈角与多圈计数；单圈零点只在 2π/gear 内一致。
11. 不能让用户把 CONFIG_ERASE 当普通“恢复默认”；在锁定板上它会清掉标定且使驱动类重标定不可用；删除/擦除要有二次确认与后果说明。也不能承诺固件升级/OTA、CAN、IMPEDANCE、带载发热性能或“后续固件马上支持”：镜像余量 272 B、无 OTA、多项仅 SIL。

### 5.2 必须显著呈现（设计含义，不是布局）

- **分层状态**：连接/session → safety state/mode → 输出许可（锁定 vs 功率级）→ 命令受理/ H0 回执 → 物理应用；不要把四层合成一个“已连接/运行中”灯。
- **来源与证据等级**：物理设备 / Board1 SIL / Host Virtual Motor / Mock / 研究结果必须显式区分；每条“已上板”结论带日期与条件（空载裸转子、锁定无驱动、仅 d 轴等）。
- **门禁与未满足原因**：输出锁、换相组有效、本上电 ADC 零点、DISABLED+INHIBIT、轴静止；CAL-8 另需速度增益 >0，CAL-9 另需 ≥2 极对（代码）；原因要能指向解决位置。
- **物理运动与自主性**：校准阶段表逐项标“是否驱动/是否转动/是否可能高速/行程限制”；上位机掉线不会立即停；断电是唯一立即停止；锁定板不能驱动校准。
- **结果诚实**：CAL-8 被拒/不一致、CAL-9 未上板、CAL-8 无有效表、CAL-7 不会在 bandwidth=0 时自动推导、60 Hz 手动增益与 36 次残余、速度读数噪声；这些应成为正常状态，而不是隐藏错误。
- **保存/恢复与当前有效值**：dirty、store state/seq、restore 与 verified 的区别、无电机身份、擦除后果、保存/重启对编码器/多圈的影响、保存/擦除后需要重新建立坐标；读取板上的 lease、位置 cap、限值、增益、带宽、cogging/LUT 状态，不用旧默认 0.18/1.4/4 假设当前状态。
- **时间与缺口**：设备时间、事件序号、source time、发布序号、fresh/seen 标志、丢帧/CRC/RX 计数；采样率按设备周期/实际事件间隔显示。

### 5.3 Falcon 侧陈旧 / 危险处（必须修订）

| 位置 | 问题 | 处理 |
| --- | --- | --- |
| `docs/architecture/device-compatibility.md`、`docs/status.md`、`docs/research/architecture-research.md`、`apps/frontend/README.md` | 整份固定在 f93e47a（2026-11-26）：116 B 帧、仅轮询/流不支持、115200 固定、Board1 校准受限、94 Hz 理论估算；无指纹/批量/REBOOT/FAST_RECORD；status 称上游未复核、README 仍写 113/0.1.0 | 以本审计 + f528d65 新基线替代；保留“版本兼容验收”方法；历史估算与探索标注“历史”，不得继续作为实现事实 |
| `apps/frontend/CONTRACT.md` | identity 写死 firmware 0.1.0、无指纹、provenance f93e47a；Mock 接受 ARM 的语义易被误用 | 改为读 capability/status；锁定镜像不得演练“接受 ARM”；新增指纹与证据等级 |
| `docs/product/design-01c2/device-research.md` | 9 B capability、63+64+128、仅轮询、115200 固定、无指纹；把存储/校准入口写死为旧能力 | 按新 capability 位与 13 B 帧重写；补 FAST_RECORD/批量/推送/REBOOT/COMMUTATION_WRITE；区分锁定与功率级 |
| `docs/product/design-01c2/calibration-research.md` | 阶段物理行为/顺序不全：CAL-8 写成恒速扫一转、CAL-9 “同前”；“全部结果全有或全无”；未写 CAL-9→CAL-8、速度增益前提、CAL-8 被拒、自主运行/掉线、擦除后果、保存/恢复 | 以 §3 重写；把 CAL-8/9 标为实验/未验证；补 preconditions/committed bits/abort 语义 |
| `docs/product/design-01c2/ia-research.md`、`docs/product/design-system.md`、`docs/product/design-01c2/README.md` | 113 项/7 组计数、固定组树与 schema 断言；参数面板以旧 schema 为准；探索稿仍带 0.1.0/旧能力 | 改为 122 项 + JSON group；保留语义不变量，重算计数；参数表全量导入需用新生成表；历史探索稿标注“历史” |
| `docs/product/design-01c1/README.md`、`docs/engineering/workflow.md` | “设备轮询 1 kHz”和 1 kHz 合成基准被混用（后者明确是 Host 压测） | 明确区分 Host 合成基准（D01…D05）与设备采样（83/160 Hz、18/9 ms、FAST_RECORD） |
| Hollow-Gimbal `docs/servo/quickstart.md` | 仍称 UART V1 不支持 IMPEDANCE/通用模式切换；Board1 ARM/START 锁定未区分功率级镜像 | 标为 Host Servo 文档；UART 已支持 mode 3/SET_MODE；补功率级例外 |
| Hollow-Gimbal `docs/control-plane/*`（如 config-diagnostics） | Host 控制面（FCFG 1 / 0x1001+ / 256 B 槽 / 运动软限位/跟随误差）与 Board1 FBP1/UART 参数是两套；文中“Board1 未接双槽后端”易误解 | UI/契约明确两套 ID/存储/能力；不要把 Host 运动保护当 Board1 能力 |
| Hollow-Gimbal `docs/servo/host-control-quality-v1.md`、`firmware/at32f415/README.md` 体积段 | Host 质量基线 130 Hz 与 Board1 现行 150 Hz/板级 60 Hz 混读；README 体积值仍是 2026-12-12 | 注明 Host vs Board；体积以 2026-12-16 证据与 FirmwareSight 为准 |
| Hollow-Gimbal `protocol/README.md` CAL-2/CAL-5 段 | 写“两电周期”与代码/README/板级“一整圈机械行程（7 对极约 28 s）”不一致；CAL-5 段写 200 µs，代码用 100 µs；CAL-8 可忽略门槛仍是 10 mA/1% | 以代码/固件 README/板级为准；更新协议文档 |

### 5.4 高价值 Host 能力/工作流（8–12 项，按诚实边界排序）

| # | 能力/工作流 | 现在是否可做 | 诚实边界 / 建议 |
| ---: | --- | --- | --- |
| 1 | 连接、身份与锁定诊断（HELLO/CAPABILITY/STATUS；波特率 auto；指纹比对） | **现在**（板级 H） | 显示 protocol/version/fingerprint/lock/physical modes；无认证；无启动计数；重连检测只靠 session 不可靠 |
| 2 | 实时监视（轮询/推送、设备时间、fresh/validity、丢帧/CRC/RX） | **现在**（板级 H，锁定/无驱动） | 不可显示 1 kHz；推送是 best-effort，首请求撞车；使能下流未测；按实际周期/缺口展示 |
| 3 | 参数与配置工作台（122 项、动态范围、批量读、dirty、保存、回执） | **现在**（读/写/保存 H；erase S） | 不搬 7 组/113；不把 tuning ACCEPTED 当 applied；动态边界以设备回应为准；保存≠验证 |
| 4 | 安全生命周期与租约：使能/停止/故障清除/重启/重连 | **现在**（H 部分：超时/超速/保存/重启） | 锁定镜像不能使能；STOP 需确认 INHIBIT；FAULT_CLEAR 范围有限；清故障后重新 ARM；重连不续跑 |
| 5 | 电流/速度/位置整定（模型、带宽、推导/手动、回执、保存） | **现在**（速度/位置 H；d 轴电流 H；IMPEDANCE S） | 当前 60 Hz 手动、bandwidth 0；CAL-7 不自动推导；Host 研究值不可直搬；36 次残余/低速噪声需说明 |
| 6 | 校准向导（mask、物理动作、依赖、进度、committed bits、中止） | **现在**（CAL-1/2/3/4/5/7 H；CAL-8/9 实验） | CAL-8 当前被拒、CAL-9 未上板；先 CAL-9 后 CAL-8；上位机掉线不立即停；断电才即时停 |
| 7 | 电机更换/换相组导入/输出零点/齿轮/基线（profile、COMMUTATION_WRITE、SET_ZERO、保存） | **部分**（参数/保存 H；profile 部分 H；导入/零点 S；P1） | 无电机身份；换电机需重标定；锁定板擦除后不能驱动校准；单圈坐标/多圈重置 |
| 8 | 快速电流捕获（FAST_RECORD；decimation、分段读、hold setpoint） | **现在**（板级 H 2026-12-15） | 单次 1024 样本、0.1–26 s；无触发/无逐样本时间戳；锁定为空；等待时保持租约；q 阶跃会加速 |
| 9 | 故障诊断与保护快照（bits、快照、阈值；清除/重启决策） | **现在读取**（超时/超速 H；其余 S） | 保护规则/快照多未上板；NTC 无通道；I²t 不是温度；不要用“过流已保护”做已证明承诺 |
| 10 | 存储管理与恢复（store state/seq、dirty、save/erase/reboot） | **现在**（save/reboot/restore H；erase S；P1 补 erase 板级） | 擦除未上板；擦除清标定/增益/零点；保存/擦除重置编码器/多圈；无电机身份 |
| 11 | CAN / MIT 配置与调试（node/bitrate/protocol/MIT 范围/链接状态） | **P1/未来**（仅 S） | 未上板、需第二节点与终端；与 UART 共用一个控制状态、最后命令胜；CANSimple 命令无回执（Get/SDO 有响应）、拒绝只计数；MIT 需 ≥400 Hz 或提高租约 |
| 12 | Host Virtual Motor / 研究模式（虚拟设备、FCAL 校准/复用/可达性、控制调参研究） | **CLI 现在可跑；产品化 P1** | 只作 Host 研究/预演；不能当设备证据或写进 Board1；`physical_applied=false`；`PHYSICAL_CALIBRATION_NOT_VERIFIED`；参数/存储/时序与 Board1 不同 |

未列为“现在可做”的：固件升级/OTA（N）；Host 对 Board1 的固件写入/刷写（N/需外部 DAP-Link）；CAN 多机（未验证）；带载/发热/精度/死区波形（未验证）；连续 1 kHz 波形/记录（N；只有 83/160 Hz 轮询/推送与单次 FAST_RECORD）。

## 6. 来源台账与未知/冲突

### 6.1 核查来源

- Git：HEAD `f528d65`、main `f084b19`、3 个新提交 `dfed8c3`/`1683a3e`/`f528d65`；关键历史 `f084b19`（+6,160 B RAM 接受）、`1b8785c`（CAL-8 补跑记录）、`f4a191f`（CAL-8 首跑）、`d68b4df`/`6de9061`/`ce83bee`/`da08930`/`5916f13`（CAL-8 修复与台架脚本）、`85ffe47`/`373862e`（FAST_RECORD 与记录修正）、`9ecfb32`（快速步重叠）、`f19d933`（UART P1/P2）、`cba0596`（UART P0/REBOOT）、`a844288`（无出厂速度增益）、`516b101`/`14bb905`/`1c14533`（Board1 闭环修复）。
- Hollow-Gimbal 文件：`README.md`、`AGENTS.md`、`docs/parameters.md`、`firmware/at32f415/parameters.json`、`protocol/messages.json`、`protocol/README.md`、`firmware/at32f415/README.md`、`firmware/at32f415/include/{foc_version.h,foc_board.h,foc_board_fast.h,foc_parameter_table.h}`、`firmware/at32f415/src/{foc_serial.c,foc_board_calibrate.c,foc_board_profile.c,foc_board.c}`、`firmwaresight.toml`、`docs/superpowers/plans/2026-12-14-next-steps.md`、`docs/servo/{quickstart,host-control-quality-v1,sdk-packaging}.md`、`docs/control-plane/{quickstart,config-store,config-diagnostics,motion-protection}.md`、`tools/falconfoc-cli/{README.md,control_tuning.py}`、`scripts/board/closed_loop.py`、`docs/governance/Themis_工程维护日志.md` 最新条目。
- Hollow-Gimbal 证据：`2026-12-09-board1-bench-01`、`2026-12-12-board1-first-power-up-checklist`、`2026-12-13-board1-closed-loop-checklist`、`2026-12-13-uart-v1-protocol-review`、`2026-12-14-uart-p1-board`、`2026-12-14-uart-p2-baud-board`、`2026-12-14-uart-p2-stream-board`、`2026-12-15-board1-current-record`、`2026-12-15-board1-powered-measurements`、`2026-12-15-board1-cogging-checklist`、`2026-12-15-perf-fast-step-budget`、`2026-12-15-static-encoder-noise`、`2026-12-16-board1-speed-loop-checklist`、`2026-11-16-next-control-tuning-01`；以及 `protocol/tests`/SIL 场景说明。
- Falcon Studio 文件：`docs/architecture/device-compatibility.md`、`docs/status.md`、`apps/frontend/CONTRACT.md`、`apps/frontend/README.md`、`docs/product/design-01c2/{device-research,calibration-research,ia-research,README}.md`、`docs/product/design-01c1/README.md`、`docs/product/design-system.md`、`docs/research/architecture-research.md`、`docs/engineering/workflow.md`。

### 6.2 未知、冲突与移动目标

- **移动目标**：Hollow-Gimbal 正在被修改；本审计锚定 2026-12-16 06:53 -08:00 的 `f528d65`、clean 工作树。若 HEAD 前进，先 diff `parameters.json`/`messages.json`/版本与证据再更新本文件；不要用早期“未提交”口头状态。
- **CAL-8/9 与 CAL 验证缺口**：CAL-8 当前学法在板载空载 2804 上不可用、新学法未定；CAL-9 从未上板；齿槽/编码器补偿无板级有效结果，表/LUT 的保存/恢复也未证明。CAL-3/4/5、CAL-7 仅 2026-12-13 验证；12-15/16 改动后未重跑。校准精度未用万用表/LCR/扭矩传感器交叉验证；Lq 噪声约 −8%；磁铁偏心限制高极对；CURRENT 错零位无保护可检。
- **保护/安全与时序**：除 COMMAND_TIMEOUT 与 OVER_SPEED 外无板级故障证据；其余跳闸仅 SIL；NTC 无硬件通道；I²t 不是温度；10 分钟 soak 无温度读数；硬件安全门禁（Break/nFAULT/nSLEEP/R7/看门狗）未证明；锁定是软件锁。快速步 29.89 µs、占用 58–61% 是 3.3 V 无驱动影子测量；真实 12 V 使能、写比较值、带噪声的 CPU/最坏耗时未测；无 1 小时长稳；fwinteg 在 12-16 未跑。
- **协议边界与未上板命令**：锁定镜像对 mask 4（仅 ADC 零点）是否应接受，协议表写“锁定镜像 OUTPUT_LOCKED”与代码例外不一致；协议 README 的 CAL-2 “两电周期”、CAL-5 “200 µs”、CAL-8 可忽略门槛（10 mA/1% vs 代码 3 mA/0.3%）、CAL-9 速度增益前提（协议“同 CAL-8” vs 代码不查）与代码/板级不一致。CONFIG_ERASE、COMMUTATION_WRITE、SET_ZERO、COGGING_READ、ENCODER_LUT_READ、FAULT_SNAPSHOT_READ 无板级证据；使能下的 TELEMETRY_STREAM、230400、长线/其他 adapter 未测；CAN/MIT 未上板。Host 应以实际结果/板级为准。
- **版本不可识别代码**：2.0.0 + 指纹不区分 12-14 与 12-16 固件（速度滤波改动未 bump 版本）；不能仅凭 UART 判断运行的是哪次调参对应的固件；需外部记录 commit/镜像。
- **存储**：擦除未上板；保存/擦除后编码器会话/多圈重置；无电机身份；ID 51 是恢复而非验证；锁定板擦除后无法驱动校准；FBP1 与 Host FCFG 不可混淆。
- **Host 研究不可迁移**：Host Virtual Motor（4 对极、0.6 Ω、1.2/1.5 mH、0.025 Wb、H0 200 µs/H1 500 µs、平均模型）与 Board1（7 对极、3.1–3.26 Ω、0.9/1.3–1.5 mH、0.0033 Wb、H0 1 kHz/H1 2.5 kHz、真实桥臂）差异大；控制调参研究 `IMPROVEMENT_CONFIRMED` 仅 Host，Current reverse 仍 FAIL；不要写入 Board1 或声称板级收益。
- **旧文档与原始数据**：Falcon 侧多处仍把 113/0.1.0/1 kHz/仅轮询/旧能力写成现状；Hollow-Gimbal 的 servo/control-plane 文档含 Host 专属与过时陈述；应先建立新基线再设计。台架原始日志多数在作者本机 `build/…`、不入库；本审计只能依据入库证据摘要与维护日志，复现/独立复核需原始文件。
