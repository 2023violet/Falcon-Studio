# 转子环原型（已被取代）

Gen 3 的第一版，只分析匀速转动，数据是实板记录和一个自写的仿真。留作设计记录，不再维护；现行原型是 [apps/workbench](../../../../apps/workbench/README.md)，取代的理由见 [Gen 3 设计提案](../README.md)。

```powershell
node docs/design/gen3/ring-prototype/tools/serve.mjs
```

然后打开 <http://127.0.0.1:4500/>。

## 数据从哪来

- `data/recordings.json`：Board1 台架记录的摘取，99 次运行，每条带源文件的 SHA-256。
- `data/parameters.json`：固件参数表 127 项，以及 2026-12-17 读回的 68 个值。固件为 `ed68698` 加未提交的改动，指纹 `0xFE2AF7AD`。

两者由 `tools/import-recordings.mjs` 从本机的固件目录生成，不手改。原始记录不在固件的 git 仓库里。

仿真电机用板上量到的参数和误差表搭成。对照 48 条实板记录，转速标准差是实板的 0.5 到 1.9 倍；振荡出现得比实板晚。它用来试界面和流程，不能用来定实物参数。

## 结构

| 目录 | 内容 |
| --- | --- |
| `src/core` | 分析、成因、提案、导出，不依赖界面 |
| `src/sim` | 仿真电机、台架流程和设备状态；运动只能从这里发生 |
| `src/ui`、`src/views` | 转子环等部件和四个视图 |
| `src/data` | 记录解码、问题和参数中文名 |

## Agent 接口

浏览器里的 `window.falcon`：`actions()`、`state()`、`run(id)`（只接受只读操作）、`propose(plan)`。它不能让电机动，也不能写存储。

```js
falcon.propose({
  question: '补偿能去掉多少？',
  rows: [{ hz: 60, cogging: false, encoder: false }, { hz: 60, cogging: true, encoder: false }],
  speeds: [1, 3, 6], turns: 2, current: 0.6,
})
```

## 验证

```powershell
cd docs/design/gen3/ring-prototype; node --test
```

```powershell
cd docs/design/gen3/ring-prototype; node tools/verify.mjs
```

第一条核对分析与仿真：板上记录的读数与固件脚本的结果一致，另查颜色对比度、导出和安全规则。第二条用无界面 Chrome 实际操作四个视图，结果和截图写进 [evidence](evidence/report.json)。

没有验证的部分：

- 真实设备和串口。还没有实现连接，这里的一切都不会让实物转动。
- 真人使用、读屏软件、真实显示器缩放、高对比度模式。
- Chrome 以外的浏览器、触屏、小于 800 像素的窗口。
