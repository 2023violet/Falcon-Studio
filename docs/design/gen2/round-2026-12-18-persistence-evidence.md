# Gen 2 下一轮执行记录：本地运行集与证据 manifest（2026-12-18）

状态：**执行记录 / 原型切片**。本文件记录在 `feat/gen2-evidence-loop` 上对 [竞品再评审](competitive-review-2026-12-17.md) 中 **P0-1（本地持久化运行集与重开回放）+ P0-2（证据 manifest/报告/摘要）** 的窄切片执行；不是产品 Alpha、不是体验/无障碍验收、不是硬件验证，也不代表 `D1–D3` / `D7` / `D9–D12` 已批准。

## 1. 授权与依据

- 2026-12-18 负责人指示“自行进入下一轮执行”，范围沿用 [再评审 §7](competitive-review-2026-12-17.md) 建议的下一轮第一项：`D8 → P0-1 + P0-2` 的最小闭环。
- 仍受 [AGENTS.md](../../../AGENTS.md)、[研发规范](../../engineering/workflow.md)、[设计提案](README.md) 与既有 Mock 边界约束：不改安全/校准语义，不引入后端、硬件通路、第三方依赖或网络上传，不把原型写成已批准规范。
- 既有 `design/studio-gen2` 评审快照保留；本切片在独立分支 `feat/gen2-evidence-loop` 实施，不合并 `main`、不 push。

## 2. 范围（本轮做）

1. **本地运行集（P0-1）**
   - 浏览器本地（IndexedDB）持久化运行快照；默认保留最近 **20** 次本地记录；仅保存在此浏览器，不上传、不写设备/固件。
   - 停止、故障、计划结束/取消、重连、采集保存、写入/保存与校准完成等生命周期边界自动形成/更新本地草稿；当前实时运行持续 tick 不逐帧写盘。
   - 记录页列出“当前实时会话 + 本地记录 + 两条只读示例”，可按时间/关键词/筛选查找；本地记录可只读重开：故事、协议记录、采集回放、变更、关联 P-014 结果与证据块。
   - 采集回放可保存并恢复视图：T1/T2 光标、采集标注备注；保存为显式本地修订。重开示例仍只读。
   - 单条删除、全部本地记录清空；均有内联二次确认，不删除示例、当前会话内存或设备数据。
   - 本地数据校验/降级：损坏记录跳过且不自动删除，显示原因；存储不可用/配额失败给出提示；不阻塞台架主流程。
   - 刷新后连接页显示“本地记录”入口，可打开最近保存的运行（只读重开），或照常进入新的工作台会话（分配新的 `R-0NN`）。
2. **证据身份与可读报告（P0-2）**
   - 一等 `falcon-studio.gen2.evidence-manifest/1` manifest：schema/应用版本、Mock 边界（非真机）、`runId`/`linkedPlan`、配置与校准状态/来源、固定种子与确定性说明、时间窗/样本/缺口、派生方法与版本、产物 SHA-256、封存/修订状态。
   - 可读 Markdown 报告与可复制摘要；记录页与 P-014 结果页展示证据身份块。
   - 运行 JSON、计划 JSON、采集 CSV 在自动快照时形成并随 manifest 记录哈希；导出复用快照产物，保证下载内容与 manifest 哈希可对上。哈希只作为**本地完整性/复核辅助**，不宣称法律签署、防篡改证明或真机证据。
   - 修订语义：自动草稿仅更新当前草稿（如已封存则生成新修订并保留前版）；显式“保存视图与标注”等修改生成新修订、保留前版；可导出前版 manifest；封存后记录状态与哈希可见。

## 3. 非目标（本轮不做）

- 不做 `P0-3` Scope 数据表/键盘 T1-T2/选择联动/完整派生指标注册表（D12）；不做 `P0-4` 校准准入与 P-014 时长/行程（D9）；不做 `P0-5` 故障分诊（D10）。
- 不做 A/B 同条件对比（P1）、全站字号/密度重排、首屏示例重排、正式后端/Rust/串口/WebView、Agent/MCP、真实设备/硬件证据、云同步或跨浏览器账户。
- 不改 STOP/回执/故障锁存/校准顺序/计划授权与重连不恢复运动等既有语义；不改 60/80 Hz 相关评估模型与阈值。
- 不把本地 manifest 写成安全验收、法律签署、真机标定或固件签名。

