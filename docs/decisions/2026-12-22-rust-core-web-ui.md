# ADR-001 — Rust 核心、网页界面、Tauri 外壳

日期：2026-12-22。状态：**产品负责人已批准**路线、第 1 步和串口库 serial2；第 3 步及 serde_json、windows-sys 于 2026-12-27 批准；其余依赖仍逐项审批。

## 决定

- 设备通信、会话、安全规则、记录和分析用 Rust 写成一个核心，命令行、Agent 和桌面软件共用。
- 界面继续用网页技术，沿用 [Gen 3 工作台](../../apps/workbench/README.md)。
- 桌面软件用 Tauri 打包，最后做。

同时批准：以 [Gen 3 提案](../design/gen3/README.md)为正式方向；其第 2 节的参考范围先采用，接真板后按实测修订。

## 理由

- 停止、断线保护和操作权限需要长期稳定，也要能脱离界面单独测试。
- 界面用 Rust 写既不更美也不更安全，却要重写约 4000 行已验证的代码，并失去现有的自动渲染和操作检查。波形画不过来时可以只换波形那一块。
- 直接用 Rust 做只读接入，而不先写 Node 串口：只读时电机动不了，适合起步，也省掉一次重写。

## 顺序

| 步 | 内容 | 完成的标准 | 状态 |
| --- | --- | --- | --- |
| 1 | Rust 只读核心与命令行，接虚拟电机 | 官方帧逐字节一致；127 个参数与固件自带工具读到的一致 | 完成，见 [crates/falcon](../../crates/falcon/README.md) |
| 2 | 只读接真板 | 与固件自带工具对数；量出速度与丢包 | 完成，见[记录](../evidence/2026-12-22-board1-read-only.md) |
| 3 | 运行、停止、标定搬进 Rust，接现有界面 | 工作台现有检查全部通过，之后才停用 Node 主机 | 虚拟电机上完成，见[记录](../evidence/2026-12-28-rust-core-motion.md)；网页服务暂留 Node，第 4 步取代。接真板转动另写计划、另行同意 |
| 4 | Tauri 外壳与安装包 | 双击可用；在 Windows 上实测数据通道 | 未开始 |

## 串口库：serial2

标准库不能设置串口。负责人于 2026-12-22 批准引入 [serial2](https://github.com/de-vri-es/serial2-rs) 0.2.41（BSD-2-Clause 或 Apache-2.0）。在 Windows 上它只带来微软的 windows-sys 和 windows-link，都是 MIT 或 Apache-2.0；当天查 [OSV](https://osv.dev) 漏洞库，均无已知漏洞。

没有选 [serialport](https://github.com/serialport/serialport-rs) 4.10.1：许可证是 MPL-2.0，依赖更多，发布间隔更长。

读过 serial2 的 Windows 源码，影响用法的有两点：

- 打开串口时它拉低 DTR 和 RTS，而固件自带工具用的 pyserial 拉高。我们随后把两条线拉高，与固件工具一致，因为板子只在那种状态下验证过。
- 它不会自己发送 break。

## serde_json 与 windows-sys

负责人于 2026-12-27 批准：

- **serde_json**，不低于 1.0.157（更早的版本有已修好的漏洞公告），用来与网页服务交换 JSON。只用它本身，不用自动生成代码的 derive。MIT 或 Apache-2.0。
- **windows-sys** 0.61.2，本来就随 serial2 装入，直接用它调高发指令那个线程的优先级。为此放开一处 `unsafe`，其余仍然禁止。理由是实测：处理器占满时，普通优先级的线程最多晚 108 ms，超过 100 ms 的指令时限；调高后最长 5.2 ms。

## 还不知道的

- 真板在电机转动、中途拔线和电脑很忙时的表现。
- Tauri 在 Windows 上传数据的速度。
