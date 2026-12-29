# Project Status

基线日期：2026-12-12；Rust 核心：2026-12-28（分支 `feat/rust-core`）；Gen 3 工作台：2026-12-21（分支 `design/gen3-round`）；GEN2 前端设计预览追加：2026-12-16（分支 `design/studio-gen2`，未合并）；第二轮文案与视觉精修：2026-12-16 晚；自评审精修：2026-12-17；独立评审收尾：2026-12-17；竞品实测与再评审：2026-12-17（只评审）；本地运行集与证据 manifest 窄切片：2026-12-18（分支 `feat/gen2-evidence-loop`，未合并、未 push）；同日「留白 · 克制」视觉打磨（仅视觉/文案，打磨后 08:44–08:47 PST 复验）及 UI 文案减负（仅文案/局部容器，减负后 10:03–10:06 PST 最终复验）。

| 项目 | 状态 |
| --- | --- |
| 项目名 | Falcon Studio，用户已采用 |
| FOUNDATION-00 | 初始文档已交付；[历史收尾报告](evidence/2026-11-26-foundation-closeout.md) |
| FOUNDATION-00B / Skill integration | [非 UI 地基补全](evidence/2026-11-27-foundation-completion.md)：需求细化、行为契约、验收矩阵及 Skill 执行草案已提交；原版脚本已安装实跑，全仓审计与各工作区初始化见对应报告 |
| 应用代码 | **首个前端工程已可运行**（2026-12-12 起，2026-12-13 完成 34 轮迭代，已合并 main）：[apps/frontend](../apps/frontend/README.md) 零第三方依赖 Mock 切片——工作台 B 固定分屏（左栏控制 + 参数面板 + 三轨波形）+ 全局设备面板（覆盖/压挤切换、诊断摘要复制）+ 底部事件/记录面板（筛选/搜索/键盘、覆盖/压挤、与设备面板共存），含 i18n/浅深主题/门禁/写入门槛/STOP 语义/波形键盘与游标键/图例显隐/草稿计数与可见校验/偏好持久化/可访问性（状态播报、减少动效、焦点可见、对比度、焦点管理、禁用原因、高对比度）/操作幂等/断开撤销使能；含 i18n、文本术语、文档一致性与性能预算审计。证据见[前端切片报告](evidence/2026-12-12-frontend-01f.md)（`node --test` 99/99、headless 运行验证 129/129、审计 error 0）。后端核心、桌面壳、生成契约、真实传输尚不存在 |
| 技术栈 | **已定**：Rust 核心、网页界面、Tauri 外壳（[记录](decisions/2026-12-22-rust-core-web-ui.md)）；依赖仍逐项审批。`TECH-01` 已过止损期（2026-12-11），`.decision-tech-01` 待负责人裁定归档 |
| DESIGN-01 | [视觉基调](../DESIGN.md)（浅/深）与[设计系统基线](product/design-system.md)已确认；[IA 已批准](product/design-01c2/ia-research.md)（两页签 + appbar 全局设备面板，2026-11-29）；[工作台 B 固定分屏已确认](product/design-01c2/README.md)；[设备面板 D1–D9 已批准](product/design-01c2/device-research.md)、探索稿已交付**待 D9 逐条验收**；[校准页调研已批准](product/design-01c2/calibration-research.md)、探索稿 v2 **待逐区反馈**（布局未验收 → 未实现）。GEN2 预览在独立分支重新提案校准/记录与整体 IA（见下行），**不改变本行已批准状态** |
| GEN2 前端设计预览 | **已由 Gen 3 取代，停止投入**（分支 `design/studio-gen2`，未合并；第二轮精修 + 自评审 + 独立评审收尾 + 竞品实测与再评审均已完成；2026-12-18 窄切片见下行）：暖纸观察场 + 深色台架控制台；Bench / Tune / Calibrate / Record + 覆盖层（设备信息 / 参数列表 / 计划 / 采集 / Falcon / 命令面板 / 设置）；仅 Mock、零第三方运行时依赖。证据：[设计提案](design/gen2/README.md)、[独立评审](design/gen2/review-gen2-independent.md)、[2026-12 竞品实测与再评审](design/gen2/competitive-review-2026-12-17.md)、[设计系统提案](design/gen2/design-system.md)、[验证](design/gen2/verification.md)、[无障碍量化审计](design/gen2/a11y-audit-2026-12-17.md)（2026-12-17 历史运行：`npm test` **50/50**；Chrome headless **356/356**、37 张截图、3 个下载、剪贴板 276 字符；i18n **900 键**对齐；0 console error / 0 HTTP ≥400；计划结果证据图、观察退役、Tune 运行中草稿合同、P-014 常驻入口、浮层焦点循环、关键对比度与导出互链；仍验证 Chrome 158 headless + Mock）。竞品再评审新增 P0/P1/P2 建议与 D8–D12 待决。**不替代 DESIGN-01 已批准基线**，未做真实设备/人工可用性/读屏/真实 DPI/性能验收；系统性小字号、Canvas 非视觉等价物、结构化记录仍列未解决 |
| GEN2 2026-12-18 窄切片（D8 → P0-1/P0-2） | **已由 Gen 3 取代，停止投入**；负责人授权执行的独立分支切片（`feat/gen2-evidence-loop`，基于 `design/studio-gen2`，未合并 `main`、未 push）：浏览器本地 IndexedDB 运行集（默认保留 20 条、生命周期自动成稿、刷新后连接页入口/只读重开、采集 T1/T2 与标注保存生成新修订并保留前版、封存、单条删除与全部清空二次确认）；证据 `falcon-studio.gen2.evidence-manifest/1`、可读报告/复制摘要、产物快照哈希与重复导出复用；损坏 raw 跳过保留、IndexedDB 不可用/写失败内存降级提示。同日另按负责人授权完成「留白 · 克制」视觉打磨与随后 UI 文案减负（仅视觉/文案/局部容器）：证据块改开放发丝线带、每面单一主操作、记录页预算收紧、连接页本地卡/清空确认/采集标注与示例空态去重（前后对照见执行记录 §10）；删/压缩重复脚注、持续解释与说教式提醒，Tune 确认卡只留 tag/差异/动作（见 §11）。证据：[2026-12-18 执行记录](design/gen2/round-2026-12-18-persistence-evidence.md)、[验证](design/gen2/verification.md)（`npm test` **68/68**；Chrome 159.0.8154.110 headless **545/545**、**55 张重拍截图**（视觉打磨与文案减负后均全量重拍）、**10 个下载**、剪贴板 276 字符；i18n **1,090 键**对齐；0 console error / 0 HTTP ≥400；新增图 30–44；文案减负后最终复验 10:03–10:06 PST）。仅 Mock/仅本地浏览器：无后端/云同步/跨设备/崩溃恢复/逐点持久化；真实配额、多标签、其他浏览器与隐私模式未验；哈希只作本地完整性/版本辅助，非法律签署或真机证据。`D8` 契约（schema/保留/自动成稿/隐私说明）仍待负责人批准，未改安全/校准语义，未做 P0-3/P0-4/P0-5、A/B 与全站字号重排 |
| Gen 3 工作台 | **正式方向（2026-12-22 批准），可运行原型**：[设计提案](design/gen3/README.md)、[运行与验证](../apps/workbench/README.md)。负责人要求推翻既有设计重做；一台电机的总工作台，连接、标定、运行、调试、诊断、记录六处，接固件自带的板级仿真并走真实串口协议。三轮 AI 评审的结论与取舍见[评审记录](design/gen3/review.md)，没有真人参与；AI 代理试用后的修正见[记录](evidence/2026-12-29-trial-fixes.md)。接真板的入口已写好，只能低速转几秒，**还没有接过真板**；CAN 未接。设备一侧已由 Rust 核心承担，Node 只剩网页服务 |
| Rust 核心 | **第 1–3 步完成**：[核心与命令行](../crates/falcon/README.md)。运行、停止、试动、六步标定和参数写入都由 Rust 执行，**只接虚拟电机**（[记录](evidence/2026-12-28-rust-core-motion.md)）。真板模式和异常自动停已写好，用虚拟电机扮演真板测过（[记录](evidence/2026-12-28-board-mode-virtual.md)、[不上电的补充检查](evidence/2026-12-28-checks-without-power.md)）；真板至今只读过，本仓库的程序没有让真电机转过 |
| 固件瘦身建议 | **第 1–3 项已由固件方落实并合入其 `main`（`2e3bbb6`，2026-12-24 核对）**：驱动映像 117,720 B，剩 9,256 B（固件方数字，未复测）；第 4、5 项暂缓。[建议原文](evidence/firmware-size-2026-12-22/README.md)中的大小基于 `1f55aab` |
| 固件下一步计划 | **负责人已批准（2026-12-24）**，低速一段已做完：齿槽补偿、编码器每圈 36 次修正和新速度增益都已存到 Board1（存储序号 23），修正已合入固件 `main`。空载 ±6 rad/s 达标，±3 在目标附近，±1 在新增益下平均达标。带宽不再提高，实测余量只有约 2 倍（旧增益）。断电再上电、带负载、第二台电机都没有验证。[计划与证据](evidence/firmware-plan-2026-12-24/README.md) |
| 固件支持 | 工作台与 Rust 核心按固件 `main` / `30a0f5f`（2026-12-27 导入）：参数 135 项、指纹 `0x5757EBAE`，消息编号与官方帧自 `719cbb8` 以来没有变。Rust 核心另认识 Board1 以前的 `e95ebe5`（131 项）；**用新固件只读真板还没有做过**。标定多了第六步（编码器低速修正），惯量一步改为朝一个方向连续转。旧[固定版本文档核查](architecture/device-compatibility.md)（@ f93e47a）与[领域审计](design/gen2/audit-hollow-gimbal.md)（`f528d65`）只作历史 |
| 真实硬件与安全 | 未验收；不具备物理控制发布资格 |
| 许可 / 商标 / 发行 | 待决策；无正式版本 |