## 4. 验收标准

- 单测：canonical JSON 与 SHA-256 已知向量；manifest 确定性、产物哈希与 `verifyManifest`；保留 20 条、最近优先、封存与修订前版保留；存储损坏跳过/不可用/配额降级；自动成稿触发与不重复；`source=mock`、方法版本与窗口/种子字段；i18n 中英对齐。
- 浏览器（真实 headless Chrome / CDP）：走完 P-014 结果 → 本地记录生成 → 刷新 → 连接页入口/记录重开 → 结果与采集回放可打开 → 采集 T1/T2 与标注保存并刷新后恢复 → manifest/报告下载与摘要复制 → 封存/修订前版 → 单条删除与清空（二次确认）→ 损坏/不可用降级；无新增 console error、HTTP ≥400、横向溢出或焦点/键盘回归。
- 证据：重新生成截图、下载文件、`verify-report.json`、日志；记录实际命令、结果与未执行项。
- 文档：`apps/studio/README.md`、`verification.md`、`README.md`、`docs/status.md` 与本文件同步，区分“负责人授权执行”与“待批准契约”。

## 5. 假设与限制

- 原型静态零依赖（无打包器/运行时依赖），IndexedDB 与 ESM 浏览器直读；Node 单测对纯函数与内存后端验证，真实 IndexedDB 跨刷新由浏览器验证覆盖。
- 运行 = 一次工作台会话（`R-0NN`）；继续同一会话的后续动作属于同一 run 的新快照；新会话分配新 runId，避免静默覆盖旧记录。示例 `R-040/R-041` 不参与本地保留计数。
- 运行中仅生命周期/证据边界写快照，不逐 tick 持久化连续样本；若在边界之间直接刷新，最近未落盘的动作/采样可能不在记录中（见验证记录），不宣称崩溃恢复或逐点持久化。
- “最近 20 次”按本地记录容量截断，超过容量时移除最旧记录并在 UI/日志提示；不静默改写封存内容；存储失败不阻塞控制台架。
- 真实人工可用性、读屏、150%/200% DPI、其他浏览器、真实硬件仍**未验证**；所有波形、参数、校准、P-014 结果仍为 Mock。

## 6. 实际实施（文件与行为）

- 核心纯函数/模块（零第三方依赖）：
  - `src/core/evidence.js`：`falcon-studio.gen2.evidence-manifest/1`、stable-key JSON 规范化与纯 JS SHA-256、manifest 组装/完整性摘要/封存校验、可读报告与复制摘要、安全文件名；边界字段显式写入 `source.kind=mock`、`realHardware=false`、`serialTransport=false`、`deviceWrites=false`、`cloudUpload=false`，并写明哈希只作本地完整性/版本辅助。
  - `src/core/run-archive.js`：生命周期自动成稿（`buildAutoRecord`）、采集视图/标注显式保存（`applyAnnotationEdit`，生成新修订并保留前版）、本地封存（`sealRecord`，写 `sealedAt`/`sealedHash`，manifest 自引用字段 `sealedHash` 恒为 `null`）；封存后再编辑产生新草稿修订，前版封存结果保留在 history。
  - `src/core/run-store.js`：`MemoryBackend` + 浏览器 IndexedDB `IndexedDbBackend` + `LocalRunStore`；默认最多保留 20 条、按最近更新优先；覆盖同 id 修订不增计数；损坏 raw 跳过、计数并保留在后端直至显式清空；写入/读取失败降级为页面内存并标 `persistent=false`；清空显式移除有效与损坏 raw。
