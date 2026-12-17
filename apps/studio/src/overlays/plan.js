import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum, fmtChangeValue } from '../core/format.js';
import { deriveLoopGains, loopBandwidthHz, MOCK_PLANT } from '../session/sim.js';
import { PLAN_STEPS } from '../session/mock-bench.js';
import { PARAMETER_BY_ID } from '../data/parameters.js';

function planFmt(id, value) {
  const param = PARAMETER_BY_ID.get(id) ?? { id, decimals: 2 };
  return fmtChangeValue(param, value);
}

function planContext(session, run) {
  return {
    base: run?.baselineBandwidthHz ?? loopBandwidthHz(session.config, MOCK_PLANT),
    cand: run?.candidateBandwidthHz ?? session.config.candidateBandwidthHz ?? 80,
  };
}

function currentState(session) {
  const cfg = session.config;
  return {
    bw: fmtNum(cfg.velocityBandwidthHz, { decimals: 0 }),
    hz: fmtNum(loopBandwidthHz(cfg, MOCK_PLANT), { decimals: 0 }),
    kp: fmtNum(cfg.velocityKp, { decimals: 6 }),
    ki: fmtNum(cfg.velocityKi, { decimals: 4 }),
  };
}

function previewChanges(session, ctx) {
  const cfg = session.config;
  const g = deriveLoopGains({ currentBandwidthHz: cfg.currentBandwidthHz, velocityBandwidthHz: ctx.cand, plant: MOCK_PLANT });
  return [
    { id: 108, name: 'velocity-bandwidth', from: cfg.velocityBandwidthHz, to: ctx.cand, unit: 'Hz' },
    { id: 69, name: 'velocity-kp', from: cfg.velocityKp, to: g.velocityKp, unit: 'A/(rad/s)' },
    { id: 70, name: 'velocity-ki', from: cfg.velocityKi, to: g.velocityKi, unit: 'A/rad' },
    { id: 71, name: 'position-kp', from: cfg.positionKp, to: g.positionKp, unit: '1/s' },
  ];
}

function stepsMarkup(run, view, ctx) {
  const activeIndex = view === 'running' ? run?.stepIndex ?? 0 : view === 'done' ? PLAN_STEPS.length : -1;
  const vars = { hz: ctx.base, cand: ctx.cand, bw: ctx.base };
  return `<ol class="plan-steps">${PLAN_STEPS.map((step, i) => {
    const done = view === 'done' || (view === 'running' && i < activeIndex);
    const active = view === 'running' && i === activeIndex;
    return `<li class="plan-step ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}">
      <span class="plan-step-num mono">${done ? icon('check') : String(i + 1).padStart(2, '0')}</span>
      <span class="plan-step-main"><b>${esc(t(step.labelKey, vars))}</b>${view === 'running' && !active ? '' : `<small>${esc(t(step.detailKey, vars))}</small>`}</span>
      <span class="tag tag--deck">${esc(t(`plan.tag.${step.tag}`))}</span>
    </li>`;
  }).join('')}</ol>`;
}

function boundsMarkup(session) {
  const limit = session.config.iqLimit;
  const leaseMs = session.config.commandLeaseUs / 1000;
  return `<div class="plan-bounds">
    <div><span class="eyebrow">${esc(t('plan.bounds.speeds'))}</span><span class="mono">${esc(t('plan.bounds.speedsValue'))}</span></div>
    <div><span class="eyebrow">${esc(t('plan.bounds.rule'))}</span><span class="mono">${esc(t('plan.bounds.ruleValue'))}</span></div>
    <div><span class="eyebrow">${esc(t('plan.bounds.current'))}</span><span class="mono">${esc(fmtNum(limit, { decimals: 2 }))} A</span></div>
    <div><span class="eyebrow">${esc(t('plan.bounds.lease'))}</span><span class="mono">${esc(fmtNum(leaseMs, { decimals: 0 }))} ms</span></div>
    <div class="plan-bound-wide"><span class="eyebrow">${esc(t('plan.bounds.scope'))}</span><span>${esc(t('plan.bounds.scopeValue'))}</span></div>
    <div class="plan-bound-wide"><span class="eyebrow">${esc(t('plan.bounds.source'))}</span><span>${esc(t('plan.bounds.sourceValue'))}</span></div>
  </div>`;
}

