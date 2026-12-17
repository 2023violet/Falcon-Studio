/** Shared readout / annotation / gate markup. Presentation only. */
import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum, clamp } from '../core/format.js';

export const STAGE_IDS = ['baseline', 'inertia', 'encoder', 'cogging'];
export const MODE_IDS = ['current', 'velocity', 'position', 'impedance'];

export function outputTone(output) {
  if (output === 'running') return 'live';
  if (output === 'armed') return 'warn';
  if (output === 'fault') return 'danger';
  if (output === 'calibrating') return 'ember';
  return 'neutral';
}

export function outputInfo(session) {
  const state = session.effectiveOutput;
  const key = `out.${state}`;
  let desc;
  if (state === 'fault') desc = t('out.desc.fault', { fault: session.fault?.code ?? 'FAULT' });
  else if (state === 'calibrating') desc = t('out.desc.calibrating', { stage: t(`cal.step.${session.calibration.stageId ?? 'encoder'}`) });
  else desc = t(`out.desc.${state}`);
  return {
    state,
    tone: outputTone(state),
    label: t(key),
    short: t(`${key}Short`),
    desc,
  };
}

export function pendingLabel(session) {
  if (!session.pending) return null;
  return t({ arm: 'bench.arming', start: 'bench.starting', stop: 'bench.stopping', clear: 'bench.clearing', reconnect: 'device.reconnecting' }[session.pending.action] ?? 'bench.starting');
}

export function modeName(mode) {
  return t(`mode.${mode}`);
}

export function stageName(stageId) {
  return t(`cal.step.${stageId}`);
}

export function calPhaseInfo(session) {
  const cal = session.calibration;
  const phases = cal.trace?.phases ?? [];
  if (!phases.length) return { label: '', index: 0, total: 0 };
  let idx = phases.findIndex((p) => cal.elapsed >= p.from && cal.elapsed < p.to);
  if (idx < 0) idx = phases.length - 1;
  return { label: t(phases[idx].key), index: idx + 1, total: phases.length };
}

function measuredTarget(session) {
  const mode = session.mode;
  const last = session.liveSamples[session.liveSamples.length - 1] ?? null;
  const tgt = session.targets[mode];
  if (mode === 'velocity') return { field: 'omega', target: tgt.omega, unit: 'rad/s', labelKey: 'readout.velocity', decimals: 3, targetUnit: 'rad/s' };
  if (mode === 'position') return { field: 'theta', target: tgt.theta, unit: 'rad', labelKey: 'readout.position', decimals: 2, targetUnit: 'rad' };
  if (mode === 'current') return { field: 'iq', target: tgt.iq, unit: 'A', labelKey: 'readout.current', decimals: 3, targetUnit: 'A' };
  return { field: 'theta', target: tgt.theta, unit: 'rad', labelKey: 'readout.position', decimals: 2, targetUnit: 'rad' };
}

