# Frontier Notes — 2026 Agent-native 与精密工具设计前沿

日期：2026-12-16｜作者：frontier-scout｜状态：Gen2 调研输入，不是批准规范｜写入范围：仅本文件

标记：**S** = 2025–2026 公开产品/文档中可核对的行为与表述（链接见 §5，均于 2026-12-16 访问）；**I** = 本文推断、待评审的设计判断；所有"Falcon 原则"均为 I。产品名、路径与能力以访问时为准；2026 年多处产品命名/文档迁移仍在发生。

方法：`web_search` 返回 401，改用 Bing RSS/HTML 定向检索 + 直接抓取官方文档与产品页，不依赖二手榜单。**未覆盖**：Devin、Amp、Tektronix/Keysight 示波器界面、Onshape/KiCad、Operator 独立页；不引用其细节。Cursor 文档当前重定向至 `docs.grok.com/build`，仅作路径记录，不单独下结论。本文不修改 [DESIGN.md](../../../DESIGN.md)、[体验规范](../../product/experience.md)、[设计提案](../../product/design-brief.md)。

**一句话结论**：2026 的领先做法已从"给工作区加一个聊天框"转向"把 agent 做成可观测、可授权、可回执的运行对象"；界面重心落在**计划 / 证据 / 工件 / 注意力队列**。Falcon 的形态上限不是"带 AI 的示波器"，而是**仪器工作区 + 可审计的 agent 轨道**；对物理动作，agent 只应有"提议权"。

## 1. 八个可迁移发现