function changesMarkup(changes) {
  return `<div class="plan-changes">
    ${changes.map((c) => {
      const changed = c.from == null ? true : Math.abs(Number(c.to) - Number(c.from)) > 1e-12;
      return `<div class="plan-change ${changed ? '' : 'is-same'}">
        <span class="mono plan-change-id">#${String(c.id).padStart(3, '0')}</span>
        <span class="mono plan-change-name">${esc(c.name)}</span>
        <span class="mono plan-change-values">${esc(planFmt(c.id, c.from))}${icon('arrowRight')}<b>${esc(planFmt(c.id, c.to))}</b> <small>${esc(c.unit)}</small></span>
        ${changed ? '' : `<span class="tag">${esc(t('plan.unchanged'))}</span>`}
      </div>`;
    }).join('')}
  </div>`;
}

function setupView(app) {
  const session = app.session;
  const ctx = planContext(session, session.planRun);
  const vars = { hz: ctx.base, cand: ctx.cand, bw: ctx.base };
  const changes = previewChanges(session, ctx);
  const posKp = planFmt(71, changes.find((c) => c.id === 71).to);
  const bw = session.config.velocityBandwidthHz;
  let blocker = null;
  if (session.drafts.size > 0) blocker = t('plan.draftsBlocked', { n: session.drafts.size });
  else if (session.calibration.state !== 'idle') blocker = t('cal.busyNow');
  else if (session.pending) blocker = t('cal.busyNow');
  else if (session.output === 'fault') blocker = t('bench.faultBlocked');
  const auth = Boolean(app.ui.planAuth);
  const canRun = auth && !blocker;
  return `
    <div class="plan-top">
      <div><h2 id="plan-title" class="plan-title">${esc(t('plan.title', vars))}</h2></div>
      <div class="plan-top-tags"><span class="tag tag--ember">P-014</span><span class="tag">${esc(t('plan.status.awaiting'))}</span><button type="button" class="btn btn-ghost btn-icon" data-act="plan-close" data-focus-key="plan-close-top" aria-label="${esc(t('common.close'))}">${icon('close')}</button></div>
    </div>
    <p class="plan-intro">${esc(t('plan.intro', vars))}</p>
    <div class="plan-context">
      <span class="plan-context-line mono">${esc(t('plan.currentState', currentState(session)))}</span>
      ${bw > 0 ? `<span class="plan-context-auto">${esc(t('plan.currentAuto', { ...vars, bw: fmtNum(bw, { decimals: 0 }) }))}</span>` : ''}
    </div>
    <div class="plan-columns">
      <div class="plan-col">
        <h3 class="plan-section-title">${esc(t('plan.steps'))}</h3>
        ${stepsMarkup(null, 'setup', ctx)}
      </div>
      <div class="plan-col">
        <h3 class="plan-section-title">${esc(t('plan.bounds'))}</h3>
        ${boundsMarkup(session)}
      </div>
    </div>
    <h3 class="plan-section-title">${esc(t('plan.changes'))}</h3>
    ${changesMarkup(changes)}
    <p class="plan-hint">${esc(t('plan.changesNote', { posKp, ...vars }))}</p>
    <div class="plan-auth-row">
      <label class="plan-auth">
        <input type="checkbox" data-change="plan-auth" data-focus-key="plan-auth" ${auth ? 'checked' : ''} ${blocker ? 'disabled' : ''}>
        <span>${esc(t('plan.authorize'))}</span>
      </label>
      <span class="plan-save-note">${icon('lock')}<span>${esc(t('plan.noSave'))}</span></span>
    </div>
    ${blocker ? `<div class="plan-blocker" role="status">${icon('alert')}<span>${esc(blocker)}</span></div>` : ''}
    <div class="plan-actions">
      <button type="button" class="btn btn-ghost" data-act="plan-close" data-focus-key="plan-close">${esc(t('plan.close'))}</button>
      <span class="spacer"></span>
      <button type="button" class="btn btn-secondary" data-act="export-plan" data-focus-key="plan-export">${icon('download')}<span>${esc(t('plan.export'))}</span></button>
      <button type="button" class="btn btn-primary" data-act="plan-authorize" data-focus-key="plan-authorize" ${canRun ? '' : 'disabled'} title="${esc(blocker ?? (auth ? '' : t('plan.notAuthorized')))}">${icon('bolt')}<span>${esc(t('plan.authorizeRun'))}</span></button>
    </div>
    <div class="plan-foot">${esc(t('plan.authorizedBy'))}</div>`;
}