/** Full inner markup for the Bench readout band; safe to re-render at 10–20 Hz. */
export function readoutBandInner(session) {
  const last = session.liveSamples[session.liveSamples.length - 1] ?? null;
  const primary = measuredTarget(session);
  const measured = last ? last[primary.field] : 0;
  const error = measured - primary.target;
  const running = session.output === 'running';
  const info = outputInfo(session);
  let secondary = [];
  if (session.mode === 'velocity') {
    secondary = [
      { labelKey: 'readout.position', value: last?.theta ?? 0, unit: 'rad', decimals: 2 },
      { labelKey: 'readout.currentShort', value: last?.iq ?? 0, unit: 'A', decimals: 3 },
      { labelKey: 'readout.bus', value: last?.bus ?? 12, unit: 'V', decimals: 2 },
    ];
  } else if (session.mode === 'current') {
    secondary = [
      { labelKey: 'readout.currentId', value: last?.id ?? 0, unit: 'A', decimals: 3 },
      { labelKey: 'readout.position', value: last?.theta ?? 0, unit: 'rad', decimals: 2 },
      { labelKey: 'readout.bus', value: last?.bus ?? 12, unit: 'V', decimals: 2 },
    ];
  } else {
    secondary = [
      { labelKey: 'readout.velocity', value: last?.omega ?? 0, unit: 'rad/s', decimals: 3 },
      { labelKey: 'readout.currentShort', value: last?.iq ?? 0, unit: 'A', decimals: 3 },
      { labelKey: 'readout.bus', value: last?.bus ?? 12, unit: 'V', decimals: 2 },
    ];
  }
  return `
    <div class="readout-head">
      <span class="readout-spacer"></span>
      <span class="state" data-tone="${info.tone}"><i class="led"></i>${esc(info.label)}</span>
    </div>
    <div class="readout-grid">
      <div class="readout-primary">
        <div class="readout-label">${esc(t(primary.labelKey))}</div>
        <div class="readout-value mono">${esc(fmtNum(measured, { decimals: primary.decimals }))}<span class="readout-unit">${esc(primary.unit)}</span></div>
        <div class="readout-sub mono">
          <span>${esc(t('readout.target'))} ${esc(fmtNum(primary.target, { decimals: primary.decimals }))} ${esc(primary.targetUnit)}</span>
          ${running ? `<span>· ${esc(t('readout.error'))} ${esc(fmtNum(error, { decimals: primary.decimals, sign: true }))} ${esc(primary.unit)}</span>` : `<span class="readout-staged">· ${esc(t('bench.staged'))}</span>`}
        </div>
      </div>
      ${secondary.map((cell) => `
        <div class="readout-cell">
          <div class="readout-label">${esc(t(cell.labelKey))}</div>
          <div class="readout-cell-value mono">${esc(fmtNum(cell.value, { decimals: cell.decimals }))}<span class="readout-unit">${esc(cell.unit)}</span></div>
        </div>`).join('')}
    </div>`;
}

/** Falcon annotation strip used under the scope on Bench / Tune. */
export function annotationMarkup(app) {
  const session = app.session;
  const obs = session.observation;
  let tone = 'neutral';
  let titleKey;
  let body;
  let actions = '';
  let meta = '';
  let showPlan = false;
  // A persistent, low-emphasis way into P-014 from both observation surfaces;
  // the primary action still appears only when an observation calls for it.
  const canPlan = session.calibration.state === 'idle' && session.planRun?.status !== 'running' && session.effectiveOutput !== 'fault' && !session.pending;
  if (session.calibration.state !== 'idle') {
    tone = 'warn';
    titleKey = 'falcon.busyTitle';
    body = t('falcon.busyBody');
  } else if (session.planRun?.status === 'running') {
    tone = 'warn';
    titleKey = 'note.planTitle';
    body = t('note.planRunning');
  } else if (session.effectiveOutput === 'fault') {
    tone = 'danger';
    titleKey = 'note.faultTitle';
    body = t('note.faultBody');
  } else if (session.effectiveOutput === 'armed') {
    tone = 'warn';
    titleKey = 'note.armedTitle';
    body = t('note.armedBody');
  } else if (obs) {
    tone = obs.severity === 'bad' ? 'bad' : 'good';
    titleKey = obs.severity === 'bad' ? 'note.rippleBadTitle' : 'note.rippleGoodTitle';
    body = t(obs.severity === 'bad' ? 'note.rippleBody' : 'note.rippleBodyGood', {
      speed: fmtNum(obs.speed, { decimals: 2 }),
      rms: fmtNum(obs.sigma, { decimals: 2 }),
      pct: obs.pct == null ? '—' : fmtNum(obs.pct, { decimals: 1 }),
      limit: fmtNum(obs.band, { decimals: 2 }),
    });
    showPlan = obs.severity === 'bad';
    actions = `${showPlan ? `<button type="button" class="btn btn-sm btn-primary" data-act="open-plan" data-focus-key="note-open-plan">${icon('sliders')}<span>${esc(t('note.planP'))}</span></button>` : ''}`;
    meta = `${t('note.window')} ${fmtNum(obs.from, { decimals: 1 })}–${fmtNum(obs.to, { decimals: 1 })} s · ${obs.samples} ${t('note.samples')}`;
  } else if (session.effectiveOutput === 'running') {
    tone = 'reading';
    titleKey = 'note.reading';
    body = t('note.readingBody');
  } else {
    tone = 'neutral';
    titleKey = 'note.idle';
    body = t('note.idleBody');
  }
  if (!showPlan && canPlan) {
    actions = `<button type="button" class="btn btn-sm btn-secondary" data-act="open-plan" data-focus-key="note-open-plan">${icon('sliders')}<span>${esc(t('note.planP'))}</span></button>`;
  }
  return `
    <aside class="annotation annotation--${esc(tone)}" data-annotation>
      <div class="annotation-mark" aria-hidden="true">${icon('spark')}</div>
      <div class="annotation-main">
        <div class="annotation-eyebrow"><span class="eyebrow eyebrow--ember">${esc(t('note.eyebrow'))}</span><span class="annotation-state"><i class="led"></i>${esc(t('note.mock'))}</span></div>
        <div class="annotation-title">${esc(t(titleKey))}</div>
        <div class="annotation-body">${esc(body)}</div>
      </div>
      <div class="annotation-side">
        <div class="annotation-meta">${meta}</div>
        <div class="annotation-actions">
          ${actions}
          ${session.planRun?.status === 'running' ? '' : `<button type="button" class="btn btn-sm btn-secondary" data-act="open-falcon" data-focus-key="note-open-falcon">${icon('spark')}<span>${esc(t('note.openFalcon'))}</span></button>`}
        </div>
      </div>
    </aside>`;
}

