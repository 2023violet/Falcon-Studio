import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum } from '../core/format.js';
import { CALIBRATION_STAGE_MODEL } from '../session/sim.js';
import { calPhaseInfo, stageName, STAGE_IDS } from '../ui/parts.js';

const STAGE_ICON = { baseline: 'target', inertia: 'gauge', encoder: 'activity', cogging: 'wave' };
const STATUS_TONE = { done: 'ok', ready: 'neutral', running: 'live', failed: 'danger', pending: 'warn', cancelling: 'warn' };

function statusLabel(status) {
  return t(`cal.status.${status === 'running' ? 'running' : status}`);
}

function motionChip(stageId) {
  if (stageId === 'encoder') return { key: 'cal.motion.turns', powered: true };
  if (stageId === 'cogging') return { key: 'cal.motion.turns', powered: true };
  return { key: 'cal.motion.turns', powered: true };
}

function storedValues(stageId, result) {
  const v = result?.values ?? {};
  if (stageId === 'baseline') {
    return [
      { labelKey: 'cal.result.field.polePairs', value: fmtNum(v.polePairs, { decimals: 0 }), unit: '' },
      { labelKey: 'cal.result.field.elecOffset', value: fmtNum(v.elecOffset, { decimals: 3 }), unit: 'rad' },
      { labelKey: 'cal.result.field.rs', value: fmtNum(v.rs, { decimals: 2 }), unit: 'Ω' },
      { labelKey: 'cal.result.field.ld', value: fmtNum((v.ld ?? 0) * 1000, { decimals: 2 }), unit: 'mH' },
      { labelKey: 'cal.result.field.lq', value: fmtNum((v.lq ?? 0) * 1000, { decimals: 2 }), unit: 'mH' },
      { labelKey: 'cal.result.field.flux', value: fmtNum(v.flux, { decimals: 4 }), unit: 'Wb' },
      { labelKey: 'cal.result.field.kt', value: fmtNum(v.kt, { decimals: 4 }), unit: 'N·m/A' },
      { labelKey: 'cal.result.field.currentPi', value: fmtNum(v.currentPi, { decimals: 0 }), unit: 'Hz' },
    ];
  }
  return [
    { labelKey: 'cal.result.field.j', value: fmtNum(v.j, { decimals: 3, sci: true }), unit: 'kg·m²' },
    { labelKey: 'cal.result.field.b', value: fmtNum(v.b, { decimals: 2, sci: true }), unit: 'N·m·s/rad' },
    { labelKey: 'cal.result.field.velKp', value: fmtNum(v.velKp, { decimals: 4 }), unit: 'A/(rad/s)' },
    { labelKey: 'cal.result.field.velKi', value: fmtNum(v.velKi, { decimals: 3 }), unit: 'A/rad' },
    { labelKey: 'cal.result.field.posKp', value: fmtNum(v.posKp, { decimals: 2 }), unit: '1/s' },
  ];
}

function resultMetrics(stageId, result) {
  if (!result) return [];
  if (stageId === 'encoder') {
    return [
      { labelKey: 'cal.result.peak', value: fmtNum(result.peak, { decimals: 4 }), unit: 'rad' },
      { labelKey: 'cal.result.rms', value: fmtNum(result.rms, { decimals: 4 }), unit: 'rad' },
      { labelKey: 'cal.result.consistency', value: fmtNum(result.consistency, { decimals: 2 }), unit: '' },
      { labelKey: 'cal.result.knots', value: fmtNum(result.knots ?? 0, { decimals: 0 }), unit: result.knots ? '/ 128' : '' },
    ];
  }
  return [
    { labelKey: 'cal.result.peak', value: fmtNum(result.peak, { decimals: 4 }), unit: 'A' },
    { labelKey: 'cal.result.rms', value: fmtNum(result.rms, { decimals: 4 }), unit: 'A' },
    { labelKey: 'cal.result.friction', value: fmtNum(result.friction, { decimals: 4 }), unit: 'A' },
    { labelKey: 'cal.result.consistency', value: fmtNum(result.consistency, { decimals: 2 }), unit: '' },
  ];
}

