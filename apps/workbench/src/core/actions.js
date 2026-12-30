/**
 * Everything the workbench can do, in one list, for the command box and for an agent in the page.
 * `power` says what an action touches. The agent's door runs what only reads and hands in
 * proposals; whatever moves the motor or writes to it needs a person.
 */
import { englishName, NAMES } from '../data/parameter-names.js';
import { getLocale, num, tx } from './text.js';
import { targetText } from './words.js';

export function installActions(app) {
  const idle = () => app.open && !app.moving;
  const ready = () => idle() && app.state.ready[app.plan.mode].length === 0;
  // More than a turn, or a spring stretched too far, is looked at before it is started.
  const far = () => { const way = app.views.run.way(app.plan.mode); return way?.far || way?.harsh ? way : null; };
  const place = (id, zh, en) => ({ id: `view.${id}`, power: 'read', title: () => tx(`打开${zh}`, `Open ${en}`), run: () => app.go(id) });
  const list = [
    place('connect', '连接', 'connect'), place('calibrate', '标定', 'calibrate'), place('run', '运行', 'run'), place('tune', '调试', 'tune'), place('diagnose', '诊断', 'diagnose'), place('records', '记录', 'records'),
    { id: 'view.parameters', power: 'read', title: () => tx('打开全部参数', 'Open all parameters'), run: () => { app.go('tune', 'limits'); } },
    { id: 'theme', power: 'read', title: () => tx('切换深浅', 'Switch light or dark'), run: () => app.flipTheme() },
    { id: 'language', power: 'read', title: () => (getLocale() === 'zh' ? '换成英文 English' : 'Switch to Chinese 中文'), run: () => app.switchLanguage() },
    { id: 'device.connect', power: 'link', title: () => tx('接上虚拟电机', 'Connect the virtual motor'), when: () => !app.open, run: () => { app.go('connect'); app.connect(); } },
    { id: 'device.disconnect', power: 'link', title: () => tx('断开连接', 'Disconnect'), when: () => app.open, run: () => app.ask('disconnect') },
    { id: 'view.firmware', power: 'read', title: () => tx('换固件', 'Change the firmware'), when: () => idle() && !app.bounds, run: () => { app.go('connect'); app.views.connect.firmware.show(); } },
    { id: 'device.save', power: 'store', title: () => tx('把参数保存到设备', 'Save parameters to the device'), when: () => idle() && !app.bounds && app.state.status.dirty, run: () => app.save() },
    { id: 'device.undo', power: 'store', title: () => tx('撤回上次写入的参数', 'Undo the last write'), when: () => idle() && app.undoable, run: () => { app.go('tune'); app.undoWrite(); } },
    { id: 'motor.start', power: 'motion', title: () => (far() ? tx(`到运行页看：要转 ${num(far().turns, 1)} 圈`, `Look at it on the run page: ${num(far().turns, 1)} turns to go`) : tx(`开始：${targetText(app.plan.mode, app.plan[app.plan.mode])}`, `Start: ${targetText(app.plan.mode, app.plan[app.plan.mode]).toLowerCase()}`)), when: ready, run: () => { const look = far(); app.go('run'); if (!look) app.start(); } },
    { id: 'motor.try', power: 'motion', title: () => app.views.tune.trialText(), when: () => idle() && !app.bounds && app.state.ready[app.trial.loop].length === 0, run: () => { app.go('tune', 'trial'); app.tryOnce(); } },
    { id: 'motor.stop', power: 'motion', title: () => tx('停止', 'Stop'), when: () => app.state?.phase === 'open', run: () => app.stop() },
  ].map((a) => ({ when: () => true, ...a }));
  // Every parameter by either name; found only when something is typed, or they would bury the rest.
  const parameterActions = app.table.map((p) => ({ id: `parameter.${p.name}`, power: 'read', search: `${NAMES[p.name] ?? ''} ${englishName(p.name)} ${p.name}`, title: () => tx(`参数：${NAMES[p.name] ?? p.name}`, `Parameter: ${englishName(p.name).toLowerCase()}`), when: () => app.open && !app.bounds, run: () => app.go('tune', { parameter: p.name }) }));

  window.falcon = Object.freeze({
    actions: () => list.map(({ id, power, title, when }) => ({ id, power, title: title(), available: when() })),
    state: () => structuredClone({ view: app.view, host: app.client.host, state: app.state, latest: app.now, draft: app.draft, plan: app.plan }),
    run(id) {
      const action = list.find((a) => a.id === id);
      if (!action) return { ok: false, reason: 'unknown' };
      if (action.power !== 'read') return { ok: false, reason: 'needs-a-person' };
      if (!action.when()) return { ok: false, reason: 'not-available' };
      action.run();
      return { ok: true };
    },
    propose: (input) => app.client.propose(input),
  });
  return { actions: list, parameterActions };
}
