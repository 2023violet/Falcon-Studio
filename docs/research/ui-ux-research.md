# RESEARCH-02 / UI — 竞品功能、工作流与交互研究

日期：2026-11-27。基于前期调研恢复，不是完整原始十五款评分矩阵或逐页截图档案。D/S/L/I 证据等级见 [README](README.md)。矩阵空白能力一律记“待核”，不据此推断竞品缺少功能。未安装运行这些产品进行统一测试。

## 1. 功能对照：已恢复的重点观察

| 产品 | 连接 / 参数 / 运动 | 波形 / 测量 / 记录 | 诊断 / 维护及边界 | 等级 |
| --- | --- | --- | --- | --- |
| VESC Tool | 功能树、设备参数、运行控制 | 实时数据与控制组合 | 完整设备维护工作流参考 | D |
| ODrive GUI | 设备配置、工作区切换、实时控制 | 实时控制反馈 | 版本与设备能力需对应 | D |
| moteus tview | 工程数据、命令、多总线 | 曲线区域 | 命令/日志、设备路由 | S/D |
| SimpleFOC Studio | 连接、模式、参数整定 | 实时曲线 | 其它能力待核 | D |
| MotorDev | 串口、设备配置、寄存器、信号发生 | 多通道波形、叠加/分层、游标、CSV | 虚拟串口、固件维护；非通用 FOC | S/D |
| oxifoc | Host 库、参数及 Virtual Controller | 遥测质量、暂停历史 | 多传输及 UI 候选 | S |
| eTuner | 速度环 PID 整定 | 触发捕获及统计，2 kHz 手册示例 | 不视为实时流上限 | D |
| HighTorque | 模式、参数、命令生成 | 具体采样性能待核 | 原始 CAN 帧、停止与制动 | D |
| SitoDrive | 运动控制、独立参数、RAM/Flash | 运动反馈曲线 | 保存语义参考 | D |
| RealMan | 单关节调试 | 电流/速度/位置、悬停 | 文档版本的限制需重查 | D |
| UNIUBI | 设备 ID、状态、参数读回 | 待核 | 维护、版本状态 | D |
| BrainCo | 多执行器 | 轨迹记录及回放 | 多轴拓展参考 | D |
| VOFA+ | 通用信号输入，不用于推断电机配置能力 | 波形交互、测量、通道管理 | 工具级体验参考 | D |
| PlotJuggler | 数据源与信号组织 | 多图、历史时间轴、回放 | 数据层与绘图隔离 | S/D |
| Serial Studio | 通用串口等数据工作区 | 图表、记录、交互 | 不直接复制仪表盘编辑器 | S/D |
| MotorBridge Studio | 多厂商网关、请求与进度 | 具体波形性能待核 | 超时、连接关闭、请求关联 | S |
| OpenSerialDebugger | 串口控制与模拟 | 绘图线程 | 虚拟电机与串口 | S/D |

## 2. 真实界面参考索引（D）

下表链接到前期实际观察或用于观察的官方/源码页面，当前不声称拥有每个主要页面的原始截图。参考界面布局为前期观察简记，具体版本需再打开来源核对。没有复制 AI 概念图或第三方图片。

