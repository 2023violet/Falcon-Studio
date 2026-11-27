# TECH-01 — Offline Chromium Canvas verification

日期：2026-11-27。基线 27dbb0d71c7d23405bbd0af58187a9a44ad688bc。轻量补充验证，不完成正式 TECH-01 步骤、不确认 Gate、不修改生产技术或设计。原版 Skill 固定版本仍只能通过连接器读取，容器 Git 下载 DNS 失败，原版 de.py/audit.py 未运行。

## Evidence

Linux 6.18.57 x86-64, Chromium 144.0.7559.96, Python Playwright 1.57.0, headless 1200×900 viewport, Canvas 960×480. 三份原有 TECH-01A 实验文件从历史交付 ZIP 取得并实际 git hash-object，与当前 GitHub 固定树对照一致：
- labs/tech-01/core.mjs: 78a5124c9a438f4d984fc4b4d0ee04dabda25c7f
- labs/tech-01/index.html: edda78cc08e78d12a06d2fad11219be25e5206b2
- labs/tech-01/lab.mjs: bd98c250be5b77737f88279e42446b1e1a18bcc0

使用 Playwright page.set_content 对离线自包含文档运行：将两个 ES module 合并为一个 inline module，移除唯一跨文件 import，替换 HTML 的 external script tag。不改变算法和绘制实现，不降低浏览器安全策略，不把实验改为生产 UI。此方法解决离线实验执行，不等同于原始 HTTP 导航或 Tauri WebView。真实页面加载、数据集选择、pan change、Canvas 像素与基准按钮均实际运行。每组 10 warmup + 120 measured frames，2 s viewport、960 buckets、所有通道；rAF 间隔 119 个样本。

| Dataset | Geometry P50/P95/P99 ms | Canvas submit P50/P95/P99 ms | rAF interval P50/P95/P99 ms | Mid-history nonbackground pixels |
| --- | --- | --- | --- | --- |
| D02 | 0.7 / 0.9 / 1.0 | 0.8 / 0.9 / 1.1 | 16.7 / 16.8 / 16.8 | 41866 |
| D03 | 2.5 / 4.1 / 5.5 | 2.2 / 3.0 / 3.6 | 16.7 / 16.7 / 16.8 | 69286 |

单次运行，不进行性能认证。没有 JS pageerror；非背景像素仅证明 Canvas 有实际绘制，不是独立逐像素正确性 oracle。CPU submit 不代表栅格执行完成，rAF 不代表显示扫描输出或实测用户 FPS。原始 JS 基准和 CPU 证据的限制仍适用。

## Reproduction

已有 Python Playwright 与 Chromium 的隔离环境中，读取上面三个固定 blob。以下为最小运行方法（从 labs/tech-01 执行；不要求为产品引入依赖）：

```python
from pathlib import Path
from playwright.sync_api import sync_playwright
import json
core = Path("core.mjs").read_text(encoding="utf-8")
lab = Path("lab.mjs").read_text(encoding="utf-8")
html = Path("index.html").read_text(encoding="utf-8")
line = "import { history, geometry } from './core.mjs';"
assert lab.startswith(line)
tag = '<script type="module" src="lab.mjs"></script>'
assert html.count(tag) == 1
html = html.replace(tag, '<script type="module">\n'+core+'\n'+lab[len(line):]+'\n</script>')
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium", headless=True)
    page = browser.new_page(viewport={"width": 1200, "height": 900})
    page.set_content(html)
    page.wait_for_function("document.querySelector('#status').textContent.includes('line segments')")
    for dataset in ["D02", "D03"]:
        page.locator("#dataset").select_option(dataset)
        page.wait_for_function('(id)=>document.querySelector("#status").textContent.startsWith(id) && !document.querySelector("#bench").disabled', arg=dataset)
        page.locator("#bench").click()
        page.wait_for_function("!document.querySelector('#bench').disabled")
        result = json.loads(page.locator("#result").inner_text())
        assert result["dataset"] == dataset and result["frames"] == 120
        print(json.dumps(result))
    browser.close()
```

完整 probe.py 与原始计时 JSON 随会话独立交付包提供，未把截图或新增第三方依赖放入仓库。probe SHA256: 251677bb5082ff14a688456de2c664a431bfe247d09a35ad533c9643b2c269e0；原始结果 SHA256: e7a72e16f37c5bd8b200d8f158d282cf3cb2054f2e05297b4056f9558b24d9b0。

## Gate

T03 已补充 Linux 离线 Canvas 实际运行证据；成熟 uPlot 对照、目标 Windows/WebView2、真实长期性能与显示正确性仍 NOT VERIFIED。T04 在该离线上下文中 isSecureContext=false、navigator.gpu 不存在，未运行 GPU，不改变安全策略。T05/T06 与正式记录格式仍待验证；不冻结架构。原版脚本及 Gate 仍阻塞。独立 UI 方法实验不属于正式产品设计交付，无设计文件、图片、产品代码或依赖变更。当前状态见 [status](../status.md)，历史实验见 [TECH-01A](2026-11-26-tech-01a.md)。
