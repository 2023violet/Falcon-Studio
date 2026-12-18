# Gen 2 下一轮执行记录：本地运行集与证据 manifest（2026-12-18）

状态：**执行记录 / 原型切片**。本文件记录在 `feat/gen2-evidence-loop` 上对 [竞品再评审](competitive-review-2026-12-17.md) 中 **P0-1（本地持久化运行集与重开回放）+ P0-2（证据 manifest/报告/摘要）** 的窄切片执行；不是产品 Alpha、不是体验/无障碍验收、不是硬件验证，也不代表 `D1–D3` / `D7` / `D9–D12` 已批准。

## 1. 授权与依据

- 2026-12-18 负责人指示“自行进入下一轮执行”，范围沿用 [再评审 §7](competitive-review-2026-12-17.md) 建议的下一轮第一项：`D8 → P0-1 + P0-2` 的最小闭环。
- 仍受 [AGENTS.md](../../../AGENTS.md)、[研发规范](../../engineering/workflow.md)、[设计提案](README.md) 与既有 Mock 边界约束：不改安全/校准语义，不引入后端、硬件通路、第三方依赖或网络上传，不把原型写成已批准规范。
- 既有 `design/studio-gen2` 评审快照保留；本切片在独立分支 `feat/gen2-evidence-loop` 实施，不合并 `main`、不 push。
- 同日负责人另行授权在不改功能/API/状态机/manifest 语义与既有断言的前提下，围绕 [DESIGN.md](../../../DESIGN.md)「留白 · 克制」做一轮聚焦视觉打磨（不提问、不引入依赖、不 push/合并、日期保持 2026-12-18）；具体取舍、改动、前后对比与复验见 §10。随后负责人又明确反对持续解释、重复提醒与说教式提示并要求做 UI 文案减负；范围、改动与复验见 §11。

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
  - `src/ui/evidence.js`：记录页开放式证据带（标题优先、边界行、4×2 字段、历史修订链接；修订/封存状态与产物/manifest 摘要）与连接页本地/损坏/内存提示条；`src/views/connect.js`、`src/views/record.js`、`styles/` 配套布局与焦点；长记录在详情列内滚动。视觉打磨（开放带替代嵌套卡、唯一主操作、留白/字阶收紧）见 §10。
  - `src/core/export.js`：计划/运行/采集产物在本地快照时固定字节；重复导出复用同一产物并核对 manifest 哈希；计划记录导出文件名按 `planId`（如 `falcon-P-014-mock-plan.json`），不按 runId。
  - `src/core/i18n.js`：中英成对文案（当前 zh/en 各 1,090 键，`tests/parameters-i18n.test.mjs` 对齐检查通过）。
- 单元测试（新增 3 个文件、18 项，总 68 项）：`tests/evidence.test.mjs`、`tests/run-store.test.mjs`、`tests/run-archive.test.mjs`。
- 浏览器验证：`tools/verify.mjs` 新增证据/A 轮与持久化 B 轮（刷新重开、计划记录导出、删除/清空、损坏 raw、内存降级）。

## 7. 实际验证结果（2026-12-18）

命令（在 `apps/studio` 下）：

```powershell
npm test                 # 68 tests · 68 pass · 0 fail
npm run verify           # 545/545 assertions · 0 failed · 55 screenshots · 10 downloads
```

