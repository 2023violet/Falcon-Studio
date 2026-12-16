import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum, clamp } from '../core/format.js';
import { readoutBandInner, annotationMarkup, outputInfo, pendingLabel, MODE_IDS } from '../ui/parts.js';

const MODE_ICON = { current: 'bolt', velocity: 'gauge', position: 'target', impedance: 'wave' };

function numStr(value) {
  if (value == null || !Number.isFinite(Number(value))) return '';
  return String(Number(value));
}

function rangePct(value, min, max) {
  return clamp(((Number(value) - min) / (max - min)) * 100, 0, 100);
}

function quickChips(session, field, values, locked) {
  const current = Number(session.targets[session.mode][field]);
  return `<div class="quick-set" role="group" aria-label="${esc(t('bench.quickSet'))}">
    <span class="quick-label">${esc(t('bench.quickSet'))}</span>
    ${values.map((v) => `<button type="button" class="quick-chip ${Math.abs(current - v) < 1e-9 ? 'is-active' : ''}" data-act="set-target" data-field="${esc(field)}" data-value="${v}" ${locked ? 'disabled' : ''}>${v}</button>`).join('')}
  </div>`;
}

function targetSection(session, locked) {
  const mode = session.mode;
  const target = session.targets[mode];
  const lim = session._modesTargetLimits ? session._modesTargetLimits() : { speed: 12, pos: 100, iq: 0.6 };
  const disabled = locked ? 'disabled' : '';
  if (mode === 'velocity') {
    const min = -lim.speed;
    const max = lim.speed;
    return `
      <div class="target-main">
        <label class="sr-only" for="bench-target-value">${esc(t('bench.speedTarget'))}</label>
        <input id="bench-target-value" class="target-big mono" type="number" step="0.1" min="${min}" max="${max}" value="${esc(numStr(target.omega))}" data-change="target-number" data-field="omega" data-focus-key="target-omega" ${disabled} aria-describedby="bench-target-unit">
        <span id="bench-target-unit" class="target-big-unit mono">rad/s</span>
      </div>
      <input class="fader" type="range" min="${min}" max="${max}" step="0.1" value="${clamp(target.omega, min, max)}" style="--pct:${rangePct(target.omega, min, max)}%" data-input="target-range" data-change="target-range" data-field="omega" data-focus-key="target-omega-range" ${disabled} aria-label="${esc(t('bench.speedTarget'))}">
      ${quickChips(session, 'omega', [0.5, 1, 3, 6, 12], locked)}
      <p class="hint target-note">${esc(t('bench.guardNote', { limit: fmtNum(lim.speed, { decimals: 0 }) }))}</p>`;
  }
  if (mode === 'position') {
    const min = -lim.pos;
    const max = lim.pos;
    return `
      <div class="target-main">
        <label class="sr-only" for="bench-target-value">${esc(t('bench.positionTarget'))}</label>
        <input id="bench-target-value" class="target-big mono" type="number" step="0.05" min="${min}" max="${max}" value="${esc(numStr(target.theta))}" data-change="target-number" data-field="theta" data-focus-key="target-theta" ${disabled} aria-describedby="bench-target-unit">
        <span id="bench-target-unit" class="target-big-unit mono">rad</span>
      </div>
      <input class="fader" type="range" min="${min}" max="${max}" step="0.5" value="${clamp(target.theta, min, max)}" style="--pct:${rangePct(target.theta, min, max)}%" data-input="target-range" data-change="target-range" data-field="theta" data-focus-key="target-theta-range" ${disabled} aria-label="${esc(t('bench.positionTarget'))}">
      ${quickChips(session, 'theta', [-1, 0, 1, 2, 5], locked)}
      <p class="hint target-note">${esc(t('mode.position.sub'))} · ±${fmtNum(lim.pos, { decimals: 0 })} rad ${esc(t('bench.envelope'))}</p>`;
  }
  if (mode === 'current') {
    const iqMax = lim.iq;
    return `
      <div class="target-main">
        <label class="sr-only" for="bench-target-value">${esc(t('bench.iqTarget'))}</label>
        <input id="bench-target-value" class="target-big mono" type="number" step="0.01" min="${-iqMax}" max="${iqMax}" value="${esc(numStr(target.iq))}" data-change="target-number" data-field="iq" data-focus-key="target-iq" ${disabled} aria-describedby="bench-target-unit">
        <span id="bench-target-unit" class="target-big-unit mono">A</span>
      </div>
      <input class="fader" type="range" min="${-iqMax}" max="${iqMax}" step="0.01" value="${clamp(target.iq, -iqMax, iqMax)}" style="--pct:${rangePct(target.iq, -iqMax, iqMax)}%" data-input="target-range" data-change="target-range" data-field="iq" data-focus-key="target-iq-range" ${disabled} aria-label="${esc(t('bench.iqTarget'))}">
      ${quickChips(session, 'iq', [0.2, 0.4, 0.6], locked)}
      <div class="target-pair-grid">
        <label class="field">
          <span class="field-label">${esc(t('bench.idTarget'))} <span class="mono">A</span></span>
          <input class="input input--num" type="number" step="0.01" min="${-iqMax}" max="${iqMax}" value="${esc(numStr(target.id))}" data-change="target-number" data-field="id" data-focus-key="target-id" ${disabled}>
        </label>
        <div class="field field--read">
          <span class="field-label">${esc(t('bench.iqLimit'))}</span>
          <span class="field-read mono">±${fmtNum(iqMax, { decimals: 2 })} A</span>
        </div>
      </div>
      <p class="hint target-note">${esc(t('mode.current.sub'))} · ${esc(t('readout.mock'))}</p>`;
  }
  return `
    <div class="target-pair-grid target-pair-grid--three">
      <label class="field"><span class="field-label">${esc(t('bench.positionTarget'))} <span class="mono">rad</span></span>
        <input class="input input--num" type="number" step="0.05" value="${esc(numStr(target.theta))}" data-change="target-number" data-field="theta" data-focus-key="target-imp-theta" ${disabled}></label>
      <label class="field"><span class="field-label">${esc(t('bench.vTarget'))} <span class="mono">rad/s</span></span>
        <input class="input input--num" type="number" step="0.1" value="${esc(numStr(target.omega))}" data-change="target-number" data-field="omega" data-focus-key="target-imp-omega" ${disabled}></label>
      <label class="field"><span class="field-label">${esc(t('bench.kpTarget'))} <span class="mono">N·m/rad</span></span>
        <input class="input input--num" type="number" step="0.005" min="0" value="${esc(numStr(target.kpTune))}" data-change="target-number" data-field="kpTune" data-focus-key="target-imp-kp" ${disabled}></label>
      <label class="field"><span class="field-label">${esc(t('bench.kdTarget'))} <span class="mono">N·m·s/rad</span></span>
        <input class="input input--num" type="number" step="0.00005" min="0" value="${esc(numStr(target.kdTune))}" data-change="target-number" data-field="kdTune" data-focus-key="target-imp-kd" ${disabled}></label>
      <label class="field"><span class="field-label">${esc(t('bench.torqueTarget'))} <span class="mono">N·m</span></span>
        <input class="input input--num" type="number" step="0.01" value="${esc(numStr(target.torque))}" data-change="target-number" data-field="torque" data-focus-key="target-imp-torque" ${disabled}></label>
    </div>
    <p class="hint target-note">${esc(t('mode.impedance.sub'))} · ${esc(t('readout.mock'))}</p>`;
}

