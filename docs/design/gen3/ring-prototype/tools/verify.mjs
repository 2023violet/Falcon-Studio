#!/usr/bin/env node
/** Uses the workbench in a real Chrome, checks what happens and keeps pictures in evidence/. */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { open, sleep } from './browser.mjs';
import { serve } from './serve.mjs';

const PORT = 4517;
const OUT = fileURLToPath(new URL('../evidence/', import.meta.url));
await mkdir(OUT, { recursive: true });
const server = await serve(PORT);
const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail: String(detail) });
const errors = [];
let chrome = '';

const q = (key) => `[data-key="${key}"]`;
const text = (page, selector) => page.run(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);
const state = (page) => page.run('falcon.state()');
const idle = (page) => page.until('falcon.state().device === "idle"', 40000);

async function part(name, work) {
  const page = await open(`http://127.0.0.1:${PORT}/`);
  chrome = page.version;
  try {
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await page.size(1440, 900);
    await page.load();
    await work(page, (file) => page.shot(`${OUT}${file}.png`));
  } catch (error) {
    check(`${name}: ran to the end`, false, error.stack);
  }
  errors.push(...page.errors.map((e) => `${name}: ${e}`));
  await page.close();
}

const board = (page, shot) => (async () => {
  await sleep(500);
  await shot('turntable-board');
  check('opens on the 10 Hz record at 3 rad/s', (await state(page)).run.id === 'bandwidth/10/3');
  check('shows the deviation the bench script read', (await text(page, '.figure')).startsWith('2.40'), await text(page, '.figure'));
  await page.run(`document.querySelector('${q('cell-10-3')}').focus()`);
  for (let i = 0; i < 4; i += 1) await page.key('ArrowDown');
  await sleep(450);
  check('arrow keys walk the records and keep focus', (await state(page)).run.id === 'bandwidth/60/3' && await page.run(`document.activeElement.dataset.key === 'cell-60-3'`));
  const [x, y] = await page.at('.ring');
  await page.mouse('mouseMoved', [x + 150, y]);
  check('pointing at the ring reads the rotor angle there', /90°/.test(await text(page, '.readout')) || /8\d°|9\d°/.test(await text(page, '.readout')), await text(page, '.readout'));
  await page.click(q('pin'));
  await page.run(`(() => { const s = document.querySelector('${q('pick-row')}'); s.value = '80'; s.dispatchEvent(new Event('change')); })()`);
  await sleep(450);
  check('a pinned turn is compared in words', /对照 .*这次小 \d+%/.test(await text(page, '.versus')), await text(page, '.versus'));
  await page.mouse('mouseMoved', [x + 150, y]);
  await page.click(q('order-7')).catch(() => {});
  await shot('turntable-compare');
  await page.click(q('zoom-3'));
  check('the enlarged view says its centre is not standstill', /中心不代表停住/.test(await text(page, '.readout')));
  await page.click(q('zoom-1'));
  await page.run(`URL.createObjectURL = (blob) => { blob.text().then((t) => { window.saved = t; }); return '#'; }; document.querySelector('${q('export')}').click(); document.querySelector('.export button:last-child').click();`);
  await page.until('Boolean(window.saved)', 3000);
  const saved = JSON.parse(await page.run('window.saved'));
  check('exported findings carry the source file, its hash and the figure on screen', saved.source.kind === 'board' && saved.source.sha256.length === 64 && saved.result.std_rad_s.toFixed(3) === '0.153', saved.result.std_rad_s);
  await page.click(q('play'));
  await sleep(500);
  check('replay moves through the record', /转子在/.test(await text(page, '.readout')));
  await page.click(q('play'));
  check('replay can be ended', !(/转子在/.test(await text(page, '.readout'))));
  await page.click(q('go-questions'));
  check('every record has a ring under a question', await page.run('document.querySelectorAll(".matrix button").length') === 99);
  await shot('questions-board');
  await page.click(q('encoder/cal9b/180'));
  await sleep(450);
  check('a ring opens its record', (await state(page)).run.id === 'encoder/cal9b/180' && (await state(page)).view === 'turntable');
  await shot('turntable-encoder');
  await page.click(q('go-motor'));
  await sleep(100);
  await shot('motor-board');
  await page.click(q('go-parameters'));
  check('all 127 parameters are listed', await page.run('document.querySelectorAll(".lists tbody tr").length') === 127);
  await page.run(`document.querySelector('${q('search')}').focus()`);
  await page.type('cogging');
  await sleep(100);
  const hits = await page.run('document.querySelectorAll(".lists tbody tr").length');
  check('search narrows the list and keeps the caret', hits > 5 && hits < 20 && await page.run(`document.activeElement.dataset.key === 'search'`), hits);
  await page.key('k', { ctrl: true });
  await page.type('仿真');
  await page.key('Enter');
  await sleep(100);
  check('the command box switches to simulation', (await state(page)).source === 'sim');
})();

