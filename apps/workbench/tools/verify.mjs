#!/usr/bin/env node
/**
 * Uses the workbench as a person would: a real Chrome, the real host, the firmware running in the
 * virtual motor. Independent journeys run side by side, three at a time: each virtual motor
 * keeps one processor core busy.
 *   node tools/verify.mjs [journey …]
 * Run whole, it writes evidence/report.json and screenshots; the screenshots of single journeys go to
 * .local/verify/shots. Needs tools/build-virtual.mjs to have run. The
 * first time it calibrates a virtual motor and keeps its storage, which takes about three minutes.
 */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../host/motor.mjs';
import { serve } from '../host/server.mjs';
import { simulator, simulatorPath } from '../host/virtual.mjs';
import { readTrial } from '../src/core/trial.js';
import { inertiaTravel } from '../src/views/calibrate.js';
import { open, sleep } from './browser.mjs';
import { firmwareFile } from './firmware-file.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const LOCAL = join(ROOT, '.local');
const EVIDENCE = process.env.FALCON_EVIDENCE ?? join(ROOT, 'evidence');
const built = simulator(LOCAL);
if (!built) { console.error('No virtual motor. Run: node tools/build-virtual.mjs'); process.exit(2); }
/** Each journey has a process of its own, as the host does in use: sharing one would starve the command stream. */
const ALONE = '--alone';
const trouble = process.argv[2] === ALONE ? null : build();
if (trouble) { console.error(trouble); process.exit(2); }
/** What one firmware stored is not handed to another. */
const FLASH = join(LOCAL, 'verify', `calibrated-2804-${built.commit ?? 'unknown'}.flash`);
process.env.FALCON_SIMULATOR ??= simulatorPath(LOCAL);
mkdirSync(join(LOCAL, 'verify'), { recursive: true });
mkdirSync(EVIDENCE, { recursive: true });

const checks = [];
let version = null;