function faultBlock(session) {
  if (session.output !== 'fault' || !session.fault) return '';
  const fault = session.fault;
  return `
    <div class="fault-card" role="alert">
      <div class="fault-mark" aria-hidden="true">${icon('alert')}</div>
      <div class="fault-main">
      <div class="eyebrow eyebrow--danger">${esc(t('bench.faultDesc', { bit: fault.bit }))}</div>
      <div class="fault-code mono">${esc(fault.code)}</div>
      <div class="fault-body">${esc(t('bench.faultHint'))}</div>
      </div>
    </div>`;
}

function actionsMarkup(session, info) {
  if (session.pending) {
    const label = pendingLabel(session) ?? t('bench.starting');
    return `<button type="button" class="btn btn-primary btn-lg console-primary" disabled><span class="spin"></span><span>${esc(label)}</span></button>
      <div class="console-flow"><span class="flow-step is-done">${icon('check')}${esc(t('bench.flow.arm'))}</span><span class="flow-step">${esc(t('bench.flow.start'))}</span></div>`;
  }
  if (session.calibration.state !== 'idle') {
    return `<button type="button" class="btn btn-secondary btn-lg console-primary" disabled>${icon('gauge')}<span>${esc(t('out.calibrating'))}</span></button>
      <p class="console-note">${esc(t('top.stopTitle'))}</p>`;
  }
  if (session.planRun?.status === 'running') {
    return `<button type="button" class="btn btn-secondary btn-lg console-primary" disabled>${icon('sliders')}<span>${esc(t('plan.executing'))}</span></button>
      <p class="console-note">${esc(t('plan.stopNote'))}</p>`;
  }
  if (session.output === 'fault') {
    return `<button type="button" class="btn btn-primary btn-lg console-primary" data-act="clear-fault" data-focus-key="btn-clear-fault">${icon('refresh')}<span>${esc(t('bench.clearFault'))}</span></button>
      <div class="console-flow"><span class="flow-step is-error">${icon('alert')}${esc(t('out.fault'))}</span><span class="flow-step">${esc(t('bench.flow.arm'))}</span><span class="flow-step">${esc(t('bench.flow.start'))}</span></div>`;
  }
  if (session.output === 'running') {
    return `<button type="button" class="btn btn-stop btn-lg console-primary" data-act="stop" data-focus-key="btn-console-stop">${icon('stop')}<span>${esc(t('bench.stop'))}</span></button>
      <div class="console-flow"><span class="flow-step is-done">${icon('check')}${esc(t('bench.flow.arm'))}</span><span class="flow-step is-done">${icon('check')}${esc(t('bench.flow.start'))}</span><span class="flow-step is-live">${icon('activity')}${esc(t('out.running'))}</span></div>`;
  }
  if (session.output === 'armed') {
    return `<div class="console-actions-row">
        <button type="button" class="btn btn-primary btn-lg console-primary" data-act="start" data-focus-key="btn-console-start">${icon('bolt')}<span>${esc(t('bench.start'))}</span></button>
        <button type="button" class="btn btn-secondary btn-lg" data-act="stop" data-focus-key="btn-console-disarm">${esc(t('bench.disarm'))}</button>
      </div>
      <div class="console-flow"><span class="flow-step is-done">${icon('check')}${esc(t('bench.flow.arm'))}</span><span class="flow-step is-active">${icon('bolt')}${esc(t('bench.flow.start'))}</span></div>`;
  }
  return `<div class="console-actions-row">
      <button type="button" class="btn btn-primary btn-lg console-primary" data-act="arm" data-focus-key="btn-console-arm">${icon('play')}<span>${esc(t('bench.arm'))}</span></button>
      <button type="button" class="btn btn-secondary btn-lg" disabled title="${esc(t('bench.armFirst'))}">${icon('bolt')}<span>${esc(t('bench.start'))}</span></button>
    </div>
    <div class="console-flow"><span class="flow-step is-active">${icon('play')}${esc(t('bench.flow.arm'))}</span><span class="flow-step">${esc(t('bench.flow.start'))}</span></div>`;
}

