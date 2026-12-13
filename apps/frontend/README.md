# Falcon Studio — 前端（FOUNDATION-01F · Mock 垂直切片）

状态：**切片实现中（2026-12-13 第二轮）**。这是第一个可运行的前端工程，用来把已批准的设计基线落成真实可交互代码；**不是**产品 Alpha，不连接任何真实设备。

## 1. 这是什么 / 不是什么

**是**：零第三方依赖、无构建步骤的浏览器前端（Chrome / Edge / WebView2 直接运行），用 Mock 会话驱动「工作台 + 全局设备面板 + 底部事件/记录面板」，遵循：

- [DESIGN.md](../../DESIGN.md) —— 视觉 token 唯一权威
- [设计系统基线](../../docs/product/design-system.md) —— 组件形态、布局骨架、i18n/状态规则
- [体验规范](../../docs/product/experience.md) —— 交互契约与质量
- [行为契约](../../docs/architecture/behavior-contract.md) —— 状态/数据/安全语义
- 已批准原型：工作台 B 固定分屏（`docs/product/design-01c2/workbench-b-split.html`）、全局设备面板路线 α（`docs/product/design-01c2/device-panel.html`）

已实现要点：B 固定分屏（≥1366）/窄宽自动收起参数面板、参数写入门槛与三态、**未提交草稿计数 chip（不丢草稿、不自动提交）**、门禁三层、Mock 合成遥测与缺口断线、记录语义（品牌橙，红色专属危险）、Y 轴圆整刻度、光标读数条、断线数据可见失效、**波形键盘操作**（←/→ 平移、+/- 缩放、0 复位、游标键、F 跟随）、**图例点击显示/隐藏通道（隐藏时读数不冒充数据）**、**底部事件/记录面板**（筛选/搜索/可点事件跳波形）、**设备面板覆盖/压挤切换 + 诊断摘要复制**、中英双语与浅深主题。

**不是**：产品发布；Virtual Motor（真实 wire 协议进程）；Replay；物理设备证据；生产技术栈决定（ARCH-01 / D-02 仍未决）。Mock 明确不写盘、不上传；事件与记录只存在于当前会话内存。

## 2. 快速开始

```powershell
# 在 apps/frontend 目录
node tools/serve.mjs            # http://127.0.0.1:4399/apps/frontend/
node --test                     # 单元测试（Node 内置 test runner，无测试框架依赖）
node tools/verify.mjs           # 真实 headless Chrome 运行验证 + 截图（需先起服务）
```

要求：Node ≥ 22（使用内置 `node:test`）；本机 Chrome 路径可用 `CHROME_PATH` 覆盖。

## 3. 目录

```
index.html            应用外壳骨架（appbar / 页签 / stage / 状态栏 / 图标 sprite）
styles/tokens.css     设计 token（浅/深，来源 DESIGN.md §2，从已批准原型提取）
styles/app.css        已批准原型组件样式（布局骨架/控件/波形/参数面板）
styles/shell.css      外壳补充样式（设备 chip 按钮化、待验收提示、toast）
styles/device-panel.css 全局设备面板样式（含覆盖/压挤布局）
styles/bottom-panel.css 底部事件/记录面板样式
src/core/             bus / i18n / theme / format / icons / prefs / roving（无业务）
src/session/          Mock 会话 + 确定性合成遥测 + 参数 schema 数据 + 事件/记录事实流
src/views/            shell / pending / device-panel / bottom-panel / workbench（control-column, params-panel, scope）
tools/                serve.mjs（静态服务器）、verify.mjs（headless 验证）
tests/                node:test 单元测试
CONTRACT.md           本切片内部实现契约（模块 API / 所有权 / 红线）
```

## 4. 关键语义（实现已遵守）