function cancelledView(app) {
  const session = app.session;
  const run = session.planRun;
  const ctx = planContext(session, run);
  const vars = { hz: ctx.base, cand: ctx.cand, bw: ctx.base };
  const applied = run.applied === true;
  const snapshot = { hz: fmtNum(ctx.base, { decimals: 0 }), cand: fmtNum(ctx.cand, { decimals: 0 }) };
  const order = [108, 69, 70, 71];
  const appliedChanges = [...(run.changes ?? [])]
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    .map((c) => {
      const param = PARAMETER_BY_ID.get(c.id);
      return { id: c.id, name: param?.name ?? `#${c.id}`, from: c.from, to: c.to, unit: param?.unitText ?? '' };
    });
  const changes = applied ? appliedChanges : previewChanges(session, ctx);
  const heading = applied ? t('plan.result.changes') : t('plan.stop.planned');
  const hint = applied ? t('plan.result.hint') : t('plan.result.notApplied');
  return `
    <div class="plan-top">
      <div><h2 id="plan-title" class="plan-title">${esc(t('plan.title', vars))}</h2></div>
      <div class="plan-top-tags"><span class="tag tag--ember">P-014</span><span class="tag tag--amber">${esc(t('plan.status.cancelled'))}</span><button type="button" class="btn btn-ghost btn-icon" data-act="plan-close" data-focus-key="plan-close-top" aria-label="${esc(t('common.close'))}">${icon('close')}</button></div>
    </div>
    <div class="plan-notice" role="status">${icon('alert')}<div><b>${esc(t('plan.status.cancelled'))}</b><span>${esc(t(applied ? 'plan.cancelledAfter' : 'plan.cancelledBefore', vars))}</span></div></div>
    <div class="plan-context">
      <span class="plan-context-line mono">${esc(t('plan.currentState', currentState(session)))}</span>
      <span class="plan-context-auto">${esc(t('plan.stop.snapshot', snapshot))}</span>
    </div>
    <h3 class="plan-section-title">${esc(heading)}</h3>
    ${changesMarkup(changes)}
    <p class="plan-hint">${esc(hint)}</p>
    <div class="plan-actions">
      <button type="button" class="btn btn-ghost" data-act="plan-close" data-focus-key="plan-close">${esc(t('plan.close'))}</button>
      <span class="spacer"></span>
      <button type="button" class="btn btn-secondary" data-act="export-plan" data-focus-key="plan-export">${icon('download')}<span>${esc(t('plan.export'))}</span></button>
      <button type="button" class="btn ${applied ? 'btn-secondary' : 'btn-primary'}" data-act="plan-restart" data-focus-key="plan-restart">${icon('refresh')}<span>${esc(t('plan.restart'))}</span></button>
      ${applied ? `<button type="button" class="btn btn-primary" data-act="plan-review-tuning" data-focus-key="plan-review-tuning">${icon('sliders')}<span>${esc(t('plan.result.reviewTuning'))}</span></button>` : ''}
    </div>
    <div class="plan-foot">${esc(t('plan.authorizedBy'))}</div>`;
}