function stageList(app) {
  const session = app.session;
  const cal = session.calibration;
  const anyCal = cal.state !== 'idle';
  return STAGE_IDS.map((stageId) => {
    const model = CALIBRATION_STAGE_MODEL[stageId];
    const stage = session.calStages[stageId];
    const selected = app.ui.calStageId === stageId;
    const selectable = !anyCal || cal.stageId === stageId;
    return `<button type="button" class="cal-step ${selected ? 'is-active' : ''}" data-act="cal-select" data-stage="${stageId}" data-focus-key="cal-stage-${stageId}" aria-pressed="${selected}" ${selectable ? '' : 'disabled'}>
      <span class="cal-step-rail" aria-hidden="true"></span>
      <span class="cal-step-num mono">${String(model.index).padStart(2, '0')}</span>
      <span class="cal-step-main">
        <span class="cal-step-top"><b class="cal-step-code mono">${esc(model.code)}</b><span class="state cal-step-state" data-tone="${STATUS_TONE[stage.status] ?? 'neutral'}"><i class="led"></i>${esc(statusLabel(stage.status))}</span></span>
        <span class="cal-step-name">${esc(stageName(stageId))}</span>
        <span class="cal-step-sum">${esc(t(`cal.step.${stageId}Summary`))}</span>
      </span>
      <span class="cal-step-arrow" aria-hidden="true">${icon('chevronRight')}</span>
    </button>`;
  }).join('');
}

function preconditions(app, stageId, idle) {
  const session = app.session;
  const states = session._stagePreconditionState?.(stageId) ?? [];
  const map = {
    output: 'cal.pre.output',
    commutation: 'cal.pre.commutation',
    adc: 'cal.pre.adc',
    poles: 'cal.pre.poles',
    gains: 'cal.pre.gains',
    shaft: 'cal.pre.shaft',
  };
  const failMap = {
    output: 'cal.pre.outputFail',
    commutation: 'cal.pre.commutationFail',
    adc: 'cal.pre.adcFail',
    poles: 'cal.pre.polesFail',
    gains: 'cal.pre.gainsFail',
    shaft: 'cal.pre.shaftFail',
  };
  return states.map((s) => {
    const ok = s.manual ? app.ui.calAck : s.ok;
    return `<div class="cal-pre-row ${ok ? 'is-ok' : 'is-missing'}" data-pre="${s.key}">
      <span class="cal-pre-icon" aria-hidden="true">${icon(ok ? 'checkCircle' : 'alert')}</span>
      <span class="cal-pre-label">${esc(t(map[s.key] ?? s.key))}</span>
      <span class="cal-pre-state">${esc(ok ? t('cal.pre.pass') : s.manual ? t('cal.pre.manual') : t('cal.pre.fail'))}</span>
      ${!ok ? `<span class="cal-pre-why">${esc(t(failMap[s.key] ?? 'cal.pre.missing'))}</span>` : ''}
    </div>`;
  }).join('');
}