const sim = (page, shot) => (async () => {
  await page.click(q('source-sim'));
  check('nothing moves on opening the simulation', (await state(page)).device === 'idle');
  await shot('turntable-sim-empty');
  await page.click(q('run'));
  await sleep(1500);
  check('STOP turns solid while the motor moves', await page.run(`document.querySelector('${q('stop')}').classList.contains('hot')`));
  await shot('turntable-sim-running');
  await page.key(' ');
  await sleep(80);
  let now = await state(page);
  check('the space bar stops a run, and a stopped run is not recorded', now.device === 'idle' && now.run === null);
  await sleep(500);
  check('nothing resumes after a stop', (await state(page)).device === 'idle');
  await page.click(q('run'));
  await sleep(100);
  await idle(page);
  now = await state(page);
  check('a full run is recorded', now.run?.id === 'sim/1', now.run?.std);
  const std = now.run.std;
  await page.load();
  now = await state(page);
  check('after a reload the device is idle on board records', now.device === 'idle' && now.source === 'board');
  await page.click(q('source-sim'));
  now = await state(page);
  check('the run survived the reload unchanged', now.run?.std === std);
  await page.run(`(() => { const i = document.querySelector('${q('set-speed')}'); i.value = '230'; i.dispatchEvent(new Event('change')); })()`);
  await page.click(q('run'));
  await page.until('falcon.state().device === "fault"', 20000);
  check('a run beyond the voltage trips and says so', /关断/.test(await text(page, '.figure')), await text(page, '.figure'));
  await shot('turntable-sim-fault');
  check('a fault blocks running', await page.run(`document.querySelector('${q('run')}') === null`));
  await page.click(q('clear'));
  check('clearing the fault starts nothing', (await state(page)).device === 'idle');
})();

const plans = (page, shot) => (async () => {
  const plan = { question: '带宽加补偿，哪组最圆？', rows: [30, 60].flatMap((hz) => [false, true].map((cogging) => ({ hz, cogging, encoder: false }))), speeds: [1, 3, 6, 15], turns: 2, current: 0.6 };
  const offer = (p) => page.run(`falcon.propose(${JSON.stringify(p)})`);
  for (const id of ['motor.run', 'motor.learn-cogging', 'device.save']) check(`the agent port cannot do ${id}`, (await page.run(`falcon.run('${id}')`)).reason === 'needs a person');
  check('a plan past the limits is turned away with reasons', (await offer({ ...plan, current: 4 })).reasons?.[0] === 'current');
  check('a proposal is accepted for review', (await offer(plan)).ok);
  let now = await state(page);
  check('a proposal neither moves the motor nor takes the screen', now.device === 'idle' && now.view === 'turntable' && now.source === 'board');
  check('a second proposal waits', (await offer(plan)).reasons?.[0] === 'draft-open');
  await page.click(q('offer'));
  check('without the table it cannot be signed', await page.run(`document.querySelector('${q('sign')}') === null`) && /齿槽表/.test(await text(page, '.bad')));
  await page.click(q('go-motor'));
  await page.click(q('learn-cogging'));
  await sleep(300);
  await shot('motor-sim-learning');
  await idle(page);
  await page.click(q('go-questions'));
  await shot('plan-draft');
  const at = await page.at(q('sign'));
  await page.mouse('mouseMoved', at);
  await page.mouse('mousePressed', at, true);
  await sleep(350);
  await page.mouse('mouseReleased', at);
  await sleep(800);
  check('letting go early signs nothing', (await state(page)).device === 'idle' && (await state(page)).plan === null);
  await page.run(`document.querySelector('${q('sign')}').focus()`);
  await page.key('Enter', { up: false });
  await page.until('falcon.state().plan !== null', 3000);
  await page.until('falcon.state().plan.measured >= 3', 8000);
  await page.click(q('stop'));
  now = await state(page);
  check('holding Enter signs, and STOP ends the plan where it is', now.device === 'idle' && now.plan.status === 'stopped' && now.plan.measured < 16, now.plan.measured);
  check('cells after a stop read as not run', await page.run('[...document.querySelectorAll(".slot")].every((s) => s.textContent === "未测")'));
  await offer(plan);
  const again = await page.at(q('sign'));
  await page.mouse('mouseMoved', again);
  await page.mouse('mousePressed', again, true);
  await sleep(1100);
  await page.mouse('mouseReleased', again);
  await idle(page);
  await sleep(200);
  check('a finished plan names the best settings', /60 Hz 补偿开/.test(await text(page, '.answer')), await text(page, '.answer'));
  await shot('plan-done');
  await page.click(q('use'));
  check('the best settings carry to the turntable', (await state(page)).config.hz === 60 && (await state(page)).config.cogging);
  await page.click(q('go-parameters'));
  await shot('parameters-sim');
  await page.click(q('reboot'));
  now = await state(page);
  check('a restart forgets what was not stored', !now.config.cogging);
})();

