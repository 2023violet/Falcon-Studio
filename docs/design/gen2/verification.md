# Gen 2 验证记录 — 真实浏览器运行、缺陷与未验证项

日期：2026-12-18（America/Los_Angeles；第一轮约 2026-12-16 09:34–09:36，第二轮精修 2026-12-16 18:07–18:09，自评审精修 2026-12-17 04:38–04:40，独立评审收尾轮 2026-12-17 07:09–07:12，本地运行集与证据 manifest 切片 2026-12-18 04:15–04:18，**同日「留白 · 克制」视觉打磨后复验 2026-12-18 08:44–08:47，文案减负后最终复验 2026-12-18 10:03–10:06**）｜分支：`design/studio-gen2` + `feat/gen2-evidence-loop`（未合并 `main`）｜实现：[apps/studio](../../../apps/studio/README.md)

状态：**真实 Chrome headless + CDP 自动化运行记录**。它证明本 Mock 原型在给定脚本/视口下按断言工作，**不是**人工体验验收、真实设备验证、安全验证或产品发布批准。设计概念与边界见 [README](README.md)。

## 0. 本地运行集与证据 manifest 切片（当前最终证据，2026-12-18 10:03–10:06 PST；含同日视觉打磨与文案减负后复验）

按负责人 2026-12-18“自行进入下一轮执行”的指示，在独立分支 `feat/gen2-evidence-loop` 交付 `D8 → P0-1`（本地持久化运行集、只读重开、采集视图/标注、删除/清空与降级）与 `P0-2`（证据 manifest、可读报告、复制摘要、封存与修订）窄切片；范围、非目标、假设与待批准边界见 [round-2026-12-18-persistence-evidence.md](round-2026-12-18-persistence-evidence.md)。同日负责人另授权按「留白 · 克制」做一轮仅视觉/文案的聚焦打磨，后又要求做 UI 文案减负（删/压缩持续解释、重复边界与说教式提醒；均不改功能/API/状态机/manifest 语义与断言，详见 [本轮记录 §10](round-2026-12-18-persistence-evidence.md#visual-polish)、[§11](round-2026-12-18-persistence-evidence.md#copy-diet) 与 §3.5/§3.6）；以下为文案减负后的最终复验。本切片是**原型执行**，不代表 `D8` 已契约化批准，也不包含 `P0-3/P0-4/P0-5`、A/B、真实后端或硬件。

```powershell
cd apps/studio
npm test                 # 68 tests · 68 pass · 0 fail
npm run verify           # 545/545 assertions · 0 failed · 55 screenshots · 10 downloads
```

- `npm test`：**68/68** 通过（原 50 项 + 新增 `tests/evidence.test.mjs`、`tests/run-store.test.mjs`、`tests/run-archive.test.mjs` 共 18 项）；覆盖 canonical JSON/SHA-256 已知向量、manifest 确定性与篡改拒绝、Mock 边界与未包含项、可读报告/复制摘要、自动草稿/修订/封存与历史、20 条保留与最近优先、同 id 修订覆盖、损坏 raw 跳过/保留/清空、写失败降级、IndexedDB 不可用降级。
- `node tools/verify.mjs`（文案减负后最终复验）：`generatedAt 2026-12-18T18:03:00.451Z` → `finishedAt 2026-12-18T18:06:11.108Z`（10:03–10:06 PST，约 3 分 11 秒）；**545/545** 断言通过、0 失败；**55 张截图**（37 张重拍 + 18 张新增 30–44，全部由最终树重拍）；**10 个真实下载**；`fatal: null`；`consoleErrors: []`；`httpErrors: []`；Chrome `159.0.8154.110` headless、Node `v24.24.0`、Windows；视口 1440×900 / 1280×800 / 1920×1080；剪贴板授予并真实读取设备摘要 276 字符（`Falcon Studio — 设备信息摘要（Mock）` 开头）。报告：[verify-report.json](../../../apps/studio/evidence/verify-report.json)，stdout（604 行）：[verify-run.log](../../../apps/studio/evidence/verify-run.log)。切片首轮运行为同日 04:15–04:18 PST（Chrome `158.0.8127.108`，`12:15:20.513Z` → `12:18:36.026Z`），视觉打磨复验为 08:44–08:47，均已被本次复验取代。
- i18n：zh/en 各 **1,090 键**对齐（`tests/parameters-i18n.test.mjs` 通过；视觉打磨新增 `rec.evidenceContentValue`，文案减负压缩/去重持续说明且不删键）。
- 10 个真实下载：P-014 计划 JSON（首次 5,005 B / 复导出 5,011 B，R-043 `cancelled`）、R-046 运行 JSON（44,561 B ×2）、R-046 采集 CSV（7,817 B ×2；长度随实际录制时长浮动）、证据 manifest r1/r2/r3（9,918 / 10,550 / 10,967 B）、可读报告 r3（5,454 B）。复导出与 manifest 哈希逐字节核对一致；计划记录导出文件名按 `planId`（`falcon-P-014-mock-plan.json`）。
- 新增浏览器行为断言：
  1. 自动草稿 R-046（rev 1）→ 采集 T1/T2 与标注保存（rev 2）→ 封存 → 再编辑（rev 3 草稿，history 保留 rev 1/rev 2）→ 导出 manifest/报告/复制摘要 → 刷新；刷新后连接页本地卡显示 R-046、`最近 R-046 · rev 3 · 本地草稿`、5 条本地记录/1 采集/2 产物/1 标注与 manifest 摘要。
  2. “打开最近记录”以新会话 R-047 只读重开（输出 disabled、不续跑、焦点与历史提示正确），恢复标注/光标与 `已存 rev 3`；记录页证据块与采集回放可读；长记录 R-043 可滚动到证据块。
  3. 计划记录 R-043（P-014 cancelled）导出下载文本/字节与存档产物一致并校验 manifest。
  4. 单条删除 R-043：内联确认、取消保留、确认后 toast/计数/选中回退，示例 R-040/R-041 不受影响。
  5. 清空 4 条本地记录：确认条声明示例与实时会话不受影响、取消保留、确认后仅当前实时 R-047 + 示例保留、按钮禁用、模式浏览器。
  6. 注入损坏 raw（`broken-test`）：刷新后 raw 仍在 IndexedDB、连接页/记录页显示损坏提示（标题 `本地记录校验失败`、不自动删除）、不显示 R-999、清空确认含 `1 条本地记录无法通过校验`；确认后 toast `已移除 1 条损坏的本地记录`、raw 从 IndexedDB 清除。
  7. 屏蔽 `indexedDB` 后刷新：连接页/记录页内存降级提示；手动保存成功（`store.summary().count>=1`、`persistent=false`、rev 1）并保留内存提示；再次刷新记录丢失；移除屏蔽后恢复正常无提示。
- 18 张新增截图（`30`–`44`，另含 35b/36b/38b）与旧图全部重拍；视觉打磨与文案减负后 55 张均再次全量重拍；详见 §3.1、§3.5/§3.6 与 [本轮记录 §7/§10/§11](round-2026-12-18-persistence-evidence.md#copy-diet)。旧版对照截图另存 [docs/design/gen2/assets/2026-12-18-before/](assets/2026-12-18-before/)，仅作对照、不替代证据。
- 仍属未验证/边界：真实 IndexedDB 配额耗尽/写失败、多标签竞争、其他浏览器与隐私模式；21 条容量驱逐的浏览器 UI 路径（单测已覆盖）；边界间刷新丢失未落盘连续样本；内存降级下 footer“本地 N”不把当前实时 run 计入的既有口径；真实人工可用性、读屏、150%/200% DPI、真实硬件/后端/串口；`D8` 契约化仍待负责人批准。详见 §5。

## 0.3 独立评审收尾轮（历史记录，2026-12-17 07:09–07:12 PST）

在上一轮之后，以独立设计师 + 真实使用人视角重新评审并收尾；完整标准、诊断与取舍见 [review-gen2-independent.md](review-gen2-independent.md)，独立只读无障碍量化审计见 [a11y-audit-2026-12-17.md](a11y-audit-2026-12-17.md)。本节为 **2026-12-17 历史运行**，取代 §0.1、§0.2 的历史数字；当前最终证据见 §0（2026-12-18）。

```powershell
cd apps/studio
npm test                 # 50 tests · 50 pass · 0 fail
node tools/verify.mjs    # 356/356 assertions · 0 failed · 37 screenshots · 3 downloads
```

- `verify-report.json`：`generatedAt 2026-12-17T15:09:30.342Z` → `finishedAt 2026-12-17T15:12:00.827Z`（07:09–07:12 PST，约 2 分 30 秒）；`fatal: null`；`consoleErrors: []`；`httpErrors: []`；下载 3 个（plan JSON 3,860 B；capture CSV 7,715 B、99 行/86 样本；run JSON 44,219 B）；剪贴板真实读取 276 字符，以 `Falcon Studio — 设备信息摘要（Mock）` 开头；视口 1440×900、1280×800、1920×1080。Chrome 启动行 `BOOT Chrome/158.0.8127.108 · consoleErrors=0`。
- i18n：zh/en 各 **900 键**完全对齐（新增 8 对计划证据图 key；`tests/parameters-i18n.test.mjs` 下限 885）；`scanText` 在连接/工作台/整定/校准/记录/覆盖层/设置等中英场景均无 raw key/占位符/`undefined`/`NaN`/负零。
- 37 张截图全部重拍（索引见 §3.1）；目检 03/06/08/09/10/13/18/25 确认新入口不挤压布局、证据图与图例可读、`σ` 正确、字号上调后无截断/溢出、深色 STOP 更实。
- 本轮新增/修订的浏览器断言与真实修复：
  1. **计划结果证据图**：结果表下方左侧新增零依赖 SVG 柱状图（`rippleEvidence`）：4 速度点 × before/after、4 条允许上限、超限红/通过绿、柱顶值、图例、`2/4 → 4/4 通过`、aria 描述与 `data-plan-evidence`/`data-bar`/`data-limit`。实测 before `0.050/0.091/0.241/0.404`、after `0.029/0.053/0.145/0.253`、允许上限 `0.10/0.10/0.15/0.30`、改善约 37–42%；表头 `σ` 不再被转成 `Σ`；运行标题为“当前配置基线扫描（≈60 Hz）”，无长浮点。断言覆盖柱组/柱数/上限线/数值/着色/图例/计数/几何与 aria。
  2. **观察退役**：STOP 与故障均置 `observation=null`；STOP 后无 `.annotation--bad`、Falcon 点为 neutral、liveSamples 保留；故障时 Falcon 点 `data-tone="danger"`、title“故障已锁定”（文案减负后缩短）。故障锁存时按 STOP 改为 warn toast（不再红字像操作失败），断言 `toast--warn` 存在、`toast--error` 不存在、输出仍 fault。
  3. **Tune 运行中合同**：输出锁（armed/running）下字段/滑条/带宽可编辑并暂存本地，mode/tab、Apply/Save 仍锁，discard 可用；plan/cal/fault/pending 下字段仍禁用。实测 72 改 11.5 后 RAM 读回 12、草稿 1、放弃后 0。
  4. **P-014 常驻入口**：Bench/Tune 的 Falcon 分析条在 `canPlan` 时显示次级“计划 P-014”；bad 时为主按钮；故障/校准运行/计划运行/待回执时不出现。
  5. **浮层焦点/键盘**：overlay 打开时背景导航/工作区/状态条/跳过链接 `inert`，STOP 不在 inert 内；所有 overlay 的 Tab/Shift+Tab 在“面板控件 + STOP”内循环；palette 25 个 option 全部 `tabIndex=-1`、焦点留输入框、`aria-activedescendant=palette-item-0`；断言 Tab 从输入框到 STOP 再回输入框、聚焦 STOP 时 Enter 不执行 palette 项。
  6. **对比度/可读性**：`contrastReport` 实测深色 `.stop-btn` **5.68**、`.deck .btn-stop` **5.68**、深色 `.toast--warn` **10.89**、浅色 plan 步骤 tag **5.70**；删除空通道图例与锁定目标框整块 opacity（目标数字 token 计约 7.37:1，未单独实测）；功能元信息（ledger ID/单位、字段单位、记录 ID/时间/类型、计划变更号、模型标签、palette 提示等 8.8–9.5px）抬到 10–10.5px。
  7. **记录/导出**：事件头作者去重（不再出现“FALCON Falcon”“操作员 操作员”；系统/采集仍显示 `Mock`）；计划 JSON 新增 `runId`（实测 `R-042`），运行 JSON 新增 `run.linkedPlan` 字段；单测与浏览器断言覆盖。
- 仍属未验证/边界：系统性小字号未解决（a11y 审计改前 4 主屏 57.1% 文本 < 11px、31.2% < 10px；本轮只抬最差的一组功能元信息，未重测比例）；Canvas 无随状态更新的数据表/键盘 T1-T2；记录仍非结构化审计账本；CAL-8/CAL-9 顺序契约与断开确认未动；读屏、真实 150%/200% DPI、触摸、Chrome 之外、真实硬件均未验收。详见 §5。

## 0.1 上一轮自评审精修（历史记录，2026-12-17 04:38–04:40 PST）

第二轮之后继续按“修复 → 真实验证 → 更新文档/证据”自评审多轮，未改 IA、视觉方向或 Mock 边界。该轮真实运行（Chrome 158.0.8127.108 headless + CDP）：

```powershell
cd apps/studio
npm test                 # 49 tests · 49 pass · 0 fail
node tools/verify.mjs    # 335/335 assertions · 0 failed · 37 screenshots · 3 downloads
```

- `verify-report.json`：`generatedAt 2026-12-17T12:38:08.904Z` → `finishedAt 2026-12-17T12:40:34.850Z`（04:38–04:40 PST）；`fatal: null`；`consoleErrors: []`；`httpErrors: []`；下载 3 个（plan JSON 3,840 B；capture CSV 9,795 B、123 行/111 样本；run JSON 55,610 B）；剪贴板真实读取 276 字符，以 `Falcon Studio — 设备信息摘要（Mock）` 开头；视口 1440×900、1280×800、1920×1080。Chrome 启动行 `BOOT Chrome/158.0.8127.108 · consoleErrors=0`。
- i18n：zh/en 各 **892 键**完全对齐（`tests/parameters-i18n.test.mjs` 下限 885）；`scanText` 在连接/工作台/整定/校准/记录/覆盖层/设置等中英场景均无 raw key/占位符/`undefined`/`NaN`/负零；字面引用死键探针 0 个未使用键。§0.2 的 876 键、298/298、35 图等为第二轮历史数字，已由 §0.1 与 §0 取代。
- 37 张截图全部重拍，新增 [16b-cal9-rerun-cancelled](../../../apps/studio/evidence/16b-cal9-rerun-cancelled-1440.png) 与 [18b-plan-stopped-after-apply](../../../apps/studio/evidence/18b-plan-stopped-after-apply-1440.png)。完整索引见 §3.1。
- 新增/修订的浏览器断言与真实修复：
- **记录布局与可见性判定**：协议表从右栏移到中间时间线宽列（`.rec-main`），右栏为采集与参数变更；协议表为 5 列（`t (s)` / 消息 / Seq / 结果 / 说明），1440 下所在列宽约 658 px、表格 656 px 完整显示（`scrollW=656 <= clientW=656`，`tableRight=1023 <= wrap.right=1024`）。`checkLayout` 的可见性改为视口 ∩ 顶栏/状态栏 ∩ 祖先 overflow 裁切（overlay 根按整视口），避免被滚动容器/状态栏裁掉的元素假 PASS；记录示例/实时与 CAL-9 保存行相应断言通过。
  - **P-014 动态基线与 no-op**：基线与候选带宽来自当前配置；首次 60 Hz 运行 2/4→4/4、4 项写入 RAM 未保存；80 Hz 已保存后再跑同候选为 80→80、4/4、`applied=false`、`alreadyAtCandidate=true`、0 变更、不写 RAM、不置未保存，结果/导出/notes 区分。应用前 STOP/取消保持 60 Hz 且 0 变更；应用后 STOP、故障或重连保留 80 Hz RAM 修改且未保存，输出回 disabled、重连不续跑；导出 `applied`/`cancelled`/`cancelReason`/`baselineBandwidthHz`/`candidateBandwidthHz`/notes 与状态一致。
  - **计划取消后的只读停止态与重新计划**：应用前/后取消弹层不再回退成授权表单或结果页，改为只读停止视图：顶部标签 `已停止`（非 `待授权`），显示 `原计划写入的变更（未写入）`/`已写入 RAM 的变更` 的实际 4 项 diff、当前配置等效带宽（应用后为 `80（等效 ≈80 Hz）`，修复了曾混用 60 Hz 基线的问题）与 `本次计划：基线 ≈{hz} Hz → 候选 {cand} Hz` 快照；无步骤/授权控件/`授权并运行`；提供 `重新计划`（清空已停止 run 并回到未授权 setup，运行中 clear 返回 `busy`）、`导出计划 JSON`、应用后的 `去整定页保存`。`MockBench.clearPlanRun()` 仅清计划，不改 RAM/未保存状态；新增 10 条浏览器断言（6 条停止视图/重启语义与焦点 + 两次布局检查各新增 2 个可见性项：导出、重新计划、去整定页保存），覆盖取消前/后停止视图与重启后（60 Hz / 80 Hz 已为候选）setup、焦点回到 `plan-auth`。
  - **CAL-9**：完成后显示 `未保存` 与保存行（banner 后、指标前，1440 首屏可见）；保存后 `已保存到设备 · 序号 17`、保存按钮禁用、`calSavedSeq=17`。重跑需重新勾选确认；重跑中重连取消后恢复旧已保存表（0.88/128 节点、序号 17、`calUnsaved=false`）并退出运行态；STOP 取消重跑恢复旧未保存结果；首次运行取消不产生结果。
  - **CAL-8 被拒**：峰值 `0.0445 A`、RMS `0.0133 A`、摩擦 `0.0292 A`、一致度 `0.49`、读回 status 3、旧表保留、存储序号仍 15；无保存行、`calUnsaved=false`、重跑需重新确认、头部进度为 `—`。并修正 README 旧版把真实 RMS/摩擦误写为 22.0/18.0 的错误（审计原文为 13.3/29.2 mA）。
  - **Tune 单位与精度**：`command-lease-us` 在 Tune 显示 `100.0 ms`、范围 `2.5–500 ms`、scale 1000；输入 `74.5 ms` 生成 74,500 µs 草稿且读回仍 100,000，输入 `0.5 ms` 夹取到 2.5 ms（2,500 µs）；验证同时发现并修复 HTML `min/max` 被 scale 误除（曾为 0.0025/0.5）的缺陷。位置 Kp 字段/变更保持 3 位小数（47.120→47.124）。
  - **键盘/IME/Scope**：`Ctrl/⌘+K` 在 `isComposing` 与 `compositionstart` 期间不打开面板、`compositionend` 后恢复；Scope 聚焦后真实按键 `P` 仅暂停视图（badge/aria，同步输出仍 running）、`P` 恢复、`←` 平移约 0.6 s 且窗口仍 5 s、`Home` 复位 offset 0。
  - **计划/校准/导出单测**：49 项；新增计划动态基线/no-op、应用后 STOP/故障/重连、取消/无变化导出、CAL-9 重跑取消恢复（STOP/重连）、首次 CAL-9 重连、已停止计划清空（运行中返回 `busy`，取消后可清空重授权）等场景。
- 仍属未验证/边界：IME 用合成事件验证而非真实 OS 输入法；只测 Chrome 158 headless；人工可用性、读屏、完整键盘顺序、对比度实测、150%/200% DPI、<1280 窄窗、性能/长稳与真实硬件/校准结论均未验证；80 Hz 4/4、CAL-9 0.88、默认 CAL-8 0.82 仍是 Mock 场景。详见 §5。

## 0.2 第二轮精修（历史记录，2026-12-16 18:07–18:09 PST）

第二轮当时对文案、术语、冗余信息、数据精度、字号与对比度、若干布局做了精修，未改 IA 与核心状态机。该次历史运行：

```powershell
cd apps/studio
npm test                 # 38 tests · 38 pass · 0 fail
node tools/verify.mjs    # 298/298 assertions · 0 failed · 35 screenshots · 3 downloads
```

- `verify-report.json`：`generatedAt 2026-12-17T02:07:13Z` → `finishedAt 02:09:12Z`；`consoleErrors: []`；`httpErrors: []`；无 fatal；下载 3 个（plan 3,326 B；capture CSV 7,729 B；run JSON 44,192 B）；剪贴板真实读取 270 字符，以 `Falcon Studio — 设备信息摘要（Mock）` 开头；视口 1280×800 / 1440×900 / 1920×1080。
- i18n：zh/en 各 **876 键**完全对齐（`tests/parameters-i18n.test.mjs` 下限 800）；全站无 raw key（`scanText` 在连接/工作台/整定/校准/记录/覆盖层/设置等场景中英各扫一遍）；本文件下方的 1054 键、463 字符、`device dossier` 等描述均为第一轮记录，已由 §0.1（49/49、335/335、37 图、892 键、276 字符）、§0.3（50/50、356/356、900 键）与 §0（68/68、545/545、1,089 键）取代；本节仅保留第二轮历史记录。
- 真实截图已全部重拍：35 张覆盖连接（浅/深/中/英）、工作台空闲/运行/1280/1920/故障/缺口/过流/清故障、整定手动/暂存/已写入/已保存、计划 setup/running/result/1280/STOP 取消、参数列表、校准 setup/running/done/CAL-8 被拒、记录示例/实时/停止、采集回放/实时、Falcon 观察/回答、设备信息、命令面板、设置。
- 本轮新增/修订的浏览器断言覆盖：连接页主卡为虚拟台架、UART 不可用、回放禁用且说明原因；STOP/使能/启动/清除/重连/保存/放弃等 toast 新文案；参数列表紧凑输入 + 完整 title；整定 `position-kp` 显示 47.120→47.124；设备信息三层条件、状态不重复；CAL-8 拒绝时不再出现保存行；计划运行态步骤折叠；英文工作台的 Live waveform / Falcon analysis；等等。
- 复扫旧词：`守卫 / 复核带 / 复核规则 / 参数台账 / 设备档案 / 故事线 / 协议回执 / 证据窗口 / 指令租约 / 包络 / 主站 / 标定 / 实验台 / Arm 输出 / Start 运行` 等不再出现在用户可见文案中（保留在历史文档或协议名 `ARM`/`START` 中）。已知残留见 §6 与 README §10.1：参数 `brief` 为固件英文原文（界面标注）、协议记录“说明”列为英文协议短语（已去 Mock/example）、Falcon 为例行规则回答。
- 精修后已知限制不变：仍为 Mock；无真实设备/后端/串口/模型；未做读屏/DPI/对比度实测/性能/跨浏览器；视觉方向与 IA 待批。

## 1. 环境与命令

> 说明：§1–§5 中未另行标注的内容为 **2026-12-17 独立评审收尾轮**的环境/覆盖/视觉记录（50 单测、356 断言、37 图、3 下载）；**2026-12-18 当前运行**见 §0 与 §3.1 新增行（68 单测、545 断言、55 图、10 下载）。

```powershell
cd apps/studio
npm test
node tools/verify.mjs        # 等价于 npm run verify；复用/自行启动 http://127.0.0.1:4400/
```

- OS：Windows；Node `v24.24.0`；Chrome `158.0.8127.108`（`C:\Program Files\Google\Chrome\Application\chrome.exe`；2026-12-17 轮；2026-12-18 视觉打磨与文案减负复验为 `159.0.8154.110`）。
- 验证使用 `Page.setDownloadBehavior` 落盘下载；CDP 端口 9347；Chrome profile 在 `.tmp-chrome-profile/`（gitignore）；服务复用已启动的 4400 实例。
- 证据由 `tools/verify.mjs` 生成：`evidence/*.png`、`evidence/verify-report.json`；本次运行另将完整 stdout 通过 `Tee-Object` 保存为 `evidence/verify-run.log`（375 行）；不要手改。`evidence/tmp/` 与浏览器 profile 不入库。
- 参数快照已固定在 Hollow-Gimbal @ `f528d65`（2026-12-16）；本次最终验证**未重新执行** `tools/sync-parameters.mjs`。参数生成与字段权威见 [apps/studio/README.md](../../../apps/studio/README.md)。

## 2. 实际结果

### 2.1 单元测试

`npm test`（`node --test`，2026-12-17，独立评审收尾轮）：

```
tests 50
pass  50
fail  0
duration_ms ~958
```

文件与覆盖：

| 文件 | 覆盖内容 |
| --- | --- |
| `tests/sim.test.mjs` | 80 Hz 推导数值、60 Hz 等效带宽、允许上限规则、P-014 2/4→4/4 Mock 评估、确定性 100 Hz 轨迹、阶段轨迹/CAL 拒绝与正常路径数据、模拟器确定性 |
| `tests/parameters-i18n.test.mjs` | 122 项参数、ID/名称唯一、分组计数求和 122、Hollow-Gimbal f528d65/schema 1、关键 ID（16/17/18/68/69/70/71/72/73/104/108/152/155/156/157/158）、变更日志格式化、892 个 i18n 键中英对齐/无空值/占位符一致（下限 885）、切换与插值、负零格式化 |
| `tests/session.test.mjs` | 均匀 100 Hz 采样与 tick 粒度无关；ARM/START 回执与门禁；STOP supersede pending ARM；2.08 s 观察窗；**STOP 与锁存故障退役 live observation（本轮新增）**；apply/save 的输出/草稿/恢复门禁与 seq；108→69/70/71 派生与 80 Hz 数值；非法/越界/只读；P-014 授权/运行/4 项写入 RAM/不保存；计划动态基线（60→80 首次）与 80→80 no-op（不写 RAM、不置未保存）；应用前 STOP 取消（60 Hz 保留、0 变更）；应用后 STOP 保留 80 Hz RAM 未保存；已停止计划可清空重新授权（运行中 `clearPlanRun` 返回 `busy`，取消后清空不改 RAM/未保存状态）；应用后故障/重连保留 RAM 且不续跑；CAL-9 成功/保存/STOP 中止/首次重连无结果；CAL-9 重跑被 STOP 或重连取消恢复旧未保存/已保存表；CAL-8 拒绝（0.49、0.0445/0.0133/0.0292、旧表、不置未保存、save 返回 noChanges）与 Mock 成功；校准前置拒绝；180 ms 缺口；重连新连接代次不续跑；采集与 gapCount；Dossier 快照 |
| `tests/export.test.mjs` | CSV 头部/单位/来源/逐行 mock/时间戳单调；缺口在 CSV 中为真实时间跳变；运行 JSON 的来源/故事/协议/变更/采集；实时导出含采集；计划 JSON 的授权/边界/排除项/评估/Mock 声明；**计划导出 `runId` 与运行导出 `run.linkedPlan` 的互链（本轮新增，含 R-042 join）**；动态基线 60→80 与 80→80 no-op 导出（applied=false、4/4、0 changes、no-write notes）；应用后取消导出（applied=true、cancelReason=stop、保留 4 changes）；应用前 STOP 导出（applied=false、0 changes）；安全文件名 |

这些测试断言的是 **Mock 语义**（例如 80 Hz 4/4、CAL-9 成功、CAL-8 默认成功）；它们不构成硬件事实。硬件对照见 [audit-hollow-gimbal.md](audit-hollow-gimbal.md)。

### 2.2 真实浏览器验证

`node tools/verify.mjs`（最终一轮 2026-12-17 07:09–07:12 PST，约 2 分 30 秒；stdout 存 `evidence/verify-run.log`）：

```
SUMMARY  356/356 assertions passed · 0 failed · 37 screenshots · 3 downloads
REPORT   apps/studio/evidence/verify-report.json
```

- 报告：`generatedAt 2026-12-17T15:09:30.342Z` → `finishedAt 15:12:00.827Z`；`fatal: null`；`consoleErrors: []`；`httpErrors: []`；下载模式 `Page.setDownloadBehavior`；服务复用已有实例。
- 视口：默认 1440×900；额外 1280×800、1920×1080；每个场景断言无横向溢出、关键控件/区域在视口内、STOP 可见、overlay 面板在视口内。
- 运行时：整场无未捕获异常/console error；无 HTTP ≥400；所有截图尺寸符合预期（1440×900、1280×800、1920×1080）；37 张截图全部重拍。
- 下载（真实文件，非 mock 字符串）：

| 文件 | 大小/内容 |
| --- | --- |
| `falcon-P-014-mock-plan.json` | **3,860 B**；schema、`runId=R-042`、授权、applied=true、baseline 59.99805523033159 Hz / candidate 80 Hz、bounds（含 15 rad/s 排除）、4 项 changes、2/4→4/4 评估、notes（仿真/未保存/STOP 边界） |
| `falcon-R-042-capture-1-mock.csv` | **99 行（11 行注释 + 1 行表头 + 86 样本 + 末尾换行按 `split('\\n')` 计 1）/ 7,715 B**；`source=mock` 头部与每行、单位、采样率、窗口 5–5.85 s、samples=86、gaps=0、时间戳递增；回放 Scope Canvas。**采集长度随真实录制时长浮动**（上一轮约 1 s 量级：123 行/111 样本；本轮 0.85 s：99 行/86 样本；均合法；断言校验 `samples` 与记录一致、CSV 含 86 条 `mock,` 样本行、时间戳单调） |
| `falcon-R-042-mock-run.json` | **44,219 B**；schema、mock 来源 note、`run.linkedPlan` 字段、story=6、traffic=8、captures=1（86 样本、0 缺口，窗口 5–5.85 s、记录 duration 0.8 s）、changes=0、notes；实时采集样本未丢失 |

另：剪贴板（设备信息摘要）真实读取成功（granted，276 字符，以 `Falcon Studio — 设备信息摘要（Mock）` 开头；界面语言为中文）；剪贴板不可用时的失败提示未在本次权限授予环境下触发。

### 2.3 断言覆盖（按主题）

| 主题 | 代表断言（完整见 report） |
| --- | --- |
| 连接页 | 主来源 Virtual Motor；UART Board 禁用且标注 NOT IN PREVIEW；Replay 为 EXAMPLE 且点击提示不可用；浅/深/EN；Enter 进入；焦点落在工作区视图而非品牌按钮 |
| Bench | 空闲/运行布局（1440/1280/1920）；使能→armed、启动→running 均经 pending 回执；模式锁定；目标/读数/偏差；Scope 有数据且 Annotation 出现；STOP 常驻；故障场景/清除/重新禁能；缺口场景（maxGap 0.18 s、无故障、观察仍在 bad） |
| Bench（独立评审轮） | STOP 退役 observation（null）、无 `.annotation--bad`、Falcon 点 neutral、liveSamples 保留；故障 Falcon 点 danger + “故障已锁定”；故障锁存时 STOP 出 warn toast 而非 error；Bench 空闲/运行/结果态 Falcon 条常驻次级“计划 P-014”，故障/计划运行/校准时隐藏 |
| Tune / Plan | 手动带宽 0 / 自动 80 Hz 滑块联动；4 项 diff；`command-lease-us` 100.0 ms/2.5–500 ms 属性、74.5 ms→74,500 µs 草稿、0.5 ms 夹取 2,500 µs；写入 RAM/保存/seq 16/放弃；保存阻塞；P-014 授权→运行→60 Hz 2/4→80 Hz 4/4→4 项写入 RAM/未保存→导出 JSON；1280 布局；应用前/后 STOP 均显示只读停止视图（`已停止`、实际 4 项变更、基线 60→候选 80、当前 80≈80 Hz；无授权/步骤），`重新计划` 清空已停止 run 并回到未授权 setup（60 Hz 或已为 80 Hz 候选）、焦点回 `plan-auth`；应用前 STOP 保持 60 Hz；应用后 STOP 保留 80 Hz 未保存；80→80 重跑无变化不写 RAM |
| Tune / Plan（独立评审轮） | 运行中字段可编辑并暂存（72=11.5）/mode 锁/Apply·Save 禁用/discard 可用/drafts=1；放弃后 RAM 仍 12、草稿 0；Tune 的 Falcon 条有次级“计划 P-014”；结果证据图（4 组/8 柱/4 上限/数值/通过计数/图例/aria）、表头 `σ`、运行标题 `≈60 Hz`；计划 JSON `runId=R-042`；结果/取消视图无回归 |
| Ledger | 122 行/组；搜索 `velocity` 命中 7–12 行且含 108/69/72；无效输入行内错误；编辑 108=60 派生 69/70/108；保存禁用且写入可用；展开详情/锁定/待写入；放弃/保存/写入 |
| Calibrate | CAL-9 前置确认、运行进度（含头部百分比同步）、阶段轨迹、完成 0.88、`未保存` 与保存行首屏可见、保存 seq 17 后已保存/按钮禁用；重跑需重新确认；重跑中重连取消恢复旧表 0.88/128+seq 17；CAL-8 拒绝场景（0.49、0.0445/0.0133/0.0292、状态寄存器 3、旧表保留、序号 15、无保存行、未置未保存、头部进度 `—`、重跑需确认）；默认 Mock CAL-8 成功/保存；中止不产生结果 |
| Record / 导出 | 三条运行/示例只读/导出禁用；R-041 4 事件与 1 采集；搜索/筛选；协议表移入中间宽列且 `scrollW<=clientW`、表格不越界；采集抽屉只读/无发送通路/示例 CSV 禁用；实时录制→停止→采集保存→回放→CSV 下载/内容；运行 JSON；变更日志保留精度；Falcon 与计划可从记录入口打开；**事件作者去重（无 “FALCON Falcon”/“操作员 操作员”，系统/采集仍显示 Mock）；运行 JSON 含 `linkedPlan` 字段** |
| Device / Falcon / Palette / Settings | 设备信息身份/Mock/固件 2.0.0/UART/三层门禁/首屏操作/复制摘要（真实剪贴板）；重连 pending→连接代次 +1→disabled→后续 tick 仍 disabled；Falcon 观察/证据/建议 P-014/问答/上下文/关闭图标；命令面板搜索/键盘/场景/CAL-8 场景/Esc；设置主题/语言/快捷键/声明；**overlay 背景 inert（STOP 非 inert）；Tab 从 palette 输入框到 STOP 再回输入框；25 个 option 全部 `tabIndex=-1`、`aria-activedescendant=palette-item-0`；聚焦 STOP 时 Enter 不执行选项** |
| 横切 / 键盘 / 对比度 | 中/英关键屏与覆盖层 raw key/占位符/`undefined`/`NaN`/负零扫描；深/浅/跟随系统；`localStorage` 主题语言；布局与截图尺寸；裁切感知可见性（视口+顶栏/状态栏+overflow 祖先，overlay 按整视口）；Scope 真实按键 `P`/`←`/`Home`；IME `isComposing`/`compositionstart`/`compositionend` 下 `Ctrl/⌘+K` 行为；**对比度实测：深色 STOP 5.68、deck STOP 5.68、深色 warn toast 10.89、计划 setup tag 5.70** |

> 自动化验证由本设计任务的 Agent 编写与运行；它不能证明“好用”，只能证明这些行为在脚本和 Chrome 下成立。

## 3. 视觉评审记录（37 张 + 2026-12-18 新增 18 张）

全部截图由验证生成于 [apps/studio/evidence/](../../../apps/studio/evidence/)；本 Agent 在 1440×900 原生尺寸与 1280/1920 缩放下逐张检查。**这是设计自查，不是负责人或真实用户验收。**

### 3.1 截图索引

| 组 | 文件 | 检查要点 |
| --- | --- | --- |
| 连接 | [01-connect-light](../../../apps/studio/evidence/01-connect-light-1440.png) · [02-connect-dark](../../../apps/studio/evidence/02-connect-dark-1440.png) · [02b-connect-en](../../../apps/studio/evidence/02b-connect-en-1440.png) | 编辑式首屏、来源卡层级、不可用/示例标注、EN 排版、底部事实条 |
| Bench | [03-idle](../../../apps/studio/evidence/03-bench-idle-1440.png) · [04-running](../../../apps/studio/evidence/04-bench-running-1440.png) · [04b-1280](../../../apps/studio/evidence/04b-bench-running-1280.png) · [04c-1920](../../../apps/studio/evidence/04c-bench-running-1920.png) | 主画布占比、控制台密度、波形连续/阶跃/三轨、Readout、1280 让宽、1920 扩展 |
| | [05-fault](../../../apps/studio/evidence/05-bench-fault-1440.png) · [29-gap](../../../apps/studio/evidence/29-bench-gap-1440.png) · [25-dark](../../../apps/studio/evidence/25-bench-dark-1440.png) · [26-en](../../../apps/studio/evidence/26-bench-en-1440.png) | 故障锁存/清除、缺口断线+标注、暗色对比、英文排版与长文案 |
| Tune / Plan | [06-manual](../../../apps/studio/evidence/06-tune-manual-1440.png) · [07-auto-staged](../../../apps/studio/evidence/07-tune-auto-staged-1440.png) · [11-applied](../../../apps/studio/evidence/11-tune-auto-applied-1440.png) · [12-saved](../../../apps/studio/evidence/12-tune-saved-1440.png) | 手动/自动、派生值、4 项 diff、Apply/Save 状态与序号、空态/已写/已保存 |
| | [08-plan-setup](../../../apps/studio/evidence/08-plan-setup-1440.png) · [09-plan-running](../../../apps/studio/evidence/09-plan-running-1440.png) · [10-plan-result](../../../apps/studio/evidence/10-plan-result-1440.png) · [10b-plan-result-1280](../../../apps/studio/evidence/10b-plan-result-1280.png) · [18-plan-stopped](../../../apps/studio/evidence/18-plan-stopped-1440.png) · [18b-plan-stopped-after-apply](../../../apps/studio/evidence/18b-plan-stopped-after-apply-1440.png) | 计划边界/授权/步骤、运行进度、结果表与已写入变更、1280 完整可见、应用前 STOP 只读停止视图（0 变更未写入、基线≈60→候选 80）、应用后 STOP 只读停止视图（保留 80 Hz RAM/未保存，实际变更 60→80、当前 80≈80 Hz，可去整定页保存） |
| Ledger / Palette / Settings | [13-ledger](../../../apps/studio/evidence/13-ledger-1440.png) · [23-palette](../../../apps/studio/evidence/23-palette-1440.png) · [24-settings](../../../apps/studio/evidence/24-settings-1440.png) | 参数列表密度/展开/锁定/搜索/输入宽度、命令面板键盘提示、设置快捷键与声明 |
| Calibrate | [14-cal9-setup](../../../apps/studio/evidence/14-cal9-setup-1440.png) · [15-cal9-running](../../../apps/studio/evidence/15-cal9-running-1440.png) · [16-cal9-done](../../../apps/studio/evidence/16-cal9-done-1440.png) · [16b-cal9-rerun-cancelled](../../../apps/studio/evidence/16b-cal9-rerun-cancelled-1440.png) · [17-cal8-refused](../../../apps/studio/evidence/17-cal8-refused-1440.png) | 阶段轨/前置/确认、实时百分比与阶段轨道、结果/保存/序号、重跑中重连取消恢复旧已保存表、被拒不产生可保存结果与头部 `—` |
| Record | [18-record-example](../../../apps/studio/evidence/18-record-example-1440.png) · [19-capture-example](../../../apps/studio/evidence/19-capture-example-1440.png) · [27a-recording](../../../apps/studio/evidence/27a-record-recording-1440.png) · [27-live](../../../apps/studio/evidence/27-record-live-1440.png) · [28-capture-live](../../../apps/studio/evidence/28-capture-live-1440.png) | 文档式记录、示例只读、采集只读回放、实时录制、采集保存/导出、轴说明 |
| Agent / Device | [20-falcon](../../../apps/studio/evidence/20-falcon-1440.png) · [20b-answer](../../../apps/studio/evidence/20b-falcon-answer-1440.png) · [22-device](../../../apps/studio/evidence/22-device-1440.png) | Falcon 观察/建议/脚本问答/只读声明；设备信息身份/门禁/首屏操作/重连 |
| Record 本地集/证据（2026-12-18） | [30-capture-annot](../../../apps/studio/evidence/30-capture-annot-1440.png) · [31-record-history](../../../apps/studio/evidence/31-record-history-1440.png) · [32-record-sealed](../../../apps/studio/evidence/32-record-sealed-1440.png) · [33-record-revision](../../../apps/studio/evidence/33-record-revision-1440.png) · [36-capture-reopen](../../../apps/studio/evidence/36-capture-reopen-1440.png) · [36b-record-plan](../../../apps/studio/evidence/36b-record-plan-1440.png) · [18-record-example](../../../apps/studio/evidence/18-record-example-1440.png) · [39-record-cleared](../../../apps/studio/evidence/39-record-cleared-1440.png) | 采集回放 T1/T2+标注（去内盒发丝线表单）；历史修订与封存/新草稿（开放证据带、4×2 字段、历史链接）；重开恢复标注与 `已存 rev 3`；计划记录 R-043（P-014 cancelled）证据块与导出；示例与空态证据块去重 |
| Record 重开/清理（2026-12-18） | [34-connect-local](../../../apps/studio/evidence/34-connect-local-1440.png) · [35-record-reopen](../../../apps/studio/evidence/35-record-reopen-1440.png) · [35b-record-reopen-1280](../../../apps/studio/evidence/35b-record-reopen-1280.png) · [37-record-delete-confirm](../../../apps/studio/evidence/37-record-delete-confirm-1440.png) · [38-record-deleted](../../../apps/studio/evidence/38-record-deleted-1440.png) · [38b-record-clear-confirm](../../../apps/studio/evidence/38b-record-clear-confirm-1440.png) · [39-record-cleared](../../../apps/studio/evidence/39-record-cleared-1440.png) | 连接页本地记录卡与计数/摘要；只读重开（1440/1280）；单条删除取消/确认与 toast；全部清空确认条与清空后仅余实时+示例 |
| 连接/存储降级（2026-12-18） | [40-connect-corrupt](../../../apps/studio/evidence/40-connect-corrupt-1440.png) · [41-record-corrupt-cleared](../../../apps/studio/evidence/41-record-corrupt-cleared-1440.png) · [42-connect-memory](../../../apps/studio/evidence/42-connect-memory-1440.png) · [43-record-memory-fallback](../../../apps/studio/evidence/43-record-memory-fallback-1440.png) · [44-connect-memory-lost](../../../apps/studio/evidence/44-connect-memory-lost-1440.png) | 损坏 raw 跳过/不自动删除与清除后；内存降级提示、保存成功提示与刷新后丢失 |

截图命名：`18-` 前缀同时用于 `18-plan-stopped-1440.png` 与 `18-record-example-1440.png`（按工作流命名，无冲突），`18b-` 为应用后 STOP。`05-fault` 在验证顺序中于设备后拍摄，文件名按主题编号。2026-12-17 轮 37 张 = 原 35 张全部重拍 + `16b`、`18b`；2026-12-18 轮 55 张 = 37 张全部重拍 + 新增 `30`–`44`（含 `35b`、`36b`、`38b`）共 18 张；同日视觉打磨与文案减负后 55 张均再次全部重拍。本轮新增与打磨后图在 1440×900 下逐张目检（1280 的 `35b`、`10b` 另查），主要确认开放证据带、连接页本地卡与元信息两行、确认条两行右对齐、计划结果 1280 不压底栏、采集标注抽屉、示例/空态去重、持续说明去重与降级/损坏提示可读。

### 3.2 逐图结论

- 连接页：首屏层级清楚、三张来源卡主次分明；浅/深/EN 均无溢出或孤字；主 CTA 与不可用状态可辨。
- Bench：1440 下 Scope 占主宽，控制台在 1280 收窄至 ~340 px 仍可用；1920 下 Scope 自然扩展；波形阶跃、纹波、电流响应、位置斜坡可读；故障状态红色专属且不遮蔽 STOP；缺口带与「数据缺失 0.18 s」在浅色与波形上清楚；暗色对比较层级明确；EN 文案在按钮/注释/状态条中无截断。
- Tune：手动/自动与带宽滑块、派生字段、模型上下文、diff、保存/写入状态均可一眼分辨；写入后 `已写入 RAM·未保存` 与保存后 `当前存储序号 16·无未保存变更` 不混淆。
- Plan：模态居中，1280 完整可见；结果表、证据图、已写入变更、Mock 声明、导出/记录/完成行动清晰；应用前/后 STOP 显示只读停止视图而非授权表单：`已停止` 标签与提示、`原计划写入的变更（未写入）` 或 `已写入 RAM 的变更` 的 4 项实际 diff、当前配置等效带宽与基线→候选快照均一致，分别保持 60 Hz 与保留 80 Hz RAM 的语义可辨；`重新计划` 清空已停止计划回到未授权 setup，应用后另给 `去整定页保存`。独立评审轮新增：结果表下方左侧“纹波对比”图（4 组柱、允许上限、红/绿、值、图例、`2/4 → 4/4 通过`）与右侧已写入 RAM 清单；`σ` 表头正确；运行标题 `≈60 Hz` 无长浮点；setup 步骤 tag 在纸面可读。
- Calibrate：阶段轨/前置/确认、运行进度与阶段轨迹、CAL-9 结果/保存、CAL-8 被拒 0.49/旧表保留/不产生保存均清楚。CAL-9 保存行现在 banner 之后、指标之前，1440 首屏可见；`16b` 显示重跑中被重连取消后恢复的旧已保存表（0.88/128、序号 17）与 `已保存到设备 · 序号 17` 状态（取消事件与 `CALIBRATE_ABORT` 由断言记录）。CAL-8 被拒无保存行，整张拒绝结果卡在 1440×900 完整可见；较长结果仍可在右列滚动。
- Record：文档式层级、示例只读标注、采集/变更/协议记录、实时录制与采集回放、CSV/JSON 来源说明均清楚；示例导出按钮禁用并有原因。协议表现位于中间宽列（`18-record-example` 与 `27-record-live` 底部可见），5 列表格完整、无内部横向滚动。独立评审轮：事件头不再重复 actor（`FALCON` 只一次、`操作员` 不重复）；ID/时间/类型/单位等字号到 10–10.5px，行高未溢出。
- 覆盖层：设备信息操作在首屏；参数列表搜索/分组/行展开/锁定/待写入修改可读；命令面板与设置层级克制；Falcon 只读声明/证据/建议计划清楚。
- 视觉打磨后（2026-12-18 同日）：记录/计划证据块改为发丝线开放带（标题优先、4×2 / 2 列字段、历史虚线下划线、安静 ghost 动作）；计划结果的 `封存修订` 为次级描边，唯一橙色主操作为页脚「去整定页保存」；记录页头部保存/导出为 ghost、删除为末位描边危险；连接页本地卡描述两行无孤字、元信息两行开放、英文空态换行后按钮右对齐；清空确认条两行且按钮右对齐；采集标注表单去内盒、发丝线分隔；示例/空态证据块去重复。逐图前后对照见 [本轮记录 §10](round-2026-12-18-persistence-evidence.md#visual-polish)。

### 3.3 视觉修正（第二轮）

- 模态/面板居中（`modalIn` 动画与 `translateX(-50%)` 冲突导致整体右移）。
- 所有 `×` 关闭图标真实可见（`.btn` 水平 padding 把 29–32 px 图标钮内容压成 0 宽）。
- 移除视图切换后误落在品牌按钮上的焦点环。
- 缺口可视化：先仅断线不易察觉，增加琥珀数据缺失带 + 标签。
- 计划结果长浮点尾巴 → 名称/单位/有效位；结果标题从「将写入」改为「已写入 RAM 的变更」。
- 记录变更日志从 3 位/科学计数改为增益/位置有效位；手持/贪心读者可核对。
- 故障卡与下方提示去重；`−0.00` 归一为 `0.00`；直尺/浏览器原生搜索清除蓝叉隐藏；设备头部重复 Mock 去除；设置页 STOP/Scope 文案去重。

### 3.4 视觉修正（独立评审收尾轮）

- 计划结果新增“纹波对比”证据图；表头 `σ` 不再被 CSS 转大写；运行标题用变量插值（不再出现 `{hz}` 字面量或长浮点）。
- 深色 STOP 与 deck STOP 改为 `#b92d28`/hover `#9f2420`/字 `#fff6f2`（不再用亮红 `--danger-fill`）；深色 warn toast 改深字 `#1b1a12`；浅色 plan 步骤 tag 改默认 `.tag`。
- 空通道图例去掉整条 `opacity:.55`，改为空心点 + `--ink-3` 值；bench 锁定目标框去掉 `opacity:.7`，改虚线边 + `--deck-ink-2` 数字。
- 最差功能元信息字号 8.8–9.5px → 10–10.5px（ledger ID/单位、字段单位、记录故事/协议/轨迹、计划变更号、模型标签、设置 tag、palette 提示）；装饰性 eyebrow 未动。
- 记录事件头去重作者；Bench/Tune 的 Falcon 分析条增加次级“计划 P-014”；坏状态仍保留主按钮；故障/计划运行/校准时隐藏。

### 3.5 视觉打磨：留白 · 克制（2026-12-18 同日追加，仅视觉/文案）

- 依据负责人同日授权与 [DESIGN.md](../../../DESIGN.md) 的暖纸/石墨/克制橙、发丝线、少嵌套卡片与阴影原则，做一轮不改功能/API/状态机/manifest 语义、不改断言、不新增依赖的聚焦打磨；范围、原则、逐文件改动、前后对照与边界见 [本轮记录 §10](round-2026-12-18-persistence-evidence.md#visual-polish)。
- 结果：`npm test` **68/68**；`npm run verify` **545/545**、55 张重拍、10 个下载、`EXIT=0`；`generatedAt 2026-12-18T16:44:05.861Z` → `finishedAt 2026-12-18T16:47:14.327Z`（08:44–08:47 PST）；Chrome `159.0.8154.110`；`fatal: null`、`consoleErrors: []`、`httpErrors: []`；剪贴板 276 字符。该次为视觉打磨复验，已被 §3.6 文案减负后复验取代。
- 目检重点：`10`（计划证据带单主操作、hint 单行）、`10b`（1280 模态底边 773 左右、状态栏与底栏可见）、`34/02b/26`（本地卡与英文换行按钮右对齐）、`38b`（清空确认两行）、`18/39/41`（示例/空态证据块去重）、`30`（采集标注表单去重）、`40/42/44`（损坏/内存提示）、`27/31/32/33/35b/36b/43`（记录页紧凑预算与滚动可达）。
- 仍属设计自查，不是人工验收；未重测字号比例、全站对比度、150%/200% DPI、其他浏览器/视口；小字号密度限制仍在。

### 3.6 文案减负：去重复与说教（2026-12-18 同日追加，仅 UI 文案/局部容器）

- 依据负责人对持续解释、重复提醒与说教式提示的明确不满，删/压缩 UI 文案并清理对应容器；范围、逐文件改动、断言同步与边界见 [本轮记录 §11](round-2026-12-18-persistence-evidence.md#copy-diet)。
- 结果：`npm test` **68/68**；`npm run verify` **545/545**、0 失败、55 张截图、10 个下载、`EXIT=0`；`generatedAt 2026-12-18T18:03:00.451Z` → `finishedAt 2026-12-18T18:06:11.108Z`（10:03–10:06 PST，Chrome `159.0.8154.110`）；`fatal: null`、`consoleErrors: []`、`httpErrors: []`；剪贴板 276 字符；i18n 仍 1,090 键对齐。
- 目检重点：`06/07/11/12`（Tune 确认卡与带宽区去掉重复提示后只留 tag/差异/动作）、`20b`（Falcon 无重复底注）、`14/16b/17`（校准侧栏摘要单行、拒绝原因/完成说明缩短）、`31`（记录归档摘要短句）、`01/03/10b/18b/24/30/38b/40/43/44` 无溢出、裁切或焦点回归；无新前后对照图。
- 仍属设计自查：不改功能/状态机/manifest 语义与断言门槛，未做人工可用性/读屏/真实 DPI/全站对比度/其他浏览器验收。

## 4. 验证中发现并修复的缺陷

按影响排序。均为真实运行/代码审查发现，不是仅改断言。

| # | 缺陷 | 根因与修复 | 回归证据 |
| ---: | --- | --- | --- |
| 1 | **Scope 波形几乎不显示/成批尖刺，缺口语义不可信** | `MockBench.tick(50)` 在每批 5 个样本上复用同一 `clockMs/1000` 作 `t`，导致同批时间戳重复、批间跳 0.05 s，Scope 每批断线；改为统一 `_sampleClockMs` 每 10 ms 采样，`_pushLiveSample/_updateObservation` 使用样本时钟；模式/计划/重连重置点同步；补 10 ms/50 ms tick 等价与缺口测试 | 单元测试“均匀 100 Hz 采样/采样与 tick 粒度无关”；浏览器 04/29 波形连续与数据缺失带；CSV 时间戳单调 |
| 2 | **CAL-8 被拒后仍可保存校准** | `_completeCalibration` 无条件 `calUnsaved = true`，一致度 0.49 的失败也被当成可保存结果，Save 可用；改为仅成功置 `calUnsaved`；拒绝时 Save 禁用、`saveToDevice` 返回 `noChanges`；后续轮进一步改为不渲染无意义保存行（见 #24） | 单测“CAL-8 被拒…不置未保存”；`17-cal8-refused` 底部“存储序号 15 · 已载入”；浏览器断言无保存行、`calUnsaved=false && saveSeq=15` |
| 3 | **Record 选择 R-041 后仍显示 R-042** | `record.js` 读取不存在的 `app.ui.selectedRunId`，回退到 filtered[0]（实时运行）；改为 `app.state.selectedRunId` | 浏览器断言 R-041 active、4 事件、1 采集；截图 `18-record-example` |
| 4 | **关闭按钮/图标钮不可见** | `.btn` 的 `0 14px` padding 与 `.btn-icon` 固定 29–32 px 宽度冲突，图标被 flex 压成 0 宽；`.btn-icon { padding: 0 }` | 浏览器断言 `falcon-close`、`device-close` 的 SVG 宽 >8；截图 20/22/23/24/18-plan-stopped 均见 X |
| 5 | **视图切换焦点落在品牌按钮** | `_afterRender('view')` 用 `[data-view]` 命中顶栏品牌；改为 `#workspace [data-view]`，禁用视图容器 outline | 浏览器 `focus: Enter moves focus to workspace view, not brand button`；全部截图无品牌蓝框 |
| 6 | **计划/模态整体偏右** | `modalIn` 动画的 `transform` 覆盖 `translateX(-50%)`；改 `left:0; right:0; margin:auto` + 宽/最大宽 | 截图 08/09/10/10b/18-stopped；布局断言面板在视口内与居中视觉复核 |
| 7 | **设备信息操作在 900 高首屏外** | 重连/断开/复制位于长身份/门禁之后；把操作区移到状态带之后 | 布局断言 `device-reconnect`/`device-copy` 在视口内；截图 22 |
| 8 | **缺口不可见** | 数据已断线但缺少视觉标记；增加数据缺失带、虚线边与「数据缺失 0.18 s」标签 | 截图 29；浏览器断言 maxGap=0.18、无故障、Observation 仍 bad；CSV 断言 #gaps |
| 9 | **CAL 头部进度运行中停在 0% / 拒绝显示 0%** | 头部百分比仅在渲染时计算；运行中实时更新，失败/拒绝显示 `—` | 浏览器断言运行中 headerPct 非 0% 且为合法百分比；CAL-8 拒绝 headerPct === '—' |
| 10 | **计划结果标题仍显示“将写入”** | 结果态继续复用 setup 的 eyebrow；新增 `plan.result.changes`（已写入 RAM 的变更 / Changes written to RAM） | 浏览器断言 appliedEyebrow 含“已写入”；截图 10 |
| 11 | **变更日志精度丢失（增益被显示成科学计数/低精度，如 0.016114 → 0.016、47.12 → 47.12）** | `formatParamValue` 按参数显示位数 + 科学计数；新增 `fmtChangeValue`（69:6、70:4、71:3，其余走原格式），计划/记录/导出共用 | 单测“change-log formatting”；浏览器断言 R-041 含 0.002686/0.016114/15.708/47.120；截图 18 |
| 12 | **故障卡/提示重复、语句不成立** | 「保护动作于 — s」「故障位」重复两次、卡片内外重复“输出已抑制”；重写 eyebrow/正文并去重；状态提示改为“存在锁存故障，先清除故障。” | 浏览器断言卡片含“保护已锁存/OVER_CURRENT”；截图 05 |
| 13 | **负零显式显示 `−0.00`** | `toFixed` 保留 -0.00；`fmtNum` 对取整为零的负数去符号；扫描器加入负零检测 | 单测负零；全局 i18n/文本扫描；截图 17 速度 0.00 |
| 14 | **Settings/Falcon/Device 文案重复与错位** | 设置 STOP 与 Scope 文案、设备头部重复 Mock、Falcon 标注 meta 重复“Mock 波形 · 演示态”；逐处收敛 | 截图 20/24/22；中文/英文扫描 |
| 15 | **实时采集横轴（0–1 s）与绝对窗口（4.95–5.80 s）不说明** | 事实条给绝对窗口，Scope 相对采集起点；脚注改为“图表与悬停读数以采集起点为 0；上方给绝对窗口与缺口数。”并去掉重复 Mock 注 | 截图 28；浏览器断言 capture meta 含 4.95–5.80 s 与 86 样本 |
| 16 | **参数列表输入截断 / 原生蓝叉** | 输入宽度 102→132（含长浮点）、单位 32→42；隐藏 `input[type=search]` 原生清除按钮 | 截图 13 搜索/行值复核 |
| 17 | **场景加载时间被 tick clamp 截断** | `_loadScenario` 单次 `tick(5400)` 只推进 500 ms；改为 `advance` 50 ms 分步（Session 与验证脚本一致） | CAL-8/计划场景断言与截图 |
| 18 | **Tune 手动/自动草稿陈旧** | 滑条 input 时同步推导并 stage 69/70/71；change 时重渲染；手动回切时若 108 读回为 0 则移除 108 草稿，仅保留手动增益草稿；补断言 | 单测 108 派生；浏览器 4 项→3 项草稿及回切断言 |
| 19 | **测试基座自身缺陷** | `shot()` 未写 `.png`；错误选择器（`captures` 过滤、`[data-action]`、空闲时本不存在的启动按钮）；错误期望（R-041 事件数/采集数、CAL-8 读回 ID、负零/完成态）。修正脚本并清理无扩展名旧截图后重跑 | 第二轮当时 298/298（当前 335/335）；仓库只保留 `.png` 证据 |
| 20 | **记录页协议表挤压/内部横向溢出；`checkLayout` 把被裁元素误判可见** | `.rec-traffic` 放在右栏 343 px，5 列表格（长说明列）溢出后被迫 any-wrap；改为 `.rec-grid > .rec-main(story+traffic) + .rec-rail(captures+changes)`，1440 下中间列约 658 px（协议表 wrap 656 px、`tableRight` 1023 / wrap right 1024）。`checkLayout` 可见性从“视口矩形相交”改为视口 ∩ 顶栏/状态栏 ∩ 祖先 overflow 裁切（overlay 根按整视口）；旧断言中实际被状态栏/滚动遮住的元素不再假 PASS，`ledger-apply/save`、`capture-export`、`bench fault STOP` 等按真实可见性重新确认 | 浏览器断言协议表 `clientW>=500 && tableRight<=wrap.right+1 && scrollW<=clientW+1`；`18-record-example`、`27-record-live`、`16` 保存行布局断言；当前 335/335 |
| 21 | **计划基线硬编码 60 Hz；80 Hz 已应用后再跑 80→80 被当成失败/误写 RAM** | `planRun` 改为按当前速度带宽求基线；`applyDrafts` 无草稿时设 `alreadyAtCandidate`，结果 `applied=false`、0 变更、不写 RAM、不置未保存；结果/导出/notes 使用无变化语义；补单测与导出断言 | 单测“P-014 baseline follows configured bandwidth”；`applied=false`、baseline/candidate 80、4/4、`alreadyAtCandidate`；计划 JSON 导出；浏览器 60→80 与保存后 80→80 路径 |
| 22 | **应用后 STOP/故障/重连丢失或错误描述已写入的 80 Hz RAM 修改** | 应用前取消保持 60 Hz/0 变更；应用后取消保留 4 项 RAM 修改、`tuningUnsaved=true`、`applied=true`、`cancelReason`（stop/fault/reconnect），输出 disabled 且重连不续跑；结果与导出 notes 明确“RAM 中未保存”；补 STOP/故障/重连场景单测与导出断言 | 单测“STOP after apply / fault after P-014 / reconnect during P-014”；`18b-plan-stopped-after-apply`；取消导出 `applied=true`、changes=4、unsaved 说明 |
| 23 | **CAL-9 结果保存行被挤到首屏外；重跑未要求重新确认；重跑中重连/STOP 取消丢失旧结果** | 保存行移入结果卡 banner 后、指标前；完成态先显示 `未保存`，保存后 `已保存到设备 · 序号 17` 并禁用；重跑需重新勾选确认，运行中清空可见旧结果但暂存，重连/STOP 取消后恢复旧结果及保存状态（已保存表 0.88/128+序号 17 或旧未保存结果）；首次运行取消无结果；补单测/浏览器断言与 `16b` | 单测 CAL-9 重跑取消恢复/首次重连；浏览器保存行布局、重跑 ack、重连后 `calSavedSeq=17`/`calUnsaved=false`/`CALIBRATE_ABORT`；截图 16/16b |
| 24 | **CAL-8 被拒场景仍给出无意义保存行；文档把真实 RMS/摩擦误写为 22.0/18.0** | 拒绝态不渲染 `.cal-save-row`；`calUnsaved=false`、`saveToDevice` 返回 `noChanges`、序号 15；关键读数按审计改为峰值 0.0445 / RMS 0.0133 / 摩擦 0.0292 / 一致度 0.49（A 与比例），并在浏览器断言可见、同步修正 README/设计文档 | 浏览器 CAL-8 断言（metrics、读回 152–156、无保存行、header `—`、重跑 ack）；`17-cal8-refused`；审计原文 13.3/29.2 mA |
| 25 | **`command-lease-us` 以 ms 显示后，HTML min/max 被 scale 误除（0.0025–0.5 而非 2.5–500）** | Tune 字段显示/输入用 ms（1 位小数、步进 10），草稿写回 µs；`fieldInput` 的 `min/max/step` 统一按显示单位，仅值除 scale；新增断言发现属性错误后修正，并补 74.5 ms→74,500 µs、0.5 ms→2,500 µs 夹取 | 浏览器 `leaseMin=2.5`/`leaseMax=500`/`leaseScale=1000`，草稿/读回/夹取断言通过 |
| 26 | **IME 组合期间 `Ctrl/⌘+K` 等快捷键误触发；Scope 键盘未过滤修饰键/组合中事件** | `_onKeyDown` 入口检查 `isComposing/keyCode 229/_composing`；监听 `compositionstart/end`；Scope `_onKeyDown` 忽略 Ctrl/⌘/Alt 与 `isComposing`；补浏览器合成事件与真实按键断言 | 浏览器 IME 两条断言（隔离→恢复）；Scope `P`/`←`/`Home` 断言；截图未受按键测试影响（04 先拍） |
| 27 | **计划被 STOP（或故障/重连）取消后，弹层仍回退成待授权 setup；应用后还显示 80→80 全“不变”与错乱的当前带宽** | `renderPlan` 只区分 running/done，其余走 `setupView`：取消后仍见 `待授权`、未执行步骤、授权勾选/`授权并运行`；`previewChanges` 用已变为 80 Hz 的当前配置重算，掩盖实际 `60→80` 的 4 项写入；`plan.currentState` 还把 `ctx.base=59.998` 当作当前等效带宽，显示 `80（等效≈60 Hz）`。修复：新增 `cancelledView` 只读停止视图（`已停止` 标签、前后取消提示、无授权/步骤），应用后按 `run.changes` 排序并补名称/单位渲染实际 4 项变更、应用前用 `previewChanges`；新增 `currentState()` 统一用 `loopBandwidthHz(session.config, MOCK_PLANT)` 计算当前等效带宽（setup 与停止态共用）；操作区给只读 `关闭`/`导出计划 JSON`/`重新计划`，应用后加 `去整定页保存`；新增 `MockBench.clearPlanRun()`（running 返回 `busy`）与 `_doPlanRestart()` 清空已停止 run、回到未授权 setup 并聚焦授权框；新增 3 个 i18n 键 | 新增 10 条浏览器断言（6 条语义/焦点：应用前/后停止视图标签、无授权控件、4 项实际 diff、当前 80≈80 Hz、基线 60→候选 80、`重新计划` 与 `去整定页保存`，以及 restart 后 60 Hz 与已为 80 Hz 的未授权 setup、焦点 `plan-auth`；另 4 条为布局可见性：导出/重新计划 ×2、去整定页保存 ×2）；单测“已停止计划可清空重新授权”（49/49）；`18`/`18b` 重拍并目检；最终 335/335 |
| 28 | **STOP 后旧观察仍在；故障后 Falcon 点仍不报警** | `_resolvePending` 的 stop 分支与 `injectFault` 未清 `observation`；Falcon 点只看 `observation` 与运行态。修复：STOP/故障置 `observation=null`；`effectiveOutput==='fault'` 时点 `data-tone="danger"`，title“故障已锁定”（文案减负后缩短）；Annotation 不再显示旧 RMS/旧结论；验证断言 STOP 后 `observation=null`、无 `.annotation--bad`、点 neutral、liveSamples 保留；故障时点 danger | 单测“STOP and a latched fault retire the live observation…”；浏览器 STOP/故障断言；`05-bench-fault` 红点、`03-bench-idle` 空闲态 |
| 29 | **计划结果无图、`Σ` 与 `σ` 不一致、标题 `{hz}`/长浮点、setup 步骤 tag 对比 2.37、图例/锁定框整块 opacity** | 结果只有 2/4→4/4；`ctx.base` 直接拼浮点且 running 标题未插值；表头 CSS `text-transform:uppercase`；纸面误用 deck tag；`.scope-legend-item.is-empty` 与 `.target-box.is-locked` 用 opacity 压暗文字。修复：`rippleEvidence` 零依赖 SVG 图 + 表 `σ` 修正 + 标题 `t(step.labelKey, vars)`；步骤 tag 改默认；去 opacity 改空心点/虚线边/`--ink-2`；新增 `plan.result.chart.*` 8 对 key | 浏览器断言：4 组/8 柱、柱顶值、4 条上限、着色、图例、`2/4→4/4`、aria、几何；`σ` 表头；对比度 `tag` 5.70；`09`/`10`/`10b`/`08` 重拍目检；a11y 审计原值见 [a11y-audit](a11y-audit-2026-12-17.md) |
| 30 | **Tune 运行中字段全部禁用，与“修改暂存在本地”的提示矛盾；Tune 无 P-014 入口** | `locked` 被同时用于字段与 Apply/Save；输出锁下应允许本地草稿。拆 `locked`/`editLocked`（仅输出锁允许字段/滑条/带宽；plan/cal/fault/pending 仍禁字段）；discard 仅无草稿时禁用；Bench/Tune 的 annotation 增 `canPlan` 次级 P-014 入口（bad 主按钮；异常态隐藏） | 浏览器断言：运行中字段可用/mode 锁/Apply·Save 禁/discard 可用；72 改 11.5、RAM 12、drafts 1；放弃后 0；03/06 与 25 入口可见；故障/校准/计划运行/待回执时不出现 |
| 31 | **浮层无焦点陷阱、背景未 inert；palette 25 个 option 进 Tab 且 Enter 执行错项** | overlay 追加在 workspace 后，Tab 可进入被遮住的导航/工作区/状态栏；palette option 可聚焦但 Enter 恒执行 `paletteIndex`，与焦点脱节。修复：overlay 打开时背景导航/工具/工作区/状态条/跳过链接 `inert`（保留 STOP 与 `#toasts`）；`_trapOverlayTab` 收集面板可聚焦项 + `.stop-btn` 循环；palette option `tabindex=-1`、焦点留输入框、`aria-activedescendant` 同步；palette 键盘只在 `.palette` 内响应 | 浏览器断言：背景 inert、STOP 非 inert、25 option `tabIndex=-1`、`aria-activedescendant=palette-item-0`、Tab 输入框→STOP→输入框；聚焦 STOP 时 Enter 不执行选项；所有 overlay 共用陷阱 |
| 32 | **深色 STOP/deck STOP/warn toast 对比失败** | 深色 `.stop-btn` 用亮红 `#d94b42`/hover `#ef5b51`（3.92/3.14）；deck `.btn-stop` 用 `--deck-danger-fill`（3.99/3.14）；深色 warn toast 浅字 on `#f4c577`（1.57）。修复：两处 STOP 统一 `#b92d28`/hover `#9f2420`/`#fff6f2`；深色 warn toast 字/图标 `#1b1a12` | `contrastReport` 实测深色 `.stop-btn` 5.68、`.deck .btn-stop` 5.68、`.toast--warn` 10.89；`25-bench-dark` 目检；`05` 故障卡 STOP 同步 |
| 33 | **功能元信息字号过小**（a11y 审计：57.1% 文本 <11px；ledger ID 9.5/单位 9、字段单位 8.8、traffic/story ID 9、plan-change-id 9） | 高密度样式中大量 8.8–9.5px 元信息。修复：新增可读性下限块，把字段单位、模型标签、ledger ID/单位/分组计数、记录 ID/时间/类型/协议/变更/采集元信息、计划变更号/小值/tag、设置 tag/来源、Falcon tag/eyebrow/hint、palette 提示抬到 10–10.5px | 目检 `13`/`18`/`06`/`08` 无溢出/截断；未重测全站比例，`a11y-audit` 保留改前基线并列为未解决 |
| 34 | **记录事件头重复 actor；计划/运行导出无互链** | `story-kind` 与 `story-author` 都可显示同一作者（“FALCON Falcon”“操作员 操作员”）；导出只有各自的 schema。修复：作者与类型同义时只显示类型；计划导出增 `runId`（当前 run），运行导出增 `run.linkedPlan`（仅计划属于当前 run） | 浏览器断言无重复、`linkedPlan` 字段存在、`runId=R-042`；单测 `R-042` join、status/applied/cancelled；`18-record-example` 目检 |
| 35 | **故障锁存时按 STOP 弹红字错误，像“STOP 失败”** | `_doStop` 对 `faultLatched` 走 error 分支；输出本来已关闭。修复：`faultLatched` 用 warn toast“故障已锁定，输出已关闭；先清除故障。”（文案减负后缩短） | 浏览器断言故障时点 STOP：输出仍 fault、`toast--warn` 含“故障已锁定”、无 `toast--error`；清除故障回归通过 |

未在本次修复但需注意：`apps/studio/README.md` 中的 Mock 边界说明（例如 Mock 允许 ARM/START、CAL-8 默认成功）是对真实 Board1 的有意差异；它们是演示需要，不是缺陷修复可以消除的约束。第 20–27 项为第二轮之后的自评审修复，第 28–35 项为独立评审收尾轮修复（2026-12-17 运行 356/356 覆盖）；第 36–42 项为 2026-12-18 切片修复/加固，第 43–46 项为同日视觉打磨修复/收敛（当前 545/545 覆盖）。第 27 项由最初查看 `18`/`18b` 截图与其后同一弹层的语义反差发现，说明仅断言 `planRun` 字段与提示文本不足；2026-12-17 轮已把弹层正文纳入 DOM 断言。

### 4.1 2026-12-18 切片新增修复/加固

| # | 问题/加固 | 根因与修复 | 回归证据 |
| ---: | --- | --- | --- |
| 36 | **重开本地记录后采集回放丢失已保存标注** | 采集草稿只读会话内存，未读本地记录中已保存标注；`_buildCaptureDraft` 改为优先取 `record.annotations[captureId]` | 重开 R-046 后采集抽屉恢复 T1/T2 与标注；浏览器断言与 `36-capture-reopen` |
| 37 | **重渲染会移除旧 toast** | `render()` 替换 toast 容器导致刚触发的提示立刻消失/验证读到残留；保留旧 toast 节点 | 删除/清空/损坏清除/保存路径断言 toast 文案与消失时序；`37`/`38`/`38b`/`41`/`43` 无残留 toast |
| 38 | **仅剩损坏 raw 时无法清空；清空 0 条时误报“已清空 0 条”** | 清空按钮启用条件仅看正常记录数；`_doClearRecords` 在 `n===0 && corrupt>0` 时走 `rec.clearedCorrupt`；记录页按钮启用条件加入 `corruptCount>0` | 损坏场景清空确认与 toast `已移除 1 条损坏的本地记录`；raw 清空后从 IndexedDB 移除 |
| 39 | **损坏提示标题与正文重复计数** | `rec.storeCorruptTitle` 曾含 `{n} 条记录校验失败，已跳过`，与正文重复；改为 `本地记录校验失败` / `Local record validation failed`，计数留在正文 | 连接页/记录页损坏提示断言与 `40`/`41`；i18n 中英对齐（当前 1,090 键） |
| 40 | **长记录证据区/采集列不可达或布局松散** | 长记录（R-043）在固定视口下证据区需要滚动与紧凑布局：`.rec-detail-col` 可纵向滚动、证据块 8 cells/5 列紧凑化并去掉无历史时的重复子行、`.story-item` 收紧；验证脚本改为对 R-043 实际滚动到证据块（不用只适配短记录的 `storyScrollCheck`） | 长记录滚动可达性断言、`36b-record-plan`；`31`–`33` 证据块与历史修订目检 |
| 41 | **计划记录导出命名/旧文件干扰** | 计划导出按 `planId`（`falcon-P-014-mock-plan.json`）而非 runId；验证先清理 TMP 同名旧文件再下载，并断言字节/SHA 与存档产物一致 | 10 个下载中的计划 JSON（5,005/5,011 B）与 manifest 校验；`36b` |
| 42 | **损坏/内存降级缺少显式、可断言的界面语义** | 新增 `[data-storage-warning="corrupt"|"memory"]` 状态条（`role=status`），损坏 raw 不自动删除、内存模式保存后 `persistent=false` 并说明刷新丢失；Probe 通过注入损坏 raw / 屏蔽 `indexedDB` 走完整路径 | 浏览器断言损坏/降级/恢复与 raw 保留/清除；`40`–`44` |
| 43 | **证据块嵌套卡片、动作层级竞争、示例/空态标题与说明重复**（视觉打磨） | 证据白卡/圆角/阴影/绿边改开放发丝线带；计划结果 `封存修订` 由主橙降为次级，页脚「去整定页保存」保持唯一主操作；动作多改 ghost/历史虚线下划线；记录/计划标题优先、示例证据块只留 `本地证据`+`示例`、空态同义句合并（`rec.evidenceEmptyLive` 缩短）；新增边界行与 `rec.evidenceContentValue`；计划 hint 单行补齐边界 | 视觉打磨后全量 verify 545/545；`10/10b/18/31/32/33/36b/39/41` 目检；i18n 1,090 键；断言未弱化（计划 hint 与记录修订断言按既有边界词通过） |
| 44 | **记录页预算：1440 实时故事需完整可见、长记录需滚到证据带、计划结果 1280 模态贴底**（视觉打磨） | 收紧记录页头部/事实区（去卡片改上下发丝线）/卡片内边距/故事行距与列距，不放大任何块；计划证据带 2 列 3 行、hint 缩成单行、动作 25px；保持既有 `checkLayout` 可见与 `storyScrollCheck` 可达断言 | `layout record live 1440: .rec-story visible`、`rev2/sealed/rev3/reopen: archived record content is scroll-reachable above the status bar`、`layout plan result 1280: panel within viewport`（底边约 776）；`10b` 底栏/状态栏可见，`27/31/32/33/35b/36b/37/43` 目检 |
| 45 | **连接页本地卡描述孤字/嵌套盒；英文空态换行后按钮左对齐（死选择器）**（视觉打磨） | 本地卡去嵌套盒、描述 `max-width:none` 两行无孤字、元信息拆两行开放行（保留完整 hash 的 `title`）；底部按钮对齐选择器由误写的 `.source-card-foot` 改为真实 `.source-foot--local .btn { margin-left:auto }` | `34/01/42/44/40` 目检；`02b-connect-en` 目检按钮在说明下右对齐；合并后 545/545 复验 |
| 46 | **清空确认条在窄侧栏挤压、采集标注表单内盒偏重**（视觉打磨） | 清空确认条改两行：正文占满、按钮行右对齐 `[取消][确认清空]`（DOM 顺序不变）；采集标注测量/备注去内盒改发丝线，textarea 42px、saved 行收紧，抽屉仍不越 900 视口 | `38b` 确认条目检；`30` 标注表单目检；既有清空/标注断言与 `36-capture-reopen` 通过 |
| 47 | **持续性解释、重复 Mock/边界声明与说教式提醒过多**（文案减负） | 删/压缩连接页、Bench、Tune、Calibrate、Record、Falcon、Device、Settings 与命令面板的重复说明和“请…”式提醒；删除对应重复 DOM/脚注与 `.review-state`/`.review-empty`、带宽重复 hint；保留 STOP/非真机/RAM 未保存/板卡未验证/封存非法律签署边界；只同步受影响断言与选择器（545 断言未弱化） | `npm test` 68/68、`npm run verify` 545/545、55 图、10 下载；`06/07/11/12/20b/14/16b/17/31` 等目检；i18n 1,090 键 |

## 5. 未验证项与不可声称

以下均**未执行**或**未获证据**，不得从 545/545 或 68/68 推断通过：

1. **真实设备/后端**：无 Rust 后端、真实串口/UART/CAN/WebSocket、真实固件读写/保存/擦除/重启、Host Virtual Motor、WebView2 壳、打包/签名/更新。全部为浏览器内 Mock。
2. **硬件事实**：不验证 Board1 当前状态、CAL-8 拒绝/补偿效果、CAL-9 未上板、60/80 Hz 低速性能、36 次/转残差、失稳边界、FAST_RECORD、CAN/IMPEDANCE、保护阈值/热行为等。相关结论仅来自审计（上游证据）；本原型中的数值（含 80 Hz 4/4、CAL-9 0.88、CAL-8 0.82）是 Mock 场景。
3. **人工可用性**：未由工程师/负责人执行任务式评审；未测首用理解、效率、误操作、疲劳、命名理解、学习成本。
4. **无障碍**：本轮独立 a11y 审计（[a11y-audit](a11y-audit-2026-12-17.md)）做了 1440×900 浅/深的机器量化：对比度计算合成（computed color + 祖先纯色背景 + opacity，未计渐变/抗锯齿/阴影）、7 个浮层的焦点/Tab 顺序与 ARIA 检查、可见文本字号普查、触控目标与 CDP CSS 视口缩放。**已修**：浮层背景 `inert` + Tab 陷阱、palette option 与 Enter 一致、深色 STOP/deck STOP/warn toast、浅色 plan 步骤 tag、空图例与锁定框 opacity、最差功能元信息字号 10–10.5px。**仍未做/未通过**：读屏（NVDA/讲述人/VoiceOver）实际流程、完整键盘-only 全流程（Canvas T1/T2 仅指针）、Canvas 随状态更新的数据表/极值/采样率/缺口摘要（静态 `aria-label`）、动态状态 live 区（唯一仍为 `#toasts`）、错误 `aria-invalid/describedby`、ledger 双展开按钮同名、tune `role=tablist` 混合语义、触控 <24px 目标与禁用态/细线对比裁决、真实 150%/200% OS DPI、高对比度/强制色彩全量、触摸、长中英文压力。**全站逐对对比度未做**：只实测了 verify 列出的选择器；字号只抬了一组最差元信息，未重测 57.1% 基线。`checkLayout` 的裁切感知可见性只是几何检查，不替代对比度、可读性或读屏验收。
5. **性能/稳定性**：未做 CPU/内存/长时间运行/高采样/大量事件/泄漏/弱机基准；Scope 为 100 Hz Mock 重绘，未代表真实高吞吐记录/回放。
6. **浏览器/平台**：只测 Chrome headless（Windows；2026-12-17 为 158.0.8127.108，2026-12-18 切片及视觉打磨复验为 159.0.8154.110）；未测 Edge/Chromium WebView2/Firefox/Safari、macOS/Linux、不同 GPU/缩放/字体缺失环境。
7. **响应式**：只测 1280×800、1440×900、1920×1080；未支持/未测 <1280、竖屏、移动端、触摸、超宽屏。
8. **Agent/账本**：无 LLM、无工具调用、无 Agent run/审批/权限后端、无持久 append-only ledger、无多用户/多 run 并发；Falcon 问答为脚本化；导出是内存快照；刷新/重开丢会话（仅主题/语言在 localStorage）。
9. **安全/合规**：授权勾选、门禁、fault、STOP 是 UI 语义模拟，不构成真实安全控制、不可作为物理安全或合规证明；未见真实功率级/硬件关断证据。
10. **生态/依赖与许可**：未引入新依赖/字体/模型/商标审查；`DESIGN.md` 与现有已批准设计系统未被本分支修改；颜色/字体/IA 为待批提案；未做法务/品牌审查。
11. **次要路径未逐一覆盖**：设备信息的「断开」无二次确认且未逐一断言、剪贴板权限拒绝分支、Scope `+/-` 缩放与 `T1/T2` 逐指针路径、`P` 暂停期间的窗口交互、触摸/长按、极端窗口尺寸与异常输入压力未逐一断言（部分路径仅代码审查/截图覆盖）；不因此视为已验证。
12. **IME/真实键盘输入**：组合保护通过合成 `KeyboardEvent(isComposing)` 与 `compositionstart/end` 验证，未在真实中文/日文输入法、真实硬件键盘与不同输入法候选窗下走查；未逐一验证组合期间所有快捷键（`Esc`/`Enter`/方向键等）与屏幕键盘。
13. **审计原始数据与人工评审**：a11y 审计的 JSON 与 4 张原始截图在会话临时目录，未入库；入库的是其报告（[a11y-audit](a11y-audit-2026-12-17.md)）与本文件/评审文档引用的数值。独立评审由同一 Agent 切换视角完成，**不是外部人类评审**；是否“足够好”仍需负责人真实走查（[review-gen2-independent.md](review-gen2-independent.md) §5–§7）。
14. **本地持久化/IndexedDB（2026-12-18）**：只在 Windows + Chrome 159.0.8154.110 headless 的当前 profile 实测；未验证 Edge/Firefox/Safari/WebView2、隐私/无痕模式、多标签页并发、浏览器存储配额耗尽、磁盘/DOM 异常、清除站点数据与跨 profile。写失败路径由单测注入失败后端覆盖；`indexedDB` 不可用路径由浏览器注入 getter 屏蔽与单测覆盖，不等同真实浏览器故障。20 条容量与“淘汰最旧”由单测覆盖，浏览器脚本未写满 21 条逐项观察 UI 驱逐提示。浏览器记录只在当前 profile，不是后端/云持久化或崩溃恢复。
15. **证据/封存声明边界（2026-12-18）**：manifest 与本地哈希只作本地完整性/版本辅助；不证明身份、未被篡改、法律签署、真机测量或安全验收。可读报告和复制摘要已显式标注 Mock/非真机/非法律签署，但未由法务或外部审计审核。验证中的计划记录为 P-014 取消后的 R-043（cancelled），不是硬件结果；R-046 证据与 10 个下载均为 Mock。`D8` 的 schema、20 条上限、自动成稿边界与封存规则仍待负责人批准为契约。
16. **已知计数口径**：内存降级时手动保存当前实时会话后，`store.summary().count` 增加而记录列表元信息行的“本地 N”（`rec.listMetaLocal`）不计当前实时 run（既有 `getRuns` 去重口径；文案减负已删旧 footer 注）；本轮未改，建议与负责人确认是否统一。边界（生命周期/保存）之间刷新会丢失未落盘样本/动作；不宣称逐点持久化或实时状态恢复。
17. **视觉打磨边界（2026-12-18 同日追加）**：仅改视觉层级、排版节奏、连接/记录/计划/采集/确认条样式与少量文案（去重复、补边界、英文存储标签）；不改功能/API/状态机/manifest/断言。未重测字号比例（改前 57.1% 文本 <11px 基线仍在）、全站逐对对比度、150%/200% DPI、<1280/触摸/其他浏览器；前后对照旧图仅作评审参考（[assets/2026-12-18-before](assets/2026-12-18-before/)），以当前 `apps/studio/evidence/` 为准。该轮为设计自查，不是人工可用性/视觉验收。
18. **文案减负边界（2026-12-18 同日追加）**：仅删/压缩 UI 文案与局部容器，不改功能/API/状态机/manifest 语义、`D8` 批准状态与断言门槛；无新前后对照图（旧图目录仍为视觉打磨前对照）。未做人工可用性、读屏、真实 DPI、全站对比度与其他浏览器验收；所有内容仍为 Mock 原型。

## 6. 复现与变更控制

- 重新验证：`cd apps/studio; npm test; node tools/verify.mjs`；若 4400 被占用可 `node tools/serve.mjs <port>` 后 `node tools/verify.mjs http://127.0.0.1:<port>/`；Chrome 路径用 `CHROME_PATH`。
- 验证脚本会重写 `evidence/` 顶层截图与 report；截图名固定，勿手改；`evidence/tmp/` 为评审临时裁剪，已忽略。2026-12-18 起新增 18 张固定截图（`30`–`44`）与 10 个下载（存 `evidence/tmp/`，不入库）；`evidence/verify-report.json` 与 `evidence/verify-run.log` 为最近一次运行产物。
- 任何视觉/行为修改后，应同步更新：本文件、[design-system.md](design-system.md)、[README](README.md) 与 [apps/studio/README.md](../../../apps/studio/README.md)，并重跑单测 + 浏览器验证；若改变 Mock/真实边界，先经负责人决策，不得只改文案掩盖差异。
- 相关证据：`apps/studio/evidence/verify-report.json`、`apps/studio/evidence/verify-run.log`（604 行）、55 张 PNG（含 `16b`、`18b` 与 2026-12-18 新增 `30`–`44`；视觉打磨与文案减负后均全量重拍）；前后对照旧图 [assets/2026-12-18-before/](assets/2026-12-18-before/)（仅对照）；独立评审 [review-gen2-independent.md](review-gen2-independent.md)、a11y 审计 [a11y-audit-2026-12-17.md](a11y-audit-2026-12-17.md) 与 [2026-12-18 执行记录](round-2026-12-18-persistence-evidence.md)。

## 7. 评审结论（当前）

- **可重复的机器证据**：Mock 原型在 Windows + Chrome 159.0.8154.110 headless 下通过 **68 项单测与 545 项端到端断言**（2026-12-18 文案减负后最终复验 10:03–10:06 PST：55 张重拍截图、10 个下载、0 console error、0 HTTP ≥400、`fatal: null`）；在 2026-12-17 覆盖（渲染、交互状态、计划证据图、观察退役、Tune 运行中草稿合同、计划/校准取消恢复与重新计划、浮层焦点循环/palette 键盘、列出的对比度、下载与互链字段、剪贴板、i18n、裁切感知布局与运行时错误）之上，新增本地运行集自动成稿、IndexedDB 刷新/只读重开、采集标注修订与封存、证据 manifest/报告/摘要、删除/清除、损坏/内存降级与重复导出字节一致性，并完成「留白 · 克制」视觉打磨与 UI 文案减负（开放证据带、单一主操作、连接页/确认条/采集标注布局与持续说明/重复提示去重）；证据见 §0、§3.5/§3.6、[本轮记录 §10/§11](round-2026-12-18-persistence-evidence.md#copy-diet)。
- **独立评审结论**：详见 [review-gen2-independent.md](review-gen2-independent.md)。在 Mock 范围内已能支撑“读数 → 观察 → 计划 → 结果 → 导出/记录”的结论链，关键安全入口与焦点路径已补强；但系统性字号、Canvas 非视觉等价物、结构化记录、CAL-8/9 与真实设备契约仍未解决，**不能称为体验验收通过**。
- **不可替代的评审**：是否“好”、是否批准暖纸/深色台架/衬线方向、是否接受新 IA 与覆盖层模型、是否接受小字号密度，以及对真实固件/设备的适配——需负责人按 [README §10](README.md#10-待负责人决策与下一步) 做人工评审与后续决策。
- 当前状态保持：**设计预览，待批准；不合并为产品承诺；不改写既有权威文档；不将 Mock 结果作为硬件结论。**