function progressCard(app, stageId) {
  const session = app.session;
  const cal = session.calibration;
  const phase = calPhaseInfo(session);
  const pct = Math.max(0, Math.min(100, (cal.elapsed / Math.max(0.1, cal.durationS)) * 100));
  const cancelling = cal.state === 'cancelling';
  return `
    <section class="cal-run-card" aria-label="${esc(t('cal.running'))}">
      <div class="cal-card-head">
        <div>
          <span class="eyebrow eyebrow--ember">${esc(t('cal.running'))}</span>
          <h3 class="cal-card-title">${esc(stageName(stageId))} <span class="mono cal-card-code">${esc(CALIBRATION_STAGE_MODEL[stageId].code)}</span></h3>
        </div>
        <span class="tag ${cancelling ? 'tag--amber' : 'tag--ember'}">${esc(cancelling ? t('cal.cancellingShort') : t('cal.accelerated'))}</span>
      </div>
      <div class="cal-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="${esc(t('cal.progress'))}"><span class="cal-progress-fill" data-cal-progress style="width:${pct}%"></span></div>
      <div class="cal-progress-meta mono">
        <span data-cal-phase>${esc(phase.label)}${phase.total ? ` · ${phase.index}/${phase.total}` : ''}</span>
        <span><span data-cal-elapsed>${fmtNum(cal.elapsed, { decimals: 1 })}</span> / ${fmtNum(cal.durationS, { decimals: 1 })} s</span>
      </div>
      <p class="hint">${esc(t('cal.cancelNote'))}</p>
      <div class="cal-run-actions">
        <button type="button" class="btn btn-secondary" data-act="cal-cancel" data-focus-key="cal-cancel" ${cancelling ? 'disabled' : ''}>${icon('stop')}<span>${esc(cancelling ? t('cal.cancelling') : t('cal.cancelStage'))}</span></button>
        <span class="cal-run-note">${icon('lock')}<span>${esc(t('top.stopTitle'))}</span></span>
      </div>
    </section>`;
}

function runCard(app, stageId, ready) {
  const session = app.session;
  const cal = session.calibration;
  const activeHere = (cal.state === 'running' || cal.state === 'cancelling') && cal.stageId === stageId;
  if (activeHere) return progressCard(app, stageId);
  if (stageId === 'baseline' || stageId === 'inertia') {
    return `<section class="cal-run-card cal-run-card--stored">
      <div class="cal-card-head">
        <div><span class="eyebrow eyebrow--ember">${esc(t('cal.result.initial'))}</span><h3 class="cal-card-title">${esc(stageName(stageId))}</h3></div>
        <span class="tag tag--jade">${esc(t('cal.status.done'))}</span>
      </div>
      <p class="hint">${esc(t('cal.storedNote'))}</p>
      <div class="stored-note">${icon('book')}<span>${esc(t('cal.traceStoredBody'))}</span></div>
    </section>`;
  }
  const idle = cal.state === 'idle' && session.output === 'disabled' && !session.pending && session.planRun?.status !== 'running';
  const can = session.canStartCalibration?.(stageId) ?? { ok: false };
  const preOk = idle && preconditionsAllOk(app, stageId);
  const stage = session.calStages[stageId];
  const rerun = stage.status === 'done' || stage.status === 'failed';
  const title = rerun ? t('cal.rerun') : t('cal.runStage', { stage: `${CALIBRATION_STAGE_MODEL[stageId].code} · ${stageName(stageId)}` });
  let blockReason = '';
  if (session.drafts.size > 0) blockReason = t('cal.draftsBlocked', { n: session.drafts.size });
  else if (!idle) blockReason = session.output !== 'disabled' && session.calibration.state === 'idle' ? t('cal.pre.outputFail') : t('cal.busyNow');
  else if (!preOk) blockReason = !app.ui.calAck ? t('cal.ackRequired') : t('cal.pre.missing');
  return `<section class="cal-run-card" aria-label="${esc(t('cal.preHeading'))}">
    <div class="cal-card-head">
      <div>
        <span class="eyebrow eyebrow--ember">${esc(t('cal.preHeading'))}</span>
        <h3 class="cal-card-title">${esc(t('cal.preHeading'))} <span class="cal-card-sub">${esc(t('cal.mockCheck'))}</span></h3>
      </div>
      <span class="tag ${can.ok ? 'tag--jade' : ''}">${esc(can.ok ? t('cal.status.ready') : t('cal.pre.fail'))}</span>
    </div>
    <div class="cal-pre-list">${preconditions(app, stageId, idle)}</div>
    <label class="cal-ack">
      <input type="checkbox" data-change="cal-ack" data-focus-key="cal-ack" ${app.ui.calAck ? 'checked' : ''} ${activeHere ? 'disabled' : ''}>
      <span>${esc(t('cal.confirmShaft'))}</span>
    </label>
    <div class="cal-run-actions">
      <button type="button" class="btn btn-primary" data-act="cal-run" data-focus-key="cal-run" ${can.ok && preOk ? '' : 'disabled'} title="${esc(blockReason)}">${icon('play')}<span>${esc(title)}</span></button>
      <span class="cal-run-note">${icon('lock')}<span>${esc(t('cal.saveNote'))}</span></span>
    </div>
    ${blockReason ? `<p class="hint cal-run-block">${esc(blockReason)}</p>` : `<p class="hint cal-run-block">${esc(t('cal.mockNote'))}</p>`}
  </section>`;
}

