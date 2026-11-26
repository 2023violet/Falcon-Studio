# Project Status

基线日期：2026-11-26。

| 项目 | 状态 |
| --- | --- |
| 项目名 | Falcon Studio，用户已采用 |
| FOUNDATION-00 | 文档地基已交付；[收尾报告](evidence/2026-11-26-foundation-closeout.md) 记录证据边界，原版静态审计待运行 |
| 应用代码 / 构建 / CI | 正式应用尚不存在；[TECH-01 实验](../labs/tech-01/README.md) 已实现部分数据路径 |
| 技术栈 | 候选；[TECH-01B 数据路径实验](evidence/2026-11-26-tech-01b.md) 已完成，桌面、记录和 GPU 未裁决 |
| 固件支持 | [固定版本文档核查](architecture/device-compatibility.md)，未实现 Host 适配 |
| 真实硬件与安全 | 未验收；不具备物理控制发布资格 |
| 许可 / 商标 / 发行 | 待决策；无正式版本 |

## 当前唯一下一步

继续 [TECH-01](engineering/roadmap.md)（TECH-01C）：优先取得 Windows 浏览器/WebView2 的真实渲染证据，并在获批后验证 Rust/wgpu、Tauri IPC、uPlot、MCAP 与跨语言契约；数据路径需验证增量索引、持续记录及资源预算。[TECH-01B 证据](evidence/2026-11-26-tech-01b.md) 明确现有限制。

需要负责人确认的事项：生产依赖与实际目标 Windows 机器/适配器；许可与正式品牌审查在发布前独立完成。未获得硬件不阻塞无硬件研发。

后续每个里程碑完成时就地更新本文，证据放在对应报告或提交中；不在此堆积历史和重复路线。