- 单测：**68/68** 通过；新增断言覆盖 canonical JSON/UTF-8 与 SHA-256 已知向量、manifest 确定性与篡改拒绝、Mock 边界与未包含项、报告/摘要的中英内容与修订/封存状态、自动草稿与修订历史、本地封存幂等与 manifest 不自引用、20 条保留与最近优先、同 id 修订覆盖、损坏 raw 跳过/保留/清空、写失败降级、无 IndexedDB 降级与重开丢失内存记录。
- 浏览器（Chrome 159.0.8154.110 headless + CDP，Windows，Node v24.24.0）：`generatedAt 2026-12-18T18:03:00.451Z` → `finishedAt 2026-12-18T18:06:11.108Z`（10:03–10:06 PST，约 3 分 11 秒；文案减负后最终复验）；**545/545** 断言通过、0 失败；**55 张截图**（原 37 张重拍 + 18 张新增；视觉打磨与文案减负后均全量重拍）；**10 个真实下载**；`fatal: null`、`consoleErrors: []`、`httpErrors: []`；剪贴板授予并真实读取设备摘要（276 字符，以 `Falcon Studio — 设备信息摘要（Mock）` 开头）；视口 1440×900 / 1280×800 / 1920×1080。报告见 [verify-report.json](../../../apps/studio/evidence/verify-report.json)，stdout 见 [verify-run.log](../../../apps/studio/evidence/verify-run.log)（604 行）。
- 10 个下载：计划 JSON（应用前 5,005 B / 再导出 5,011 B，P-014 `cancelled`，R-043）、采集 CSV（7,817 B ×2，R-046）、运行 JSON（44,561 B ×2，复用同一字节）、证据 manifest r1/r2/r3（9,918 / 10,550 / 10,967 B）、可读报告 r3（5,454 B）；重复导出与 manifest 哈希逐一核对一致。运行/采集长度随实际录制时间略有浮动（字节数与当时样本数对应）。
- 浏览器断言实跑的关键路径：
  1. 自动草稿 R-046（rev 1）→ 采集视图 T1/T2 + 标注保存（rev 2）→ 封存（sealed）→ 再编辑（rev 3 草稿，history 保留 rev 1/rev 2）→ 导出 manifest/报告/复制摘要 → 刷新。
  2. 刷新后连接页显示最近记录 R-046（rev 3、5 本地记录、1 采集、2 产物、1 标注、manifest 摘要）；点击“打开最近记录”以新会话 R-047 只读重开，输出 disabled、不续跑；恢复标注、光标与 `已存 rev 3`；打开记录证据块、采集回放和计划记录。
  3. 计划记录 R-043（P-014、cancelled；导出文件名按 `planId`）下载文本/字节与存档产物一致，长记录可在详情列滚动至证据区。
  4. 单条删除 R-043（内联确认、取消保留、确认后 toast/计数/选中回退）；清空 4 条本地记录（确认条含示例与实时不受影响、取消保留、确认后仅剩当前实时 + 两条示例、按钮禁用、模式浏览器）。
  5. 注入损坏 raw（`broken-test`）：刷新后仍保留在 IndexedDB、连接页/记录页显示损坏提示、不展示该条、清空确认文案为 `已移除 1 条损坏的本地记录`，确认后 raw 才被移除。
  6. 屏蔽 `indexedDB` 后刷新：连接页/记录页显示内存降级提示；手动保存仍成功（`store.summary().count>=1`）但标 `persistent=false`；再次刷新内存记录丢失；恢复后回到 IndexedDB 且无提示。
- 证据：18 张新增截图编号 30–44（`30-capture-annot`、`31-record-history`、`32-record-sealed`、`33-record-revision`、`34-connect-local`、`35/35b-record-reopen`、`36-capture-reopen`、`36b-record-plan`、`37/38-record-delete-*`、`38b/39-record-clear-*`、`40-connect-corrupt`、`41-record-corrupt-cleared`、`42-connect-memory`、`43-record-memory-fallback`、`44-connect-memory-lost`，均在 `apps/studio/evidence/`）；逐图核对见 [verification.md](verification.md) §3.1。视觉打磨及文案减负后的 55 张截图均由最终树重拍；旧版对照截图另存 [docs/design/gen2/assets/2026-12-18-before/](assets/2026-12-18-before/)（仅对照，不替代证据）。

## 8. 未验证项、风险与待批准

