# Project Status

基线日期：2026-12-12。

| 项目 | 状态 |
| --- | --- |
| 项目名 | Falcon Studio，用户已采用 |
| FOUNDATION-00 | 初始文档已交付；[历史收尾报告](evidence/2026-11-26-foundation-closeout.md) |
| FOUNDATION-00B / Skill integration | [非 UI 地基补全](evidence/2026-11-27-foundation-completion.md)：需求细化、行为契约、验收矩阵及 Skill 执行草案已提交；原版脚本已安装实跑，全仓审计与各工作区初始化见对应报告 |
| 应用代码 | **首个前端工程已可运行**（2026-12-12 起，2026-12-13 完成 34 轮迭代，已合并 main）：[apps/frontend](../apps/frontend/README.md) 零第三方依赖 Mock 切片——工作台 B 固定分屏（左栏控制 + 参数面板 + 三轨波形）+ 全局设备面板（覆盖/压挤切换、诊断摘要复制）+ 底部事件/记录面板（筛选/搜索/键盘、覆盖/压挤、与设备面板共存），含 i18n/浅深主题/门禁/写入门槛/STOP 语义/波形键盘与游标键/图例显隐/草稿计数与可见校验/偏好持久化/可访问性（状态播报、减少动效、焦点可见、对比度、焦点管理、禁用原因、高对比度）/操作幂等/断开撤销使能；含 i18n、文本术语、文档一致性与性能预算审计。证据见[前端切片报告](evidence/2026-12-12-frontend-01f.md)（`node --test` 99/99、headless 运行验证 127/127、审计 error 0）。后端核心、桌面壳、生成契约、真实传输尚不存在 |
| 技术栈 | 候选；**TECH-01 已过止损期（2026-12-11），`.decision-tech-01` 待负责人裁定暂停/归档**；D-01/D-02 未决。前端零依赖是临时边界，不冻结生产栈 |
| DESIGN-01 | [视觉基调](../DESIGN.md)（浅/深）与[设计系统基线](product/design-system.md)已确认；[IA 已批准](product/design-01c2/ia-research.md)（两页签 + appbar 全局设备面板，2026-11-29）；[工作台 B 固定分屏已确认](product/design-01c2/README.md)；[设备面板 D1–D9 已批准](product/design-01c2/device-research.md)、探索稿已交付**待 D9 逐条验收**；[校准页调研已批准](product/design-01c2/calibration-research.md)、探索稿 v2 **待逐区反馈**（布局未验收 → 未实现） |
| 固件支持 | [固定版本文档核查](architecture/device-compatibility.md)（@ f93e47a）；未实现 Host 适配。2026-12-12 上游仓库不可访问，未能复核 |
| 真实硬件与安全 | 未验收；不具备物理控制发布资格 |
| 许可 / 商标 / 发行 | 待决策；无正式版本 |

## 当前下一步

1. **前端切片已交付**（[证据](evidence/2026-12-12-frontend-01f.md)，36 轮迭代，已合并 main）：`node --test` 99/99、headless 运行验证 127/127、审计 error 0/warn 0。待负责人：①设备面板 **D9 逐条验收**；②校准页探索稿 v2 **逐区反馈**（决定何时实现校准页）；③是否把浮动参数面板纳入下一轮；④是否导入参数 schema 全量 113 行（需上游仓库访问或生成表）；⑤记录文件格式草案（CONTRACT §8，未批准）与真实传输/记录写盘；⑥真实键鼠/DPI/高对比度人工走查（DESIGN-01E）、WebView2 壳内运行。
2. **TECH-01 止损待裁定**：工作区已到止损期限 2026-12-11，`de.py status` 的 next 为 null，需负责人对照决策卡决定「暂停受阻步骤 / 返回方向计划 / 另定验证环境」或「止损归档」；`ARCH-01` 未启动，D-01/D-02 仍阻塞正式技术门禁。
3. **既有未决**：非 UI 需求细化、参考机定夺（本机 i5-10200H/Win10 候选）、实验依赖审批；具体未决事项、角色与关闭条件见[开发计划 §6](engineering/roadmap.md)。

跨会话前端阶段应在负责人确认后按 `deciding-and-executing` 标准档建工作区并过 Gate AB；本次切片为轻量档，不替代 ARCH-01/TECH-01 门禁。后续每个里程碑完成时就地更新本文，证据放在对应报告或提交中。
