# RESEARCH-01 / 02 — 市场与竞品目录

状态：历史调研恢复；2026-11-27 归档。证据标记见 [归档说明](README.md)。这里的优先级是研究价值，不是商业市场排名或实测质量排名。

> **2026-12-17 后续实测**：本轮实际打开体验了 ODrive Web GUI、Rerun 0.47.0、PlotJuggler Web 4.2.2 与 Falcon 首用（部分操作由协作子代理执行）；Foxglove 被登录墙挡住，Mainsail/Fluidd/Duet 的公开 demo 不可达，工业与其余工具只据官方资料与版本数据，不是新一轮上手。详见 [2026-12 竞品实测与 Gen 2 再评审](../design/gen2/competitive-review-2026-12-17.md)。本文是 2026-11 的历史目录，正文未改写；版本与可运行性以新报告为准。

## 1. 调研问题与市场结构

Falcon Studio 面向电机驱动器、机器人执行器、伺服系统的连接、调试、参数整定、校准、遥测及记录。前期调研将竞品分为三类：

- 完整电机调试工具：通常与自有硬件和协议配套，重视配置、保护、控制及维护。
- 专业数据工具：以实时波形、信号管理、记录、回放和测量见长，通常不承担电机状态与安全控制。
- 开源与长尾项目：可以研究真实实现、协议适配及可复用的工程思想，但不能用“源码公开”推断可商业复用。

Falcon Studio 的机会是把电机领域业务与专业波形工作流结合；首版仍聚焦 FalconFOC 单轴和本地工作站，不承诺覆盖所有厂商或替代通用数据分析平台。未取得可靠销量、用户规模或支付意愿数据，不做市场份额或收入预测。

## 2. 电机控制、参数与整定软件（22 个核心入口）