- **IndexedDB 只在当前 Chrome headless profile 实测**：未验证 Edge/Firefox/Safari/WebView2、真实多标签页竞争、浏览器存储配额耗尽、清除站点数据/隐私模式、磁盘写失败与跨浏览器升级；写失败与不可用路径由单测注入后端/屏蔽 getter 验证，不等同真实浏览器故障。
- **容量驱逐**：20 条上限与“淘汰最旧”由单测验证；浏览器脚本未逐条写满 21 条观察 UI 驱逐提示。
- **不宣称崩溃恢复/逐点持久化**：自动成稿只在生命周期/证据边界发生（停止、故障、计划结束/取消、重连、采集保存、写入/保存、校准完成等）；边界之间刷新仍会丢失最近的连续样本与未落盘动作；刷新后不自动恢复实时运行。
- **仅本地浏览器**：无后端、无云同步、无多用户/跨设备账本；清除浏览器存储或换浏览器即丢失这些记录；本地哈希只作完整性/版本辅助，不证明身份、未被篡改或法律签署；不是真机/安全验收证据。
- **既有计数口径观察**：内存降级时，手动保存当前实时会话后 `store.summary().count` 增加，但记录列表元信息行的“本地 N”（`rec.listMetaLocal`）按 `getRuns` 去重不把当前实时 run 计入本地存档；本轮未改该口径，建议与负责人确认是否统一。
- **验证计划记录为 cancelled 的 R-043**：为 P-014 重跑取消后留档；已完成的 P-014 结果对应 R-042（页面/证据块与导出均按实际状态显示）。该选择只影响示例截图中的 ID，不影响保留/删除/封存语义。
- **视觉打磨的边界**：仅调整样式、信息层级、排版节奏与少量文案（空状态去重复、计划边界更明确、连接页本地卡去孤行）；不改功能/API/状态机/manifest 字段/i18n 键语义，不弱化断言。未重测字号比例、全站对比度、150%/200% DPI、其他视口或浏览器；既有“小字号密度”限制仍在。旧截图仅作前后对照，以当前 `apps/studio/evidence/` 为准。
- **文案减负的边界**：仅删/压缩 UI 文案与局部容器（详见 §11）；不改功能/API/状态机/manifest 语义、`D8` 状态与断言门槛，不弱化 Mock/非真机、STOP 非急停、RAM 未保存、板卡未验证、封存非法律签署等边界。本轮无新前后对照图（`assets/2026-12-18-before/` 仍为视觉打磨前旧图）。
- **待批准**：`D8` 的契约化（保留条数、自动成稿边界、清理/驱逐规则、manifest schema、封存与哈希声明、隐私说明）仍**待负责人批准**；本文件仅记录负责人授权下的原型执行，未将设计提案或本切片写入权威产品契约。
- 其他未验证不变：真实人工可用性、读屏、150%/200% 真实 DPI、触摸/移动端、性能与长稳、真实硬件/固件/后端/串口、Agent 运行时/审批、P0-3/P0-4/P0-5、A/B 同条件对比。

## 9. 证据索引

- [verify-report.json](../../../apps/studio/evidence/verify-report.json)、[verify-run.log](../../../apps/studio/evidence/verify-run.log)
- 截图目录：[apps/studio/evidence/](../../../apps/studio/evidence/)（55 张，2026-12-18 全量重拍并新增 30–44；视觉打磨与文案减负后均再次全量重拍）
- 视觉打磨前后对照（旧 HEAD 截图，仅评审参考）：[docs/design/gen2/assets/2026-12-18-before/](assets/2026-12-18-before/)（`10-plan-result-1440`、`27-record-live-1440`、`30-capture-annot-1440`、`31-record-history-1440`、`34-connect-local-1440`、`35b-record-reopen-1280`；同名 after 图见 `apps/studio/evidence/`）
- 下载与验证临时产物：`apps/studio/evidence/tmp/`（已忽略，不入库）；10 个下载文件内容/哈希已记录在 `verify-report.json` 与本文件
- 代码与单测：`apps/studio/src/core/{evidence,run-archive,run-store}.js`、`apps/studio/src/ui/evidence.js`、`apps/studio/tools/verify.mjs`、`apps/studio/tests/{evidence,run-store,run-archive}.test.mjs`

<a id="visual-polish"></a>

## 10. 视觉打磨：留白 · 克制（2026-12-18 同日追加；仅视觉/文案，原型执行）

### 10.1 授权、依据与边界

- 负责人同日授权在不提问的前提下，以「留白 · 克制」为原则做一轮聚焦视觉打磨；不改功能/API/状态机/manifest 语义、不改 `D8` 待批准状态、不引入依赖、不弱化断言、不 push/合并 `main`、日期保持 2026-12-18。
- 依据 [DESIGN.md](../../../DESIGN.md) 与 [设计提案](README.md)：暖纸 + 石墨 + 克制橙、发丝线分隔、减少嵌套卡片/阴影、异常与危险动作不可隐藏；仅维护一个事实源，未改产品/架构权威文档。
- 不改动 DSH GUI（`127.0.0.1:2444`），不启动替代服务；浏览器验证仍由 `tools/verify.mjs` 临时启动 4400 并在结束时关闭。

### 10.2 设计取舍（原则 → 做法）

