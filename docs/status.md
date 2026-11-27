# Project Status

基线日期：2026-11-27。

| 项目 | 状态 |
| --- | --- |
| 项目名 | Falcon Studio，用户已采用 |
| FOUNDATION-00 | 文档地基已交付；[收尾报告](evidence/2026-11-26-foundation-closeout.md) 记录证据边界，原版静态审计待运行 |
| 应用代码 / 构建 / CI | 正式应用尚不存在；[TECH-01 实验](../labs/tech-01/README.md) 已实现部分数据路径和跨语言管道记录实验 |
| 技术栈 | 候选；[TECH-01C 跨语言传输与记录实验](evidence/2026-11-26-tech-01c.md) 已完成；Rust/Tauri、MCAP、目标桌面与 GPU 未裁决 |
| DESIGN-01 | [视觉基调](../DESIGN.md)（浅/深）负责人已确认；原布局未通过，[新布局与交互提案](product/design-brief.md) 待评审 |
| 固件支持 | [固定版本文档核查](architecture/device-compatibility.md)，未实现 Host 适配 |
| 真实硬件与安全 | 未验收；不具备物理控制发布资格 |
| 许可 / 商标 / 发行 | 待决策；无正式版本 |

## 当前唯一下一步

TECH-01 剩余项受目标桌面执行环境及依赖审批阻塞。当前执行 [DESIGN-01C1](product/design-brief.md)：保留已确认的浅/深配色，重新比较布局、导航与功能分组，批准后才逐页出图、组件状态评审及交互原型，不冻结生产栈；同时等待实验依赖批准与 Windows/Rust 环境，补齐实际渲染、Native、Tauri IPC、MCAP 和类型生成证据，再进行 ARCH-01。[TECH-01C 证据](evidence/2026-11-26-tech-01c.md) 记录已验证范围与限制。

需要负责人确认的事项：生产依赖与实际目标 Windows 机器/适配器；许可与正式品牌审查在发布前独立完成。未获得硬件不阻塞无硬件研发。

后续每个里程碑完成时就地更新本文，证据放在对应报告或提交中；不在此堆积历史和重复路线。
