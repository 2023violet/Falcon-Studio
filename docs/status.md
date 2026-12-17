# Project Status

基线日期：2026-12-12；GEN2 前端设计预览追加：2026-12-16（分支 `design/studio-gen2`，未合并）；第二轮文案与视觉精修：2026-12-16 晚。

| 项目 | 状态 |
| --- | --- |
| 项目名 | Falcon Studio，用户已采用 |
| FOUNDATION-00 | 初始文档已交付；[历史收尾报告](evidence/2026-11-26-foundation-closeout.md) |
| FOUNDATION-00B / Skill integration | [非 UI 地基补全](evidence/2026-11-27-foundation-completion.md)：需求细化、行为契约、验收矩阵及 Skill 执行草案已提交；原版脚本已安装实跑，全仓审计与各工作区初始化见对应报告 |
| 应用代码 | **首个前端工程已可运行**（2026-12-12 起，2026-12-13 完成 34 轮迭代，已合并 main）：[apps/frontend](../apps/frontend/README.md) 零第三方依赖 Mock 切片——工作台 B 固定分屏（左栏控制 + 参数面板 + 三轨波形）+ 全局设备面板（覆盖/压挤切换、诊断摘要复制）+ 底部事件/记录面板（筛选/搜索/键盘、覆盖/压挤、与设备面板共存），含 i18n/浅深主题/门禁/写入门槛/STOP 语义/波形键盘与游标键/图例显隐/草稿计数与可见校验/偏好持久化/可访问性（状态播报、减少动效、焦点可见、对比度、焦点管理、禁用原因、高对比度）/操作幂等/断开撤销使能；含 i18n、文本术语、文档一致性与性能预算审计。证据见[前端切片报告](evidence/2026-12-12-frontend-01f.md)（`node --test` 99/99、headless 运行验证 129/129、审计 error 0）。后端核心、桌面壳、生成契约、真实传输尚不存在 |
| 技术栈 | 候选；**TECH-01 已过止损期（2026-12-11），`.decision-tech-01` 待负责人裁定暂停/归档**；D-01/D-02 未决。前端零依赖是临时边界，不冻结生产栈 |
| DESIGN-01 | [视觉基调](../DESIGN.md)（浅/深）与[设计系统基线](product/design-system.md)已确认；[IA 已批准](product/design-01c2/ia-research.md)（两页签 + appbar 全局设备面板，2026-11-29）；[工作台 B 固定分屏已确认](product/design-01c2/README.md)；[设备面板 D1–D9 已批准](product/design-01c2/device-research.md)、探索稿已交付**待 D9 逐条验收**；[校准页调研已批准](product/design-01c2/calibration-research.md)、探索稿 v2 **待逐区反馈**（布局未验收 → 未实现）。GEN2 预览在独立分支重新提案校准/记录与整体 IA（见下行），**不改变本行已批准状态** |
| GEN2 前端设计预览 | **设计提案 + 可运行原型，待负责人评审**（2026-12-16，分支 `design/studio-gen2`，未合并；已完成第二轮文案/术语/可读性精修）：暖纸观察场 + 深色台架控制台；Bench / Tune / Calibrate / Record + 覆盖层（设备信息 / 参数列表 / 计划 / 采集 / Falcon / 命令面板 / 设置）；仅 Mock、零第三方运行时依赖。证据：[设计提案](design/gen2/README.md)、[设计系统提案](design/gen2/design-system.md)、[验证](design/gen2/verification.md)（`npm test` 38/38；Chrome headless 298/298、35 张截图、3 个下载、剪贴板 270 字符；i18n 876 键对齐；0 console error / 0 HTTP ≥400）。**不替代 DESIGN-01 已批准基线**，未做真实设备/人工可用性/无障碍/性能验收 |
| 固件支持 | 固定版本基线已按 `Hollow-Gimbal` @ `tune/velocity-loop` / `f528d65`（2026-12-16）审计更新：[领域审计](design/gen2/audit-hollow-gimbal.md)（122 项、固件 2.0.0、UART V1、指纹 `0xCD9961E4`、29 条消息；Board1 锁定镜像；CAL-8 被拒、CAL-9 未上板）；旧[固定版本文档核查](architecture/device-compatibility.md)（@ f93e47a）仅作历史基线。未实现 Host 适配/真实传输 |
| 真实硬件与安全 | 未验收；不具备物理控制发布资格 |
| 许可 / 商标 / 发行 | 待决策；无正式版本 |

## 当前下一步

1. **GEN2 前端设计预览待评审**（2026-12-16，`design/studio-gen2`；第二轮精修已完成）：查看 [设计提案](design/gen2/README.md) / [截图与验证](design/gen2/verification.md)；待负责人决定视觉方向（暖纸/深色台架/衬线标题/新色值）、IA（四工作区 + 覆盖层）与剩余字号密度是否接受（[D1–D6](design/gen2/README.md#10-待负责人决策与下一步)）；仍可改进项见 [README §10.1](design/gen2/README.md#101-仍可改进项第二轮交付时已知未在本轮解决)（9–10 px 辅助文字、1280 紧、1920 未限宽、参数说明与协议说明仍英文原文、Falcon 规则回答、无读屏/DPI/对比度实测）。Hollow-Gimbal 事实已更新为 f528d65 审计基线（CAL-8 仍被拒、CAL-9 未上板）。
2. **前端切片已交付**（[证据](evidence/2026-12-12-frontend-01f.md)，37 轮迭代，已合并 main）：`node --test` 99/99、headless 运行验证 129/129、审计 error 0/warn 0。待负责人：①设备面板 **D9 逐条验收**；②校准页探索稿 v2 **逐区反馈**（决定何时实现校准页）；③是否把浮动参数面板纳入下一轮；④是否导入参数 schema 全量 113 行（需上游仓库访问或生成表）；⑤记录文件格式草案（CONTRACT §8，未批准）与真实传输/记录写盘；⑥真实键鼠/DPI/高对比度人工走查（DESIGN-01E）、WebView2 壳内运行。
3. **TECH-01 止损待裁定**：工作区已到止损期限 2026-12-11，`de.py status` 的 next 为 null，需负责人对照决策卡决定「暂停受阻步骤 / 返回方向计划 / 另定验证环境」或「止损归档」；`ARCH-01` 未启动，D-01/D-02 仍阻塞正式技术门禁。
4. **既有未决**：非 UI 需求细化、参考机定夺（本机 i5-10200H/Win10 候选）、实验依赖审批；具体未决事项、角色与关闭条件见[开发计划 §6](engineering/roadmap.md)。

跨会话前端阶段应在负责人确认后按 `deciding-and-executing` 标准档建工作区并过 Gate AB；本次切片为轻量档，不替代 ARCH-01/TECH-01 门禁。后续每个里程碑完成时就地更新本文，证据放在对应报告或提交中。