1. **开放编辑带替代嵌套卡片**：记录页与计划结果的证据块去掉白卡/圆角/阴影/左绿线，改为发丝线分隔的开放式带；字段用 4 列（记录）或 2 列（计划）网格，靠留白与字阶分组而不是靠盒子。
2. **每个表面只有一个主操作**：证据区 `manifest/报告/摘要/历史` 改为安静 ghost/虚线下划线链接；计划结果中 `封存修订` 由橙色主按钮降为次级（与页脚唯一主操作「去整定页保存」区分）；记录页头部 `保存/导出` 降为 ghost，`删除本地记录` 改为描边危险并排在最后；计划结果页脚保留唯一橙色主操作。
3. **先标题后说明，减少重复**：证据带标题（`R-046` / 计划 id）在前、eyebrow 在后；记录页新增独立边界行（`Mock · 非真机 · 不写设备 · 不上传`）；空状态只保留一句可执行提示，去掉同义重复；示例证据块不再重复「本地证据 manifest」；计划 hint 明确 `Mock · 非真机 · 不写设备 · 不上传；仅封存本地修订，不改变设备状态，不是法律签署。`
4. **错误/危险可辨但不喧哗**：删除/清空仍使用危险色确认条，默认入口改为安静描边；`清空全部本地记录` 确认条在窄侧栏中文本与按钮分两行、按钮右对齐（取消在左、危险确认在右），不挤压列表。
5. **连接页本地卡去卡片化**：本地卡改为更舒展的内边距与短色轨；说明文案取消 58ch 限宽避免孤字；元信息改为两行开放行（id + 计数/保存时间；manifest 摘要 + 产物/标注统计）并用发丝线与描述分隔；底部按钮保持右对齐（包含英文换行时）。
6. **记录页密度回收，保证故事可读**：在既有 1440/1280 布局预算内收紧标题/事实区/故事行距（`views.css`），让实时记录 `.rec-story` 在 1440×900 完整可见、长记录可滚到证据带；不扩大模态/抽屉，不牺牲状态栏与底部提示。

### 10.3 实际改动（按文件）

- `apps/studio/src/core/i18n.js`：zh/en 新增 `rec.evidenceContentValue`（`{artifacts} 产物 · {annotations} 标注`）；`plan.evidence.hint` 统一补齐 Mock/非真机/不写设备/不上传/非法律签署边界；en `rec.storeTag` 由 `LOCAL` 改为 `this browser`；空证据提示去重复（`rec.evidenceEmptyLive`）。zh/en 各 **1,090 键**。
- `apps/studio/src/ui/evidence.js`：`actionButton` 默认 ghost；记录证据带 8 字段（manifest / 关联计划 / 判定方法 / 配置指纹 / 窗口·采集 / 产物·标注 / 保存时间 / 封存时间）为 4×2，标题/eyebrow 顺序调整并移除重复 tag，新增边界行与历史虚线下划线链接；计划证据带为 2 列 3 行（方法跨列），封存改次级、历史移到动作前；空状态/示例状态头部与空行收敛；连接页本地卡元信息拆为两行开放行（保留 `title` 完整哈希与既有文本断言）。
- `apps/studio/src/views/record.js`：头部动作顺序调整为 `保存本地草稿(ghost) → 导出运行 JSON(ghost) → 删除本地记录(outline-danger，末位)`；确认条确认按钮仍为危险色。
- `apps/studio/styles/overlays.css`：证据带布局/字阶/间距/历史链接/动作按钮；计划变体保持模态原高度并给 1280×800 留余量；采集标注表单去内盒改发丝线、textarea 42px、saved 行收紧；清空确认条两行右对齐；归档提示条改开放 quiet 行；错误/边界 banner 稍舒展。
- `apps/studio/styles/views.css`：记录页头部/事实区（去卡片改上下发丝线）/卡片内边距/故事行距/筛选/左右栏间距按 1440/1280 预算收紧，保持 ≥10px 的可读性下限与滚动/裁切断言。
- `apps/studio/styles/shell.css`：连接页本地卡 padding/色轨/图标/描述限宽；两行开放元信息；底部按钮 `margin-left: auto`；按钮高度字阶微调；错误/内存/空状态继续可见。

### 10.4 前后对比（旧 HEAD 截图 vs 当前证据）