### 1. Agent 运行（run）是一等对象：状态、范围、结果、阻塞点，而不是聊天记录
- **模式（S）**：把一次委托当作有状态、可脱离终端存活的作业，聚合视图只回答"什么在跑、什么在等我、什么完成了"。
- **例子（S）**：Claude Code `claude agents`（research preview）按 Needs input / Working / Completed 分组，行内显示名称、一句话摘要、年龄；`Space` 预览并回复、`Enter/→` 进入完整会话；底部常驻 `← 2 agents` 等待计数；"Needs input" 包含问题与权限决策；行摘要由 Haiku 级模型生成；会话可脱离终端继续运行（[agent-view](https://code.claude.com/docs/en/agent-view)）。Codex 以"固定项目 + agent 任务"侧栏呈现，并称可并行运行、跟进与 steer、在一个地方 review（[codex](https://chatgpt.com/codex/)）。Linear for Agents 以"Artificial colleagues"定位，可端到端委托 issue，并提供 run history 与 dry run（[agents](https://linear.app/agents)、[changelog](https://linear.app/changelog)，2026-12-03）。
- **解决（I）**：并行委托、中断后回到现场、不必翻 transcript 才知道状态；把"需要人"变成显式队列。
- **Falcon 原则（I）**：agent run 绑定 `deviceSession + scope + authority tier + state + blocker + evidenceRefs + result`；侧轨/agent 视图而非聊天列；一行摘要必须能跳到原始事件；支持 peek→reply→attach；过期、失败、已停止是一等状态；**同一设备同一时刻只允许一个控制所有者**。
- **风险（I）**：模型行摘要被当作证据；"attach" 让用户误以为后台已暂停；armed 状态仍允许 run 执行写操作；多 run 争用同一电机。

### 2. 计划是可批准的离散单元；授权精确、会过期、不可扩张
- **模式（S）**：先只读；需要变更时给出带 scope 的计划；批准只覆盖列出的目标/操作/风险；换目标就换计划。
- **例子（S）**：Vercel Agent 默认只读；"A plan is a discrete unit of work"；"Approval applies only to the listed targets, operations, scopes, and risk"；"A new plan requires new approval. Approval does not grant a session-wide permission"；权限在计划完成/取消时过期；活动日志记录会话开始、权限请求、批准人；"exact operation and resource are shown"；不会替人合并 PR 或归档 flag（[permissions](https://vercel.com/docs/agent/chat/permissions)，2026-09-18）。Claude Code 以 Manual / Accept edits / Plan / Auto / Bypass 等权限模式 + 可见模式指示器控制何时询问；部分动作任何模式都不自动批准（[permission-modes](https://code.claude.com/docs/en/permission-modes)）。OpenAI 把 **sandbox（能碰什么）** 与 **approvals（何时询问）** 分开，并明言"Changing who reviews a request doesn't expand the sandbox"（[permission-modes](https://learn.chatgpt.com/docs/permission-modes)）。
- **解决（I）**：橡皮图章式"批准全部"、范围漂移、批准后偷偷换目标、事后不知道谁批的。
- **Falcon 原则（I）**：计划卡 = 类型化行；批准绑定 `deviceId + connectionGeneration + firmwareBuild + 参数 id/值/范围 或 动作模式/目标/限幅/时长 + 单次 nonce + TTL`；任何目标或值变化 → 新计划；能力白名单 ≠ 授权；界面必须显示"即使批准也不能越过"的项；拒绝/取消即终止；操作、审批、执行分别记账。
- **风险（I）**：批准后设备已换代/断线/固件变化仍生效；"批准这一步"实际夹带后续步骤；把自动模式误当会话级授权。

### 3. 批准疲劳是真实的；高 stakes 不能交给"自动审批"
- **事实（S）**：Anthropic 的 auto mode 研究指出，手工审批时用户会接受约 **93%** 的提示，逐渐"stop paying close attention"；内部事故包括把"清理旧分支"执行成删除远端分支、上传认证 token、对生产库跑迁移、按名字猜目标、失败后绕过安全检查。其分类器在 52 个真实 overeager 动作上假阴性率 **17%**，作者明确说它"not a drop-in replacement for careful human review on high-stakes infrastructure"；分类器只看用户消息与工具调用、不看 agent 自述；连续 3 次或累计 20 次拒绝后升级给人（[auto-mode](https://www.anthropic.com/research/claude-code-auto-mode)）。Claude Duet 说明"不会总是先问"（如定时任务），并列出"即使批准也禁止"的事项（如证券交易、账户间转钱）；它还承认可能误读线程或误判紧急程度（[duet](https://claude.com/resources/articles/claude-duet)，2026-10-21/12-10）。OpenAI 自动审查给出 Reviewing / Approved / Denied / Aborted / Timed out 状态，critical-risk 直接拒绝、high-risk 需足够用户授权、失败关闭、超时不执行（[agent-approvals-security](https://learn.chatgpt.com/docs/agent-approvals-security)）。
- **解决（I）**：同时治理两种失效——用户闭眼点"同意"与 agent 越权"做好事"。
- **Falcon 原则（I）**：只对观察/分析/草稿免询问或批量批准；RAM 写入按计划级批量审批；运动、校准、保存 flash、固件升级必须"人在场 + 显式授权"；**绝不让分类器或另一个 agent 充当运动批准者**；固件限幅、INHIBIT、STOP 路径是硬边界，批准与 classifier 均不可越过；重复拒绝升级给人；"用户已同意"只能来自结构化记录，不能来自 agent 的转述。
- **风险（I）**：弹窗过多导致习惯性接受；"Approve all"；把 LLM 分类器当安全论证；把定时任务当作默认授权。

### 4. 从数据回答，而不是从语言回答：证据链 + 可回溯工件
- **事实（S）**：Foxglove 称可问"why a signal dipped"，答案来自该 run 的真实数据，并定位到精确时间戳、信号与原始消息；live 与 replay 共用布局（[visualization](https://foxglove.dev/product/visualization)）。Sentry Seer 从 issue、traces、logs、profiles 与代码做根因分析；Seer 自己完成 RCA 与方案规划，外部 coding agent 只在最后代码生成阶段接手；示例请求强调"Share the list with me before archiving"（[seer](https://docs.sentry.io/product/ai-in-sentry/seer/)，2026-12-08）。GitHub 于 2026-12-15 推出 PR Artifacts：独立证据页，Markdown/HTML 可交互，**可绑定到具体 commit**，agent 可读；官方理由是"when an agent attaches proof of what it checked, reviewers can verify its work"，且"not tied to a fixed set of reports"（[artifacts](https://blog.github.com/changelog/2026-12-15-pull-request-artifacts-public-preview/)）。Claude Code Artifacts 可做带注释 diff、持续填充的调查时间线、方案对比与交互控件，并称"an artifact is a capture of work"；公开访问显示"Content is user-generated and unverified"，版本冲突会拒绝后合并（[artifacts](https://code.claude.com/docs/en/artifacts)）。
- **解决（I）**：有说服力但不可验证的"根因"；证据散落在对话里；截图不可复现；agent 结论无法复核。
- **Falcon 原则（I）**：`Claim {text, kind: observation|hypothesis|recommendation, evidenceRefs[], confidence, missingEvidence[], author, runId}`；证据引用指向不可变对象（会话 + 采样窗 + 信号/单位 + 原始帧/事务 id + 读回 revision + 测量定义 + 事件 id）；界面以 pin/抽屉联动波形；无证据者按 hypothesis 呈现；"证据不足"是合法结果；工件绑定设备/固件/数据集/计划版本；未复核的 agent 工件标注 provenance；报告带证据脚注。
- **风险（I）**：模型摘要、单行状态、图表注释被当作证据；AI 生成未核验报告（GitHub 2026 安全报告称提交量较 2025 全年增长 **119%**，且"unverified, theoretical, or generated without a real understanding"的报告明显上升，[bounty](https://blog.github.com/security/2026-12-10-12-years-of-the-github-security-bug-bounty-program/)）；伪造引用与测量。

### 5. 回执与账本：人、agent、设备写同一只追加事件流
- **事实（S）**：Notion 称每次 agent run 都有完整审计轨迹，记录"what triggered it, what it did, and why"，变更可经版本历史回退，每个 Custom Agent 有独立权限（[notion](https://www.notion.com/product/agents)）。Codex 默认关闭 OTel；开启后事件包含 `codex.tool_decision`（approved/denied，来源为配置或用户）、`codex.tool_result`、会话启动时的 sandbox/approval 策略，prompt 默认脱敏（[agent-approvals-security](https://learn.chatgpt.com/docs/agent-approvals-security)）。Sentry 的 Agents 可观测性提供 Conversations（按 conversation ID 重放 transcript 与时间线）、Traces、LLM Calls 与成本（[agents](https://docs.sentry.io/product/agents/)，2026-10-13）。Claude Code 持久化会话与检查点，并明确"never restarts a row running a shell command… because that would run the command again"（[agent-view](https://code.claude.com/docs/en/agent-view)）。Linear 的 run history 汇总"每次运行改了什么、发了什么"，且同一 loop 多次恢复不会重复催批准（[changelog](https://linear.app/changelog)，2026-12-03/11-05）。
- **解决（I）**：区分"agent 说完成了"与"设备/仓库真的完成了"；排查 agent 自身；审计与回放；成本与时延。
- **Falcon 原则（I）**：单一本地 append-only ledger（人/agent/设备同表）：计划、批准、命令、设备回执、读回、测量、标注、工件、agent span；每条含 actor / trigger / approvedBy / scope / expiry，以及设备侧 `seq + generation + raw frame + ACK/NACK/unknown + readback + revision`；"triggered by / approved by / executed by" 三列可见；replay 只重建视图与证据、**不重新发包**；未知显式标注。
- **风险（I）**：日志成为合规表演；记录 prompt/密钥/私有数据；只记录 agent 不记录人；承诺"可撤销"却没有真实版本链；用重启或重试处理非幂等副作用。

### 6. 环境在场（ambient）≠ 常驻聊天：注意力队列与通知预算
- **事实（S）**：Claude Code agent view 在 footer 显示等待/完成计数，需要输入、完成、失败时通知；开启 reduced motion 时抑制颜色变化与完成计数，屏幕阅读器模式隐藏计数（[agent-view](https://code.claude.com/docs/en/agent-view)）。Claude Duet 主动送晨报、告知"什么需要决定"，频率可调，并解释只每几小时检查一次（否则会更快耗尽额度）（[duet](https://claude.com/resources/articles/claude-duet)）。OpenAI Codex 与 Work Louder 的限量合作硬件 Codex Micro 用六枚 Agent Key 的灯光表示状态：白=空闲、蓝=思考、绿=完成未读、琥珀=需要输入、红=错误，并设 Approve / Decline 实体键、"Priority chats" 排序（[codex-micro](https://learn.chatgpt.com/docs/features/codex-micro)）。OpenAI 通知可按 never / 后台 / 始终配置，权限请求与问题通知分开；Activity 视图集中"未读/运行中/等待回复"（[notifications](https://learn.chatgpt.com/docs/notifications)）。Dots 可把例行进度与需人决策路由到不同渠道，并支持 Take over / Return control（[dots](https://learn.chatgpt.com/docs/dots)）。
- **解决（I）**：漏掉真正需要人的决定；被通知淹没；打断心流；不知道后台在做什么。
- **Falcon 原则（I）**：不设聊天列；agent rail（状态灯 + "需要你"队列 + run 列表）；通知分级——窗口失焦仅 badge，只有"需授权 / 故障 / 审批将过期"可系统级打断，例行进度进 ledger；安静模式与 reduced motion；状态灯由真实事件驱动而非循环动画；决策卡就地呈现，不强制跳收件箱；STOP 永不被任何 agent UI 遮挡。
- **风险（I）**：主动 agent 误判紧急；每步工具调用都弹通知；宠物/头像拟人化；未清空的"done"徽章；自动展开对话抢焦点。

### 7. Agent 改工作区：可审阅的 diff / 工件，而不是只写一段话
- **事实（S）**：Foxglove 内置 agent 可回答"录制里有什么、信号为何跌落"，也可 **build a layout、写 user script、tag events、查找或创建设备**，并称"Any changes need your approval first"；同一文档同时提供 MCP server 路径，而"MCP … Actions apply the moment your agent calls them, no approval prompt"——两种信任模型被明确并置（[agents](https://foxglove.dev/product/agents)）。Linear 的 automation 支持 dry run 与 run history，MCP 可按团队限定范围（[changelog](https://linear.app/changelog)，2026-12-03）。Claude Code Artifact 可对比多个方案、用滑杆调参、附"Copy as prompt"把结果送回会话，并优先采用项目设计 token（[artifacts](https://code.claude.com/docs/en/artifacts)）。Raycast 把常用 prompt 变成一条快捷键命令，并支持项目指令、屏幕上下文（[raycast](https://www.raycast.com/core-features/ai)）。Saleae Logic 2 的 MCP server 可让 AI 工具启动采集、解码协议、导出数据（opt-in、experimental、localhost；[mcp](https://docs.saleae.com/mcp/guides/getting-started)）。
- **解决（I）**：聊天输出无法落到工作区；agent 修改不可见；用户被迫用自然语言重复描述视图与参数。
- **Falcon 原则（I）**：agent 可提议/修改的 workspace 对象限于布局、测量集、标注、报告、校准计划草稿、参数草稿；全部以类型化 diff 审阅（影响哪些视图、撤销方式、前置条件）；L3+ 设备写入与运动不暴露给 agent 直接调用；可先用录制数据 dry-run；布局/测量保存为命名版本，改动可回退；意图/命令入口支持实体引用（`@run`、`#signal`、`t=…`）与 scope chip；对话只用于解释与追问。
- **风险（I）**：聊天侧栏替代工作区；MCP 立即生效绕过审批；隐藏的布局/测量变更；agent 自造测量或参数；把"auto-fix"直接接到设备。

### 8. 仪器/专业工具：单一同步时间轴、测量是一等对象、live 与 replay 同构
- **事实（S）**：Saleae Logic 2 把测量建模为扩展 API 对象（`HorizontalRule`、`VerticalRule`、`Annotation`、`AnalogMeasurer`），有协议 HLA 扩展、控制 GUI 的 automation API，以及新的 MCP 入口（[docs](https://docs.saleae.com/)）。Foxglove 把 3D、视频、变换、标注、地图、Plot、State Transitions、Raw Messages 等 20+ 面板同步到一条时间线；同一布局可调试 live 或回放录制；支持多 run 同步对比与只读分享（[visualization](https://foxglove.dev/product/visualization)）。Rerun 以"one data model"贯穿首录到部署，并索引 recordings（[rerun](https://rerun.com/)）。Marimo 以响应式 DAG、无隐藏状态、**.py 文件可直接 Git**、昂贵计算可标记 stale 而非自动重跑为特征（[marimo](https://marimo.io/)）。Ableton Live 13 提供 Capture Automation、Step Sequencer、Contextual Browsing、Device Slots、最多 32 个 Macro 与自定义映射曲线（[live](https://www.ableton.com/en/live/)）。
- **解决（I）**：工具割裂；live 与 replay 行为不一致；测量与标注不可复用；证据不在同一时间轴；分析不可复现。
- **Falcon 原则（I）**：Scope 保持主画布；测量定义、标注、布局为命名/版本化工件；把"对目标的偏差与限幅"做成一级视图，而非只画原始值；校准用阶段时间轴（依赖、闸门、失败、取消）；多 run 同步对比；live 与 replay 共用渲染与工具；计算值可标 stale；只读分享；采集、记录、显示暂停三者语义分离。
- **风险（I）**：卡片仪表盘与面板爆炸；每个视图一套私有测量；双轴图与暗示因果（FT 提醒读者会默认相关即因果）；把机器人多模态密度照搬到单电机工作台。

## 2. 高 stakes 硬件/运动：自主与授权如何共存

**先事实、后推断**：以下 2.1 只列来源可核对项；2.2 是本文提出的 Falcon 规则，未经批准，且分层命名需由 task-1 固件审计校准（本文不对固件语义下结论）。

### 2.1 来源事实（S）
- **能力与审批是两层**：OpenAI 的 sandbox 决定能碰什么、approvals 决定何时问；换审批人不会扩大 sandbox（[permission-modes](https://learn.chatgpt.com/docs/permission-modes)）。Vercel 的 plan 以 scope 限定批准范围（[permissions](https://vercel.com/docs/agent/chat/permissions)）。
- **计划精确、过期、换目标重批**：Vercel 明言批准只覆盖所列目标/操作/范围/风险，不是会话权限，权限随计划结束/取消而过期（同上）。
- **存在"批准也不可越过"的硬底线**：Claude Duet 列出即使批准也禁止的事项；Claude Code 列出任何模式都不自动批准的动作；OpenAI 自动审查拒绝 critical-risk、high-risk 需足够授权、失败关闭、超时不执行（[duet](https://claude.com/resources/articles/claude-duet)、[permission-modes](https://code.claude.com/docs/en/permission-modes)、[agent-approvals-security](https://learn.chatgpt.com/docs/agent-approvals-security)）。
- **自动审批不可替代高 stakes 人审**：93% 接受率/审批疲劳、真实 overeager 动作 17% 假阴性、"not a drop-in replacement for careful human review on high-stakes infrastructure"（[auto-mode](https://www.anthropic.com/research/claude-code-auto-mode)）。
- **非幂等副作用不重放、停止不等于撤销**：Claude Code 不重启正在运行 shell 命令的 row，因为会再次执行；OpenAI 提醒"Changing an instruction does not undo an action already completed"；Dots 说明"stopping a task doesn't undo actions it has already completed"（[agent-view](https://code.claude.com/docs/en/agent-view)、[working-with-agents](https://learn.chatgpt.com/docs/working-with-agents)、[dots](https://learn.chatgpt.com/docs/dots)）。
- **仪器领域已有 agent 接入，但审批模型不一致**：Foxglove 内置 agent 变更需批准，MCP 路径立即生效；Saleae MCP 为 opt-in/experimental，可启动采集与导出；Sentry Seer 把分析留在 Seer、外部 coding agent 只在最后代码生成阶段接手，并指出 Seer Agent 的 org-wide 查询目前没有更细粒度访问控制（[foxglove](https://foxglove.dev/product/agents)、[saleae](https://docs.saleae.com/mcp/guides/getting-started)、[seer](https://docs.sentry.io/product/ai-in-sentry/seer/)）。

### 2.2 设计推断（I）：Falcon 的授权/证据规则（待评审）

| 层 | 典型动作 | 默认发起者 | 授权与前置 |
| --- | --- | --- | --- |
| L0 观察 | 读波形、事件、参数、读回、原始帧 | 人 / agent 自动 | 只读；不改变采集与设备状态 |
| L1 分析 | 找异常、对比 run、拟合、给假设与证据 | 人 / agent 自动，可后台 | 只读；输出区分 hypothesis / finding |
| L2 草稿/工件 | 布局、测量集、标注、报告、参数草稿、校准计划草稿 | agent 提议，人保存 | diff 审阅；不写设备、不产生运动 |
| L3 暂存/配置 | 写 RAM 参数、使能/失能、限幅/模式配置 | 人显式批准 | 绑定设备+世代+固件+参数+范围；单次、TTL；读回 |
| L4 运动/校准 | 使能运动、轨迹、校准阶段、清故障/重启 | 仅人，且在场 | 固件门禁；限幅/时长；STOP 可及；不自动、不续跑 |
| L5 持久化/固件 | 保存 flash、升级、恢复 | 人，独立批准 | 独立事务；不并入 L3/L4 |

- **原则 1｜授权是动作签名，不是身份或会话权限**：一项批准 = `(设备, 连接世代, 固件构建, 目标对象/参数, 新值/目标/限幅/时长, 单次 nonce, 过期时间)`；任何字段变化即需新计划；批准不跨设备、不跨会话、不跨固件版本继承。
- **原则 2｜能力是墙，不是审批对象**：固件电流/温度/位置/速度限制、INHIBIT、STOP 路径不可被批准、自动模式或 agent 绕过；计划卡必须列出"批准也不能越过"的约束，并显示固件拒绝原因。
- **原则 3｜计划与 diff 先于执行**：参数显示 before/after、单位、范围检查；运动显示方向、幅值、时长、限幅、将记录的信号、失败与取消后的物理状态；校准显示阶段依赖、预计时长、失败不写 flash、取消行为；先提供录制数据上的 dry-run/回放校验。
- **原则 4｜回执以设备为准**：宿主只汇总设备回执（序号、连接世代、原始帧、ACK/NACK/超时/未知、读回值、修订号）；旧世代回执丢弃或标记；绝不把 pending 动画、进度条或模型判断当成功；"未知"需要人工处置；回执不等于功率级安全（与现有体验规范一致）。
- **原则 5｜中断语义互斥且最高优先**：STOP 不受计划、pending 请求或 agent UI 阻塞，agent 只能请求暂停而不能阻止停止；pause view / pause acquisition / stop motion / cancel calibration / stop agent 名称与行为分离；取消校准必须进入定义好的安全态并保留部分回执；断线、重连、超时后不自动续跑。
- **原则 6｜非幂等不重放**：ledger 的 replay 只用于重建视图与证据，不重新下发命令；运动、校准、写参数、保存 flash 不得因重试、重启、重连而重复执行；失败/超时保留"未知"，要求读回或重新观察后再决策。
- **原则 7｜权限单点、客户端无关**：UI、CLI、脚本、内置 agent、外部 MCP/agent 必须走同一个 authority 服务与同一审批闸门；不提供绕过审批的运动/写入 MCP 工具；外部 agent 与内置 agent 权限一致；Foxglove 的"内置需批准 / MCP 立即生效"是明确反例；同设备同刻只允许一个控制所有者。
- **原则 8｜证据与审计闭合**：claim 必须引用证据；run 以 span 树叠在统一 ledger；界面显示 triggered by / approved by / executed by；agent 摘要与模型行摘要标注为生成内容；工件/导出包绑定设备、固件、数据集与修订。
- **界面形状（I）**：`意图入口 → 计划卡 → 授权 → 执行回执 → 证据/工件` 作为一条流程，落在可收起的侧轨与抽屉里，不占 Scope 主画布；STOP 常驻且审批 sheet 不遮挡它；agent 的"正在想/正在做"来自真实事件，不用装饰性动画填充等待。

## 3. 视觉工艺笔记

- **配色（部分已批准，部分为推断）**：暖白/暖黑 + 品牌橙已在 [DESIGN.md](../../../DESIGN.md) 批准，外部参照为 Cursor 的暖色系统。仪器与 DAW 类工具的公开视觉语言常见"中性暗色 + 高密度"（I，本轮未做像素级核对，仅作方向参照）。**推断**：暖纸色 + 石墨 + 单一信号橙足以形成差异化，但"奶油底 + 橙按钮"不会自动高级——高级感来自对齐、留白层级、细线、数值排版与真实状态，而非色值；成功/错误/波形信号色必须独立于品牌橙，且不能只靠颜色。
- **三声部排版**：IBM Plex 是同时含 Sans / Mono / Serif / Condensed 的超级家族（[ibm.com/plex](https://www.ibm.com/plex/)，2025-08-06 更新）；Vercel Geist 也扩展到 Sans / Serif / Mono / Pixel（[vercel.com/font](https://vercel.com/font)）；Berkeley Mono 以"control panel / datasheet / calibrated precision"为自我描述，但其商业授权一般不允许用于 IDE/终端/编辑器等应用，且不兼容开源应用，**只适合作气质参照，不应未经审查打包**（[usgraphics](https://usgraphics.com/products/berkeley-mono)）。**推断**：Scope/控制区维持已批准的系统 sans + mono；若批准新字体，优先一个开源超级家族；serif 只用于校准报告、证据说明、结论叙述等"文档面"，以形成图表/数据表（datasheet）的编辑感；mono 负责数值、单位、ID、时间；数字用 tabular figures，按小数点/单位对齐；工作区内不出现营销式巨标题。
- **编辑式数据展示**：FT Visual Vocabulary 按"deviation / correlation / ranking / distribution / change over time / part-to-whole / magnitude"选择符号，并提醒读者容易把相关读成因果、谨慎使用双轴（[FT](https://github.com/Financial-Times/chart-doctor/tree/main/visual-vocabulary)）。**推断**：Falcon 的一级图应优先表达"对目标的偏差 + 限幅/容差带"，而非堆叠原始量；校准用阶段时间轴；多 run 用同步小倍数；事件/状态转换表与波形共享时间轴；证据脚注写清数据源、设备、固件、时间窗、测量定义与修订。
- **触感与运动**：Ableton Live 13 的 Capture Automation、Step Sequencer、Contextual Browsing、Device Slots 说明专业工具仍在投资"捕获意图→再整理"的直接操作流（[ableton](https://www.ableton.com/en/live/)）。**推断**：Falcon 的"触感"应是低延迟反馈、明确的 pressed/detent、键盘和弦、鼠标锚定缩放、直接标注，而不是拟物旋钮、拉丝金属或假硬件面板；动效只用于真实状态迁移；reduced motion 下关闭脉冲/颜色渐变动画；等待/工作状态由事件驱动；禁止无限循环的"AI 光效"。
- **边界**：serif 引入、任何新字体依赖、配色微调均属 Proposed，需按 DESIGN.md 流程确认；本文不改变已批准基线。

## 4. What not to copy（反模式）

- **聊天侧栏/角落"Ask AI"**：agent 接触不到 Scope、测量与设备状态，只能解释；正确形态是 agent 的运行轨道 + 工作区 diff + 证据抽屉。
- **发光 AI 球、aura、人格吉祥物**：OpenAI 的 pets / dots 作为消费级情感界面成立，但仪器需要可信的 4–6 态状态灯，不需要"脸"；把它们搬进精密工具会削弱严肃性。
- **假流式、假进度、思考剧场**：把动画当成正在发生的证据；进度只应来自真实阶段/回执；诚实如"possibly low memory — not a confirmed cause"反而更可信。
- **审批疲劳与橡皮图章**：每读一次都弹窗、"Approve all"、同一 loop 反复催批；同时也不要用 LLM 分类器替代高 stakes 人审。
- **卡片仪表盘/KPI 首页/任意 docking**：矩形卡片替代不了波形与时间轴；Foxglove 的 20+ 面板服务于多模态机器人，不是单电机工作台的默认配置；不要"一屏全能"。
- **自动批准/自动续跑/错误重试**：bypass 模式、MCP 立即生效、自动模式跑运动、重连恢复运动、重放非幂等命令，都是同一类危险：把"授权"降级为"默认"。
- **没有证据的断言**：无链接的"根因"、无测量的"改善"、模型生成的报告/摘要当作证据；AI 生成的未核验报告洪流已是 2026 年真实问题（GitHub bounty 数据）。
- **"未来感"视觉陈词**：玻璃拟态、霓虹渐变、发光边框、AI 星标、"科技蓝"暗色、拟物旋钮、营销巨标题、无层级的奶油+橙。
- **通知轰炸与监控式主动**：每步通知、默认"一直盯着"、把误判的紧急事项推到用户面前；主动必须先有明确范围、频率与关闭方式。
- **隐藏"生成/未知/过期"**：不标模型来源、不给置信度定义却展示百分比、把过期数据画成实时；应显式标注 generated / unverified / stale / unknown。

## 5. 来源

**Agent-native 与授权**
- Claude Code：[agent view](https://code.claude.com/docs/en/agent-view)（research preview）· [permission modes](https://code.claude.com/docs/en/permission-modes) · [desktop](https://code.claude.com/docs/en/desktop) · [artifacts](https://code.claude.com/docs/en/artifacts)（访问 2026-12-16）
- Anthropic：[How we built Claude Code auto mode](https://www.anthropic.com/research/claude-code-auto-mode)（研究页，访问 2026-12-16）· [Introducing Claude Duet](https://claude.com/resources/articles/claude-duet)（2026-10-21，2026-12-10 更新）· [Claude Duet product](https://claude.com/product/claude-duet)
- OpenAI：[agent approvals & security](https://learn.chatgpt.com/docs/agent-approvals-security) · [working with agents](https://learn.chatgpt.com/docs/working-with-agents) · [permission modes](https://learn.chatgpt.com/docs/permission-modes) · [Codex Micro](https://learn.chatgpt.com/docs/features/codex-micro) · [dots](https://learn.chatgpt.com/docs/dots) · [notifications](https://learn.chatgpt.com/docs/notifications)（访问 2026-12-16）· [Codex product](https://chatgpt.com/codex/)
- Vercel：[Vercel Agent](https://vercel.com/docs/agent)（2026-09-18，public beta）· [Vercel Agent Permissions](https://vercel.com/docs/agent/chat/permissions)（2026-09-18）· [Investigation](https://vercel.com/docs/agent/investigation)（2026-09-18）
- Sentry：[Seer](https://docs.sentry.io/product/ai-in-sentry/seer/)（2026-12-08）· [Agents](https://docs.sentry.io/product/agents/)（2026-10-13）
- GitHub（changelog，公开预览/预览）：[PR artifacts](https://blog.github.com/changelog/2026-12-15-pull-request-artifacts-public-preview/)（2026-12-15）· [Agent Merge](https://blog.github.com/changelog/2026-12-15-agent-merge-in-the-cloud-adds-review-fixes-and-easier-rollout-at-scale/)（2026-12-15）· [Copilot computer use in cloud](https://blog.github.com/changelog/2026-12-15-github-copilot-computer-use-available-on-linux-and-in-the-cloud-select-an-option/)（2026-12-15）· [12 years of GitHub Bug Bounty](https://blog.github.com/security/2026-12-10-12-years-of-the-github-security-bug-bounty-program/)（2026-12-10）
- Linear：[Linear for Agents](https://linear.app/agents)（访问 2026-12-16）· [Changelog](https://linear.app/changelog)（dry run / run history / team-scoped MCP：2026-12-03；loop 审批去重：2026-11-05）
- Notion：[Notion Agents](https://www.notion.com/product/agents)（访问 2026-12-16）· Raycast：[Raycast AI](https://www.raycast.com/core-features/ai)（访问 2026-12-16）
- Cursor/Grok Build 路径记录：[docs.grok.com/build](https://docs.grok.com/build)（cursor.com/docs 重定向；仅读取 overview，未纳入具体结论）

**仪器、工程工具与可复现分析**
- Foxglove：[Agents](https://foxglove.dev/product/agents) · [Visualization](https://foxglove.dev/product/visualization)（访问 2026-12-16）
- Saleae：[Logic 2 API docs](https://docs.saleae.com/) · [Logic 2 MCP Server](https://docs.saleae.com/mcp/guides/getting-started)（experimental，opt-in）· Rerun：[rerun.com](https://rerun.com/) · Marimo：[marimo.io](https://marimo.io/) · Ableton：[Live 13](https://www.ableton.com/en/live/)（访问 2026-12-16）

**视觉/排版**
- [DESIGN.md](../../../DESIGN.md) 与其所引 Cursor 视觉参考（仓库内已批准方向）· [IBM Plex](https://www.ibm.com/plex/)（2025-08-06 更新）· [Vercel Geist](https://vercel.com/font) · [Berkeley Mono / TX-02](https://usgraphics.com/products/berkeley-mono)（商业字体，授权限制见页面）· [FT Visual Vocabulary](https://github.com/Financial-Times/chart-doctor/tree/main/visual-vocabulary)（经典资料，访问 2026-12-16）

**未核实/未覆盖（如实标注）**：`web_search` 工具 401，因此没有可复用的搜索引擎结果；Devin、Amp、Tektronix/Keysight、Onshape/KiCad 未取到可引用的界面级细节（Bing 结果不足以支撑结论），全部未采用。Vercel 博客与 Sentry 产品页正文在抓取中被折叠，本文只引用可读的官方文档；Linear `/agents` 仅取到首屏，细节以 changelog 为准。各页面如显示 published/updated 日期已随文标注，否则按访问日期（2026-12-16）记录。本文未运行任何产品，也不声称做过界面实测。