## 当前下一步

0. **真板第一次由工作台转动**：[计划](engineering/board-first-motion.md)第一段（只改软件）已完成；第二段锁定演练要打开 COM3，待负责人同意。每次接板和上电仍单独同意。[技术路线](decisions/2026-12-22-rust-core-web-ui.md)第 4 步 Tauri 安装包排在它后面。放开更多之前还缺什么，见[工作台说明](../apps/workbench/README.md#安全边界)。工作台的转速参考范围要按 [Board1 记录](evidence/2026-12-22-board1-read-only.md)里的噪声修订。旧的 Node 设备代码（`apps/workbench/host/` 下 `session`、`link`、`messages`、`wire` 与对应测试）是删除候选，等负责人确认。
1. **Gen 1（[证据](evidence/2026-12-12-frontend-01f.md)）与 Gen 2 前端停止投入**，由 Gen 3 取代；其待评审项（含 `D8`–`D12`）随之作废，资料留在 [design/gen2](design/gen2/README.md)。
2. **TECH-01 止损待裁定**：工作区已到止损期限 2026-12-11，`de.py status` 的 next 为 null，需负责人对照决策卡决定「暂停受阻步骤 / 返回方向计划 / 另定验证环境」或「止损归档」；`ARCH-01` 未启动；D-02 的技术栈部分已定，依赖预算和 D-01 未决。
3. **既有未决**：非 UI 需求细化、参考机定夺（本机 i5-10200H/Win10 候选）、实验依赖审批；具体未决事项、角色与关闭条件见[开发计划 §6](engineering/roadmap.md)。

跨会话前端阶段应在负责人确认后按 `deciding-and-executing` 标准档建工作区并过 Gate AB；本次切片为轻量档，不替代 ARCH-01/TECH-01 门禁。后续每个里程碑完成时就地更新本文，证据放在对应报告或提交中。
