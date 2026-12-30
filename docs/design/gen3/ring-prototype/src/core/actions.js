/**
 * One list of everything the workbench can do, for the command box and for agents alike.
 * `power` says what an action touches. The page's agent port can run what only reads and can
 * hand in a plan; whatever moves the motor or writes to it needs a person.
 */
import { getLocale, tx } from './text.js';
import { exportCsv, exportEvidence } from './evidence.js';

export function installActions(app) {
  const sim = () => app.source === 'sim';
  const idle = () => sim() && app.session.state === 'idle';
  const list = [
    { id: 'view.turntable', power: 'read', title: () => tx('打开转台', 'Open turntable'), run: () => app.go('turntable') },
    { id: 'view.questions', power: 'read', title: () => tx('打开提问', 'Open questions'), run: () => app.go('questions') },
    { id: 'view.motor', power: 'read', title: () => tx('打开电机', 'Open motor'), run: () => app.go('motor') },
    { id: 'view.parameters', power: 'read', title: () => tx('打开参数', 'Open parameters'), run: () => app.go('parameters') },
    { id: 'source.board', power: 'read', title: () => tx('看实板记录', 'Look at board records'), when: () => sim() && !app.session.moving, run: () => app.setSource('board') },
    { id: 'source.sim', power: 'read', title: () => tx('换到仿真', 'Switch to simulation'), when: () => !sim(), run: () => app.setSource('sim') },
    { id: 'run.pin', power: 'read', title: () => tx('把这一圈钉为对照', 'Pin this turn as reference'), when: () => Boolean(app.current), run: () => app.pin() },
    { id: 'export.csv', power: 'read', title: () => tx('导出这次记录的读数（CSV）', 'Export this record (CSV)'), when: () => Boolean(app.current), run: () => exportCsv(app) },
    { id: 'export.evidence', power: 'read', title: () => tx('导出这次记录的结论（JSON）', 'Export this record’s findings (JSON)'), when: () => Boolean(app.current), run: () => exportEvidence(app) },
    { id: 'theme', power: 'read', title: () => tx('切换深浅', 'Switch light or dark'), run: () => app.setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') },
    { id: 'language', power: 'read', title: () => (getLocale() === 'zh' ? 'Switch to English' : '切换到中文'), run: () => app.switchLanguage() },
    { id: 'motor.run', power: 'motion', title: () => tx('按当前设置运行', 'Run with these settings'), when: idle, run: () => { app.go('turntable'); app.startRun(); } },
    { id: 'motor.learn-cogging', power: 'motion', title: () => tx('学习齿槽表', 'Learn the cogging table'), when: idle, run: () => { app.go('motor'); app.learn('cogging'); } },
    { id: 'motor.learn-encoder', power: 'motion', title: () => tx('扫描编码器', 'Sweep the encoder'), when: idle, run: () => { app.go('motor'); app.learn('encoder'); } },
    { id: 'motor.stop', power: 'motion', title: () => tx('停止', 'Stop'), when: () => app.session.moving, run: () => app.stop() },
    { id: 'device.save', power: 'store', title: () => tx('保存到仿真设备', 'Save to the simulated device'), when: idle, run: () => { app.go('parameters'); app.session.save(app.config); } },
  ].map((a) => ({ when: () => true, ...a }));

  window.falcon = Object.freeze({
    actions: () => list.map(({ id, power, title, when }) => ({ id, power, title: title(), available: when() })),
    state: () => describe(app),
    run(id) {
      const action = list.find((a) => a.id === id);
      if (!action) return { ok: false, reason: 'unknown action' };
      if (action.power !== 'read') return { ok: false, reason: 'needs a person' };
      if (!action.when()) return { ok: false, reason: 'not available now' };
      action.run();
      return { ok: true };
    },
    propose: (plan) => app.offer(plan, 'agent'),
  });
  return list;
}

function describe(app) {
  const run = app.current;
  const a = app.analysis(run);
  return {
    source: app.source, view: app.view, device: app.session.state, fault: app.session.fault,
    config: app.source === 'sim' ? { ...app.config } : null,
    run: run && {
      id: run.id, speed: run.speed, std: a.figures.std, allowed: a.limit, round: a.round, iqRipple: a.iqRipple,
      orders: app.diagnosis(run).list.map(({ k, swing, cause }) => ({ k, swing, cause })),
    },
    plan: app.session.plan && { id: app.session.plan.id, status: app.session.plan.status, measured: Object.keys(app.session.plan.cells).length },
    draft: app.draft && { id: app.draft.id, author: app.draft.author },
  };
}
