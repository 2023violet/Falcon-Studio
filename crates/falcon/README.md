# falcon

Rust 写的核心和命令行工具，连接 [FalconFOC 固件](https://github.com/2023violet/Hollow-Gimbal)的电机控制器。为什么用 Rust、接下来做什么，见[决策记录](../../docs/decisions/2026-12-22-rust-core-web-ui.md)。直接依赖有三个：serial2（串口）、serde_json（JSON）、windows-sys（调高线程优先级）。

| 接什么 | 能做什么 | 证据 |
| --- | --- | --- |
| 虚拟电机 | 全部：运行、试动、标定、改参数、停止、[换固件](#换固件) | [2026-12-28](../../docs/evidence/2026-12-28-rust-core-motion.md) |
| 真板，命令行 | **只读** | [Board1](../../docs/evidence/2026-12-22-board1-read-only.md) |
| 真板，真板模式 | 低速转几秒 | **只[在虚拟电机上试过](../../docs/evidence/2026-12-28-board-mode-virtual.md)，没有接过真板** |

## 真板模式

接真板只有这一种会动的方式（`Drive::board`），限制写死在 [board.rs](src/board.rs)，请求里改不了。计划和每一步的同意见[真板第一次转动](../../docs/engineering/board-first-motion.md)。

- 只有速度方式，不超过 ±5 rad/s，一次不超过 10 秒，到时自动停。标定、试动、保存、重启、改参数一律拒绝，不发给板子。
- 第一次必须在固件锁定时接，那时记下板子的参数；以后每次接都连同固件版本比对，不一样就不接。
- 每次运行前写入限值并读回，有一项没写进去就不启动。
- 转得太快、电流太大、有电流却不转、读数断了 0.3 秒，都自动停。
- 停止没有得到确认时，状态里写明 `unstopped`，并继续重发停止。

命令行的读取命令只会发读取类消息。但连接并非毫无影响：HELLO 会开启新会话，设备随即放弃上一个程序给的运动指令。**别的程序正带着电机转时，不要连上去。**

## 换固件

`session.update` 经设备里的引导程序换上另一份固件，**只接虚拟电机**：`Update::new` 不收串口，真板和练习模式一律回 `not-on-a-board`。计划、边界和还没验证的部分见[工作台升级固件](../../docs/engineering/firmware-update.md)，通信规则以固件仓库的方案为准，提交号写在 [update.rs](src/update.rs) 开头。

- 动手之前检查文件：封装格式、板型、类型（只收锁定版）、长度、校验和；进入引导程序后、擦除之前，再查大小和起始地址。引导程序自己不查起始地址。
- 有没保存的改动、电机没停、旧版本没有确认，都不开始。先把可保存的参数和标定表写成文件，写不成也不开始。
- 不能中途取消。标准输入结束时，正在换固件的进程会先换完再退出。
- 失败时 `erased` 说明原来的固件还在不在；说不准时按不在算。
- 换完重新接上，核对版本和构建号，再逐项比较参数和标定表，不同的列在状态的 `update.differs`。

## 使用

先按[工作台说明](../../apps/workbench/README.md#运行)编译虚拟电机，然后：

```powershell
$env:FALCON_SIMULATOR = "apps/workbench/.local/virtual/falconfoc-board1-sil.exe"
```

```powershell
cargo run --manifest-path crates/falcon/Cargo.toml -- info
```

| 命令 | 读什么 |
| --- | --- |
| `info` | 固件、状态、故障 |
| `parameters` | 全部参数 |
| `watch --hz 10 --seconds 5` | 连续读数，结尾报告速度、最长间隔、丢失和损坏 |

接真板时用 `--port` 选串口，波特率自动试 115200 和 230400：

```powershell
cargo run --manifest-path crates/falcon/Cargo.toml -- info --port COM3
```

`falcon ports` 列出本机的串口，不打开任何一个；哪个是板子，看设备管理器。

`falcon host` 供工作台使用，不是给人敲的，见下。

加 `--json` 每行输出一个 JSON，给脚本和 Agent 用。`--` 后面的参数交给虚拟电机。

读数的规矩：

- 设备标为无效的量写 `no reading` 或 `null`，不沿用旧值。
- 输出关着时，设备发现不了编码器卡住，这时位置看着正常但一直不变。
- “输出已关”是设备软件的说法，不证明功率级真的断开。
- 按设备报的参数表指纹选用对应的参数表，不认识就拒绝连接。

## 给工作台用的进程

`falcon host` 从标准输入收请求，向标准输出发回答和状态，一行一个 JSON，格式写在 [host.rs](src/host.rs) 开头。只有启动时用 `--port` 写明了串口，它才能接那一块真板。

- 指令由单独一个高优先级线程发出，读取、记录和界面都不占用它。
- 停止插队发出，没有应答每 40 ms 重发；设备连续三次报告输出已关才算确认。停止之前发起的一切会动的请求随即作废。
- 会让电机动或改设备的请求只发一次，设备回“忙”时才再问。结果不明就读回来看；标定读不回来就停。
- 使用者要不断发 `{"do":"watch"}`，超过 1 秒没有就停电机、中止标定。标准输入结束，进程停机并退出。
- 运行前把设备的指令时限放宽到 100 ms，只改内存；保存前写回原值。
- 全仓库唯一一处 `unsafe` 在 [priority.rs](src/priority.rs)。

## 固件数据

`src/generated.rs` 和 `tests/official_frames.tsv` 由工作台导入的固件数据（现为 `30a0f5f`）和 `firmware/` 里另外的参数表生成，不手改：

```powershell
node crates/falcon/tools/generate.mjs
```

板子换了固件、参数表不认识时，从固件仓库加一份（只读那个仓库）：

```powershell
node crates/falcon/tools/generate.mjs --add ../Hollow-Gimbal HEAD
```

`tests/running_motor.tsv` 是虚拟电机转动时的 32 个真实应答，以及固件自带的 Python 工具对它们的解读。

## 验证

```powershell
cargo test --manifest-path crates/falcon/Cargo.toml
```

接虚拟电机的测试要先设好 `FALCON_SIMULATOR`：

```powershell
cargo test --manifest-path crates/falcon/Cargo.toml -- --include-ignored
```

`update` 这一组要用[带引导程序的虚拟电机](../../apps/workbench/README.md#换固件)，约一分钟。

全部约七分钟，其中六步标定约两分半，`slow_line` 和 `on_time` 各有一分钟占满处理器。这两组测的是时间，跑的时候别做别的。各组也不要同时跑，虚拟电机抢处理器会让测试超时。六步标定要用工作台检查生成的旧结果作对照。

没有验证：

- 真板上的真板模式，包括打开串口的那段程序；电机转动时的读数、中途拔线、230400 baud、长时间运行。
- Windows 以外的系统。
