# Falcon Studio — Agent Instructions

## 接手
- 首先阅读 [产品宣言](docs/product/vision.md)、[PRD](docs/product/prd.md)、[架构宪章](docs/architecture/constitution.md)、[项目状态](docs/status.md)。
- 再按任务阅读 [研发规范](docs/engineering/workflow.md)、[开发计划](docs/engineering/roadmap.md) 与相关契约；不要从聊天记录猜测现状。
- UI/UX 工作必须阅读 [DESIGN.md](DESIGN.md)、[体验规范](docs/product/experience.md) 与 [设计提案](docs/product/design-brief.md)；不得把待评审布局/组件或概念图当作已批准规范。
- 设备相关工作必须阅读 [设备与协议基线](docs/architecture/device-compatibility.md)，重新核对所支持的固件提交。
- 未有可执行工程前，不声称存在构建或测试命令。

## 研发执行入口
- 全程遵循 [Skill 接入规范](docs/engineering/skill-integration.md)；跨会话任务必须使用指定 deciding-and-executing，接手先 list/status 并按 next 推进；只在实际运行后宣称脚本门禁通过。会话/阶段结束分别执行 closing-out 轻量/完整档。
- 决策卡/计划确认、失败升级、独立复核与证据必须遵守 Skill；不得伪造 state.json、events.jsonl 或历史确认。没有脚本时明确降级，先补执行条件。

## 行为约束
- 产品宣言与架构强制规则不得被单一任务隐式改写；改变目标、对外契约、安全边界或技术基线须记录理由并获得产品负责人批准。
- 先写清范围、假设、非目标、可执行验收标准；非平凡任务先计划后实现。
- 最小实现、定向修改；不进行未要求的重构，不引入未批准的新依赖。
- 不删除文件、分支或数据，不 force-push，不改权限、安全配置或生产数据，除非用户针对该操作明确确认。
- 默认使用独立分支或隔离工作区；仅在用户授权时普通快进提交 main。不要覆盖其他 Agent 的工作。
- 前后端独立；业务不可依赖 UI 框架；协议不可由 UI 直接操作；跨边界契约具有唯一权威。
- 禁止虚构设备支持、状态、回执、测量值、测试结果或物理安全证明；模拟数据显式标识。
- 任何可能产生物理运动的操作必须遵守固件权限、设备能力与显式用户授权；重连不得自动恢复运动。
- 不把密钥、设备私密记录或无许可第三方源码写入仓库。
- 代码、注释、命名应精准一致；不为显得先进而引入框架、抽象或空模块。
- 每次交付提供实际变更、验证命令与结果、失败或未执行项、风险和下一步。无证据不得标 PASS。
- 收尾遵循 [研发规范](docs/engineering/workflow.md) 的知识同步；只维护一个事实源，不复制规则文件，不擅自删除残留。
