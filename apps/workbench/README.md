# Falcon Studio 工作台（Gen 3 原型）

服务 [FalconFOC 固件](https://github.com/2023violet/Hollow-Gimbal)的电机工作台：连接、标定、运行、调试、诊断、记录。设计说明见 [Gen 3 设计提案](../../docs/design/gen3/README.md)。

目前接的是**虚拟电机**：固件自带的板级仿真，跑整套固件，走与真板相同的串口协议。还没有接真实串口和 CAN。

## 运行

需要 Node 22 以上和 Rust（启动时自动编译 [crates/falcon](../../crates/falcon/README.md)）。编译虚拟电机还需要 cmake、ninja、clang，以及与本仓库同级的 `Hollow-Gimbal` 目录（或在命令末尾给出路径）。默认取固件的 `main`，再加一个参数可指定别的提交；固件目录只读，编译结果放在 `.local/virtual`。

```powershell
node apps/workbench/tools/build-virtual.mjs
```

```powershell
node apps/workbench/tools/serve.mjs
```

它会打印一条链接。链接只能用一次，打开它的浏览器得到操作权；要在另一个浏览器打开，或主机重启过，就用新打印的链接。

进去后点“接上”。新的虚拟电机没有标定过，先在“标定”里做前三步（约一分钟），保存后就能运行。空转子很轻，默认转速上限 12 rad/s 下第三步会被固件拒绝，要先在参数里把上限提到 50 rad/s；那一步会朝一个方向转几十圈。真的轻转子，固件方建议做完第四步再重做一次第三步，结果更准。

## 结构

| 位置 | 职责 |
| --- | --- |
| `host/motor` | 与 Rust 进程的连接。设备状态、运行、试动、标定、参数、停止和发送前的检查都在[那边](../../crates/falcon/README.md) |
| `host/virtual` | 虚拟电机的位置、型号和可以制造的意外 |
| `host/session`、`link`、`rules`、`messages`、`wire` | 旧的 Node 实现，工作台已不用它连设备。只剩提案借用 `rules` 的试动范围，测试拿它作对照 |
| `host/records`、`proposal`、`server` | 运行记录、Agent 提案、本机 HTTP 与事件流 |
| `src/client` | 页面与主机之间唯一的门：送出意图，收回确认过的状态 |
| `src/core` | 分析、阶跃指标、导出，不依赖界面 |
| `src/ui`、`src/views` | 示波器、转子、转子环和六个页面 |
| `data` | 由 `tools/import-*.mjs` 从固件生成，不手改：参数表 135 项、协议与官方帧向量、Board1 实板记录 99 次 |
| `.local` | 本机数据，不进仓库：编译结果、虚拟电机存储、运行记录、Agent 密钥 |

零第三方依赖。

## 安全边界

- 主机只监听 127.0.0.1，检查 Host 与 Origin，所有接口都要凭证。人的凭证只经一次性链接发出，首页不发。
- 只有打开着的页面能让电机动。发起运动的页面断开，主机立即发停止；别的页面请求失败不会改变谁是发起者。
- 停止不排队：前一条请求还没有应答时也立即发出，并撤回还没发出的启动、目标和标定请求。启动途中停止，之后不会再上电。停止之后连续三次读数都显示输出已关，才算确认；0.7 秒没确认就提示可以断电。
- 主机每四分之一秒报一次平安。页面 1.2 秒收不到就不再把旧状态当作现在，停止键仍可按，送不出去会直说。
- 重连、重启、清除故障、重新打开页面，都不会恢复运动。
- 网页服务没有反应超过 1 秒，Rust 进程自己停电机、中止标定。
- **运行**中 Rust 进程崩溃或电脑卡死时，靠固件的指令时限关断。**标定不受这个时限保护**：那时只能断电。固件默认 2.5 ms，普通电脑做不到这么密，所以运行前在内存里放宽到 100 ms，不会存进设备。接虚拟电机、处理器占满时运行 60 秒，两次指令最长隔 5.2 ms（[测量](../../docs/evidence/2026-12-28-rust-core-motion.md)）。
- 界面上的停止不是急停。

接真板之前必须先解决，目前都没有做：

- 电脑死机时的标定保护。需要固件提供心跳，或主机以外的断电手段。
- 重新连上一块没有断过电的板子时，它内存里可能还是放宽过的时限，主机认不出来，保存会把它存进去。
- 实物上重新定 100 ms 时限、读取频率和停止确认时间；它们只在虚拟电机上量过。
- 动电机前的物理确认，以及独立于电脑的急停。
- 设备身份。固件不报电机型号和序列号，换了电机主机认不出来，已保存的标定可能属于另一台。

## Agent 接口

密钥在 `.local/agent-key`，用 `Authorization: Bearer` 发送。能读 `/api/state`、`/api/samples`、`/api/journal`、`/api/records` 等，能交一份提案。提案只对当前这次连接有效，超出设备现有限值的不收，要改限制和保护的会单独列出来给人看。`/api/do`（运行、写入、保存、标定、停止）一律拒绝。

```js
await fetch('http://127.0.0.1:4500/api/propose', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
  body: JSON.stringify({ reason: '为什么', changes: { 'velocity-bandwidth': 20 }, trial: { loop: 'velocity', value: 8 } }),
});
```

页面里的 `window.falcon` 提供同样的能力：`actions()`、`state()`、`run()`（只读动作）、`propose()`。

## 验证

```powershell
cd apps/workbench; node --test
```

```powershell
cd apps/workbench; node tools/verify.mjs
```

第一条核对官方帧向量、发送前检查、提案、权限边界、记录、阶跃与匀速分析、颜色对比度，并把网页、Node、Rust 逐个断掉，看虚拟电机停没停；它要用第二条命令标定好的虚拟电机。第二条用无界面 Chrome 像人一样操作，主机和虚拟电机都是真的，约一分半；后面加流程名只跑那几条，如 `driver run`；第一次会先标定一台虚拟电机，多花约三分钟。全部跑完时结果与截图写进 [evidence](evidence/report.json)，只跑几条时截图放在 `.local/verify/shots`。

没有验证的部分：

- 真实设备、串口、CAN。真串口约 9 ms 才能读一次遥测，比虚拟连接的每秒约 200 次慢；早期固件在高频读取下出过心跳故障，接真板时读取频率要重新定。
- 真人使用、读屏软件、触屏、高对比度模式、真实显示器缩放（只模拟过 150% 和 200%）。
- Chrome 以外的浏览器，Windows 以外的系统。
- “一台没见过的电机”的齿槽标定没有做完过。
- 在浏览器里把 CSV、JSON 真正下载到磁盘。
