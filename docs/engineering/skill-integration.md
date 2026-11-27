# Skill integration — execution and handoff

本文件规定 Falcon Studio 的 Skill 接入方式；不复制 Skill 状态机。固定版本：
- [deciding-and-executing 6.0.0](https://github.com/2023violet/deciding-and-executing/blob/12e4c9913dd2965b32a73a633c3734765696d309/skills/deciding-and-executing/SKILL.md)
- [closing-out 2.3.0](https://github.com/2023violet/deciding-and-executing/blob/12e4c9913dd2965b32a73a633c3734765696d309/skills/closing-out/SKILL.md)
两者来自 2023violet/deciding-and-executing commit 12e4c9913dd2965b32a73a633c3734765696d309。independent-verification v0.2.0 仍为候选，不是必装依赖。升级 Skill 需单独评估兼容性。

## 1. 接入原则

标准档适用于跨会话、多步骤、返工代价高的阶段；高风险档按 Skill 和用户审批处理真实设备运动、发布、删除等；一次会话内的小任务采用轻量 prove，明确可逆小修无需重流程。不要创建涵盖整个产品寿命的巨大工作区。

每阶段通过原版 de.py init 生成工作区，如 .decision-tech-01；共享契约由集成者协调。新会话先运行 list/status，确定现行工作区并按 next 推进。决策卡、plan.json 经预览和用户确认，状态/事件由脚本生成。已有文档、测试及历史报告是输入证据，不追补伪造 Gate A/B 或 PASS。未完成项目使用 handoff + closing-out 轻量档，阶段结案按 archive/sync/purge 的真实门禁执行，删除须独立批准。

## 2. 接入首个工作环境

在获准联网的开发机，将两个完整 Skill 目录安装在宿主支持的位置或置于独立工具目录（不要只复制 SKILL.md，也不要将临时工具副本加入产品仓库）。固定上游提交并核对版本。以下是原版脚本调用模板，<SKILL_ROOT> 指安装好的绝对路径；Windows 使用 python，其他平台可用 python3；替换占位符后从 Falcon Studio Git 工作树运行。

    python "<SKILL_ROOT>/deciding-and-executing/scripts/de.py" list
    python "<SKILL_ROOT>/closing-out/scripts/audit.py"
    python "<SKILL_ROOT>/deciding-and-executing/scripts/de.py" init --name TECH-01 --dir .decision-tech-01
    python "<SKILL_ROOT>/deciding-and-executing/scripts/de.py" status --dir .decision-tech-01

只在确认不存在相同活动工作区后 init；将 [TECH-01 决策草案](tech-01/decision-card.md) 和 [计划草案](tech-01/plan.json) 放入脚本生成的工作区，保持 state.json/events.jsonl 不被手改，之后按实际 next 执行 check 与 gate AB 预览。以上命令仅为接入说明，本次未执行原版脚本，不能作为通过证据。确认 Gate 后使用 step/verify/coverage/handoff 与 review；原始验收输出和代码指纹需要保持对应。草案在正式纳入工作区后不再作为第二份现行计划；其历史保留或清理需按 closing-out 处理，不擅自删除。

## 3. 权限与中断

按上游 [permissions.md](https://github.com/2023violet/deciding-and-executing/blob/12e4c9913dd2965b32a73a633c3734765696d309/skills/deciding-and-executing/references/permissions.md) 配置实际宿主审批并验证，尤其是 gate/review、不可逆 step、waive 与 purge。当前没有本地宿主配置证据；不提交或修改安全配置、不假定预览确认能证明真人审批。SessionStart status hook 可选。脚本下载或执行受阻时，保留明确降级：允许文档准备及只读审计，不能代替脚本完成标准档门禁。不得将替代静态检查称为原版 audit.py。

## 4. 现有证据迁移

TECH-01A/B/C 实验保留；重新验证当前提交、绑定脚本指纹，原始性能报告不是 Windows/Rust/IPC/MCAP 的替代证据。UI 设计由独立负责人接手；本次不创建 DESIGN 工作区、不修改设计文件，未来其负责人按同一 Skill 创建并审批自己的工作区。阶段路线见 [开发计划](roadmap.md)，当前状态见 [status](../status.md)。