function preconditionsAllOk(app, stageId) {
  const states = app.session._stagePreconditionState?.(stageId) ?? [];
  return states.every((s) => (s.manual ? app.ui.calAck : s.ok));
}

function resultCard(app, stageId) {
  const session = app.session;
  const stage = session.calStages[stageId];
  const result = stage.result;
  const model = CALIBRATION_STAGE_MODEL[stageId];
  const activeHere = (session.calibration.state === 'running' || session.calibration.state === 'cancelling') && session.calibration.stageId === stageId;
  let headTag;
  let content;
  if (stageId === 'baseline' || stageId === 'inertia') {
    headTag = `<span class="tag tag--jade">${esc(t('cal.result.initial'))}</span>`;
    content = `<div class="result-metrics result-metrics--wide">${storedValues(stageId, result).map((cell) => `<div class="result-metric"><span class="result-label">${esc(t(cell.labelKey))}</span><span class="result-value mono">${esc(cell.value)} <small>${esc(cell.unit)}</small></span></div>`).join('')}</div>`;
    if (stageId === 'inertia') {
      content += `<p class="hint result-note">${esc(t('cal.inertia.facts'))}</p>`;
    } else {
      content += `<p class="hint result-note">${esc(t('cal.baseline.facts'))}</p>`;
    }
  } else if (activeHere) {
    headTag = `<span class="tag tag--ember">${esc(t('cal.status.running'))}</span>`;
    content = `<div class="result-empty"><div class="result-empty-mark">${icon('activity')}</div><p>${esc(t('cal.result.emptyResult'))}</p></div>`;
  } else if (!result || stage.status === 'ready') {
    headTag = `<span class="tag">${esc(t('cal.status.ready'))}</span>`;
    content = `<div class="result-empty"><div class="result-empty-mark">${icon('wave')}</div><p>${esc(t('cal.result.empty'))}</p></div>`;
  } else {
    const valid = result.status === 'VALID';
    headTag = valid ? `<span class="tag tag--jade">${esc(t('cal.result.valid'))}</span>` : `<span class="tag tag--danger">${esc(t('cal.result.inconsistent'))}</span>`;
    content = `
      <div class="result-banner ${valid ? 'result-banner--ok' : 'result-banner--fail'}" role="status">
        <span class="result-banner-icon" aria-hidden="true">${icon(valid ? 'checkCircle' : 'alert')}</span>
        <div>
          <div class="result-banner-title">${esc(valid ? t('cal.result.validTable') : t('cal.result.rejectedHead'))}</div>
          <div class="result-banner-body">${esc(valid ? t(`cal.done.${stageId}`) : t(`cal.fail.${stageId}`, { corr: fmtNum(result.consistency, { decimals: 2 }) }))}</div>
          ${!valid ? `<div class="result-banner-sub">${esc(t('cal.fail.note'))}</div>` : ''}
        </div>
      </div>
      <div class="result-metrics">
        ${resultMetrics(stageId, result).map((cell) => `<div class="result-metric"><span class="result-label">${esc(t(cell.labelKey))}</span><span class="result-value mono">${esc(cell.value)} <small>${esc(cell.unit)}</small></span></div>`).join('')}
      </div>
      <div class="result-table-row">
        <span class="result-label">${esc(t(stageId === 'encoder' ? 'cal.result.lut' : 'cal.result.cogging'))}</span>
        <span class="tag ${valid ? 'tag--jade' : 'tag--amber'}">${esc(valid ? t('cal.result.validTable') : t('cal.result.previousKept'))}</span>
      </div>
      <p class="hint result-note">${esc(valid ? (stageId === 'encoder' ? t('cal.done.encoder') : t('cal.done.cogging')) : t('cal.fail.note'))}</p>`;
  }
  const canWrite = session.calibration.state === 'idle' && session.output === 'disabled' && !session.pending && session.planRun?.status !== 'running';
  const saveDisabled = !session.calUnsaved || !canWrite;
  const saved = app.ui.calSaved && !session.calUnsaved;
  const saveBlock = !canWrite ? (session.calibration.state !== 'idle' ? t('cal.saveBlockedRunning') : t('cal.saveBlocked')) : '';
  return `
    <section class="cal-result-card" aria-label="${esc(t('cal.result'))}">
      <div class="cal-card-head">
        <div>
          <span class="eyebrow">${esc(t('cal.result'))}</span>
          <h3 class="cal-card-title">${esc(stageName(stageId))} <span class="mono cal-card-code">${esc(model.code)}</span></h3>
        </div>
        ${headTag}
      </div>
      ${content}
      <div class="cal-save-row">
        <div class="cal-save-state">
          ${session.calUnsaved
            ? `<span class="state" data-tone="warn"><i class="led"></i>${esc(t('cal.unsaved'))}</span><span class="hint">${esc(t('cal.saveNote'))}</span>`
            : saved
              ? `<span class="state" data-tone="ok"><i class="led"></i>${esc(t('cal.saved', { seq: session.saveSeq }))}</span><span class="hint">${esc(t('cal.saveNote'))}</span>`
              : `<span class="state" data-tone="neutral"><i class="led"></i>${esc(t('cal.storeSeq', { seq: session.saveSeq }))}</span><span class="hint">${esc(t('cal.saveNote'))}</span>`}
        </div>
        <button type="button" class="btn btn-secondary" data-act="cal-save" data-focus-key="cal-save" ${saveDisabled ? 'disabled' : ''} title="${esc(saveDisabled ? (saveBlock || t('cal.unsaved')) : '')}">${icon('download')}<span>${esc(t('cal.save'))}</span></button>
      </div>
    </section>`;
}

