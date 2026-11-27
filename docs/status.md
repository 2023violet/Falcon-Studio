# Project Status

基线日期：2026-11-27。

| 项目 | 状态 |
| --- | --- |
| 项目名 | Falcon Studio，用户已采用 |
| FOUNDATION-00 | 文档地基已交付；[收尾报告](evidence/2026-11-26-foundation-closeout.md) 记录证据边界，原版静态审计待运行 |
| 应用代码 / 构建 / CI | 正式应用尚不存在；[TECH-01 实验](../labs/tech-01/README.md) 已实现部分数据路径和跨语言管道记录实验 |
| 技术栈 | 候选；[TECH-01C 跨语言传输与记录实验](evidence/2026-11-26-tech-01c.md) 已完成；Rust/Tauri、MCAP、目标桌面与 GPU 未裁决 |
| DESIGN-01 | [视觉基调](../DESIGN.md)（浅/深）已确认；布局与页面设计未通过，暂停当前生图迭代，待 [重新设计与评审](product/design-brief.md) |
| 固件支持 | [固定版本文档核查](architecture/device-compatibility.md)，未实现 Host 适配 |
| 真实硬件与安全 | 未验收；不具备物理控制发布资格 |
| 许可 / 商标 / 发行 | 待决策；无正式版本 |

## 当前唯一下一步

TECH-01 剩余项受目标桌面执行环境及依赖审批阻塞。下一步为 [DESIGN-01C1 重新设计与交接](product/design-brief.md)：保留已确认的 DESIGN.md，近期探索图片不纳入仓库或正式设计基线；由负责人确定后续设计方式，再确认布局、导航、页面与组件状态，批准后才实现交互原型。同时保留独立的 TECH-01 剩余门禁，待实验依赖批准与 Windows/Rust 环境可用后补齐实际渲染、Native、Tauri IPC、MCAP 和类型生成证据，再进行 ARCH-01；不提前冻结生产栈。[TECH-01C 证据](evidence/2026-11-26-tech-01c.md) 记录已验证范围与限制。

需要负责人确认的事项：生产依赖与实际目标 Windows 机器/适配器；许可与正式品牌审查在发布前独立完成。未获得硬件不阻塞无硬件研发。

后续每个里程碑完成时就地更新本文，证据放在对应报告或提交中；不在此堆积历史和重复路线。