- 应用与 UI：
  - `src/app.js`：启动加载本地运行集；会话生命周期边界自动成稿；连接页本地卡与“打开最近记录”；从本地打开只读重开（新会话、输出 disabled、不自动续跑）；采集保存/标注保存/封存/导出 manifest/报告/复制摘要；单条删除与全部清空的内联二次确认；损坏与降级内存模式提示。刷新后不恢复实时运行状态，只保留已归档本地记录。
  - `src/ui/evidence.js`：记录页紧凑证据块（修订/封存状态、manifest 摘要、边界、来源、方法、历史修订、产物哈希）与连接页本地/损坏/内存提示条；`src/views/connect.js`、`src/views/record.js`、`styles/` 配套布局与焦点；长记录在详情列内滚动。
  - `src/core/export.js`：计划/运行/采集产物在本地快照时固定字节；重复导出复用同一产物并核对 manifest 哈希；计划记录导出文件名按 `planId`（如 `falcon-P-014-mock-plan.json`），不按 runId。
  - `src/core/i18n.js`：中英成对文案（当前 zh/en 各 1,089 键，`tests/parameters-i18n.test.mjs` 对齐检查通过）。
- 单元测试（新增 3 个文件、18 项，总 68 项）：`tests/evidence.test.mjs`、`tests/run-store.test.mjs`、`tests/run-archive.test.mjs`。
- 浏览器验证：`tools/verify.mjs` 新增证据/A 轮与持久化 B 轮（刷新重开、计划记录导出、删除/清空、损坏 raw、内存降级）。

## 7. 实际验证结果（2026-12-18）

命令（在 `apps/studio` 下）：

```powershell
npm test                 # 68 tests · 68 pass · 0 fail
npm run verify           # 545/545 assertions · 0 failed · 55 screenshots · 10 downloads
```

- 单测：**68/68** 通过；新增断言覆盖 canonical JSON/UTF-8 与 SHA-256 已知向量、manifest 确定性与篡改拒绝、Mock 边界与未包含项、报告/摘要的中英内容与修订/封存状态、自动草稿与修订历史、本地封存幂等与 manifest 不自引用、20 条保留与最近优先、同 id 修订覆盖、损坏 raw 跳过/保留/清空、写失败降级、无 IndexedDB 降级与重开丢失内存记录。
- 浏览器（Chrome 158.0.8127.108 headless + CDP，Windows，Node v24.24.0）：`generatedAt 2026-12-18T12:15:20.513Z` → `finishedAt 2026-12-18T12:18:36.026Z`（04:15–04:18 PST）；**545/545** 断言通过、0 失败；**55 张截图**（原 37 张重拍 + 18 张新增）；**10 个真实下载**；`fatal: null`、`consoleErrors: []`、`httpErrors: []`；剪贴板授予并真实读取设备摘要（276 字符，以 `Falcon Studio — 设备信息摘要（Mock）` 开头）；视口 1440×900 / 1280×800 / 1920×1080。报告见 [verify-report.json](../../../apps/studio/evidence/verify-report.json)，stdout 见 [verify-run.log](../../../apps/studio/evidence/verify-run.log)。
- 10 个下载：计划 JSON（应用前 5,005 B / 再导出 5,011 B，P-014 `cancelled`，R-043）、采集 CSV（8,234 B，R-046）、运行 JSON（46,837 B ×2，复用同一字节）、证据 manifest r1/r2/r3（9,918 / 10,549 / 10,966 B）、可读报告 r3（5,453 B）；重复导出与 manifest 哈希逐一核对一致。采集长度随实际录制时间略有浮动（文件大小与当时样本数对应）。
- 浏览器断言实跑的关键路径：
  1. 自动草稿 R-046（rev 1）→ 采集视图 T1/T2 + 标注保存（rev 2）→ 封存（sealed）→ 再编辑（rev 3 草稿，history 保留 rev 1/rev 2）→ 导出 manifest/报告/复制摘要 → 刷新。
  2. 刷新后连接页显示最近记录 R-046（rev 3、5 本地记录、1 采集、2 产物、1 标注、manifest 摘要）；点击“打开最近记录”以新会话 R-047 只读重开，输出 disabled、不续跑；恢复标注、光标与 `已存 rev 3`；打开记录证据块、采集回放和计划记录。
  3. 计划记录 R-043（P-014、cancelled；导出文件名按 `planId`）下载文本/字节与存档产物一致，长记录可在详情列滚动至证据区。
  4. 单条删除 R-043（内联确认、取消保留、确认后 toast/计数/选中回退）；清空 4 条本地记录（确认条含示例与实时不受影响、取消保留、确认后仅剩当前实时 + 两条示例、按钮禁用、模式浏览器）。
  5. 注入损坏 raw（`broken-test`）：刷新后仍保留在 IndexedDB、连接页/记录页显示损坏提示、不展示该条、清空确认文案为 `已移除 1 条损坏的本地记录`，确认后 raw 才被移除。
  6. 屏蔽 `indexedDB` 后刷新：连接页/记录页显示内存降级提示；手动保存仍成功（`store.summary().count>=1`）但标 `persistent=false`；再次刷新内存记录丢失；恢复后回到 IndexedDB 且无提示。
