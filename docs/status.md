# Project Status

基线日期：2026-11-26。

| 项目 | 状态 |
| --- | --- |
| 项目名 | Falcon Studio，用户已采用 |
| FOUNDATION-00 | 文档地基已交付；[收尾报告](evidence/2026-11-26-foundation-closeout.md) 记录证据边界，原版静态审计待运行 |
| 应用代码 / 构建 / CI | 正式应用尚不存在；[TECH-01A 实验](../labs/tech-01/README.md) 已实现 |
| 技术栈 | 候选；[TECH-01A CPU 实验](evidence/2026-11-26-tech-01a.md) 已完成，桌面与 GPU 未裁决 |
| 固件支持 | [固定版本文档核查](architecture/device-compatibility.md)，未实现 Host 适配 |
| 真实硬件与安全 | 未验收；不具备物理控制发布资格 |
| 许可 / 商标 / 发行 | 待决策；无正式版本 |

## 当前唯一下一步

继续 [TECH-01](engineering/roadmap.md)（TECH-01B）：完成目标 Windows 环境 Canvas/WebGPU 实测、依赖审批与 Rust/Native wgpu/Tauri IPC 实验，并验证有界采集和记录。TECH-01A 的限制与具体下一步见 [证据](evidence/2026-11-26-tech-01a.md)。

需要负责人确认的事项：生产依赖与实际目标 Windows 机器/适配器；许可与正式品牌审查在发布前独立完成。未获得硬件不阻塞无硬件研发。

后续每个里程碑完成时就地更新本文，证据放在对应报告或提交中；不在此堆积历史和重复路线。