export function renderCalibrate(app) {
  const session = app.session;
  const stageId = app.ui.calStageId;
  const model = CALIBRATION_STAGE_MODEL[stageId] ?? CALIBRATION_STAGE_MODEL.encoder;
  const stage = session.calStages[stageId];
  const activeTrace = ((session.calibration.state === 'running' || session.calibration.state === 'cancelling') && session.calibration.stageId === stageId)
    ? session.calibration.trace
    : (session.calLastTrace?.stageId === stageId ? session.calLastTrace.trace : null);
  const hasScope = stageId === 'encoder' || stageId === 'cogging';
  const motion = motionChip(stageId);
  const running = (session.calibration.state === 'running' || session.calibration.state === 'cancelling') && session.calibration.stageId === stageId;
  const stateTag = running
    ? `<span class="tag tag--ember">${esc(session.calibration.state === 'cancelling' ? t('cal.cancellingShort') : t('cal.status.running'))}</span>`
    : `<span class="tag ${stage.status === 'failed' ? 'tag--danger' : stage.status === 'done' ? 'tag--jade' : ''}">${esc(statusLabel(stage.status))}</span>`;
  return `
    <div class="view cal-view" data-view="calibrate">
      <div class="stage-grid cal-grid">
        <aside class="console deck cal-sidebar" aria-label="${esc(t('cal.protocol'))}">
          <div class="console-head">
            <div class="console-head-top">
              <span class="eyebrow eyebrow--deck">${esc(t('cal.eyebrow'))}</span>
              <span class="tag tag--deck">${esc(t('common.mock'))}</span>
            </div>
            <h2 class="console-title">${esc(t('cal.title'))} <span class="console-title-cn">COMMISSIONING</span></h2>
            <p class="cal-side-sub">${esc(t('cal.sub'))}</p>
          </div>
          <div class="console-scroll">
            <div class="section-head"><span class="eyebrow eyebrow--deck">${esc(t('cal.protocol'))}</span><span class="section-note">${esc(t('cal.protocolSub'))}</span></div>
            <div class="cal-steps" role="list">${stageList(app)}</div>
            <div class="cal-side-note">
              <div class="cal-side-note-head">${icon('info')}<span>${esc(t('cal.heardAbout'))}</span></div>
              <p>${esc(t(`cal.stageDesc.${stageId}`))}</p>
              <ul class="cal-fact-list">
                <li>${esc(t(`cal.${stageId}.facts`))}</li>
                <li>${esc(t(`cal.motionNote.${stageId}`))}</li>
              </ul>
            </div>
            <div class="cal-reality">
              <div class="cal-reality-head">${icon('info')}<span>${esc(t('cal.mockNote'))}</span></div>
              <p>${esc(t('cal.realityNote'))}</p>
            </div>
          </div>
          <div class="console-foot console-foot--compact">
            <p class="console-foot-note">${icon('lock')}<span>${esc(t('cal.mockNote'))}</span></p>
          </div>
        </aside>

        <section class="cal-right">
          <header class="cal-header paper-card">
            <div class="cal-header-main">
              <div class="cal-header-top">
                <span class="eyebrow">${esc(t('cal.stepOf', { i: String(model.index).padStart(2, '0'), code: model.code }))}</span>
                ${stateTag}
              </div>
              <h1 class="cal-stage-title">${esc(stageName(stageId))}</h1>
              <p class="cal-stage-sub">${esc(t(`cal.stageDesc.${stageId}`))}</p>
              <div class="cal-chips">
                <span class="chip chip--motion">${icon('refresh')}<span>${esc(t(motion.key))}</span></span>
                <span class="chip">${icon('bolt')}<span>${esc(t('cal.motion.powered'))}</span></span>
                <span class="chip chip--mock">${esc(t('cal.accelerated'))}</span>
                <span class="chip chip--quiet">${esc(t(`cal.${stageId}.facts`))}</span>
              </div>
            </div>
            <div class="cal-header-side">
              <div class="cal-side-fact"><span class="eyebrow">${esc(t('cal.progress'))}</span><span class="mono" data-cal-progress-text>${session.calibration.state === 'idle' ? (stage.status === 'done' ? '100%' : '—') : `${Math.round((session.calibration.elapsed / Math.max(0.1, session.calibration.durationS)) * 100)}%`}</span></div>
              <div class="cal-side-fact"><span class="eyebrow">SOURCE</span><span class="mono">Mock · 100 Hz</span></div>
            </div>
          </header>

          <div class="cal-body">
            <div class="cal-main-col">
              ${hasScope ? `
                <section class="scope-card cal-scope-card" data-scope-card aria-label="${esc(t('scope.stageTitle'))}">
                  <div class="scope-host" data-scope-host="calibration" data-cal-stage="${stageId}"></div>
                </section>
                <div class="cal-trace-note">${icon('info')}<span>${esc(t('cal.cancelNote'))}</span></div>` : `
                <section class="cal-trace-placeholder paper-card">
                  <div class="cal-trace-mark">${icon('book')}</div>
                  <span class="eyebrow">${esc(t('scope.stageTitle'))}</span>
                  <h3>${esc(t('cal.traceStoredTitle'))}</h3>
                  <p>${esc(t('cal.traceStoredBody'))}</p>
                </section>`}
            </div>
            <div class="cal-side-col">
              ${runCard(app, stageId)}
              ${resultCard(app, stageId)}
            </div>
          </div>
        </section>
      </div>
    </div>`;
}