| 软件 | 界面来源 | 历史观察及设计用途 |
| --- | --- | --- |
| VESC Tool | [官网](https://vesc-project.com/vesc_tool) · [源码](https://github.com/vedderb/vesc_tool) | 左侧功能树、主工作区、运行数据/控制；入口清晰，避免过密和多层嵌套 |
| ODrive | [官方 GUI](https://odriverobotics.com/webgui) | 工作区切换；设备配置、实时控制与反馈关系 |
| moteus | [软件指南](https://mjbots.github.io/moteus/guides/software-installation/) | 工程数据、曲线、命令及日志在同一工作台；不复制传统控件样式 |
| VOFA+ | [软件界面](https://www.vofa.plus/docs/learning/start/software_interface/) | 波形优先；通道选择、操作入口、图表与测量 |
| PlotJuggler | [官网及示例](https://plotjuggler.io/examples/) | 左侧信号、中央图表、历史时间轴；拖放信号、回放操作待逐项复验 |
| SimpleFOC | [社区 GUI 原帖](https://community.simplefoc.com/t/simplefoc-gui-configuration-tunning-tool/460) | 连接与模式、曲线、参数/命令组合；直接操作路径 |
| SitoDrive | [调试手册](https://docs.sitodrive.com/zh-CN/1.1.1/control-guide/debugger-user-guide) | 运动与反馈相邻，参数配置独立 |
| Serial Studio | [官网](https://serial-studio.com/) | 模块化图表、记录、表格和控件；避免复制过度通用化布局 |
| eTuner | [eRob V3.39 手册](https://zeroerr.cn/d/file/download/eRob%E6%9C%BA%E5%99%A8%E4%BA%BA%E5%85%B3%E8%8A%82%E6%A8%A1%E7%BB%84%E7%94%A8%E6%88%B7%E6%89%8B%E5%86%8C_V3.39.pdf) | 整定场景、触发条件、目标/反馈与结果统计 |
| MotorDev | [项目](https://github.com/tschin-futschi/MotorDev) | 可从 README 和固定源码对照实际功能组织；无本轮运行截图 |

## 3. 具体交互观察

### VOFA+：操作细节（D，历史文档记录）

- 图表内部滚轮缩放，轴区域滚轮对应单轴缩放；双击图表边框用于最大化；双击 X 轴建立游标。
- 采样点选择与多点差值、占空比测量；历史记录中双击空白清除选择，右键管理通道。具体手势与当前版本需再次核对 [学习文档](https://www.vofa.plus/docs/learning/)。
- 启发（I）：不要仅把数据画出来。明确鼠标所处区域、缩放轴、选择/平移模式、游标、返回 Live、全屏恢复；显示暂停与采集停止分开。关键测量基于原始有效点。

### eTuner：整定与触发（D）

V3.39 手册的速度环整定示例：500 μs 采样间隔（2 kHz）、2 s 记录窗口、目标速度非零作为触发条件、触发位置 0%。这是特定示例，不是 Host 串口实时采集指标。启发：实时监视与设备触发高速捕获必须区别；高级指标和捕获按 P1，不能冒充 P0 已具备。

### HighTorque / SitoDrive：可解释的命令与参数事务（D）

HighTorque 历史文档可见调试输入与生成 CAN 帧的对应关系，适合诊断；SitoDrive 区分 RAM 与 Flash 的参数保存。启发：连接、选择模式、编辑草稿、发送、确认/读回、保存设备、导出本地文件必须是独立动作与状态；不能让一个按钮同时含糊地完成所有事情。

### RealMan / UNIUBI / BrainCo（D）

RealMan 文档展示单关节波形通道及悬停观察，UNIUBI 展示 ID/状态验证及维护，BrainCo 展示多执行器监控与轨迹示教回放。启发：先做好单设备可信状态和测量，再扩展多设备、复杂轨迹与自动化。

## 4. 从调研映射到 Falcon Studio 的任务（I）

| 任务 | 优先参考 | 需要验证的产品能力 | PRD 关联 |
| --- | --- | --- | --- |
| 首次连接 | VESC、ODrive、SitoDrive | 端口、身份、能力、错误、断线 | DEV-01/02 |
| 参数调试 | ODrive、SitoDrive、MotorDev、SimpleFOC | 分类/搜索、单位、草稿、读回、RAM/Flash | PAR-01/02 |
| Scope | VOFA+、PlotJuggler、MotorDev | 有效图表空间、叠加/分层、缩放、游标、暂停 | SCO-01/02 |
| 运动整定 | moteus、eTuner、HighTorque | 模式、目标/反馈、限制、授权、STOP | MOT-01、ANA-01 |
| 校准 | VESC、ODrive、厂商工具 | 前置条件、步骤、失败、取消、确认保存 | CAL-01/02 |
| 记录与回放 | PlotJuggler、Serial Studio | 会话、时间轴、原始数据、导出、缺口 | REC-01 |
| 诊断 | moteus、HighTorque、MotorBridge、SavvyCAN | 日志、命令回执、故障、原始帧 | DIA-01 |
| 软件维护 | VESC、MotorDev、UNIUBI | 版本识别、受支持升级、失败恢复 | FW-01（条件） |

首版不因竞品具备功能而扩大范围。确认的视觉语言为 Cursor-inspired 暖白/暖黑、橙色强调与“留白、克制、简约、高级、优雅”；详见 [DESIGN.md](../../DESIGN.md)。经典左中右下仅为比较基线，布局未定型。参考来源的视觉样式与功能组织是两回事，不照搬品牌资产。

## 5. 下一次逐页体验的观察清单

设备选择/连接：初始与失败、身份、状态、端口切换。参数：分类、长名称、单位、只读、编辑与校验、回读、保存、部分失败。运动：授权、停止、未知结果、断线不续跑。波形：平移、滚轮与轴、实时/暂停、全屏、游标、缺口、隐藏通道、多单位、恢复默认。记录：开始/完成、写入失败、路径、历史筛选、回放和导出。校准：前置条件、阶段、取消、结果和失败。诊断：事件分类、请求关联、日志和原始帧。通用：hover 不能触发业务、重复点击/刷新、键盘焦点、菜单取消、主题/语言切换、窗口/DPI、长时间使用。

此为后续实测的观察提纲，不是已通过的体验测试。实际 UI 验收以 [体验规范](../product/experience.md) 为准，不修改设计文件或替代设计负责人。