- **来源显式**：appbar 与设备面板均标注 `Mock · 仿真`；Mock 不冒充 Virtual Motor / Replay / 物理设备。
- **零虚构**：设备身份/能力位（协议 1、固件 0.1.0、算法位 15、能力 `63 + 64 + 128`）/门禁/存储事实来自协议基线（固件 `f93e47a`）；参数行只内置该提交已核对行，UI 标「已核对 N / 113」而非假装全量。
- **安全语义**：STOP 常驻；Mock 无真实传输 → 如实拒绝并提示，绝不宣称已停止；设备级动作（保存零点/清除故障）禁用并给出原因。
- **写入门槛**：参数「提交/默认/保存」在设备已使能时禁用并显示原因（DISABLED + INHIBIT），读回始终可用，本地草稿编辑不受限。
- **数据可信**：缺口断线（无跨缺口连线）、尖峰可见、未知值显示 `—` 不显示 0、暂停显示 ≠ 停止采集、记录状态仅为 Mock 演示（不写盘）。
- **事件/记录只在本会话内存**：有界（200 事件 / 50 记录）、Mock 不写盘不上传；事件面板可按级别筛选 + 文本搜索（只匹配可见字段），可点事件跳转波形（暂停跟随 + 居中）；记录页有汇总行（条数/状态/累计时长/缺口），「定位」可用（只依赖记录起点，不依赖文件），「打开/导出」禁用并给可见原因；录制中样本/时长 1Hz 刷新；底部面板支持覆盖/压挤两种布局（默认覆盖），与设备面板压挤可共存且互不遮挡（Esc 按层级关闭）。记录文件格式见 [CONTRACT §8](CONTRACT.md) 的**未批准草案**（前端不写盘）。
- **偏好持久化**：参数面板形态、设备/底部面板覆盖或压挤、底部页签会跨会话记住（白名单、只存布局偏好，不存设备事实；窄视口响应式默认优先）。
- **可访问性**：状态迁移经视觉隐藏 live region 播报（状态栏 100ms 刷新不刷屏）、toast role=status、全局 `:focus-visible` 焦点环、`prefers-reduced-motion` 关闭动效、文本/图形对比度审计（`--brand-text`/`--ok-text` 文本 token，浅深主题均 ≥4.5/3.0）、焦点管理（无正 tabindex、覆盖式设备面板焦点陷阱、参数面板收起焦点救援、面板关闭回焦触发元素）、禁用原因 `aria-describedby` 指向可见说明、键盘覆盖波形/参数组树/筛选 chips/面板搜索/Esc 分层。
- **空态/错误态**：记录「本会话尚无记录」、参数搜索「无匹配」、事件区分「尚无事件/无匹配」、设备「未识别」且未知字段不显示 0；数据不可用时波形横幅+降饱和，重连恢复。
- **组合回归**：1280×800 × 深色 × 英文下设备面板仅覆盖（压挤禁用给原因）、底部覆盖/压挤均可用；Esc 分层关闭（同节点监听用 stopImmediatePropagation，一次只关一层）。
- **键盘可达**：波形轨道可聚焦，←/→ 平移、+/- 缩放、0/Home 复位、`[`/`]` 与 `;`/`'` 移动 T1/T2（Shift 大步）、`F` 暂停/恢复跟随；底部面板 `/` 聚焦搜索、筛选 chips 方向键切换、搜索框 Esc 先清空；参数面板 `/` 聚焦搜索、Esc 清空、Ctrl+Enter 批量提交、组树 ↑/↓ 切换（roving）；底部面板与设备面板可 Esc 关闭并回焦触发元素。
- **切换不重建**：语言/主题切换不重建设备会话、不清草稿（design-system §4）。
- **未验收不实现**：校准页布局仍待负责人逐区反馈 → 页签显示明确原因与去向，不伪造页面。

## 5. 依赖与决定

- **零第三方依赖**（无 framework / UI 库 / 图标库 / 构建工具 / 测试框架）。理由：ARCH-01 与 D-02（生产技术栈、依赖预算）尚未批准，AGENTS.md 禁止未批准依赖；本切片的目的是验证设计基线可落地，不需要新增依赖。**这不冻结生产栈**——未来是否引入 React/Vite/Tauri 属 ARCH-01 决定。
- 图标为自绘 16px sprite（20 枚，`design-system §3`），无图标库。
- 字体只用系统字体（DESIGN.md §3 候选，未引入新字体依赖）。

## 6. 验证与边界

- 单元测试：`node --test`（真实运行，结果见 §7 或提交记录）；含 i18n 完整性审计（引用 key 必须 zh/en 双全、跨模块值不冲突）与文档一致性审计（evidence 计数/章节/截图与 status 一致）。
- 运行验证：`tools/verify.mjs` 启动 headless Chrome，经 CDP 检查控制台错误、DOM 结构、Mock 语义、语言/主题/面板/参数收起交互，并导出真实截图到 `evidence/`；含边界/压力回归（事件 200 / 记录 50 上限、满载渲染预算、游标 0/60 夹取）、偏好持久化矩阵（最后选择生效、1280 响应式不覆盖偏好、损坏/非法存储退化）与中英文/深浅主题布局回归（英文长文案不溢出、不截断）。
- **未验证**：真实键鼠/DPI 体验走查（DESIGN-01E 项）、WebView2 桌面壳内运行、性能门禁（G07）、真实设备/协议行为（BETA BLOCKED）、记录写盘、校准流程。
- 无物理控制能力；Mock 命令不接触任何传输。

## 7. 与仓库流程的关系

本切片按轻量档执行：单会话、可逆、只新增文件、不改变对外契约。跨会话的前端阶段应走 `deciding-and-executing` 标准档（决策卡 + 计划 + Gate 确认），由负责人确认后再推进；本切片不代替 ARCH-01/TECH-01 门禁。