/** One host, one browser, one motor. */
async function visit(name, { calibrated = true, size = [1440, 900], theme = 'light', locale = 'zh' }, journey) {
  const home = mkdtempSync(join(tmpdir(), 'falcon-journey-'));
  mkdirSync(join(home, 'devices'));
  if (calibrated) copyFileSync(FLASH, join(home, 'devices', '2804.flash'));
  const host = await serve(0, { home });
  const page = await open(host.link());
  version = page.version;
  const v = {
    host, page, sleep, home,
    check: (what, passed, seen = null) => { checks.push({ journey: name, what, passed: Boolean(passed), seen }); },
    shot: (file) => page.shot(join(EVIDENCE, `${file}.png`)),
    get: (expression) => page.run(`structuredClone((() => { const f = falcon.state(); const s = f.state; return ${expression}; })())`),
    until: (expression, ms) => page.until(`(() => { const f = falcon.state(); const s = f.state; return Boolean(${expression}); })()`, ms),
    text: (selector) => page.run(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`),
    go: async (place) => { await page.click(`[data-key="go-${place}"]`); await sleep(120); },
    async enter(key, value) { await page.click(`[data-key="${key}"]`); await page.key('a', { ctrl: true }); await page.type(value); await page.key('Enter'); await sleep(80); },
    /** Lists every parameter of the loop, not only the one that is usually turned. */
    async more() { await page.click('[data-key="more"]'); await v.drawn(); },
    choose: (key, value) => page.run(`(() => { const e = document.querySelector('[data-key="${key}"]'); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('change')); })()`),
    async connect() { await page.click('[data-key="connect-2804"]'); await v.until('s.phase === "open" && (s.ready.velocity.length === 0 || !s.values["commutation-valid"])'); },
    async start() { await page.click('[data-key="start"]'); await v.until('s.run?.phase === "running"'); },
    /** Two frames on the screen: what follows sees the page as a person would. Three motors at once can hold a frame back for seconds. */
    drawn: () => page.run('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))'),
    /** Has turned for this long by the device's own clock. */
    ran: (seconds) => v.until(`s.run?.since && f.latest[0] - s.run.since > ${seconds}`, 15000),
    async still() { await v.until('!s.run && s.status.state === "disabled"'); },
    async tried() { const before = host.records.heads.length; await page.click('[data-key="try"]'); for (const end = Date.now() + 15000; host.records.heads.length === before;) { if (Date.now() > end) throw new Error('no trial was recorded'); await sleep(20); } await v.until('!s.run'); await page.until('document.querySelector(".history tbody tr:first-child")?.classList.contains("now")', 5000); await sleep(400); },
  };
  try {
    await page.size(...size);
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { if (!localStorage.getItem('falcon.workbench.prefs')) localStorage.setItem('falcon.workbench.prefs', '${JSON.stringify({ theme, locale })}'); } catch {}` });
    await page.load();
    await journey(v);
    v.check('没有页面错误', page.errors.length === 0, page.errors);
  } catch (error) {
    v.check('流程走完', false, [error.message, await v.text('.news').catch(() => null), host.session.journal.filter((e) => e.kind === 'event').slice(-5).map(({ text, why, faults }) => ({ text, why, faults }))]);
    await v.shot(`failed-${name}`).catch(() => {});
  } finally {
    await page.close();
    await host.close();
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance;
const mean = (list) => list.reduce((sum, x) => sum + x, 0) / list.length;

const journeys = {
  async run(v) {
    await v.shot('connect');
    await v.connect();
    v.check('接上后电机没有动', (await v.get('s.status.state')) === 'disabled');
    await v.go('run');
    await v.shot('run-ready');
    await v.start();
    await v.ran(0.9);
    const speed = async () => mean((await v.page.run('fetch("/api/samples").then((r) => r.json())')).rows.slice(-120).map((r) => r[1]));
    v.check('以 5 rad/s 运行，实测平均相符', near(await speed(), 5, 0.25), await speed());

    await v.drawn();
    const box = await v.page.at('.handle');
    await v.page.mouse('mouseMoved', box);
    await v.page.mouse('mousePressed', box, true);
    const held = await v.page.run('document.activeElement.className');
    for (let i = 1; i <= 10; i += 1) { await v.page.mouse('mouseMoved', [box[0], box[1] - 4 * i], true); await v.sleep(30); }
    await v.page.mouse('mouseReleased', [box[0], box[1] - 40]);
    await v.sleep(900);
    const dragged = await v.get('s.run.target.values[0]');
    v.check('拖动目标标签，设备收到新目标并跟上', dragged > 5.02 && dragged === await v.get('f.plan.velocity[0]') && near(await speed(), dragged, 0.06 * dragged), { dragged, held, speed: await speed() });
    await v.shot('run');

    await v.page.click('[data-key="aim-0"]');
    await v.page.key('a', { ctrl: true });
    await v.page.type('9');
    await v.sleep(200);
    v.check('运行中只打字不按回车，目标不变', (await v.get('s.run.target.values[0]')) === dragged);
    await v.page.key('Enter');
    await v.sleep(300);
    v.check('按回车后目标改变', (await v.get('s.run.target.values[0]')) === 9);
    await v.enter('aim-0', '9999');
    await v.drawn();
    v.check('超过上限的目标不会发出，旁边写明能填多少', (await v.get('s.run.target.values[0]')) === 9 && /只能填 −200 到 200/.test(await v.text('.say .refused')), await v.text('.say'));
    await v.page.key('Escape');
    await v.drawn();
    v.check('Esc 退回原来的数', (await v.page.run('document.querySelector("[data-key=aim-0]").value')) === '9' && !(await v.text('.say .refused')));

    await v.page.click('[data-key="hold"]');
    const count = v.host.session.samples.length;
    await v.sleep(400);
    v.check('定住画面时读数仍在记录', v.host.session.samples.length > count + 40, v.host.session.samples.length - count);
    await v.page.click('[data-key="hold"]');

    await v.page.key('k', { ctrl: true });
    const reach = await v.page.run(`(() => { const b = document.querySelector('.stop').getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('.stop') !== null; })()`);
    v.check('查找框打开时停止键仍露在外面、点得到', reach);
    await v.page.key(' ');
    await v.still();
    v.check('在查找框里按空格也是停止，并关掉查找框', await v.page.run('document.querySelector(".scrim").hidden'));
    await v.page.until('document.querySelector(".news").innerText !== ""', 2000).catch(() => {});
    v.check('停下后左栏不再说输出打开', !(await v.text('.word')).includes('输出打开') && (await v.text('.news')).includes('输出已关闭'), [await v.text('.word'), await v.text('.news')]);
    await v.start();
    await v.drawn();
    v.check('再次开始后不再留着“输出已关闭”', !(await v.page.run('document.querySelector(".news").classList.contains("on")')), await v.text('.news'));
    await v.sleep(300);
    await v.page.click('[data-key="aim-0"]');
    await v.page.key(' ');
    await v.still();
    v.check('焦点在输入框里，空格键也能停止', true);
    await v.sleep(600);
    v.check('停止后不会自己再转', (await v.get('s.status.state')) === 'disabled' && !v.host.session.run);
    v.check('这次运行已存为记录', v.host.records.heads.at(-1)?.ending === 'stopped');
    v.check('放宽的指令时限不算用户的改动', (await v.get('s.status.dirty')) === false);
    await v.page.click('[data-key="aim-0"]');
    await v.page.key('a', { ctrl: true });
    await v.page.type('9999');
    await v.page.click('[data-key="start"]');
    await v.sleep(700);
    v.check('填了不能用的数就按开始：电机不动，写明为什么', !v.host.session.moving && /9999 不能用/.test(await v.text('.news')) && (await v.page.run('document.querySelector("[data-key=aim-0]").value')) === '9999', [await v.text('.news'), await v.text('.say')]);
    await v.shot('refused');
    await v.enter('aim-0', '9');

    // On a busy computer the steps above take longer and the motor goes further; past 100 rad the firmware takes no position. Turn back first.
    if (await v.get('f.latest[2]') > 60) {
      await v.enter('aim-0', '-9');
      await v.start();
      await v.until('f.latest[2] < 40', 20000);
      await v.page.click('.stop');
      await v.still();
    }
    await v.page.click('[data-key="mode-position"]');
    await v.sleep(300);
    v.check('位置模式开始前写明要转几圈', /圈/.test(await v.text('[data-key="start"]')) && /圈/.test(await v.text('.under-say')), [await v.text('[data-key="start"]'), await v.text('.under-say')]);
    const top = await v.page.run('document.querySelector(".run .scope").getBoundingClientRect().top');
    await v.page.click('[data-key="near"]');
    await v.sleep(200);
    v.check('“最近的”只差半圈以内，说出的角度和计划一致', Math.abs((await v.get('f.plan.position[0]')) - (await v.get('f.latest[2]'))) <= Math.PI + 0.01 && !/圈/.test(await v.text('[data-key="start"]')), [await v.get('f.plan.position[0]'), await v.get('f.latest[2]')]);
    await v.enter('aim-0', '90');
    await v.sleep(100);
    await v.start();
    await v.drawn();
    v.check('开始时下面的波形不跳动', Math.abs((await v.page.run('document.querySelector(".run .scope").getBoundingClientRect().top')) - top) < 1);
    await v.sleep(900);
    v.check('位置模式转到 90°', near((await v.get('f.latest[2]')) * 57.2958, 90, 2), (await v.get('f.latest[2]')) * 57.2958);
    await v.page.click('[data-key="stop"]');
    await v.still();
    await v.page.click('[data-key="mode-impedance"]');
    await v.drawn();
    v.check('阻抗模式一开始就停在转子现在的位置', near(await v.get('f.plan.impedance[0]'), await v.get('f.latest[2]'), 0.02), [await v.get('f.plan.impedance[0]'), await v.get('f.latest[2]')]);
    await v.enter('aim-0', '3600');
    v.check('弹簧拉得太远时先劝改成现在的位置，并说明会关断', /猛拉过去.+自动关断/.test(await v.text('.under-say')) && await v.page.run('document.querySelector(".go .main").dataset.key === "here"'), await v.text('.command'));
    await v.page.click('[data-key="here"]');
    await v.enter('aim-0', '0');
    // Pressed for as long as a slow finger, while the rotor still swings and the distance to go keeps changing.
    const slow = await v.page.at('[data-key="start"]');
    await v.page.mouse('mousePressed', slow, true);
    await v.sleep(350);
    await v.page.mouse('mouseReleased', slow);
    v.check('慢慢按下开始键，按下期间画面更新也不会丢掉这次点击', await v.until('s.run?.phase === "running"', 5000).then(() => true, () => false));
    await v.sleep(700);
    v.check('阻抗模式回到 0°', near((await v.get('f.latest[2]')) * 57.2958, 0, 4), (await v.get('f.latest[2]')) * 57.2958);
    await v.page.click('[data-key="stop"]');
    await v.still();
    await v.page.click('[data-key="mode-current"]');
    v.check('电流模式说明越转越快，写出关断转速', /越转越快，超过 250 rad\/s 就自动关断/.test(await v.text('.under-say')), await v.text('.under-say'));
    await v.start();
    await v.ran(0.6);
    const began = await v.get('s.run.since');
    const pushed = mean((await v.page.run('fetch("/api/samples").then((r) => r.json())')).rows.filter((r) => r[0] > began + 0.1 && r[3] !== null).map((r) => r[3]));
    v.check('电流模式输出 0.05 A', near(pushed, 0.05, 0.01), pushed);
    await v.go('diagnose');
    v.check('换到别的页，停止键仍在', await v.page.run('!document.querySelector(".stop").disabled'));
    await v.page.send('Page.navigate', { url: 'about:blank' });
    const left = performance.now();
    while (v.host.session.moving && performance.now() - left < 2000) await v.sleep(2);
    const took = Math.round(performance.now() - left);
    v.check('页面关掉后电机自动停止', !v.host.session.moving && took < 1000, `${took} ms`);
    await v.sleep(200);
    v.check('原因记为页面关闭', v.host.records.heads.at(-1)?.ending === 'page-gone');
    await v.page.load();
    v.check('重新打开页面：回到运行页，不恢复转动', (await v.get('f.view')) === 'run' && (await v.get('s.run')) === null, await v.get('[f.view, s.phase]'));
  },

  async tune(v) {
    await v.connect();
    await v.go('tune');
    await v.tried();
    v.check('试动得到上升时间和转子环', /^\d/.test(await v.page.run('document.querySelectorAll(".history tr.now td")[4].innerText')) && await v.page.run('!document.querySelector(".ringbox").hidden'), await v.text('.history'));
    await v.enter('try-from', '4');
    await v.tried();
    const above = await v.page.run('fetch("/api/records").then((r) => r.json()).then((l) => fetch("/api/records/" + l.at(-1).id)).then((r) => r.json())');
    const { points, figures } = readTrial(above);
    const early = points.filter((p) => p[0] < -0.002).map((p) => p[1]);
    // One reading alone is off by up to 1 rad/s from the encoder's noise.
    const late = points.slice(-Math.round(points.length / 5)).map((p) => p[1]);
    v.check('试动能从 4 rad/s 起跳到 8', above.from === 4 && near(mean(early), 4, 0.4) && near(mean(late), 8, 0.4) && figures.rise > 0.005, { before: mean(early), after: mean(late), rise: figures.rise });
    await v.enter('try-from', '0');
    await v.tried();
    await v.enter('p-velocity-bandwidth', '20');
    v.check('改数字只进草稿，设备不变', (await v.get('f.draft["velocity-bandwidth"]')) === 20 && (await v.get('s.values["velocity-bandwidth"]')) === 10);
    await v.shot('tune-draft');
    await v.page.click('[data-key="write"]');
    await v.until('Object.keys(f.draft).length === 0');
    v.check('写入后读回 20，标为未保存', (await v.get('s.values["velocity-bandwidth"]')) === 20 && (await v.get('s.status.dirty')) && (await v.get('s.stored["velocity-bandwidth"]')) === 10);
    await v.tried();
    v.check('前后对照列出改了什么', (await v.page.run('document.querySelector(".history tr.now td b")?.innerText')) === '20' && /位置环比例 .+ → /.test(await v.text('.remarks')) && (await v.page.run('document.querySelectorAll(".history tbody tr").length')) === 4, await v.text('.history'));
    const kept = await v.page.run('fetch("/api/records").then((r) => r.json()).then((l) => fetch("/api/records/" + l.at(-1).id)).then((r) => r.json())');
    v.check('阶跃由固件快速记录，不靠 5 ms 一次的读数', kept.edge?.codes.length === 1024 && kept.edge.periodS <= 0.0015 && kept.fast?.codes.length === 1024, { edge: kept.edge?.periodS, fast: kept.fast?.periodS });
    v.check('记录里每个指令都带着当时的控制方式', kept.columns.at(-1) === 'mode' && kept.rows.some((r) => r.at(-1) === 'velocity'));
    await v.shot('tune');
    await v.page.click('[data-key="tab-current"]');
    await v.enter('p-current-bandwidth', '80');
    await v.page.click('[data-key="write"]');
    await v.page.until('Boolean(document.querySelector(".gains li small.warn"))', 5000).catch(() => {});
    v.check('写不进去时说明和哪个限值冲突、最低能填多少', /不能低于“速度环带宽”（现在 20）的五倍，也就是 100/.test(await v.text('.gains')) && (await v.get('s.values["current-bandwidth"]')) === 150, await v.text('.gains'));
    await v.page.click('[data-key="discard"]');
    await v.tried();
    const rise = Number(await v.page.run('document.querySelectorAll(".history tr.now td")[4].innerText'));
    v.check('电流环上升时间接近 150 Hz 一阶环的 2.3 ms', near(rise, 2.33, 0.5), rise);
    await v.shot('tune-current');
    await v.page.click('[data-key="tab-position"]');
    await v.drawn();
    v.check('累计转得太远，位置试动开始前就说明怎么办', (await v.get('Math.abs(f.latest[2])')) > 100 - 1.6 && /重启设备/.test(await v.text('.trysay')) && await v.page.run('!document.querySelector("[data-key=try]")'), [await v.get('f.latest[2]'), await v.text('.trysay')]);
    await v.page.click('[data-key="tab-all"]');
    await v.sleep(150);
    v.check('全部参数都列出', (await v.page.run('document.querySelectorAll(".plist li").length')) === v.host.session.table.parameters.length);
    await v.enter('p-velocity-limit', '-5');
    await v.drawn();
    v.check('越界的数字不进草稿，旁边写明范围', (await v.get('Object.keys(f.draft).length')) === 0 && /只能填 0.1 到 1000/.test(await v.text('#param-velocity-limit')), await v.text('#param-velocity-limit'));
    v.check('填错一个数，参数表停在原处，说明看得见', await v.page.run('(() => { const b = document.querySelector("#param-velocity-limit .refused").getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })()'));
    await v.shot('parameters');
    await v.page.click('[data-key="save"]');
    await v.until('!s.status.dirty');
    await v.go('connect');
    await v.page.click('[data-key="restart"]');
    await v.sleep(300);
    await v.until('s.phase === "open" && !s.run');
    v.check('保存的参数重启后还在', (await v.get('s.values["velocity-bandwidth"]')) === 20);
    v.check('100 ms 指令时限没有被存进设备', (await v.get('s.values["command-lease-us"]')) === 2500, await v.get('s.values["command-lease-us"]'));
    await v.go('tune');
    await v.page.click('[data-key="tab-position"]');
    await v.enter('try-value', '30');
    await v.tried();
    const first = await v.text('.history tr.now');
    await v.enter('try-value', '-30');
    await v.tried();
    v.check('位置环两次大小不同就不叠图，并且说明', /大小不同/.test(await v.text('.remarks')), [first, await v.text('.history')]);
    await v.enter('try-value', '30');
    await v.tried();
    // The page asks for a new record twice, before and after it selects it. The first answer may come last.
    await v.page.run(`{ const plain = window.fetch, asked = new Set(); window.fetch = async (url, options) => { const slow = /^\\/api\\/records\\/./.test(url) && !asked.has(url); asked.add(url); const answer = await plain(url, options); if (slow) await new Promise((go) => setTimeout(go, 300)); return answer; }; }`);
    await v.tried();
    v.check('先发出的读取后回来，也不会把选中的试动换回旧的', await v.page.run('document.querySelector(".history tbody tr:first-child").classList.contains("now")'), await v.text('.history'));
    v.check('大小相同时叠上对照', !/大小不同/.test(await v.text('.remarks')) || await v.page.run('document.querySelector(".history tr.base") !== null'), await v.text('.remarks'));
    await v.shot('tune-position');
    await v.go('records');
    await v.sleep(400);
    await v.shot('records');
    await v.page.click('[data-key="shelf-board"]');
    await v.page.until('Boolean(document.querySelector("[data-key^=board1-], .matrix button"))', 8000);
    await v.page.run(`[...document.querySelectorAll('.matrix button')].find((b) => b.ariaLabel.startsWith('10 Hz, 3 rad/s')).click()`);
    await v.drawn();
    v.check('实板记录和原脚本的数字一致', (await v.text('.records .figure')).startsWith('2.40'), await v.text('.figure'));
    await v.shot('records-board');
  },

  /** Ways the motor could move, or be thought at rest, against what a person meant. */
  async surprises(v) {
    const { session } = v.host;
    const still = async (ms = 700) => { await v.sleep(ms); return !session.moving && session.status.state === 'disabled' && session.hold === null; };
    const rest = () => v.until('s.status.state === "disabled" && !s.run', 5000);
    await v.connect();

    for (let ms = 0, bad = 0; ms <= 120; ms += 6) {
      const start = session.start({ mode: 'velocity', values: [5], owner: 'test' });
      await v.sleep(ms % 60);
      const stopped = await session.stop();
      await start;
      if (!stopped.ok || !await still(60)) bad += 1;
      if (ms === 120) v.check('启动途中任何时刻停止，之后输出都关着', bad === 0, bad);
    }

    await v.go('tune');
    await v.page.click('[data-key="try"]');
    await v.until('Boolean(s.run)');
    await v.page.key('k', { ctrl: true });
    await v.page.type('stop');
    v.check('查找框里选中的是停止', /停止/.test(await v.text('#found [aria-selected="true"]')), await v.text('#found'));
    await rest();
    await v.drawn();
    await v.page.key('Enter');
    v.check('试动自己结束后按回车，仍是停止，不会启动', await still(), await v.get('s.run'));

    await v.go('tune');
    await v.page.click('[data-key="try"]');
    await v.until('Boolean(s.run)');
    await v.page.key('k', { ctrl: true });
    await v.drawn();
    const pointer = await v.page.at('#found-0');
    v.check('停止排在查找框第一行', /停止/.test(await v.text('#found-0')), await v.text('#found'));
    await rest();
    await v.drawn();
    await v.page.mouse('mousePressed', pointer, true);
    await v.page.mouse('mouseReleased', pointer);
    v.check('鼠标停在停止上，试动自己结束后点下去，仍是停止', await still(), await v.get('s.run'));
    await v.page.key('Escape');

    await v.go('run');
    await v.enter('aim-0', '190');
    await v.start();
    await v.sleep(900);
    await v.go('calibrate');
    // The rotor rests after three quarters of a second. That is too short to be watched from outside the page on a busy computer.
    const red = await v.page.run(`new Promise((done) => {
      const stop = document.querySelector('.stop');
      const steps = [
        () => { const { status, run } = falcon.state().state; const begin = [...document.querySelectorAll('.act button')].find((b) => !b.disabled); if (status.state !== 'disabled' || run || !begin) return false; begin.click(); return true; },
        () => falcon.state().state.calibration?.state === 'WAITING' && stop.classList.contains('hot'),
      ];
      stop.click();
      const end = performance.now() + 5000;
      const look = setInterval(() => {
        while (steps.length && steps[0]()) steps.shift();
        if (steps.length && performance.now() < end) return;
        clearInterval(look);
        stop.click();
        done(!steps.length);
      }, 5);
    })`);
    v.check('等转子停稳时就算在动，停止键是红的', red, session.calibration);
    v.check('等待时停止，标定不会再开始', await still(3000) && !session.calibration, session.calibration);

    session.start({ mode: 'velocity', values: [30], owner: 'another-window' });
    await v.until('s.run?.phase === "running"');
    await v.go('run');
    await v.drawn();
    v.check('别的窗口启动的，这里显示的就是它的目标', (await v.page.run('document.querySelector("[data-key=aim-0]").value')) === '30', await v.get('[f.plan, s.run]'));
    await v.enter('aim-0', '29');
    await v.sleep(200);
    v.check('从它现在的目标改起', session.run?.target.values[0] === 29 && session.owner === 'another-window', session.run?.target);
    await v.page.click('[data-key="stop"]');
    await rest();

    await v.page.click('[data-key="mode-position"]');
    await v.go('records');
    await v.page.key('k', { ctrl: true });
    await v.page.type('motor.start');
    const offered = await v.text('#found [aria-selected="true"]');
    await v.page.key('Enter');
    v.check('要转很多圈时，查找框只带到运行页，不直接启动', /圈/.test(offered) && await still(400) && (await v.get('f.view')) === 'run', offered);

    await v.go('tune');
    await v.page.click('[data-key="tab-velocity"]');
    await v.more();
    await v.enter('p-velocity-ki', '0.05');
    await v.go('connect');
    await v.page.click('[data-key="restart"]');
    await v.sleep(300);
    await v.until('s.phase === "open" && !s.run');
    v.check('重启后不留着上一次没写入的改动', (await v.get('Object.keys(f.draft).length')) === 0);
  },

  async encoder(v) {
    await v.choose('event', 'encoder');
    await v.enter('after', '14');
    await v.connect();
    await v.go('run');
    await v.start();
    await v.until('Boolean(s.fault)', 20000);
    await v.sleep(1100);
    v.check('编码器卡住：固件自己关断', (await v.get('s.status.state')) === 'fault' && !v.host.session.moving);
    v.check('读数停更后不再显示旧数字', (await v.text('.figures')).match(/没有读数/g)?.length === 2 && (await v.text('.hub')) === '没有读数', [await v.text('.hub'), await v.text('.figures')]);
    await v.go('diagnose');
    await v.sleep(200);
    v.check('这类故障只给重启，不给清除', await v.page.run('!document.querySelector("[data-key=clear]") && Boolean(document.querySelector("main [data-key=restart]"))'));
    await v.shot('diagnose');
    const kept = await v.page.run('fetch("/api/records").then((r) => r.json()).then((l) => fetch("/api/records/" + l.at(-1).id)).then((r) => r.json())');
    v.check('记录带着故障前的原始帧', kept.fault?.frames?.length > 20 || kept.frames?.length > 20, Object.keys(kept.fault ?? {}));
    await v.page.click('main [data-key="restart"]');
    await v.until('s.phase === "open" && !s.fault && s.status.state === "disabled"', 8000);
    v.check('重启后恢复，电机没有自己转', !v.host.session.run);
  },

  async driver(v) {
    await v.choose('event', 'driver');
    await v.enter('after', '14');
    await v.connect();
    await v.go('run');
    await v.start();
    await v.until('Boolean(s.fault)', 20000);
    await v.go('diagnose');
    v.check('驱动芯片故障：给出清除按钮', await v.page.run('Boolean(document.querySelector("[data-key=clear]"))'));
    await v.page.click('[data-key="clear"]');
    await v.page.until('document.querySelector(".news").innerText.includes("清除不掉")', 5000).catch(() => {});
    v.check('原因还在时清不掉，并且说明', (await v.get('s.status.state')) === 'fault' && (await v.text('.news')).length > 0, await v.text('.news'));
    await v.sleep(3200);
    await v.drawn();
    await v.page.click('[data-key="clear"]');
    await v.until('s.status.state === "disabled" && !s.fault', 3000);
    await v.sleep(600);
    v.check('原因消失后清得掉，电机不会自己接着转', (await v.get('s.status.state')) === 'disabled' && !v.host.session.run);
    v.check('清除后记录仍然保留这次故障', v.host.records.heads.at(-1)?.ending === 'fault');
  },

  async calibrate(v) {
    await v.connect();
    v.check('没标定过的电机不能运行', (await v.get('s.ready.velocity[0]')) === 'no-commutation');
    await v.go('calibrate');
    v.check('后面几步等前一步', await v.page.run('!document.querySelector("[data-key=cal-electrical]")'));
    await v.page.click('[data-key="cal-rotor"]');
    await v.until('s.calibration?.running');
    await v.sleep(2500);
    await v.page.key(' ');
    await v.until('!s.calibration.running', 5000);
    v.check('标定途中能停，旧结果不变', (await v.get('s.calibration.failure')) === 'ABORTED' && !(await v.get('s.values["commutation-valid"]')), await v.get('s.calibration'));
    await v.sleep(500);
    await v.page.click('[data-key="cal-rotor"]');
    await v.until('s.calibration?.running', 25000);
    await v.sleep(12000);
    await v.shot('calibrate-running');
    await v.until('!s.calibration.running', 45000);
    await v.until('s.values["commutation-valid"] === 1', 3000);
    v.check('第一步找到 7 对极，零位接近虚拟电机的 1.1 rad', (await v.get('s.values["pole-pairs"]')) === 7 && near(await v.get('s.values["electrical-offset"]'), 1.1, 0.05), await v.get('s.values["electrical-offset"]'));
    await v.page.click('[data-key="cal-electrical"]');
    await v.until('s.values["model-flux"] > 0 && !s.calibration.running', 60000);
    v.check('惯量那一步事先写明朝一个方向转多少圈', /一直朝一个方向转，最多约 20 圈/.test(await v.text('.steps li:nth-child(3)')), await v.text('.steps li:nth-child(3)'));
    await v.until('s.ready.velocity[0] !== "zero-pending"', 15000);
    await v.page.click('[data-key="cal-inertia"]');
    await v.until('s.calibration?.stage === "inertia" && s.calibration.running', 25000);
    v.check('允许的行程已告诉设备', (await v.get('s.values["inertia-travel"]')) >= 124, await v.get('s.values["inertia-travel"]'));
    await v.until('!s.calibration.running', 60000);
    await v.drawn();
    v.check('转得太慢时量不准，说明原因和办法，不自己改上限', (await v.get('s.results.inertia.ok')) === false && /转速上限提到 50 rad\/s 再做，那时最多转约 83 圈/.test(await v.text('.steps li:nth-child(3)')) && (await v.get('s.values["velocity-limit"]')) === 12, await v.text('.steps li:nth-child(3)'));
    await v.page.click('[data-key="raise"]');
    await v.drawn();
    v.check('失败提示旁的按钮只把新上限放进草稿', (await v.get('f.view')) === 'tune' && (await v.get('f.draft["velocity-limit"]')) === 50 && (await v.get('s.values["velocity-limit"]')) === 12, await v.get('f.draft'));
    await v.page.click('[data-key="write"]');
    await v.until('s.values["velocity-limit"] === 50', 3000);
    v.check('转速上限由人提高', true);
    await v.go('calibrate');
    // Before the encoder is corrected the device refuses about one in five as too scattered. A person tries again.
    let tries = 0;
    do {
      await v.until('s.ready.velocity[0] !== "zero-pending"', 15000);
      await v.drawn();
      await v.page.click('[data-key="cal-inertia"]');
      await v.until('s.calibration?.stage === "inertia" && s.calibration.running', 25000);
      await v.until('!s.calibration.running', 60000);
      tries += 1;
    } while (tries < 5 && (await v.get('s.calibration.failure')) === 'INERTIA');
    v.check('量到的惯量接近虚拟电机的 2.78e-6', near(await v.get('s.values["model-inertia"]') * 1e6, 2.78, 0.3), await v.get('[s.values["model-inertia"], s.calibration.failure]'));
    v.check('标定结果提示保存', await v.page.until('Boolean(document.querySelector("[data-key=save]"))', 3000).catch(() => false));
    await v.go('records');
    await v.sleep(300);
    const kept = await v.page.run('[...document.querySelectorAll(".heads button")].map((b) => b.innerText)');
    await v.page.run('[...document.querySelectorAll(".heads button")].at(-1).click()');
    await v.sleep(300);
    v.check('做成的和中止的标定都在记录里，都打得开', kept.length === 4 + tries && kept.slice(-2).every((text) => text.includes('方向、极对数和零位')) && (await v.text('.record, main')).includes('方向、极对数和零位'), kept);
  },

  /** A real board, played by the virtual motor: first with locked firmware, then with one that turns. */
  async board(v) {
    v.check('没有写明串口时，页面上没有真板，也接不上', !(await v.page.run('Boolean(document.querySelector(\'[data-key="connect-board1"]\'))')) && !(await v.host.session.ask('connect', { about: {}, board: join(v.home, 'x.json') })).ok);
    await v.shot('board-choose');
    await v.page.click('[data-key="connect-practice"]');
    await v.page.until('document.querySelector(".news").innerText.includes("锁定固件")', 10000);
    v.check('没见过的板子，能转的固件接不上', (await v.get('s.phase')) === 'closed');

    await v.page.click('[data-key="connect-practice-locked"]');
    await v.until('s.phase === "open"', 15000);
    v.check('锁着的板子：说明电机动不了', (await v.text('h1:not(.vh)')).includes('电机动不了'), await v.text('h1:not(.vh)'));
    await v.go('run');
    await v.shot('board-locked');
    await v.page.click('[data-key="start"]');
    await v.page.until('document.querySelector(".news").innerText.includes("锁着")', 8000);
    // The refusal can overtake the state it leaves behind.
    const off = await v.until('!s.run && s.status.state === "disabled"', 3000).then(() => true, () => false);
    v.check('按开始，板子拒绝，电机没有动', off, [await v.text('.news'), await v.get('s.status.state'), await v.get('s.run')]);
    await v.page.click('[data-key="rehearse"]');
    await v.until('s.run?.kind === "rehearsal" && s.run.phase === "running"');
    await v.sleep(1500);
    v.check('演练时说电机不通电，停止键可用', (await v.text('.word')).includes('不通电') && (await v.get('s.status.state')) === 'disabled', await v.text('.word'));
    await v.page.key(' ');
    await v.still();
    await v.go('connect');
    await v.drawn();
    v.check('演练后写出指令的最长间隔', /最长 [\d.]+ ms/.test(await v.text('.facts')), await v.text('.facts'));
    await v.page.click('[data-key="disconnect"]');
    await v.until('s.phase === "closed"');

    await v.page.click('[data-key="connect-practice"]');
    await v.until('s.phase === "open" && s.ready.velocity.length === 0', 15000);
    for (const place of ['calibrate', 'tune']) { await v.go(place); await v.drawn(); v.check(`真板上打不开${place === 'tune' ? '调试' : '标定'}`, (await v.text('main')).includes('真板上不做'), await v.text('main')); }
    for (const [action, args] of [['save'], ['restart'], ['write', { changes: { 'velocity-kp': 0.1 } }], ['calibrate', { stage: 'rotor' }], ['trial', { loop: 'velocity', value: 2 }], ['start', { mode: 'position', values: [1] }]]) {
      const answer = await v.host.session.ask(action, args);
      v.check(`绕过页面也不行：${action}`, !answer.ok && answer.reason === 'not-on-a-board', answer);
    }
    const agent = await fetch(`http://127.0.0.1:${v.host.port}/api/propose`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${v.host.agentKey}` }, body: '{}' }).then((r) => r.json());
    v.check('Agent 不能给真板提案', agent.reason === 'not-on-a-board', agent);

    await v.go('run');
    await v.enter('aim-0', '8');
    v.check('超过 5 rad/s 的目标留不住', Math.abs(await v.get('f.plan.velocity[0]')) <= 5, await v.get('f.plan.velocity[0]'));
    await v.enter('aim-0', '3');
    await v.enter('seconds', '3');
    v.check('转动前写明要有人守着 12 V', (await v.text('.under-say')).includes('12 V 开关'), await v.text('.under-say'));
    await v.shot('board-run');
    await v.start();
    const from = Date.now();
    await v.still();
    const took = (Date.now() - from) / 1000;
    v.check('转 3 秒自己停', near(took, 3, 0.7), took);
    await v.page.until('document.querySelector(".foot, .under .last")?.innerText.includes("到时自动停")', 5000).catch(() => {});
    v.check('写明是到时自动停', (await v.text('.under .last')).includes('到时自动停'), await v.text('.under .last'));
    const record = JSON.parse(await v.host.records.read(v.host.records.heads.at(-1).id));
    const rows = record.rows.filter((r) => r[7] !== null).slice(-60);
    const speed = (rows.at(-1)[2] - rows[0][2]) / (rows.at(-1)[0] - rows[0][0]);
    v.check('平均转速相符', near(speed, 3, 0.2), speed);

    await v.enter('aim-0', '5');
    await v.enter('seconds', '10');
    await v.start();
    await v.sleep(600);
    const pressed = Date.now();
    await v.page.key(' ');
    await v.still();
    v.check('按空格，0.3 秒内设备报告输出已关', Date.now() - pressed < 300, Date.now() - pressed);

    await v.start();
    await v.sleep(500);
    v.host.session.child.kill('SIGKILL');
    await v.until('s.phase === "lost"');
    await v.go('connect');
    v.check('设备程序被杀掉，页面说连接断了、不会接着转', (await v.text('.word')).includes('连接断了') && (await v.text('main')).includes('不会接着转'), [await v.text('.word'), await v.text('main')]);
    v.check('连接断开时没看到停下，提醒断开 12 V', (await v.text('main')).includes('马上断开 12 V'), await v.text('main'));
    await v.sleep(1000);
    v.check('没有自己接回去', (await v.get('s.phase')) === 'lost');
  },
  /** All of it needs a virtual motor with a boot loader. Without one the device refuses, and keeps what it has. */
  async firmware(v) {
    const file = (name, bytes) => { const path = join(v.home, name); writeFileSync(path, bytes); return path; };
    const pick = async (path) => {
      const { result } = await v.page.send('Runtime.evaluate', { expression: 'document.querySelector("[data-key=firmware-file]")' });
      await v.page.send('DOM.setFileInputFiles', { files: [path], objectId: result.objectId });
      await v.page.until(`document.querySelector(".firmware").innerText.includes(${JSON.stringify(basename(path))})`);
      await v.drawn();
      return v.text('.firmware');
    };
    // The whole path names this computer's user, which is nobody's business in a picture that is kept.
    const plainPath = 'for (const e of document.querySelectorAll(".path")) e.textContent = `…${e.textContent.slice(e.textContent.search(/.firmware.[^\\\\/]+$/))}`';
    const newer = file('newer.bin', firmwareFile([2, 9, 1]));
    await v.connect();
    await v.page.run('document.querySelector(".firmware").scrollIntoView()');
    const { firmware, build: had } = await v.get('s.device');
    v.check('不是固件的文件、驱动版、坏文件，各说各的原因，都没有安装键', /不能装.*不是/.test(await pick(file('photo.bin', Buffer.alloc(3000, 7)))) && /不能装.*驱动版/.test(await pick(file('drive.bin', firmwareFile([2, 9, 1], { kind: 2 }))))
      && /不能装.*损坏/.test(await pick(file('cut.bin', firmwareFile([2, 9, 1]).subarray(0, 9000)))) && await v.page.run('!document.querySelector("[data-key=firmware-install]")'));
    const older = await pick(file('older.bin', firmwareFile([1, 0, 0])));
    v.check('旧版本要在写明“换成旧版本”的按钮上确认', /更旧的版本/.test(older) && (await v.text('[data-key="firmware-install"]')) === '换成旧版本 1.0.0');
    const seen = await pick(newer);
    v.check('装之前并排看到现在的和要装的', seen.includes(firmware) && seen.includes('2.9.1') && /锁定版/.test(seen), seen);
    await v.shot('firmware-offer');
    v.check('选好文件后，只有“装上”一个主按钮', await v.page.run('document.querySelectorAll("main button.main").length') === 1);
    await v.page.size(390, 844);
    await v.drawn();
    v.check('窄屏放得下，没有横向滚动', await v.page.run('document.documentElement.scrollWidth <= 390 && [...document.querySelectorAll(".firmware *")].every((e) => e.getBoundingClientRect().right <= 390)'));
    await v.page.run('document.querySelector(".firmware").scrollIntoView()');
    await v.shot('firmware-offer-390');
    await v.page.size(1440, 900);
    await v.drawn();
    const before = await v.get('({ values: s.values, tables: s.tables })');
    await v.page.click('[data-key="firmware-install"]');
    if (!had) {
      await v.until('s.phase === "closed" && s.update?.failure', 20000);
      await v.drawn();
      v.check('没有升级功能的设备：说清原因，原来的固件还在', /固件没有换，原来的还在.*还没有升级功能/s.test(await v.text('main')) && await v.page.run('!document.querySelector("[data-key=firmware-install]")'), await v.text('main'));
      await v.shot('firmware-refused');
      await v.connect();
      v.check('重新接上，固件、参数和标定都没有变', (await v.get('s.device.firmware')) === firmware && JSON.stringify(await v.get('s.tables')) === JSON.stringify(before.tables));
      return;
    }
    await v.until('s.phase === "updating" && s.update.sent > 9000', 20000);
    await v.drawn();
    v.check('装的时候看得到进度，不能停止也不能取消', /已写入 \d+%/.test(await v.text('main')) && await v.page.run('document.querySelector("[data-key=stop]").disabled && !document.querySelector("main button")') && /正在换固件/.test(await v.text('.word')), await v.text('main'));
    await v.shot('firmware-progress');
    const again = await v.page.run('falcon.state().state.update.at');
    // The power goes with the program.
    v.host.session.child.kill();
    await v.until('s.phase === "closed" && s.update?.failure === "interrupted"');
    await v.drawn();
    v.check('装到一半断开：说清它在等一份固件，同一个文件可以直接再装', /在等一份固件/.test(await v.text('main')) && await v.page.run('Boolean(document.querySelector("[data-key=firmware-install]"))'), await v.text('.firmware'));
    await v.page.run(plainPath);
    await v.shot('firmware-waiting');
    // As somebody who comes back later sees it.
    await v.page.load();
    await v.page.click('[data-key="connect-2804"]');
    await v.until('s.update?.failure === "no-firmware"', 20000);
    await v.drawn();
    await pick(newer);
    await v.page.click('[data-key="firmware-install"]');
    await v.until('s.phase === "open" && s.update?.running === false', 60000);
    v.check('没有固件的电机接不上，但能装上一份，然后自己接好', (await v.get('s.device.firmware')) === '2.9.1' && again > 0);
    v.check('断过一次，参数和标定仍在', JSON.stringify(await v.get('s.tables')) === JSON.stringify(before.tables) && (await v.get('s.values["velocity-kp"]')) === before.values['velocity-kp']);
    await pick(newer);
    v.check('已经装着的那份不再给安装键', await v.page.run('!document.querySelector("[data-key=firmware-install]")'));
    // For a run the host widens a time limit in the device's memory; that it is gone afterwards is no difference.
    await v.go('run');
    await v.start();
    await v.ran(0.3);
    await v.page.click('[data-key="stop"]');
    await v.still();
    await v.go('connect');
    await pick(file('older.bin', firmwareFile([1, 0, 0])));
    await v.page.click('[data-key="firmware-install"]');
    await v.until('s.phase === "open" && s.device?.firmware === "1.0.0" && s.update?.running === false', 60000);
    await v.drawn();
    await v.page.run('document.querySelector(".firmware").scrollIntoView()');
    const done = await v.get('({ update: s.update, state: s.status.state })');
    v.check('换完：逐项比过没有不同，备份在硬盘上，电机没有动', done.update.differs?.length === 0 && done.state === 'disabled' && JSON.parse(readFileSync(done.update.kept, 'utf8')).values['velocity-kp'] === before.values['velocity-kp'] && /和换之前一样/.test(await v.text('.firmware')), done);
    await v.page.run(plainPath);
    await v.shot('firmware-done');
    await v.go('run');
    await v.start();
    v.check('换完固件，要人按开始才会转', await v.ran(0.3));
    await v.page.click('[data-key="stop"]');
    await v.still();
  },

  async agent(v) {
    await v.connect();
    const agent = { 'content-type': 'application/json', authorization: `Bearer ${v.host.agentKey}` };
    const post = (path, body) => fetch(`http://127.0.0.1:${v.host.port}${path}`, { method: 'POST', headers: agent, body: JSON.stringify(body) }).then((r) => r.json());
    v.check('Agent 不能启动电机', (await post('/api/do', { action: 'start', args: { mode: 'velocity', values: [5] } })).reason === 'needs-a-person');
    v.check('页面里的 Agent 接口也不能', (await v.page.run('falcon.run("motor.start")')).reason === 'needs-a-person');
    await post('/api/propose', { reason: '10 Hz 时上升要 32 ms。惯量已知，提到 20 Hz 仍远低于电流环的 150 Hz。', changes: { 'velocity-bandwidth': 20 }, trial: { loop: 'velocity', value: 8 } });
    await v.until('Boolean(s.proposal)');
    v.check('提案不会抢走当前页面', (await v.get('f.view')) === 'connect');
    await v.page.click('[data-key="offer"]');
    await v.sleep(200);
    await v.shot('proposal');
    await v.page.click('[data-key="take"]');
    await v.sleep(200);
    v.check('接收后只进草稿，设备没变、电机没动', (await v.get('f.draft["velocity-bandwidth"]')) === 20 && (await v.get('s.values["velocity-bandwidth"]')) === 10 && (await v.get('s.status.state')) === 'disabled');
    await v.page.key('k', { ctrl: true });
    await v.page.type('诊断');
    await v.page.key('Enter');
    await v.sleep(150);
    v.check('Ctrl K 查找能换页', (await v.get('f.view')) === 'diagnose');
    await v.page.key('k', { ctrl: true });
    await v.page.type('转动惯量');
    await v.page.key('Enter');
    await v.drawn();
    v.check('Ctrl K 按中文名找到参数，光标停在它的数字上', (await v.page.run('document.activeElement.dataset.key')) === 'p-model-inertia', await v.page.run('document.activeElement.outerHTML.slice(0, 200)'));
  },

  /** Everything else a person can press, and the files taken along. */
  async controls(v) {
    const folder = join(v.home, 'downloads');
    mkdirSync(folder);
    await v.page.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
    const saved = async (key, ending) => {
      const before = readdirSync(folder);
      await v.page.click(`[data-key="${key}"]`);
      for (const end = Date.now() + 8000; Date.now() < end; await v.sleep(50)) {
        const file = readdirSync(folder).find((name) => !before.includes(name) && name.endsWith(ending));
        if (file) return readFileSync(join(folder, file), 'utf8');
      }
      return '';
    };
    const newest = async () => JSON.parse(await v.host.records.read(v.host.records.heads.at(-1).id));
    const once = async (speed) => { await v.go('run'); await v.enter('aim-0', String(speed)); await v.start(); await v.ran(1.2); await v.page.click('[data-key="stop"]'); await v.still(); await v.page.until('Boolean(document.querySelector("[data-key=last]"))', 5000); };

    await v.page.click('[data-key="theme"]');
    await v.page.click('[data-key="language"]');
    await v.page.load();
    v.check('换成深色和英文，刷新后还在', (await v.page.run('document.documentElement.dataset.theme')) === 'dark' && (await v.text('.bar')).includes('Connect'), await v.text('.bar'));
    await v.page.click('[data-key="theme"]');
    await v.page.click('[data-key="language"]');
    await v.drawn();
    v.check('换得回来', (await v.page.run('document.documentElement.dataset.theme')) === 'light' && (await v.text('.bar')).includes('连接'), await v.text('.bar'));

    await v.connect();
    await once(5);
    const pictures = [];
    for (const key of await v.page.run('[...document.querySelectorAll("[data-key^=window-]")].map((b) => b.dataset.key)')) { await v.page.click(`[data-key="${key}"]`); await v.drawn(); pictures.push(await v.page.run(`document.querySelector('[data-key="${key}"]').ariaPressed`)); }
    v.check('每种显示时长都选得上', pictures.length > 2 && pictures.every((on) => on === 'true'), pictures);
    const plot = await v.page.at('.scope canvas');
    const looked = () => v.page.run('document.querySelector("[data-key=hold]").ariaPressed');
    await v.page.mouse('mousePressed', plot, true);
    for (let i = 1; i <= 5; i += 1) await v.page.mouse('mouseMoved', [plot[0] + 20 * i, plot[1]], true);
    await v.page.mouse('mouseReleased', [plot[0] + 100, plot[1]]);
    await v.drawn();
    const panned = await looked();
    await v.page.click('[data-key="hold"]');
    await v.drawn();
    v.check('拖动波形看以前的，再回到现在', panned === 'true' && (await looked()) === 'false', [panned, await looked()]);

    await v.page.click('[data-key="limits"]');
    await v.drawn();
    v.check('“去改上限”带到全部参数', (await v.get('f.view')) === 'tune' && await v.page.run('!document.querySelector(".table").hidden'));
    await v.page.click('[data-key="search"]');
    await v.page.type('velocity-ki');
    await v.drawn();
    v.check('按名称找参数', (await v.page.run('document.querySelectorAll(".plist li").length')) === 1 && (await v.page.run('document.activeElement.dataset.key')) === 'search', await v.text('.plist'));
    await v.page.key('a', { ctrl: true });
    await v.page.type('没有这个参数');
    await v.drawn();
    v.check('找不到时说明', (await v.text('.lists')).includes('没有匹配'), await v.text('.lists'));
    await v.page.key('a', { ctrl: true });
    await v.page.type(' ');
    await v.drawn();
    const groups = await v.page.run('[...document.querySelectorAll("[data-key^=group-]")].map((b) => b.dataset.key)');
    const far = [];
    for (const key of groups) { await v.page.click(`[data-key="${key}"]`); await v.drawn(); if (!await v.page.run(`(() => { const b = document.getElementById('${key}').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })()`)) far.push(key); }
    v.check('每组参数都跳得到', groups.length === 8 && !far.length, [groups, far]);

    await v.page.click('[data-key="tab-velocity"]');
    const rows = () => v.page.run('[...document.querySelectorAll(".gains .amount, .gains .flag")].map((e) => e.dataset.key.slice(2))');
    const few = await rows();
    await v.more();
    v.check('调试页先只摆出带宽，其余点开就有', few[0] === 'velocity-bandwidth' && few.length < 5 && (await rows()).length === 10, [few, await rows()]);
    const flag = await v.get('s.values["cogging-enable"]');
    await v.page.click('[data-key="p-cogging-enable"]');
    await v.enter('p-velocity-ki', '0.05');
    const drafted = await v.get('f.draft');
    await v.enter('p-velocity-limit', '-5');
    await v.more();
    const left = await rows();
    v.check('收起后，改过没写入的仍摆在外面', left.includes('cogging-enable') && left.includes('velocity-ki') && left.includes('velocity-limit') && !left.includes('accel'), left);
    v.check('填错的那行，参数名不被挤成竖排', await v.page.run('(() => { const n = document.querySelector(".gains li:not(.chief):has(.refused) > span"); return n.getBoundingClientRect().height < 30; })()'));
    await v.shot('tune-refused');
    await v.page.click('[data-key="undo-velocity-ki"]');
    await v.drawn();
    v.check('开关进草稿，单项撤得回', drafted['cogging-enable'] === (flag ? 0 : 1) && drafted['velocity-ki'] === 0.05 && JSON.stringify(await v.get('f.draft')) === JSON.stringify({ 'cogging-enable': flag ? 0 : 1 }), [drafted, await v.get('f.draft')]);
    await v.page.click('[data-key="discard"]');
    await v.drawn();
    v.check('放弃全部改动', (await v.get('Object.keys(f.draft).length')) === 0);

    await v.choose('try-length', '1.5');
    await v.tried();
    const one = await newest();
    v.check('记录长度按选的来', near(one.edge.codes.length * one.edge.periodS, 1.5, 0.1), one.edge.codes.length * one.edge.periodS);
    await v.choose('try-length', '');
    await v.enter('p-velocity-bandwidth', '20');
    await v.page.click('[data-key="write"]');
    await v.until('Object.keys(f.draft).length === 0 && s.values["velocity-bandwidth"] === 20');
    const gains = '[s.values["velocity-bandwidth"], s.values["velocity-kp"], s.values["velocity-ki"], s.values["position-kp"]]';
    const stored = JSON.stringify(await v.get(gains.replaceAll('s.values', 's.stored')));
    await v.page.until('Boolean(document.querySelector("[data-key=undo-write]:enabled"))', 5000);
    await v.page.click('[data-key="undo-write"]');
    await v.page.until('document.querySelector(".news").innerText.includes("已撤回")', 5000).catch(() => {});
    v.check('一次撤回写入，连带算出的增益也都回来', JSON.stringify(await v.get(gains)) === stored && !(await v.page.run('Boolean(document.querySelector("[data-key=undo-write]"))')), [await v.get(gains), stored]);
    await v.enter('p-velocity-bandwidth', '20');
    await v.page.click('[data-key="write"]');
    await v.until('Object.keys(f.draft).length === 0 && s.values["velocity-bandwidth"] === 20');
    await v.tried();
    const two = await newest();
    await v.page.click(`[data-key="see-${one.id}"]`);
    await v.page.until(`document.querySelector('[data-key="see-${one.id}"]').ariaPressed === 'true'`, 3000);
    await v.page.click(`[data-key="base-${two.id}"]`);
    v.check('回看以前的试动，选另一次作对照', await v.page.until('document.querySelector(".history tr.base") !== null && document.querySelector(".history tr.now td b, .history tr.now") !== null', 3000).catch(() => false), await v.text('.history'));
    await v.page.click(`[data-key="back-${one.id}"]`);
    await v.drawn();
    v.check('“用这组参数”只进草稿', (await v.get('f.draft["velocity-bandwidth"]')) === 10 && (await v.get('s.values["velocity-bandwidth"]')) === 20, await v.get('f.draft'));
    await v.page.click('[data-key="discard"]');
    if (await v.page.run('Boolean(document.querySelector("[data-key=orders-all]"))')) {
      const count = () => v.page.run('document.querySelectorAll(".orders li").length');
      const few = await count();
      await v.page.click('[data-key="orders-all"]');
      v.check('转子环的其余几项展得开', await count() > few, [few, await count()]);
    }

    await once(8);
    await v.page.click('[data-key="last"]');
    await v.page.until('Boolean(document.querySelector("[data-key=csv]"))', 5000);
    const record = await newest();
    v.check('“上次”打开的就是刚才那次', (await v.page.run('document.querySelector(".heads [aria-pressed=true]").dataset.key')) === `rec-${record.id}`);
    const csv = await saved('csv', '.csv');
    const lines = csv.trim().split('\n').filter((line) => !line.startsWith('#'));
    v.check('CSV 存到磁盘，行数和数值与记录一致，写明是虚拟电机', lines.length === record.rows.length + 1 && lines[0] === record.columns.join(',') && lines.at(-1) === record.rows.at(-1).map((x) => x ?? '').join(',') && csv.includes('Not evidence about hardware'), [lines.length, record.rows.length, csv.slice(0, 120)]);
    v.check('导出后说明文件名和去处', (await v.text('.news')).includes(`falcon-${record.id}.csv`), await v.text('.news'));
    const text = await saved('json', '.json');
    v.check('完整记录存到磁盘，和主机上的一样', text !== '' && JSON.stringify(JSON.parse(text)) === JSON.stringify(record), text.length);
    const other = v.host.records.heads.find((r) => r.kind === 'run' && r.id !== record.id).id;
    await v.choose('other', other);
    await v.drawn();
    v.check('叠得上另一次运行', (await v.page.run('document.querySelector("[data-key=other]").value')) === other);
    await v.page.click(`[data-key="rec-${other}"]`);
    await v.page.until('Boolean(document.querySelector("[data-key=back]"))', 5000);
    await v.page.click('[data-key="back"]');
    await v.drawn();
    v.check('把旧记录的参数放回草稿', (await v.get('f.view')) === 'tune' && (await v.get('f.draft["velocity-bandwidth"]')) === 10, await v.get('f.draft'));
    await v.page.click('[data-key="discard"]');

    await v.go('records');
    await v.page.click('[data-key="shelf-board"]');
    const answers = new Set();
    for (const key of await v.page.run('[...document.querySelectorAll("[data-key^=q-]")].map((b) => b.dataset.key)')) {
      await v.page.click(`[data-key="${key}"]`);
      await v.page.until(`document.querySelector('[data-key="${key}"]').ariaPressed === 'true' && Boolean(document.querySelector('.matrix button')) && !document.querySelector('.matrix .wait')`, 15000);
      answers.add(await v.text('.records .answer'));
      await v.page.run('[...document.querySelectorAll(".matrix button")].at(-1).click()');
      await v.drawn();
    }
    v.check('实板记录的三个问题都打得开', answers.size === 3, [...answers]);

    await v.go('diagnose');
    await v.page.click('[data-key="log-wire"]');
    await v.drawn();
    v.check('通信报文列得出来', (await v.page.run('document.querySelectorAll(".log ol.wire li").length')) > 5, (await v.text('.log')).slice(0, 200));
    const pack = await saved('export-log', '.json').then((t) => JSON.parse(t || '{}'));
    v.check('诊断包存到磁盘，标明虚拟电机，不带密钥', pack.schema === 'falcon.diagnosis/1' && /Not evidence/.test(pack.source) && pack.journal.length > 5 && pack.rows.length > 100 && !JSON.stringify(pack).includes(v.host.agentKey), Object.keys(pack));

    await fetch(`http://127.0.0.1:${v.host.port}/api/propose`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${v.host.agentKey}` }, body: JSON.stringify({ reason: '试试放宽保护', changes: { 'trip-overspeed': 300 } }) });
    await v.until('Boolean(s.proposal)');
    await v.page.click('[data-key="offer"]');
    await v.drawn();
    const guards = await v.text('.guards');
    await v.page.click('[data-key="leave"]');
    await v.until('!s.proposal');
    v.check('改保护的提案单独列出，“不用”就什么都不变', guards.includes('限制和保护') && (await v.get('Object.keys(f.draft).length')) === 0, guards);

    await v.page.key('k', { ctrl: true });
    await v.page.key('Escape');
    v.check('Esc 关掉查找框', await v.page.run('document.querySelector(".scrim").hidden'));
    await v.page.run('document.activeElement.blur()');
    await v.page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: '6', code: 'Digit6', modifiers: 1, windowsVirtualKeyCode: 54 });
    await v.drawn();
    v.check('Alt 加数字换页', (await v.get('f.view')) === 'records');
  },

  /** The other virtual motors, and the mishap no other journey has. */
  async others(v) {
    for (const motor of ['2804-load', 'unknown']) {
      await v.page.click(`[data-key="connect-${motor}"]`);
      await v.until('s.phase === "open"');
      await v.drawn();
      v.check(`${motor}：接得上，没标定过就不能转`, (await v.get('s.ready.velocity[0]')) === 'no-commutation' && (await v.text('h1:not(.vh)')).includes('还不能转'), await v.text('h1:not(.vh)'));
      await v.page.click('[data-key="disconnect"]');
      await v.until('s.phase === "closed"');
      await v.drawn();
    }
    await v.choose('event', 'load');
    await v.enter('after', '9');
    await v.connect();
    await v.page.click('[data-key="next"]');
    await v.start();
    await v.until('Boolean(s.fault)', 20000);
    await v.go('diagnose');
    v.check('突然被拖动：固件关断，说出是哪种故障', (await v.get('s.status.state')) === 'fault' && !/undefined|NaN/.test(await v.text('.verdict')), await v.text('.verdict'));
    await v.page.until('Boolean(document.querySelector("[data-key=evidence]"))', 5000);
    await v.page.click('[data-key="evidence"]');
    await v.page.until('Boolean(document.querySelector("[data-key=csv]"))', 5000);
    v.check('从故障直接打开那次的记录', (await v.get('f.view')) === 'records' && (await v.text('.detail .hot')).length > 0, await v.text('.detail header'));
  },
};

/** The same pages in many windows, all looking at one motor that has run once. Starts on a phone. */
const WINDOWS = {
  'zh-390': [[390, 844], 'zh', 'light'], 'en-800': [[800, 900], 'en', 'light'], 'zh-1280-at-200': [[640, 400, 2], 'zh', 'light'], 'zh-1280-at-150': [[853, 533, 1.5], 'zh', 'light'],
  'en-1100': [[1100, 720], 'en', 'light'], 'zh-1280': [[1280, 800], 'zh', 'light'], 'en-1280-dark': [[1280, 800], 'en', 'dark'], 'zh-1920-dark': [[1920, 1080], 'zh', 'dark'],
};
journeys.layout = async (v) => {
  await v.connect();
  await v.go('tune');
  await v.tried();
  for (const [name, [size, locale, theme]] of Object.entries(WINDOWS)) {
    await v.page.run(`localStorage.setItem('falcon.workbench.prefs', '${JSON.stringify({ theme, locale })}')`);
    await v.page.size(...size);
    await v.page.touch(size[0] < 500);
    await v.page.load();
    let tabs = null;
    for (const place of ['connect', 'calibrate', 'run', 'tune', 'diagnose', 'records']) {
      await v.go(place);
      await v.sleep(150);
      if (place === 'tune' && size[0] < 500) await v.more();
      // The second look at a page is not the first: what the first one fetched is there by then.
      if (place === 'calibrate') { await v.go('run'); await v.go(place); }
      await v.drawn();
      const seen = await v.page.run(`(() => {
        const shown = [...document.querySelectorAll('body *')].filter((e) => e.checkVisibility({ visibilityProperty: true }));
        const stop = document.querySelector('.stop').getBoundingClientRect();
        const main = document.querySelector('main');
        const words = shown.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()));
        const chinese = (e) => !e.closest('[lang]:not(html)') && [...e.childNodes].some((n) => n.nodeType === 3 && /[\\u4e00-\\u9fff]/.test(n.data));
        return {
          at: falcon.state().view,
          wider: Math.max(document.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth),
          stop: stop.top >= 0 && stop.bottom <= innerHeight + 1 && stop.right <= innerWidth && stop.height >= 32,
          small: words.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 12).length,
          unnamed: shown.filter((e) => e.matches('button, input, select') && !(e.innerText?.trim() || e.ariaLabel)).length,
          cut: (() => { const t = document.querySelector('.history'); return t && t.checkVisibility() ? Math.max(0, t.scrollWidth - t.clientWidth) : 0; })(),
          squashed: shown.filter((e) => e.tagName === 'CANVAS' && e.width && Math.abs(e.width / devicePixelRatio - e.getBoundingClientRect().width) > 1).length,
          foreign: ${locale === 'en'} ? words.filter(chinese).map((e) => e.innerText.slice(0, 20)) : [],
          // Whatever can be pressed has to be on top at its own middle once it is scrolled into view.
          covered: shown.filter((e) => e.matches('button:enabled, input:enabled, select:enabled')).filter((e) => {
            e.scrollIntoView({ block: 'center', inline: 'center' });
            const r = e.getBoundingClientRect();
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return !(top && (e.contains(top) || top.closest('label')?.contains(e)));
          }).map((e) => e.dataset.key ?? e.ariaLabel ?? e.innerText.slice(0, 20)),
          // On a touch screen a finger 20 px off the middle still has to land on it, or on what is inside it.
          touch: matchMedia('(pointer: coarse)').matches,
          tight: !matchMedia('(pointer: coarse)').matches ? [] : shown.filter((e) => e.matches('button:enabled, input:enabled, select:enabled, summary, .handle')).filter((e) => {
            e.scrollIntoView({ block: 'center', inline: 'center' });
            const r = e.getBoundingClientRect();
            const hit = (dx, dy) => { const t = document.elementFromPoint(r.x + r.width / 2 + dx, r.y + r.height / 2 + dy); return t && (e.contains(t) || t.closest('label')?.contains(e)); };
            return r.width < 44 || !hit(0, -20) || !hit(0, 20);
          }).map((e) => (e.dataset.key ?? e.className) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)),
          virtual: /虚拟电机|Virtual motor/.test(document.querySelector('.about').innerText) && document.querySelector('.about').checkVisibility(),
        };
      })()`);
      v.check(`${name} ${place}：不横向溢出、停止键在屏内、字不小于 12px、控件有名字且没被盖住、触屏上好按、图没变形、语言一致、标明虚拟电机`, seen.at === place && seen.wider <= 0 && !seen.cut && seen.stop && !seen.small && !seen.unnamed && !seen.covered.length && !seen.tight.length && seen.touch === size[0] < 500 && !seen.squashed && !seen.foreign.length && seen.virtual, seen);
      const read = await v.page.run(`(() => {
        const out = { alone: [], cramped: [], long: [], hollow: [], twice: [...document.querySelectorAll('nav [aria-current] small')].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => e.textContent).join(''), tabs: [...document.querySelectorAll('.bar nav button')].map((e) => Math.round(e.offsetLeft)).join(' ') };
        const shown = [...document.querySelectorAll('.motor *, main *')].filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('.vh'));
        // Text that runs on: a block whose own words, and those of what stands in its lines, wrap.
        for (const e of shown.filter((e) => e.innerText?.trim().length > 8 && !e.matches('button, select, table, tr, td, th') && !['inline', 'grid', 'flex'].includes(getComputedStyle(e).display) && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) )) {
          const style = getComputedStyle(e);
          const size = parseFloat(style.fontSize);
          const lines = [];
          const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
          for (let n; (n = walk.nextNode());) for (let i = 0; i < n.data.length; i += 1) {
            if (!n.data[i].trim()) continue;
            const range = document.createRange();
            range.setStart(n, i); range.setEnd(n, i + 1);
            const r = range.getBoundingClientRect();
            if (!r.width) continue;
            const line = lines.find((l) => Math.abs(l.at - r.bottom) < size * 0.8);
            if (line) { line.left = Math.min(line.left, r.left); line.right = Math.max(line.right, r.right); line.text += n.data[i]; } else lines.push({ at: r.bottom, left: r.left, right: r.right, text: n.data[i] });
          }
          if (Math.max(...lines.map((l) => (l.right - l.left) / size)) > 45) out.long.push(lines[0].text.slice(0, 30));
          if (lines.length < 2) continue;
          const last = lines.at(-1);
          if ((last.right - last.left) / size < 3.5) out.alone.push(lines.map((l) => l.text).join(' | ').slice(-50));
          if (size < 20 && parseFloat(style.lineHeight) / size < 1.6) out.cramped.push(lines[0].text.slice(0, 30));
        }
        // On a narrow page a drawing with nothing in it is only a hole between things that belong together.
        if (innerWidth <= 900) for (const c of shown.filter((e) => e.matches('.steps canvas'))) if (!c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean)) out.hollow.push(c.dataset.stage);
        return out;
      })()`);
      v.check(`${name} ${place}：没有孤字、行不挤也不太长、没有空着的图、当前这页的状态不在导航里重复、切页时导航不挪位`, read.tabs === (tabs ??= read.tabs) && !read.alone.length && !read.cramped.length && !read.long.length && !read.hollow.length && !read.twice.trim(), read);
      if (['zh-390', 'en-1280-dark', 'zh-1280-at-200'].includes(name)) await v.shot(`layout-${name}-${place}`);
    }
  }
};
journeys.layout.options = { size: [390, 844] };
journeys.calibrate.options = { calibrated: false, size: [1280, 800] };
journeys.encoder.options = { size: [1280, 800] };

async function prepare() {
  console.log('Calibrating a virtual motor once, about three minutes.');
  const home = mkdtempSync(join(tmpdir(), 'falcon-prepare-'));
  const host = await serve(0, { home });
  const { virtualMotor } = await import('../host/virtual.mjs');
  const flash = join(home, 'devices', '2804.flash');
  const must = async (step) => { const answer = await step; if (!answer.ok) throw new Error(JSON.stringify(answer)); };
  await must(host.session.connect({ id: 'virtual-2804', kind: 'virtual', motor: '2804' }, virtualMotor({ ...built, motor: '2804', flash })));
  for (const stage of ['rotor', 'electrical', 'inertia', 'encoder', 'cogging', 'encoder-fine']) {
    while (host.session.values['commutation-valid'] && host.session.values['adc-zero-state'] !== 1) await sleep(100);
    // As on Board1: a rotor this light is measured at 40 rad/s.
    if (stage === 'inertia') {
      await must(host.session.write({ 'velocity-limit': 50 }));
      await must(host.session.write({ 'inertia-travel': inertiaTravel(host.session.values) }));
    }
    await must(host.session.calibrate(stage));
    while (host.session.calibration.running || !host.session.results?.[stage]) await sleep(100);
    if (!host.session.results[stage].ok) throw new Error(`${stage}: ${host.session.calibration.failure}`);
  }
  // The journeys go up to 190 rad/s.
  await must(host.session.write({ 'velocity-limit': 200 }));
  await must(host.session.save());
  await host.close();
  copyFileSync(flash, FLASH);
  rmSync(home, { recursive: true, force: true });
}

if (process.argv[2] === ALONE) {
  const name = process.argv[3];
  await visit(name, journeys[name].options ?? {}, journeys[name]);
  process.stdout.write(`${JSON.stringify({ version, checks })}\n`, () => process.exit(0));
} else {
  const wanted = process.argv.slice(2);
  const unknown = wanted.filter((name) => !(name in journeys));
  if (unknown.length) { console.log(`No such journey: ${unknown.join(', ')}. There are ${Object.keys(journeys).join(', ')}.`); process.exit(2); }
  if (!existsSync(FLASH)) await prepare();
  if (wanted.length) process.env.FALCON_EVIDENCE = join(LOCAL, 'verify', 'shots');
  const longest = ['calibrate', 'layout', 'controls', 'tune', 'run'];
  const rank = (name) => (longest.includes(name) ? longest.indexOf(name) : longest.length);
  const queue = Object.keys(journeys).filter((name) => !wanted.length || wanted.includes(name)).sort((a, b) => rank(a) - rank(b));
  const began = Date.now();
  const alone = (name) => new Promise((done) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ALONE, name], { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    child.stdout.on('data', (part) => { text += part; });
    child.once('close', (code, signal) => {
      try {
        const report = JSON.parse(text.trim().split('\n').at(-1));
        version ??= report.version;
        checks.push(...report.checks);
      } catch { checks.push({ journey: name, what: '流程走完', passed: false, seen: [`the process ended early: ${signal ?? code}`, text.slice(-400)] }); }
    });
    child.once('close', done);
  });
  // A virtual motor keeps a core busy. On a machine at work with something else, one at a time.
  const idle = () => cpus().reduce((sum, { times }) => [sum[0] + times.idle, sum[1] + times.idle + times.user + times.sys + times.irq + times.nice], [0, 0]);
  const before = idle();
  await sleep(1000);
  const free = (([a, b]) => (a - before[0]) / (b - before[1]))(idle());
  if (free < 0.6) console.log(`Only ${Math.round(free * 100)} % of the processor is free: one journey at a time.`);
  await Promise.all((free < 0.6 ? [0] : [0, 1, 2]).map(async () => { for (let name; (name = queue.shift());) await alone(name); }));
  const failed = checks.filter((c) => !c.passed);
  for (const c of failed) console.log(`FAIL ${c.journey}: ${c.what} ${JSON.stringify(c.seen)}`);
  if (!wanted.length) {
    const build = existsSync(join(LOCAL, 'virtual', 'build.json')) ? JSON.parse(readFileSync(join(LOCAL, 'virtual', 'build.json'), 'utf8')) : null;
    writeFileSync(join(EVIDENCE, 'report.json'), `${JSON.stringify({ at: new Date().toISOString(), browser: version, node: process.version, firmware: build && { commit: build.commit, uncommitted: build.uncommitted }, note: 'Virtual motor only. Nothing here is evidence about hardware.', passed: checks.length - failed.length, failed: failed.length, checks }, null, 1).replaceAll(JSON.stringify(tmpdir()).slice(1, -1), '…')}\n`); // the folder names this computer's user
  }
  console.log(`${checks.length - failed.length} passed, ${failed.length} failed, ${Math.round((Date.now() - began) / 1000)} s`);
  process.exit(failed.length ? 1 : 0);
}
