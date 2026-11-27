# FOUNDATION-00B — 非 UI 需求与 Skill 接入补全

日期：2026-11-27。基线 Falcon-Studio main fdbef1ed7cb6e935191e256c24e9f40b8dd9218d。范围：产品非 UI 文档与研发管理准备，保留已有代码、产品宣言、架构宪章、UI/UX 文件和全部实验历史。用户指定 deciding-and-executing 6.0.0 / closing-out 2.3.0，固定上游 12e4c9913dd2965b32a73a633c3734765696d309。原脚本和新 Gate 不追补虚假记录。

## 事实与处理

| 已有事实 / 不足 | 处理 | 证据 |
| --- | --- | --- |
| PRD 19 项需求与优先级已存在，部分行为与 U4/P1 分界不够明确 | 就地细化 PRD，保留 ID/优先级，明确配置快照、记录、诊断、本地资产与软件生命周期 | [PRD](../product/prd.md)；提案，不声称已实现 |
| 架构宪章已有原则，缺少跨模块可观察行为 | 新建非 UI 行为契约；不冻结 API、文件格式或技术实现 | [行为契约](../architecture/behavior-contract.md) |
| 质量门禁已有定义，未有逐项需求到阶段/证据映射 | 新建验收矩阵；软件/物理证据分离 | [验收矩阵](../engineering/acceptance.md) |
| 多项技术、发行及运行条件待决定 | 就地扩充路线未决事项与关闭条件 | [路线](../engineering/roadmap.md) |
| Agent 规则仅明确 closing-out，缺少 deciding-and-executing 执行入口 | 固定版本、接手/确认/证据/复盘/收尾规则；提供真实 init 后导入的草案 | [接入](../engineering/skill-integration.md)、[决策卡](../engineering/tech-01/decision-card.md)、[计划](../engineering/tech-01/plan.json) |
| 用户将 UI 交其他人 | 不改 DESIGN.md、design-brief.md、experience.md，不上传图，不创建 UI 工作区 | 基线与最终 Git 树 blob 比较 |

## 本轮实际运行证据

从原 TECH-01C 交付 ZIP 读取 12 个实验源码文件；逐一用 git hash-object 对照基线 GitHub tree，12/12 相同。未通过本地 clone 获取完整仓库。Linux 容器 Node v22.16.0、Python 3 环境，在 labs/tech-01 执行 node --test core.test.mjs stream.test.mjs bridge.test.mjs：实际 TAP 18 tests, 18 pass, 0 fail, 0 skipped；duration 1089.147036 ms。此为同源码实验复验，不是完整产品测试，也不是 de.py prove 证据。未运行新的性能、Rust/Tauri、Windows、GPU、MCAP 或物理测试。FalconFOC main 在本轮读取为 f93e47a2e4d9589e8a5b9af141b0cdf902b4b8bf，与设备基线相同；重读该固定版 protocol/README.md（blob 0fd284e75b6acdf390b13ec17b7ab56c5f9123b5），确认 UART 116-byte 最大线帧、Board1 OUTPUT_LOCKED、TELEMETRY_STREAM NOT_SUPPORTED 等事实；不改变固件支持承诺。

## Skill 门禁与残余

读取两套 SKILL.md、方向/计划/审查/脚本/权限及模板，按标准档准备 TECH-01 决策与计划；本次实际文档补全为可逆准备任务，不执行正式研发步骤或审批。git ls-remote GitHub 无法 DNS 解析，原版脚本下载未成功，当前宿主不具备完整安装目录。未执行 de.py list/status/init/check/gate/prove/coverage/review 或原版 audit.py，未建立/伪造 .decision/state.json、events.jsonl。后续必须在实际环境运行；无脚本保证。宿主权限未修改、未实测，不新增依赖。UI 决策由独立设计负责人负责。

本轮仅通过远端树/源码匹配、相对链接与结构核查替代静态检查；实际最终结果以提交读回核查为准，不把它叫 closing-out audit PASS。没有删除候选、没有删除文件、没有改其他仓库或 Agent 记忆。提案中 Windows-first、止损复审日期、步骤工时及细化需求仍需审阅，正式栈、许可、发布、硬件及具体 API 不冻结。完整收尾与真实审批待执行，当前仅交付文档补全和决策草案。