function runningView(app) {
  const run = app.session.planRun;
  const ctx = planContext(app.session, run);
  const vars = { hz: ctx.base, cand: ctx.cand, bw: ctx.base };
  const step = PLAN_STEPS[run.stepIndex] ?? PLAN_STEPS[PLAN_STEPS.length - 1];
  const pct = Math.round((run.progress ?? 0) * 100);
  return `
    <div class="plan-top">
      <div><h2 id="plan-title" class="plan-title">${esc(t('plan.title', vars))}</h2></div>
      <div class="plan-top-tags"><span class="tag tag--ember">P-014</span><span class="tag tag--ember"><i class="pulse-dot"></i>${esc(t('plan.status.running'))}</span><button type="button" class="btn btn-ghost btn-icon" disabled aria-label="${esc(t('common.close'))}">${icon('close')}</button></div>
    </div>
    <div class="plan-running">
      <div class="plan-running-head">
        <div><h3 class="plan-running-title">${esc(t('plan.stepProgress', { i: Math.min(run.stepIndex + 1, PLAN_STEPS.length), n: PLAN_STEPS.length, title: t(step.labelKey) }))}</h3><p>${esc(t('plan.runningBody'))}</p></div>
        <span class="plan-percent mono">${pct}%</span>
      </div>
      <div class="plan-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(t('plan.steps'))}"><span class="plan-progress-fill" data-plan-progress style="width:${pct}%"></span></div>
      <div class="plan-live-target"><span class="eyebrow">${esc(t('bench.liveSetpoint'))}</span><span class="mono">${esc(fmtNum(app.session.targets.velocity.omega, { decimals: 1 }))} rad/s · ${esc(t('mode.velocity'))}</span></div>
      ${stepsMarkup(run, 'running', ctx)}
      <div class="plan-running-note">${icon('lock')}<span>${esc(t('plan.stopNote'))}</span></div>
    </div>
    <div class="plan-actions">
      <button type="button" class="btn btn-stop" data-act="plan-cancel" data-focus-key="plan-cancel">${icon('stop')}<span>${esc(t('plan.cancelRun'))}</span></button>
      <span class="spacer"></span>
      <span class="plan-foot-inline">${esc(t('plan.authorizedBy'))}</span>
    </div>`;
}

