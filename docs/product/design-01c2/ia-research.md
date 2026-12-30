# DESIGN-01C2 · 产品形态与信息架构调研(IA Round)

状态：**2026-11-28 调研简报(待讨论,非批准文档)**。背景:负责人对六工作区划分提出疑问("波形/整定/校准/诊断相互耦合,为什么要分这么多页?"),并在 grill 中回答:①使用频率最高的是调参看波形;②调参时同时盯曲线稳定性与协议完整性(丢包);③认为改与看不应分离;④校准入口的安全隔离拿不定。本简报提供证据基础,供 IA 讨论收敛;不修改 PRD/design-brief/DESIGN.md。证据等级沿用[研究归档说明](../../research/README.md)。

## 0. 调研问题

1. 电机上位机的顶层应该分几个视图?划分依据是什么?
2. 波形与整定的关系(合 vs 分)在行业里如何安排?
3. 校准、诊断、记录各自的行业形态是什么?
4. 指定参考项目(cyberbeast0829/robot_mc、motorbridge-studio)如何安排?

## 1. 证据

### 1.1 指定参考项目(S 级,固定提交克隆分析)

**robot_mc**(cyberbeast0829,@ 3f7abc0,2026-11-27):FOC 固件(mini-cheetah 移植,N32H473,40 kHz),CAN 为主 + USB CDC。**上位机是 CLI**(`rmc`,PyPI:odrivetool 风格交互 shell,`tree/get/set/call/probe` + tab 补全),**尚无 GUI**。其[用户手册](https://github.com/cyberbeast0829/robot_mc/blob/main/docs/USER.md)章节即任务清单:连接 → 读写参数 → 保存(状态码/prefs_sequence)→ 动作与模式(力矩/速度/位置/轨迹/保护限幅)→ **标定**(四阶段自动 ~30 s:相序极对数→编码器零位+128 点 LUT→R/Ld/Lq→磁链 Kt;前置检查、进度打印、失败不写 flash、`pre_calibrated` 门控电机模式)→ 备份恢复 → OTA 升级。

**motorbridge-studio**(motorbridge,@ 7ae5119,2026-11-03;cyberbeast0829 fork 在 motorbridge 栈上加 CyberBeast vendor):React web UI。源码 IA:**三页平铺**(通用模式/机械臂模式/仿真)——顶栏按钮切换,无侧栏无树;通用页=单列堆叠区块(连接面板 → 扫描工作区 → 电机卡片 MotorCards/MotorDetailPanel → StateLogsPanel[最新 WS 状态+事件日志]);参数以 ParamTable/ParamManager 按 vendor 目录呈现;**没有波形绘图组件**。robot_mc 的 GUI 能力实际由该 studio 承担(经 ws_gateway)。

→ **两个参考项目互补而各有缺口**:robot_mc 有 CLI 纵深+完整任务文档但无 GUI;studio 有 GUI 但无遥测/波形。Falcon Studio 的定位(控制+专业遥测一体的工程工作站)恰好是两者都未覆盖的组合——这也解释了为什么它们不能直接当作 IA 答案。

### 1.2 竞品截图 IA(D 级:单一截图、版本未核;`refs/` 本地存在不入库)

| 工具 | 顶层导航 | 参数在哪 | 校准在哪 | 诊断在哪 | 记录/导出在哪 |
| --- | --- | --- | --- | --- | --- |
| VESC Tool | 左功能树(Welcome&Wizards/Connection/Firmware/Motor Settings[General\|FOC\|PID\|Experiments\|Comparison]/AppSettings/CAN Devices)+**底部全局命令条** | Motor Settings 子页签;参数行内 4 钮(读/写/默认/帮助) | Wizards 菜单向导 | Terminal 页、右栏 RT 入口 | Data Analysis 页(右栏图标) |
| ODrive Web GUI | 顶 4 页签 Configuration/Dashboard/Inspector/Docs | **Dashboard 设备卡内嵌 Tuning Parameters**(增益/限幅+Save Configuration);全量表在 Configuration(未截图) | Configuration 内(未截图,推断) | Inspector 页签;底部 STOP+设备胶囊 | 波形下载按钮 |
| 调试助手 | 顶 4 页签 串口/参数设置/校准/调试 + 左全局列 | 参数设置页 + 调试页右栏控制参数(五行输入+滑条) | **独立页签**+左栏校准开关 | CAN 数据映射卡+底栏 RX/TX 计数 | 底栏保存数据 |
| CubeMars | 顶 5 页签 Serial port/Set parameters/Calibrate/Test/Parse + 左全局列 | 同上 | **独立页签**+左栏 Calibrate 开关 | CAN Data 原始十六进制+发送 | 底栏 Save Data |
| DaMiao | **单页无页签** | 无参数表(仅 MIT 控制量) | 未见于截图 | 无(仅状态) | 每轨 Export Data |
| 老 ODrive(GTK) | 3 页签 Control/Odrive config/Axis0 config | config 页签 | **Control 页状态机按钮**(Motor Calibration/Encoder Index/Offset) | 无独立 | 无 |
| SimpleFOC | 单页堆叠 | 底部三列:PID 配置+设备设置(Set P/I/D 钮) | 无(依赖固件 CLI) | 命令行 CLI 同屏 | 无 |
| Three Phase GUI | 顶任务页签 Current Loop/Motor Characteristics/Speed Loop/Active Braking | 整定任务页内(Kp/Ki/R/L) | 任务页签即校准相关配置 | **右常驻面板 Controls\|Faults(红点)\|Charts\|Logs** | EEPROM Controls |
| ST Motor Pilot | 顶条(Board Connection+**Graph & Record 含 CSV 路径**)+4 页签 Application/Registers/Logs/Terminal | Registers 页签 | Application 内 Advanced Configuration | **Logs/Terminal 页签**+Application 内错误清单+Ack Faults | 顶条录制红点+CSV 路径 |
| Ray Studio | 双栏工作台 | 控制表(Target/Vmax 行内) | Set Zero & Save 按钮 | Status/Fault 表格列 | 无(顶栏 Running/Shutdown/Emergency Stop) |
| VOFA+ | 左配置栏 | 无(通用数据工具) | 无 | **底部原始 Hex 同屏**(Rx/Tx 发送) | 通道数据条/缓冲统计 |
| PlotJuggler | 数据源+信号树+自由多图+回放条 | 无 | 无 | 无 | 回放/布局文件 |
| motorbridge-studio | 3 页平铺(通用/机械臂/仿真),单列堆叠 | ParamTable(按 vendor) | robot_mc 走 CLI;studio 无 | StateLogsPanel(状态+事件日志) | 无 |

### 1.3 横向模式(M1–M7)

- **M1 改看一体是整定循环的主导形态**(ODrive Dashboard、老 ODrive、DaMiao、SimpleFOC、Three Phase):参数与曲线同屏是多数派,不是我们的发明。
- **M2 页面分离出现在"配置面长大"时,分离的是"任务回路 vs 配置面",不是"看 vs 改"**:VESC 把数百项配置放 Motor Settings 树而把波形放 RT Data;CubeMars/调试助手在配置长大后拆出"参数设置/校准"页签。单页形态(DaMiao)只在配置面很小的工具里成立。
- **M3 诊断优先是"面板",独立页只属于工作站级工具**:底部 Hex(VOFA+)、CAN 数据卡(调试助手)、错误清单+Ack(ST)、Faults+Logs 右栏(Three Phase)都是嵌入式面板;独立页(VESC Terminal、ST Logs/Terminal、ODrive Inspector)只在功能树级工具出现。
- **M4 校准从不是常驻工作区**:向导(VESC Wizards)、页签(CubeMars)、左栏开关(CubeMars)、状态机按钮(老 ODrive)、固件自动多阶段+进度+门控(robot_mc、FalconFOC CAL-1..9)。它是**被调用的任务**,不是驻留的页面。
- **M5 记录管理页只在数据工具类存在**:单设备电机工具=观测点上的录制按钮+导出(ST 顶条 CSV 路径、DaMiao 每轨 Export、底栏 Save Data);浏览/回放历史文件是 PlotJuggler/Serial Studio/VESC Data Analysis 这类数据工具的事。
- **M6 全局常驻三件套=STOP+连接状态+设备选择**:VESC 底部命令条每页都有(含 STOP);ODrive 底部 STOP+设备胶囊;Ray 顶栏 Emergency Stop。与体验规范"STOP 常驻"一致,已在 C1 落地。
- **M7 写/存/读回的事务拆分与 UI 形态无关地存在**:robot_mc(保存状态码/prefs_sequence)、FalconFOC(DISABLED+INHIBIT、H0 回执、修订号)、SitoDrive(RAM/Flash)——所有成熟实现都把"写参数/保存/读回"拆成独立动作与状态(与 [UI/UX 调研 §3](../../research/ui-ux-research.md) 的 HighTorque/SitoDrive 启发一致)。

## 2. 对照负责人的 grill 答案

| 答案 | 证据回应 |
| --- | --- |
| ① 频率最高 = 调参看波形 | 支持"波形+整定合一工作台"(M1) |
| ② 调参时同时盯曲线+协议完整性/丢包 | 诊断信息必须在整定现场可见 → 状态栏/数据条常驻(C1 已落地),而不是切到诊断页(M3) |
| ③ 改与看不应分离 | 与 M1 一致;分离只应发生在配置面长大时(M2)——即全量 113 项参数表,而非命令参数 |
| ④ 校准入口拿不定 | M4 行业答案:校准=被调用的向导任务(前置→阶段→结果→保存),不是常驻工作区;物理风险由固件门禁+确认流程承担,物理验收独立(BETA BLOCKED 不变) |

## 3. 产品形态方案(供讨论,非决定)

**方案 A · 维持六工作区**(现 design-brief §1 提案):设备/波形/整定/校准/记录/诊断。优点:与 PRD 需求 ID 一一对应、认知简单。缺点:与 M1 冲突(波形/整定拆开违反改看一体);三个低频任务占一级入口(M3/M4/M5 均不支持);六页签宽度与命名成本(中文可容纳,但每页内容量不均——波形页已收敛而校准/记录内容很薄)。

**方案 B · 工作台 + 任务入口(本简报推荐)**:顶层级收敛为 **工作台 / 设备 / 校准 / (诊断) / (记录)**,其中:
- **工作台 = 波形+整定合一**(ODrive Dashboard 形态):左设备卡(模式/命令下发/**常用整定参数卡** ~10 项:电流环增益、速度环增益、限幅)+ 三轨波形 + 数据条;全量参数表经工作台一键打开(分屏/抽屉形态待定,见 §4-2)——对应 M2 的"配置面"分离。
- **校准 = 被调用的向导**(入口在设备页或全局),前置条件→阶段进度→结果质量→显式保存;失败诊断。不占常驻页签(M4)。
- **诊断**:P0 以常驻面板+状态栏/数据条承担(负责人答②的现场可见性);事件/日志/原始帧面板可从状态栏展开;独立诊断页降级为 P1 或工作站级扩展(M3)。
- **记录**:录制按钮+状态(C1 已落地)、回放复用只读 Scope(design-brief 已定);记录管理列表降级为面板或 P1(M5)。
- 设备页保留:首次连接/身份/固件/能力(DEV-01/02),校准向导从设备页发起。

**方案 C · 单页全功能**(DaMiao/调试助手形态):已被我们自己的 C1 历史否决(拥挤违反"留白克制";113 项参数+校准+固件放不下一屏;PAR-02 事务语义需要专门面)。

与 design-brief §1 的关系:§1 自身声明"此为导航提案,不删除任何 PRD 需求"。方案 B 是在同一框架内的**证据修正**:所有需求 ID(PAR/CAL/REC/DIA/…)仍有落点,只是入口层级按任务频率与行业形态重排。

## 4. 待讨论清单(逐项批复)

| # | 事项 | 推荐(待批准) | 理由摘要 | 备选 |
| --- | --- | --- | --- | --- |
| 1 | 顶层级入口集合 | **三页签:工作台 / 设备 / 校准**;诊断与记录 P0 面板化,内容超容量再升独立页(P1) | M1 改看一体主导;M3/M4/M5 低频任务=面板/被调用任务;负责人答①②③;六页签内容量不均(校准/记录薄) | 方案 A 六页签 |
| 2 | 全量参数表形态 | **工作台内可固定分屏的参数面板**(三态:固定/浮动/收起,收起=全宽波形);组树打开默认定位整定组(带宽 104/108 自动推导 + 限幅 68/72/73/74 置顶,手动增益 64-67/69-71 折叠为覆盖组);左栏保持 C1 四卡不加密度 | M2 分离的是配置面;答③改看一体;D3 任务分屏已批准;113 项放不进波形屏是分屏的真实理由 | 覆盖抽屉 / 独立页签 |
| 3 | 校准入口与形态 | **独立页签 = 向导宿主**:空闲态薄(前置条件/固件能力/历史报告),运行态厚(阶段进度/取消/结果/显式保存);设备页提供发起 CTA;危险阶段内联门禁(DISABLED+INHIBIT 确认) | CAL-01 需要编排/进度/报告的驻留面;CubeMars/调试助手页签先例;长时任务不宜放弹层(可离开再看进度) | 全局按钮+弹层向导 |
| 4 | 诊断 P0 形态 | **状态栏 + 数据条(均已收敛)+ 状态栏展开的底部事件面板**(故障/请求日志/原始帧,按连接世代与时戳关联;事件点击→工作台波形跳转对应时刻) | M3 面板优先;答②"调参时盯丢包"要求现场可见;C1 复盘 P4 事件↔时间轴联动在新形态下更强(面板就在工作台) | 独立诊断页(P1) |
| 5 | 记录管理 P0 形态 | **录制按钮+记录状态(已收敛)+ 记录管理面板**(本地列表:名称/设备/来源/时间/时长/缺口状态;点击→工作台切只读回放;导出 CSV) | M5 记录管理属数据工具能力;REC-01 三要素(记录/回放/导出)全部可达;避免薄页签 | 独立记录页(P1) |
| 6 | 既有整定探索图处置 | **布局作废(已定);两项语义资产待 IA 批准后写入设计系统**:①参数表列结构(ID/参数/单位/范围/权限/读回值/草稿/状态/行内动作+三态)②写入门槛语义(已使能→提交/保存禁用带原因、读回可用、草稿编辑不受限) | 两者是固件真实语义(parameters.md @ f93e47a),与布局无关,在任何形态的参数面板中都会复用 | — |

## 5. 边界

- 截图证据为 D 级(单一截图、版本未核);VESC Motor Settings 子页签来自截图与既有调研;ODrive Configuration/Inspector 页内容未截图,仅记录页签名(推断已标注)。
- robot_mc @ 3f7abc0、motorbridge-studio @ 7ae5119 为源码级分析(本轮克隆,未运行)。
- 本简报不冻结任何布局;IA 决定经负责人批准后,按流程同步 [design-brief](../design-brief.md) 与[设计系统](../design-system.md),再进入工作台页面的探索与出图。