旧图存于 [assets/2026-12-18-before/](assets/2026-12-18-before/)（从提交 `e6a30dd` 的 `apps/studio/evidence/` 导出，仅对照）；“后”为当前 `apps/studio/evidence/` 同名图。

| 视图 | 前（旧） | 后（当前） | 变化 |
| --- | --- | --- | --- |
| 计划结果 1440 | [10-plan-result-1440（前）](assets/2026-12-18-before/10-plan-result-1440.png) | [10-plan-result-1440（后）](../../../apps/studio/evidence/10-plan-result-1440.png) | 证据带开放紧凑、标题优先（`R-042` 在前、`本地证据 · 本机` 在后）；`封存修订` 非主橙；仅页脚「去整定页保存」为主；边界统一进单行 hint；`10b`（1280）模态底边收到约 776，状态栏/底栏可见 |
| 实时记录 1440 | [27-record-live-1440（前）](assets/2026-12-18-before/27-record-live-1440.png) | [27-record-live-1440（后）](../../../apps/studio/evidence/27-record-live-1440.png) | 记录头部动作安静；证据白卡→开放 4×2 带；事实区去卡片；故事与右栏更轻 |
| 采集标注抽屉 1440 | [30-capture-annot-1440（前）](assets/2026-12-18-before/30-capture-annot-1440.png) | [30-capture-annot-1440（后）](../../../apps/studio/evidence/30-capture-annot-1440.png) | 测量与标注去内盒、发丝线分隔、输入区更舒展，仍在 900 内完整可见 |
| 历史记录 1440 | [31-record-history-1440（前）](assets/2026-12-18-before/31-record-history-1440.png) | [31-record-history-1440（后）](../../../apps/studio/evidence/31-record-history-1440.png) | 证据带字段重组为 4×2；历史修订改虚线下划线链接；`已封存/本机` tag 收敛，主操作仍唯一 |
| 连接页本地卡 1440 | [34-connect-local-1440（前）](assets/2026-12-18-before/34-connect-local-1440.png) | [34-connect-local-1440（后）](../../../apps/studio/evidence/34-connect-local-1440.png) | 本地卡去嵌套盒/虚线框，描述两行无孤字；元信息两行开放；色轨/图标/按钮更克制 |
| 记录重开 1280 | [35b-record-reopen-1280（前）](assets/2026-12-18-before/35b-record-reopen-1280.png) | [35b-record-reopen-1280（后）](../../../apps/studio/evidence/35b-record-reopen-1280.png) | 1280 下证据带、故事与右栏仍可读，底部提示/状态栏无横向溢出 |

其余抽查：`01/02/02b/03/04/04b/04c/08/09/11/18/19/23/24/25/26/32/33/36/36b/37/38/38b/39/40/41/42/43/44`；重点看了 `10b`（1280 模态不压底栏）、`38b`（清空确认两行右对齐）、`39/41`（空证据状态去重复）、`40/42/44`（损坏/内存降级提示与入口）与 `02b/26`（英文不破版）。

### 10.5 复验与结论

- 视觉打磨后重跑：`npm test` **68/68** 通过；`npm run verify` **545/545** 断言通过、**0 failed**、**55 张截图**、**10 个下载**、`EXIT=0`；`generatedAt 2026-12-18T16:44:05.861Z` → `finishedAt 2026-12-18T16:47:14.327Z`（08:44–08:47 PST，约 3 分 9 秒）；Chrome `159.0.8154.110` headless / Node `v24.24.0`；`fatal: null`、`consoleErrors: []`、`httpErrors: []`；剪贴板 276 字符；报告与日志见 [verify-report.json](../../../apps/studio/evidence/verify-report.json)、[verify-run.log](../../../apps/studio/evidence/verify-run.log)（605 行）。该次为视觉打磨复验，已被 §11 文案减负后的复验取代。
- 未改项：功能/状态机/安全与校准语义、manifest schema/哈希、下载字节规则、本地集保留/删除/降级行为、i18n 键语义、测试断言与布局可见性门槛；未新增依赖/后端/服务器。
- 未验证/风险：仅视觉与文案打磨，不替代人工视觉/可用性评审；仍未重测全站字号比例、对比度、150%/200% DPI、触摸/窄窗与 Chrome 之外浏览器；既有小字号密度限制仍在。真实设备/后端/串口/WebView2 仍未验证。

<a id="copy-diet"></a>