/** Stable category used to avoid replacing annotation buttons on every tick. */
export function annotationCategory(session) {
  if (session.calibration.state !== 'idle') return 'calibrating';
  if (session.planRun?.status === 'running') return 'plan';
  if (session.effectiveOutput === 'fault') return 'fault';
  if (session.effectiveOutput === 'armed') return 'armed';
  if (session.observation) return session.observation.severity === 'bad' ? 'obs-bad' : 'obs-good';
  if (session.effectiveOutput === 'running') return 'reading';
  return 'idle';
}

/** Live text for an existing observation annotation (safe to update in place). */
export function annotationLiveText(session) {
  const obs = session.observation;
  if (!obs) return null;
  return {
    body: t(obs.severity === 'bad' ? 'note.rippleBody' : 'note.rippleBodyGood', {
      speed: fmtNum(obs.speed, { decimals: 2 }),
      rms: fmtNum(obs.sigma, { decimals: 2 }),
      pct: obs.pct == null ? '—' : fmtNum(obs.pct, { decimals: 1 }),
      limit: fmtNum(obs.band, { decimals: 2 }),
    }),
    meta: `${t('note.window')} ${fmtNum(obs.from, { decimals: 1 })}–${fmtNum(obs.to, { decimals: 1 })} s · ${obs.samples} ${t('note.samples')}`,
  };
}

/** Compact Falcon status dot for the top bar. */
export function falconDotInfo(session) {
  if (!session) return { tone: 'neutral', text: '' };
  if (session.calibration.state !== 'idle') return { tone: 'warn', text: t('falcon.busyTitle') };
  if (session.planRun?.status === 'running') return { tone: 'warn', text: t('plan.executing') };
  if (session.effectiveOutput === 'fault') return { tone: 'danger', text: t('note.faultTitle') };
  const obs = session.observation;
  if (obs) return { tone: obs.severity === 'bad' ? 'bad' : 'good', text: obs.severity === 'bad' ? t('note.rippleBadTitle') : t('note.rippleGoodTitle') };
  return { tone: 'neutral', text: t('note.none') };
}