export function renderBench(app) {
  const session = app.session;
  const info = outputInfo(session);
  const mode = session.mode;
  const canSwitchMode = session.output === 'disabled' && session.calibration.state === 'idle' && !session.pending && session.planRun?.status !== 'running';
  const targetLocked = session.calibration.state !== 'idle' || session.planRun?.status === 'running';
  const targetLockKey = session.calibration.state !== 'idle' ? 'bench.targetLockedCal' : session.planRun?.status === 'running' ? 'bench.targetLockedPlan' : null;
  const lim = session._modesTargetLimits ? session._modesTargetLimits() : { iq: 0.6, speed: 12 };
  const stateHint = session.output === 'disabled' ? 'bench.armHint'
    : session.output === 'armed' ? 'bench.armedHint'
      : session.output === 'running' ? 'bench.runningHint'
        : 'bench.faultBlocked';
  const env = [
    { labelKey: 'bench.iqLimit', value: `${fmtNum(lim.iq, { decimals: 2 })} A` },
    { labelKey: 'bench.speedLimit', value: `${fmtNum(lim.speed, { decimals: 1 })} rad/s` },
    { labelKey: 'bench.lease', value: `${fmtNum((session.config.commandLeaseUs ?? 100000) / 1000, { decimals: 0 })} ms` },
  ];
  return `
    <div class="view bench-view" data-view="bench">
      <div class="stage-grid bench-grid">
        <aside class="console deck bench-console" aria-label="${esc(t('bench.eyebrow'))}">
          <div class="console-head">
            <div class="console-head-top">
              <span class="eyebrow eyebrow--deck">${esc(t('bench.eyebrow'))}</span>
              <span class="tag tag--deck">${esc(t('common.mock'))}</span>
            </div>
            <div class="console-title-row">
              <div>
                <h2 class="console-title">${esc(t(`bench.mode.${mode}`))} <span class="console-title-cn">${esc(t(`mode.${mode}`))}</span></h2>
                <div class="console-sub">${esc(t(`mode.${mode}.sub`))}</div>
              </div>
              <span class="state console-state" data-tone="${info.tone}"><i class="led"></i>${esc(info.label)}</span>
            </div>
          </div>

          <div class="console-scroll">
            <section class="console-section">
              <div class="section-head">
                <span class="eyebrow eyebrow--deck">${esc(t('bench.modeEyebrow'))}</span>
                ${!canSwitchMode ? `<span class="section-note">${esc(t('bench.modeLocked'))}</span>` : `<span class="section-note">${esc(t('bench.mode.velocity'))} · ${esc(t('bench.mode.position'))}</span>`}
              </div>
              <div class="mode-grid" role="group" aria-label="${esc(t('bench.modeEyebrow'))}">
                ${MODE_IDS.map((m) => `
                  <button type="button" class="mode-tile ${m === mode ? 'is-active' : ''}" data-act="set-mode" data-mode="${m}" data-focus-key="mode-${m}" aria-pressed="${m === mode}" ${canSwitchMode ? '' : 'disabled'} title="${!canSwitchMode ? esc(t('bench.modeLocked')) : esc(t(`mode.${m}.sub`))}">
                    <span class="mode-icon" aria-hidden="true">${icon(MODE_ICON[m])}</span>
                    <span class="mode-text"><b>${esc(t(`mode.${m}`))}</b><small>${esc(t(`bench.mode.${m}`))}</small></span>
                    ${m === mode ? `<span class="mode-check">${icon('check')}</span>` : ''}
                  </button>`).join('')}
              </div>
            </section>

            <section class="console-section target-section">
              <div class="section-head">
                <span class="eyebrow eyebrow--deck">${esc(t('bench.targetEyebrow'))}</span>
                <span class="section-note">${esc(t(session.output === 'running' ? 'bench.liveSetpoint' : 'bench.staged'))}</span>
              </div>
              ${targetLockKey ? `<div class="console-inline-note">${icon('lock')}<span>${esc(t(targetLockKey))}</span></div>` : ''}
              <div class="target-box ${targetLocked ? 'is-locked' : ''}">
                ${targetSection(session, targetLocked)}
              </div>
            </section>

            <section class="console-section">
              <div class="section-head">
                <span class="eyebrow eyebrow--deck">${esc(t('bench.envelope'))}</span>
                <button type="button" class="console-link" data-act="nav" data-view="tune" data-focus-key="bench-open-tune">${esc(t('tune.title'))} ${icon('arrowRight')}</button>
              </div>
              <div class="envelope-row">
                ${env.map((cell) => `<div class="envelope-cell"><span class="envelope-label">${esc(t(cell.labelKey))}</span><span class="envelope-value mono">${esc(cell.value)}</span></div>`).join('')}
              </div>
              <div class="shaft-row">
                <span class="envelope-label">${esc(t('bench.shaft'))}</span>
                <span class="envelope-value">${esc(t('bench.shaftValue'))}</span>
                <span class="shaft-tag">${esc(t('common.mock'))}</span>
              </div>
            </section>

            ${faultBlock(session)}
            <p class="console-note">${esc(t(stateHint))}</p>
          </div>

          <div class="console-foot">
            ${actionsMarkup(session, info)}
            <p class="console-foot-note">${icon('lock')}<span>${esc(t('bench.stopTitle'))}</span></p>
          </div>
        </aside>

        <section class="bench-right">
          <section class="readout-band" data-readout-band aria-label="${esc(t('readout.eyebrow'))}">
            ${readoutBandInner(session)}
          </section>
          <section class="scope-card" data-scope-card aria-label="${esc(t('scope.live'))}">
            <div class="scope-host" data-scope-host="live"></div>
          </section>
          ${annotationMarkup(app)}
        </section>
      </div>
    </div>`;
}