const layout = (locale) => (page, shot) => (async () => {
  const problems = [];
  if (locale === 'en') await page.click(q('language'));
  for (const source of ['board', 'sim']) {
    await page.click(q(`source-${source}`));
    for (const view of ['turntable', 'questions', 'motor', 'parameters']) {
      await page.click(q(`go-${view}`));
      for (const [w, h] of [[1280, 800], [1440, 900], [1920, 1080], [800, 1000]]) {
        await page.size(w, h);
        await sleep(60);
        const found = await page.run(`(() => {
          const bad = [];
          const main = document.querySelector('main');
          if (document.documentElement.scrollWidth > innerWidth || main.scrollWidth > main.clientWidth) bad.push('wider than the window');
          for (const e of document.querySelectorAll('body *')) {
            if (!e.getClientRects().length) continue;
            const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
            if (own && parseFloat(getComputedStyle(e).fontSize) < 12) bad.push('small text: ' + e.textContent.slice(0, 20));
            if (e.matches('button') && !(e.textContent.trim() || e.getAttribute('aria-label'))) bad.push('unnamed button');
            if (own && e.matches('button, h1, h2, .figure, .state') && e.scrollWidth > e.clientWidth + 2) bad.push('cut off: ' + e.textContent.slice(0, 30));
          }
          return [...new Set(bad)];
        })()`);
        if (found.length) problems.push(`${locale} ${source} ${view} ${w}: ${found.join('; ')}`);
        if (source === 'board' && ((locale === 'en' && w === 1280) || (locale === 'zh' && w === 1920) || (locale === 'zh' && w === 800))) await shot(`layout-${view}-${locale}-${w}`);
      }
    }
  }
  check(`${locale}, 4 views, 2 sources, 4 window sizes: nothing cut off, too small or unnamed`, !problems.length, problems.join('\n'));
  if (locale === 'en') return;
  await page.size(1440, 900);
  await page.click(q('source-board'));
  await page.click(q('theme'));
  for (const view of ['turntable', 'motor']) {
    await page.click(q(`go-${view}`));
    await sleep(120);
    await shot(`${view}-dark`);
  }
})();

await Promise.all([part('board', board), part('sim', sim), part('plans', plans), part('layout zh', layout('zh')), part('layout en', layout('en'))]);
check('no console errors', !errors.length, errors.join('\n'));
server.close();
const failed = checks.filter((c) => !c.ok);
for (const c of checks) console.log(`${c.ok ? 'pass' : 'FAIL'}  ${c.name}${c.ok ? '' : `\n      ${c.detail}`}`);
console.log(`${checks.length - failed.length} of ${checks.length} passed, ${chrome}`);
await writeFile(`${OUT}report.json`, `${JSON.stringify({ at: new Date().toISOString(), chrome, node: process.version, scope: 'Headless Chrome with simulated input. No device, no screen reader, no person.', checks }, null, 1)}\n`);
process.exitCode = failed.length ? 1 : 0;