| 产品 | 来源 | 已知研究点及待核边界 | 证据 |
| --- | --- | --- | --- |
| VESC Tool | [源码](https://github.com/vedderb/vesc_tool) · [官网](https://vesc-project.com/vesc_tool) | 功能树、设备配置、运行控制、波形及校准；Qt/QML、GPL 项目，复用需审查 | D |
| ODrive GUI | [官方介绍](https://odriverobotics.com/webgui) · [Web GUI](https://gui.odriverobotics.com/) | 工作区切换、设备配置、实时运动控制、参数检查；不同代际区分 | D |
| moteus / tview | [源码](https://github.com/mjbots/moteus) · [软件指南](https://mjbots.github.io/moteus/guides/software-installation/) | 工程数据、曲线、命令、日志；CAN-FD、多总线与设备身份 | S/D |
| oxifoc | [源码](https://github.com/okhsunrog/oxifoc) | 共用 Host 核心、CLI/多 UI、遥测、Virtual Controller；Slint/Dioxus 候选不可直接当作已定栈 | S |
| SimpleFOC Studio | [源码](https://github.com/JorgeMaker/SimpleFOCStudio) · [社区原帖](https://community.simplefoc.com/t/simplefoc-gui-configuration-tunning-tool/460) | 连接、模式、曲线、参数整定；历史 PyQt 工具参考 | D |
| MotorDev | [源码](https://github.com/tschin-futschi/MotorDev) | Qt6、波形、串口、命令、记录、虚拟串口及维护；针对具体电机 IC，非通用 FOC 产品 | S |
| Tinymovr | [源码](https://github.com/motionlayer/Tinymovr) | 设备管理、API、工具链；完整 GUI 能力待复查 | L |
| Spectral | [GUI 源码](https://github.com/Source-Robotics/Spectral-motor-GUI) | 关节调试 GUI，协议与许可待核 | L |
| MotorBridge Studio | [Studio](https://github.com/motorbridge/motorbridge-studio) · [Bridge](https://github.com/motorbridge/motorbridge) | 多厂商网关、WebSocket 请求关联、异步反馈；完整兼容性未验证 | S |
| 零差云控 eTuner / eRob | [V3.39 手册](https://zeroerr.cn/d/file/download/eRob%E6%9C%BA%E5%99%A8%E4%BA%BA%E5%85%B3%E8%8A%82%E6%A8%A1%E7%BB%84%E7%94%A8%E6%88%B7%E6%89%8B%E5%86%8C_V3.39.pdf) · [视频线索](https://www.douyin.com/video/7509425399140125952) | PID 整定与触发采集；500 μs/2 kHz/2 s 为手册例子，非已测上限 | D |
| HighTorque / 灵足时代 | [调试入口](https://github.com/HighTorque-Robotics/ht_motor_debug) · [厂商资料](https://www.hightorque.cn/category/service/reducer-motor) | 命令与原始 CAN 帧、停止、制动；此前仓库仅见 README，无完整源码授权证据 | D |
| SitoDrive | [调试指南](https://docs.sitodrive.com/zh-CN/1.1.1/control-guide/debugger-user-guide) | 运动与反馈、参数分类、RAM/Flash 区别 | D |
| RobStride | [发行入口](https://gitee.com/robstride/rob-stride_release/releases) · [手册](https://robstride.com/assets/product_manual_robStride00-05044b8c.pdf) | 关节配置、模式及调试，详细页面待复查 | L |
| 达妙 | [厂商资料](https://github.com/dmBots/damiao-document) | 连接、控制模式、参数与报文，详细页面待复查 | L |
| CubeMars | [软件与技术支持](https://www.cubemars.com/technical-support-and-software-download.html) | 厂商软件、设备配置、调试流程 | L |
| Unitree | [电机调试助手](https://support.unitree.com/home/en/Motor_SDK_Dev_Guide/Motor_debugging_assistant) | 连接及运动调试 | D |
| MyActuator | [下载入口](https://www.myactuator.cn/downlaodrj) | 参数、维护工具，链接及能力待核 | L |
| DJI RoboMaster | [调参助手](https://www.robomaster.com/zh-CN/products/components/assistant) | 设备配置及整定 | D |
| RealMan | [单关节波形文档](https://develop.realman-robotics.com/joints/guide/SinglejointToolUserManual/waveformNavigation/) | 电流、速度、位置等波形；以前查阅版本未支持力矩显示，不推广到所有版本 | D |
| UNIUBI | [关节指南](https://help.uni-ubi.com/docs/joint-motor-guide/uniubi-jp-6913-r21-2ec/) | 状态、设备 ID、读回、维护 | D |
| BrainCo | [Revo3 指南](https://www.brainco-hz.com/docs/revolimb-hand-dev/revo3/guide.html) | 多执行器监测、轨迹示教/回放；未来扩展参考 | D |
| OpenSerialDebugger | [源码](https://github.com/xiaochutan123l/OpenSerialDebugger) | 串口、绘图、虚拟电机、虚拟串口与线程职责；GPL-3.0 历史核查 | S/D |

## 3. 波形、记录、通信诊断（6 个核心入口）

| 产品 | 来源 | 研究价值 | 证据 |
| --- | --- | --- | --- |
| VOFA+ | [学习文档](https://www.vofa.plus/docs/learning/) · [软件界面](https://www.vofa.plus/docs/learning/start/software_interface/) | 通道管理、缩放、游标、全屏、测量 | D |
| PlotJuggler | [源码](https://github.com/PlotJuggler/PlotJuggler) · [官网](https://plotjuggler.io/) · [示例](https://plotjuggler.io/examples/) | 信号列表、多图、历史时间轴、回放、独立存储 | S/D |
| Serial Studio | [源码](https://github.com/Serial-Studio/Serial-Studio) · [官网](https://serial-studio.com/) | 数据工作区、记录、通用图表、交互层 | S/D |
| Rerun | [源码](https://github.com/rerun-io/rerun) | 时序分块、索引、历史查询、回收 | S |
| SavvyCAN | [源码](https://github.com/collin80/SavvyCAN) | CAN 帧、过滤、诊断，待专项验证 | L |
| Teleplot | [源码](https://github.com/teleplot/teleplot) | 轻量信号查看，待专项验证 | L |

## 4. 长尾项目及社区线索（非核心目录）

历史讨论还涉及 SerialPlot、JustFloat/justfloat-web-oscilloscope、CANgaroo、ServoStudio 等；未恢复可靠对应版本和入口，保留名称，不猜链接或功能。

旧版 ODrive 第三方工具：[odrive3.6_web_gui](https://github.com/MoonLighTingPY/odrive3.6_web_gui)、[odrive-gui](https://github.com/zauberzeug/odrive-gui)，不能代表官方现版能力。

开源和国内社区候选：[FOC_WL](https://github.com/ztstc/FOC_WL)、[esc32](https://github.com/xyfyf/esc32)、[SguanQT_Demo](https://github.com/Sguan-ZhouQing/SguanQT_Demo)、[YHorizon-JM](https://github.com/YHorizon-Robot/YHorizon-JM)、[dgm](https://github.com/codenocold/dgm)、[OSHWHub 项目](https://oshwhub.com/banzang/project_bpnjkxhi)、[Motor_Drive_Frontend](https://github.com/Gilbert526/Motor_Drive_Frontend)、[MotorController](https://github.com/Skythinker616/MotorController)、[sf-motion](https://github.com/sirojudinMunir/sf-motion)、[qt5_damiao_motor_friction_detection](https://github.com/cdssywc/qt5_damiao_motor_friction_detection)、[OpenArm](https://github.com/RoboticsCenter/OpenArm)、[misa-actuator](https://github.com/takarakasai/misa-actuator)。均是历史发现入口，未核实完整 GUI、运行质量及可复用许可。

B 站历史视频入口：[PD42S1 历史曲线](https://www.bilibili.com/video/BV1F1X8BUEEM/)、[OpenSerialDebugger](https://www.bilibili.com/video/BV1DEepeZE6j/)、[自制工具 v1.2](https://www.bilibili.com/video/BV1sPjEznEKb/)、[STM32G431 FOC](https://www.bilibili.com/video/BV1eRfyB8EVU/)。标题为前期观察的简记，未恢复时间点，页面需复核。

前期曾检索 B 站、抖音、YouTube、淘宝与 GitHub；未保留可核查的全量视频/商品列表、点赞、销量与实时价格，因此不写定量市场结论。

## 5. 研究优先级（I）

第一组：oxifoc、MotorDev、PlotJuggler——Host 核心、独立数据路径及波形技术。第二组：moteus、VESC、ODrive、Serial Studio、VOFA+——真实任务流程、设备交互、工程测量。第三组：eTuner、SitoDrive、HighTorque、RealMan、UNIUBI 等——专业厂商任务及状态反馈。其余候选在涉及对应协议、平台或功能时再查。

选择方向不意味着已获技术栈批准或授权移植。研究导出的产品需求以 [PRD](../product/prd.md) 为准；功能及界面分析见 [UI/UX 调研](ui-ux-research.md)，源码细节见 [架构调研](architecture-research.md)。

**2026-12-17 增补**：实测版竞品体验、版本与证据边界见 [2026-12 竞品实测与 Gen 2 再评审](../design/gen2/competitive-review-2026-12-17.md)；本文保留为历史目录，不把新观察回写成 2026-11 的结论。