## 11. 文案减负：去重复与说教（2026-12-18 同日追加；仅 UI 文案/局部容器，原型执行）

### 11.1 授权与边界

- 视觉打磨后负责人连续指出“不要这么多的废话/自以为是的提示”，要求做 UI 文案减负：删掉或压缩持续性解释、重复的 Mock/真机/法律边界说明与说教式提醒，保留操作事实、状态、错误、确认、危险动作与安全/数据边界。
- 本轮不改功能/API/状态机/manifest 语义、不改 `D8` 待批准状态、不引入依赖、不弱化断言、不 push/合并 `main`、日期保持 2026-12-18；不操作 DSH GUI，不启动替代服务。

### 11.2 实际改动

- `apps/studio/src/core/i18n.js`（zh/en 各 **1,090 键**，键不删、集合对齐）：去重并压缩连接页、Bench、Tune、Calibrate、Record、Falcon、设备、设置与命令面板的持续性说明和“请…”式提醒（zh 仅余 4 处“请求”语义）；保留 STOP 非急停/断电、Mock 非真机、RAM 未保存、板卡未验证、封存非法律签署等边界。校准阶段次行/拒绝原因/完成说明与 Falcon 回答改为短句；计划结果 hint 为 `尚未保存到设备；到整定页保存。`；记录归档摘要改为状态/关联计划短句；状态栏 stream tooltip 与设置快捷键说明压短。
- 删除重复 DOM/脚注并清理对应 CSS（`styles/shell.css`、`views.css`、`overlays.css`）：连接页 sources/board/replay 脚注、说明与 enter hint；Bench 状态提示/控制台注脚；Calibrate 取消注/缓存注；Capture mock 注与轴注；Record 头部脚注/归档脚注/记录中提示/空搜索副行；Falcon `.falcon-hint` 与 footer；Device 边界注与 footer；Settings 外观/语言注；Evidence 示例/空态注与重复边界行。
- Tune 变更确认卡只留状态 tag、差异/锁定原因与动作：干净态为 `无待写入修改`，未保存态为 `已写入 RAM · 未保存到设备`（断言由 tag 覆盖），锁定态保留原因；去掉手动/自动带宽重复 hint 与 `.review-state`/`.review-empty` 行。
- `apps/studio/tools/verify.mjs` 仅同步受文案/选择器影响的断言：连接页 board 改查 title/tag/board 文本；记录证据 `/Mock/` → `/Mock/i`（删重复边界行后仍覆盖 Mock/非真机/本机/草稿）；记录页布局锚点 `.rec-list-foot` → `.rec-archive-controls`。其余 545 断言、布局/焦点/状态与边界断言未弱化。

### 11.3 复验与结论

- `npm test` **68/68** 通过；`npm run verify` **545/545** 断言通过、**0 失败**、**55 张截图**、**10 个下载**、`EXIT=0`；`generatedAt 2026-12-18T18:03:00.451Z` → `finishedAt 2026-12-18T18:06:11.108Z`（10:03–10:06 PST，约 3 分 11 秒）；Chrome `159.0.8154.110` headless / Node `v24.24.0`；`fatal: null`、`consoleErrors: []`、`httpErrors: []`；剪贴板 276 字符；报告与日志见 [verify-report.json](../../../apps/studio/evidence/verify-report.json)、[verify-run.log](../../../apps/studio/evidence/verify-run.log)（604 行）。下载：计划 JSON 5,005/5,011 B；运行 JSON 44,561 B ×2；采集 CSV 7,817 B ×2；manifest r1/r2/r3 9,918 / 10,550 / 10,967 B；报告 5,454 B。
- 抽查截图：`01/02b/03/06/07/11/12/14/16b/17/18b/20/20b/22/24/27a/30/31/37/38b/40/43/44`；`06/07/11/12` 的 Tune 确认卡与带宽区去掉重复提示后留白更安静，`20b` Falcon 回答无重复底注，`31` 记录列表摘要更短、`16b/17` 校准侧栏单行，无溢出、裁切或焦点回归。
- 未改/未验：不改功能/语义/断言门槛；无新前后对照图（`assets/2026-12-18-before/` 仍为视觉打磨前旧图）；未做人工可用性/读屏/真实 DPI/全站对比度/其他浏览器；仅 Mock 设计与预览，真实硬件/后端/串口仍未验证。