function resultView(app) {
  const session = app.session;
  const run = session.planRun;
  const ctx = planContext(session, run);
  const vars = { hz: ctx.base, cand: ctx.cand, bw: ctx.base };
  const evaluation = run.result ?? run.evaluation;
  const fullPass = evaluation && evaluation.afterPass === evaluation.total;
  const rows = evaluation?.rows ?? [];
  const wasApplied = run.applied === true;
  const alreadyAtCandidate = run.alreadyAtCandidate === true;
  const hasUnsaved = session.tuningUnsaved || session.calUnsaved;
  const canReviewSave = wasApplied || hasUnsaved;
  const applied = wasApplied ? (run.changes ?? []) : [];
  return `
    <div class="plan-top">
      <div><h2 id="plan-title" class="plan-result-title">${esc(t(fullPass ? 'plan.result.passTitle' : 'plan.result.failTitle', vars))}</h2></div>
      <div class="plan-top-tags"><span class="tag tag--ember">P-014</span><span class="tag tag--jade">${icon('check')}${esc(t('plan.status.done'))}</span><button type="button" class="btn btn-ghost btn-icon" data-act="plan-close" data-focus-key="plan-close-top" aria-label="${esc(t('common.close'))}">${icon('close')}</button></div>
    </div>
    <p class="plan-result-body">${esc(t('plan.result.body', { before: evaluation?.beforePass ?? 0, after: evaluation?.afterPass ?? 0, ...vars }))}</p>
    <div class="plan-result-table-wrap">
      <table class="plan-result-table">
        <thead><tr>
          <th>${esc(t('plan.result.col.speed'))}</th><th>${esc(t('plan.result.col.band'))}</th><th>${esc(t('plan.result.col.before', vars))}</th><th>${esc(t('plan.result.col.after', vars))}</th><th>${esc(t('plan.result.col.verdict'))}</th>
        </tr></thead>
        <tbody>
          ${rows.map((r) => `<tr>
            <td class="mono">${fmtNum(r.speed, { decimals: 1 })} <small>rad/s</small></td>
            <td class="mono">${fmtNum(r.band, { decimals: 2 })}</td>
            <td class="mono ${r.before.pass ? '' : 'is-fail'}">${fmtNum(r.before.sigma, { decimals: 3 })} ${r.before.pass ? icon('check') : icon('alert')}</td>
            <td class="mono ${r.after.pass ? 'is-pass' : 'is-fail'}">${fmtNum(r.after.sigma, { decimals: 3 })} ${r.after.pass ? icon('check') : icon('alert')}</td>
            <td><span class="tag ${r.after.pass ? 'tag--jade' : 'tag--danger'}">${esc(t(r.after.pass ? 'plan.result.pass' : 'plan.result.fail'))}</span></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div class="plan-result-meta">
      <div class="plan-result-note">${icon('info')}<p>${esc(t('plan.result.note'))}</p></div>
      <div class="plan-result-applied">
        ${applied.length ? `<span class="eyebrow">${esc(t('plan.result.changes'))}</span><div class="plan-applied-list">${applied.map((c) => {
          const param = PARAMETER_BY_ID.get(c.id);
          const name = c.name ?? param?.name ?? `#${c.id}`;
          const unit = param?.unitText ?? c.unit ?? '';
          return `<span class="mono"><b>${esc(name)}</b> ${esc(planFmt(c.id, c.from))} → ${esc(planFmt(c.id, c.to))}${unit ? ` ${esc(unit)}` : ''}</span>`;
        }).join('')}</div>` : `<span class="hint">${esc(t(wasApplied ? 'plan.noDrafts' : alreadyAtCandidate ? 'plan.result.alreadyCandidate' : 'plan.result.notApplied', vars))}</span>`}
        ${canReviewSave ? `<span class="plan-unsaved">${icon('info')}<span>${esc(t('plan.result.hint'))}</span></span>` : ''}
      </div>
    </div>
    <div class="plan-actions">
      <button type="button" class="btn btn-secondary" data-act="export-plan" data-focus-key="plan-export">${icon('download')}<span>${esc(t('plan.export'))}</span></button>
      <span class="spacer"></span>
      <button type="button" class="btn btn-secondary" data-act="plan-open-record" data-focus-key="plan-open-record">${icon('history')}<span>${esc(t('plan.result.openRecord'))}</span></button>
      ${canReviewSave
        ? `<button type="button" class="btn btn-primary" data-act="plan-review-tuning" data-focus-key="plan-review-tuning">${icon('sliders')}<span>${esc(t('plan.result.reviewTuning'))}</span></button>
      <button type="button" class="btn btn-secondary" data-act="plan-close" data-focus-key="plan-done">${icon('check')}<span>${esc(t('plan.result.done'))}</span></button>`
        : `<button type="button" class="btn btn-primary" data-act="plan-close" data-focus-key="plan-done">${icon('check')}<span>${esc(t('plan.result.done'))}</span></button>`}
    </div>`;
}

export function renderPlan(app) {
  const run = app.session.planRun;
  const view = run?.status === 'running' ? 'running' : run?.status === 'done' ? 'done' : run?.status === 'cancelled' ? 'cancelled' : 'setup';
  const body = view === 'running' ? runningView(app) : view === 'done' ? resultView(app) : view === 'cancelled' ? cancelledView(app) : setupView(app);
  return `
    <div class="overlay-backdrop" data-dismiss="overlay"></div>
    <div class="plan-modal" role="dialog" aria-modal="true" aria-labelledby="plan-title" tabindex="-1" data-overlay-panel>
      <div class="plan-body">${body}</div>
    </div>`;
}
