# Project Status

基线日期：2026-11-27。

| 项目 | 状态 |
| --- | --- |
| 项目名 | Falcon Studio，用户已采用 |
| FOUNDATION-00 | 初始文档已交付；[历史收尾报告](evidence/2026-11-26-foundation-closeout.md) |
| FOUNDATION-00B / Skill integration | [非 UI 地基补全](evidence/2026-11-27-foundation-completion.md)：需求细化、行为契约、验收矩阵及 Skill 执行草案已提交供审阅；原版脚本、工作区初始化和 Gate 待执行 |
| 应用代码 / 构建 / CI | 正式应用尚不存在；[TECH-01 实验](../labs/tech-01/README.md) 已实现部分数据路径和跨语言管道记录实验 |
| 技术栈 | 候选；[TECH-01C 跨语言实验](evidence/2026-11-26-tech-01c.md) 已完成；[离线 Chromium Canvas 复验](evidence/2026-11-27-tech-01-canvas-probe.md) 已运行，目标桌面、Rust/Tauri、MCAP、GPU 仍未裁决 |
| DESIGN-01 | [视觉基调](../DESIGN.md)（浅/深）已确认；波形工作区布局已收敛（两块 340+flex，负责人确认）；[设计系统基线](product/design-system.md) 建立（v6 原型全量交互回归通过，§2.6 含参数面板三态与数值列规则）；[产品形态 IA 已批准并修订](product/design-01c2/ia-research.md)（**两页签：工作台/校准 + appbar 全局设备面板**，2026-11-29 修订）；[工作台三态探索已确认](product/design-01c2/README.md)（B 固定分屏默认）；[设备页达标定义 D1–D9 已批准](product/design-01c2/device-research.md)，[全局设备面板探索稿已交付](product/design-01c2/device-panel.html)待逐条验收；[校准页调研已交付](product/design-01c2/calibration-research.md)待讨论 |
| 固件支持 | [固定版本文档核查](architecture/device-compatibility.md)，未实现 Host 适配 |
| 真实硬件与安全 | 未验收；不具备物理控制发布资格 |
| 许可 / 商标 / 发行 | 待决策；无正式版本 |

## 当前下一步与独立设计交接

**非 UI 主线：** 先完成 [Skill 接入](engineering/skill-integration.md)，在实际开发机安装/核对原版脚本并执行全仓 audit.py，初始化 TECH-01 工作区，审阅 [决策卡草案](engineering/tech-01/decision-card.md) 和 [计划草案](engineering/tech-01/plan.json)，取得真实 Gate 确认后按 next 推进。目标桌面环境与依赖审批仍受阻；不以更多替代实验关闭正式技术门禁。完成 TECH-01 后才进入 ARCH-01。产品细化提案、[行为契约](architecture/behavior-contract.md) 与 [验收矩阵](engineering/acceptance.md) 供负责人审阅，未声称已实现。

**UI 设计进展：** [DESIGN-01C1](product/design-brief.md) 波形工作区布局经多轮迭代收敛（复盘→五区→两块→控件化→数据条→图标→更多菜单，过程见 [design-01c1](product/design-01c1/README.md) 与 [复盘](product/design-01c1/retrospective.md)）；[设计系统基线](product/design-system.md) 建立并约束后续页面。负责人确立页面流程"调研→探索→讨论→开发"；[IA 调研](product/design-01c2/ia-research.md) 完成并获批准（三页签工作台形态，六工作区提案留档），工作台布局探索中；原整定页首轮出图布局作废留档（参数行语义已入设计系统 §2.6）。

需要负责人确认的事项：非 UI 需求细化、TECH-01 决策草案及计划、实际目标机器和实验依赖；具体未决事项、角色和关闭条件见 [开发计划 §6](engineering/roadmap.md)。未获得硬件不阻塞无硬件研发。

后续每个里程碑完成时就地更新本文，证据放在对应报告或提交中；不在此堆积历史和重复路线。