- 证据：18 张新增截图编号 30–44（`30-capture-annot`、`31-record-history`、`32-record-sealed`、`33-record-revision`、`34-connect-local`、`35/35b-record-reopen`、`36-capture-reopen`、`36b-record-plan`、`37/38-record-delete-*`、`38b/39-record-clear-*`、`40-connect-corrupt`、`41-record-corrupt-cleared`、`42-connect-memory`、`43-record-memory-fallback`、`44-connect-memory-lost`，均在 `apps/studio/evidence/`）；逐图核对见 [verification.md](verification.md) §3.1。

## 8. 未验证项、风险与待批准

- **IndexedDB 只在当前 Chrome headless profile 实测**：未验证 Edge/Firefox/Safari/WebView2、真实多标签页竞争、浏览器存储配额耗尽、清除站点数据/隐私模式、磁盘写失败与跨浏览器升级；写失败与不可用路径由单测注入后端/屏蔽 getter 验证，不等同真实浏览器故障。
- **容量驱逐**：20 条上限与“淘汰最旧”由单测验证；浏览器脚本未逐条写满 21 条观察 UI 驱逐提示。
- **不宣称崩溃恢复/逐点持久化**：自动成稿只在生命周期/证据边界发生（停止、故障、计划结束/取消、重连、采集保存、写入/保存、校准完成等）；边界之间刷新仍会丢失最近的连续样本与未落盘动作；刷新后不自动恢复实时运行。
- **仅本地浏览器**：无后端、无云同步、无多用户/跨设备账本；清除浏览器存储或换浏览器即丢失这些记录；本地哈希只作完整性/版本辅助，不证明身份、未被篡改或法律签署；不是真机/安全验收证据。
- **既有计数口径观察**：内存降级时，手动保存当前实时会话后 `store.summary().count` 增加，但记录列表 footer 的“本地 N”按 `getRuns` 去重不把当前实时 run 计入本地存档；本轮未改该口径，建议与负责人确认是否统一。
- **验证计划记录为 cancelled 的 R-043**：为 P-014 重跑取消后留档；已完成的 P-014 结果对应 R-042（页面/证据块与导出均按实际状态显示）。该选择只影响示例截图中的 ID，不影响保留/删除/封存语义。
- **待批准**：`D8` 的契约化（保留条数、自动成稿边界、清理/驱逐规则、manifest schema、封存与哈希声明、隐私说明）仍**待负责人批准**；本文件仅记录负责人授权下的原型执行，未将设计提案或本切片写入权威产品契约。
- 其他未验证不变：真实人工可用性、读屏、150%/200% 真实 DPI、触摸/移动端、性能与长稳、真实硬件/固件/后端/串口、Agent 运行时/审批、P0-3/P0-4/P0-5、A/B 同条件对比。

## 9. 证据索引

- [verify-report.json](../../../apps/studio/evidence/verify-report.json)、[verify-run.log](../../../apps/studio/evidence/verify-run.log)
- 截图目录：[apps/studio/evidence/](../../../apps/studio/evidence/)（55 张，2026-12-18 全量重拍并新增 30–44）
- 下载与验证临时产物：`apps/studio/evidence/tmp/`（已忽略，不入库）；10 个下载文件内容/哈希已记录在 `verify-report.json` 与本文件
- 代码与单测：`apps/studio/src/core/{evidence,run-archive,run-store}.js`、`apps/studio/src/ui/evidence.js`、`apps/studio/tools/verify.mjs`、`apps/studio/tests/{evidence,run-store,run-archive}.test.mjs`
