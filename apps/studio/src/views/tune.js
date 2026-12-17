import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum, fmtChangeValue, clamp } from '../core/format.js';
import { annotationMarkup, outputInfo } from '../ui/parts.js';
import { deriveLoopGains, equivalentBandwidthHz, MOCK_PLANT } from '../session/sim.js';

const LOOPS = ['current', 'velocity', 'position'];
const LOOP_ICON = { current: 'bolt', velocity: 'gauge', position: 'target' };

function effectiveBw(session) {
  return session.drafts.has(108) ? session.drafts.get(108) : session.read(108) ?? 0;
}

function effectiveCurrentBw(session) {
  return session.drafts.has(104) ? session.drafts.get(104) : session.read(104) ?? 150;
}

function fieldInput(session, id, { value, min, max, step = 'any', unit = '', focusKey = `tune-${id}`, disabled = false, labelKey, scale = 1, decimals = 0 }) {
  const shown = fmtNum(Number(value) / scale, { decimals });
  // min/max/step are authored in the displayed unit (e.g. ms for commandLeaseUs); only the stored value is scaled.
  const shownMin = min ?? null;
  const shownMax = max ?? null;
  return `<label class="field">
    <span class="field-label">${esc(t(labelKey ?? `tune.${id}`))}${unit ? ` <span class="mono">${esc(unit)}</span>` : ''}</span>
    <input class="input input--num" type="number" step="${step}" ${shownMin != null ? `min="${shownMin}"` : ''} ${shownMax != null ? `max="${shownMax}"` : ''} value="${esc(shown)}" data-change="tune-num" data-id="${id}" data-scale="${scale}" data-focus-key="${esc(focusKey)}" ${disabled ? 'disabled' : ''}>
  </label>`;
}

function readGain(labelKey, value, unit, decimals = 3) {
  return `<div class="gain-cell">
    <span class="gain-label">${esc(t(labelKey))}</span>
    <span class="gain-value mono">${esc(fmtNum(value, { decimals, sci: value != null && Math.abs(value) < 0.01 && value !== 0 }))}<span class="gain-unit">${esc(unit)}</span></span>
  </div>`;
}

function envelopeFields(session, loop, locked) {
  const ids = loop === 'current' ? [68, 73, 74] : [72, 73, 68, 74];
  const meta = {
    68: { labelKey: 'tune.currentLimit', unit: 'A', step: 0.05 },
    72: { labelKey: 'tune.velocityLimit', unit: 'rad/s', step: 0.5 },
    73: { labelKey: 'tune.iqLimit', unit: 'A', step: 0.01 },
    74: { labelKey: 'tune.lease', unit: 'ms', step: 10, min: 2.5, max: 500, scale: 1000, decimals: 1 },
  };
  return `<div class="env-grid">
    ${ids.map((id) => fieldInput(session, id, { value: session.drafts.has(id) ? session.drafts.get(id) : session.read(id), ...meta[id], disabled: locked })).join('')}
  </div>`;
}

function modelContext(session) {
  const cells = [
    { labelKey: 'tune.modelJ', value: fmtNum(session.read(85), { decimals: 3, sci: true }), unit: 'kg·m²' },
    { labelKey: 'tune.modelB', value: fmtNum(session.read(86), { decimals: 2, sci: true }), unit: 'N·m·s/rad' },
    { labelKey: 'tune.modelKt', value: fmtNum(session.read(84), { decimals: 4 }), unit: 'N·m/A' },
    { labelKey: 'tune.modelRs', value: fmtNum(session.read(80), { decimals: 2 }), unit: 'Ω' },
    { labelKey: 'tune.modelLd', value: fmtNum((session.read(81) ?? 0) * 1000, { decimals: 2 }), unit: 'mH' },
    { labelKey: 'tune.modelLq', value: fmtNum((session.read(82) ?? 0) * 1000, { decimals: 2 }), unit: 'mH' },
  ];
  return `<div class="model-grid">
    ${cells.map((c) => `<div class="model-cell"><span class="model-label">${esc(t(c.labelKey))}</span><span class="model-value mono">${esc(c.value)} <small>${esc(c.unit)}</small></span></div>`).join('')}
  </div>
  <p class="hint model-note">${esc(t('tune.modelNote'))}</p>`;
}

function loopControls(app, loop, locked, editLocked = locked) {
  const session = app.session;
  const base = session.drafts.has(104) ? session.drafts.get(104) : session.read(104) ?? 150;
  if (loop === 'current') {
    const derived = deriveLoopGains({ currentBandwidthHz: base, velocityBandwidthHz: effectiveBw(session), plant: MOCK_PLANT });
    const gainOf = (id) => {
      if (session.drafts.has(id)) return session.drafts.get(id);
      if (id === 64) return derived.currentKpD;
      if (id === 65) return derived.currentKpQ;
      if (id === 66 || id === 67) return derived.currentKi;
      return session.read(id);
    };
    return `
      <p class="loop-desc">${esc(t('tune.currentDesc', { hz: fmtNum(base, { decimals: 0 }) }))}</p>
      <div class="bw-block">
        <div class="bw-head">
          <span class="field-label">${esc(t('tune.currentBandwidth'))}</span>
          <span class="bw-readout mono"><span data-tune-bw-out="current">${esc(fmtNum(base, { decimals: 0 }))}</span> Hz</span>
        </div>
        <input class="fader" type="range" min="10" max="235" step="1" value="${clamp(base, 10, 235)}" style="--pct:${clamp(((base - 10) / 225) * 100, 0, 100)}%" data-input="tune-bandwidth" data-change="tune-bandwidth" data-mode="current" data-focus-key="tune-bw-current" ${editLocked ? 'disabled' : ''} aria-label="${esc(t('tune.currentBandwidth'))}">
        <div class="fader-ticks" aria-hidden="true"><span>10</span><span>80</span><span>150</span><span>235</span></div>
      </div>
      <div class="gain-grid gain-grid--two">
        ${readGain('tune.currentKpD', gainOf(64), 'V/A', 3)}
        ${readGain('tune.currentKpQ', gainOf(65), 'V/A', 3)}
        ${readGain('tune.currentKiD', gainOf(66), 'V/(A·s)', 1)}
        ${readGain('tune.currentKiQ', gainOf(67), 'V/(A·s)', 1)}
      </div>
      <p class="hint">${esc(t('tune.currentGainNote'))}</p>`;
  }
  const auto = effectiveBw(session) > 0;
  const bw = effectiveBw(session);
  const eq = equivalentBandwidthHz({ velocityKp: session.drafts.has(69) ? session.drafts.get(69) : session.read(69) ?? 0, plant: MOCK_PLANT });
  const gains = auto
    ? deriveLoopGains({ currentBandwidthHz: base, velocityBandwidthHz: bw, plant: MOCK_PLANT })
    : {
        velocityKp: session.drafts.has(69) ? session.drafts.get(69) : session.read(69),
        velocityKi: session.drafts.has(70) ? session.drafts.get(70) : session.read(70),
        positionKp: session.drafts.has(71) ? session.drafts.get(71) : session.read(71),
      };
  const gear = session.drafts.has(69) ? session.drafts.get(69) : session.read(69);
  const gearKi = session.drafts.has(70) ? session.drafts.get(70) : session.read(70);
  const pos = session.drafts.has(71) ? session.drafts.get(71) : session.read(71);
  const modeToggle = `
    <div class="tune-mode-row">
      <div class="seg seg--deck" role="group" aria-label="${esc(t('tune.title'))}">
        <button type="button" data-act="tune-mode-auto" aria-pressed="${auto}" data-focus-key="tune-mode-auto" ${locked ? 'disabled' : ''}>${icon('spark')}<span>${esc(t('tune.autoMode'))}</span></button>
        <button type="button" data-act="tune-mode-manual" aria-pressed="${!auto}" data-focus-key="tune-mode-manual" ${locked ? 'disabled' : ''}>${icon('sliders')}<span>${esc(t('tune.manualMode'))}</span></button>
      </div>
    </div>`;
  let body = '';
  if (auto) {
    body = `
      <div class="bw-block">
        <div class="bw-head">
          <span class="field-label">${esc(t('tune.velocityBandwidth'))}</span>
          <span class="bw-readout mono"><span data-tune-bw-out="velocity">${esc(fmtNum(bw, { decimals: 0 }))}</span> Hz</span>
        </div>
        <input class="fader" type="range" min="10" max="100" step="1" value="${clamp(bw, 10, 100)}" style="--pct:${clamp(((bw - 10) / 90) * 100, 0, 100)}%" data-input="tune-bandwidth" data-change="tune-bandwidth" data-mode="velocity" data-focus-key="tune-bw-velocity" ${editLocked ? 'disabled' : ''} aria-label="${esc(t('tune.velocityBandwidth'))}">
        <div class="fader-ticks" aria-hidden="true"><span>10</span><span>30</span><span>60</span><span>80</span><span>100</span></div>
      </div>
      <div class="gain-grid gain-grid--three">
        ${readGain('tune.kp', gains.velocityKp, 'A/(rad/s)', 4)}
        ${readGain('tune.ki', gains.velocityKi, 'A/rad', 3)}
        ${readGain('tune.posKp', gains.positionKp, '1/s', 3)}
      </div>
      <p class="hint">${esc(t('tune.autoBandwidthNote'))}</p>`;
  } else {
    body = `
      <div class="bw-block bw-block--manual">
        <div class="bw-head">
          <span class="field-label">${esc(t('tune.velocityBandwidth'))}</span>
          <span class="bw-readout mono">0 Hz</span>
        </div>
        <div class="manual-equiv">${icon('info')}<span>${esc(t('tune.manualEquivalent', { hz: fmtNum(eq, { decimals: 1 }) }))}</span></div>
        <p class="hint">${esc(t('tune.manualBandwidthNote'))}</p>
      </div>
      <div class="gain-input-grid">
        ${fieldInput(session, 69, { value: gear, min: 0, max: 1000, step: 'any', unit: 'A/(rad/s)', disabled: editLocked, labelKey: 'tune.kp', decimals: 4 })}
        ${fieldInput(session, 70, { value: gearKi, min: 0, max: 100000, step: 'any', unit: 'A/rad', disabled: editLocked, labelKey: 'tune.ki', decimals: 3 })}
        ${fieldInput(session, 71, { value: pos, min: 0, max: 1000, step: 'any', unit: '1/s', disabled: editLocked, labelKey: 'tune.posKp', decimals: 3 })}
      </div>
      ${loop === 'position' ? `<p class="hint">${esc(t('tune.positionOnlyAuto'))}</p>` : ''}`;
  }
  return `
    <p class="loop-desc">${esc(t(loop === 'velocity' ? 'tune.velocityDesc' : 'tune.positionDesc'))}</p>
    ${modeToggle}
    ${body}
    ${loop === 'current' ? '' : `<div class="rule-card"><span class="rule-dot"></span><span>${esc(t('tune.rule'))}</span></div>`}`;
}

function tuneLock(session) {
  const effective = session.effectiveOutput;
  if (effective === 'fault') return { titleKey: 'tune.lock.faultTitle', bodyKey: 'tune.lock.faultBody' };
  if (session.calibration.state !== 'idle') return { titleKey: 'tune.lock.calTitle', bodyKey: 'tune.lock.calBody' };
  if (session.planRun?.status === 'running') return { titleKey: 'tune.lock.planTitle', bodyKey: 'tune.lock.planBody' };
  if (session.output !== 'disabled') return { titleKey: 'tune.lock.outputTitle', bodyKey: 'tune.lock.outputBody' };
  if (session.pending) return { titleKey: 'tune.lock.pendingTitle', bodyKey: 'tune.lock.pendingBody' };
  return null;
}

function commitPanel(app) {
  const session = app.session;
  const changes = session.getChanges();
  const lock = tuneLock(session);
  const locked = !!lock;
  const lockedTitle = lock ? t(lock.titleKey) : '';
  const lockedBody = lock ? t(lock.bodyKey) : '';
  const unsaved = session.tuningUnsaved || session.calUnsaved;
  const applyDisabled = locked || changes.length === 0;
  const saveDisabled = locked || session.drafts.size > 0 || !unsaved;
  const active = session.effectiveOutput;
  let stateLine = '';
  if (locked) stateLine = `<span class="review-state review-state--lock">${icon('lock')}<span>${esc(lockedBody)}</span></span>`;
  else if (session.drafts.size > 0) stateLine = `<span class="review-state">${esc(t('tune.reviewDirtyDrafts', { n: session.drafts.size }))}</span>`;
  else if (unsaved) stateLine = `<span class="review-state review-state--warn">${icon('info')}<span>${esc(session.tuningUnsaved ? t('tune.unsavedRam') : t('cal.unsaved'))}</span></span>`;
  else stateLine = `<span class="review-state">${esc(t('tune.storeSeq', { seq: session.saveSeq }))}</span>`;
  const reviewTag = changes.length
    ? `<span class="tag tag--ember">${esc(t('tune.drafts', { n: changes.length }))}</span>`
    : unsaved
      ? `<span class="tag tag--amber">${esc(session.tuningUnsaved ? t('tune.unsaved') : t('cal.unsaved'))}</span>`
      : `<span class="tag">${esc(t('tune.noDrafts'))}</span>`;
  const emptyText = locked ? lockedBody : unsaved ? t('tune.reviewUnsavedNoDrafts') : t('tune.reviewNoChanges');
  return `
    <section class="review-card" aria-label="${esc(t('tune.commit'))}">
      <div class="review-head">
        <div>
          <h3 class="review-title">${esc(t('tune.commit'))}</h3>
          <p class="review-sub">${esc(t('tune.commitSub'))}</p>
        </div>
        <div class="review-tags">${reviewTag}</div>
      </div>
      ${locked ? `<div class="review-lock" role="status">${icon('lock')}<div><b>${esc(lockedTitle)}</b><span>${esc(lockedBody)}</span></div>${active === 'running' || session.calibration.state !== 'idle' || session.planRun?.status === 'running' ? `<button type="button" class="btn btn-stop btn-sm" data-act="stop">${icon('stop')}<span>${esc(t('tune.stopToApply'))}</span></button>` : active === 'fault' ? `<button type="button" class="btn btn-secondary btn-sm" data-act="clear-fault">${icon('refresh')}<span>${esc(t('bench.clearFault'))}</span></button>` : ''}</div>` : ''}
      <div class="review-diff">
        ${changes.length === 0 ? `<div class="review-empty">${icon('sliders')}<p>${esc(emptyText)}</p></div>` : `
          <div class="diff-list">
            ${changes.map((c) => {
              const unit = c.param.unitText || '';
              return `<div class="diff-row">
                <span class="diff-id mono">#${String(c.id).padStart(3, '0')}</span>
                <span class="diff-name mono">${esc(c.param.name)}</span>
                <span class="diff-tag">${c.explicit ? esc(t('tune.previewTag')) : esc(t('tune.derivedTag'))}</span>
                <span class="diff-value mono"><span class="diff-from">${esc(fmtChangeValue(c.param, c.from))}</span>${icon('arrowRight')}<b>${esc(fmtChangeValue(c.param, c.to))}</b> <small>${esc(unit)}</small></span>
              </div>`;
            }).join('')}
          </div>`}
      </div>
      ${stateLine}
      <div class="review-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-act="tune-discard" data-focus-key="tune-discard" ${changes.length === 0 ? 'disabled' : ''}>${esc(t('tune.revert'))}</button>
        <span class="review-spacer"></span>
        <button type="button" class="btn ${!changes.length && !saveDisabled ? 'btn-primary' : 'btn-secondary'}" data-act="tune-save" data-focus-key="tune-save" ${saveDisabled ? 'disabled' : ''} title="${esc(session.drafts.size > 0 ? t('tune.saveBlockedDrafts') : locked ? t('tune.saveBlocked') : '')}">${icon('download')}<span>${esc(t('tune.save'))}</span></button>
        <button type="button" class="btn ${changes.length ? 'btn-primary' : 'btn-secondary'}" data-act="tune-apply" data-focus-key="tune-apply" ${applyDisabled ? 'disabled' : ''} title="${esc(locked ? t('tune.applyBlocked') : '')}">${icon('check')}<span>${esc(t('tune.apply'))}</span></button>
      </div>
    </section>`;
}

export function renderTune(app) {
  const session = app.session;
  const mode = session.mode;
  const activeLoop = LOOPS.includes(mode) ? mode : null;
  const lock = tuneLock(session);
  const locked = !!lock;
  // While output is armed/running, local drafting is safe and remains open:
  // Apply/Save are blocked, but existing drafts stay visible and can be prepared.
  const editLocked = locked && lock.titleKey !== 'tune.lock.outputTitle';
  const info = outputInfo(session);
  return `
    <div class="view tune-view" data-view="tune">
      <div class="stage-grid tune-grid">
        <aside class="console deck tune-console" aria-label="${esc(t('tune.eyebrow'))}">
          <div class="console-head">
            <div class="console-title-row">
              <div>
                <h2 class="console-title console-title--cn">${esc(t('tune.title'))}</h2>
                <div class="console-sub">${esc(t('tune.schema', { commit: 'f528d65' }))}</div>
              </div>
              <div class="console-head-status">
                <span class="state" data-tone="${info.tone}"><i class="led"></i>${esc(info.label)}</span>
                <span class="tag tag--deck">${esc(t('common.mock'))}</span>
              </div>
            </div>
            <div class="tune-tabs" role="tablist" aria-label="${esc(t('tune.title'))}">
              ${LOOPS.map((m) => `<button type="button" role="tab" aria-selected="${activeLoop === m}" class="tune-tab ${activeLoop === m ? 'is-active' : ''}" data-act="tune-tab" data-mode="${m}" data-focus-key="tune-tab-${m}" ${locked ? 'disabled' : ''} title="${locked ? esc(t('tune.tabLocked')) : ''}">${icon(LOOP_ICON[m])}<span>${esc(t(`tune.tab.${m}`))}</span></button>`).join('')}
              <button type="button" class="tune-ledger-link" data-act="open-ledger" data-focus-key="tune-open-ledger">${icon('list')}<span>${esc(t('tune.ledgerLink'))}</span>${icon('arrowUpRight')}</button>
            </div>
          </div>
          <div class="console-scroll">
            ${locked ? `<div class="console-inline-note console-inline-note--warn">${icon('lock')}<span>${esc(t(lock.bodyKey))}</span></div>` : ''}
            ${activeLoop == null ? `
              <div class="tune-empty-loop">
                <div class="tune-empty-mark" aria-hidden="true">${icon('wave')}</div>
                <p>${esc(t('tune.emptyLoop'))}</p>
                <p class="hint">${esc(t('tune.emptyLoopBody'))}</p>
                <button type="button" class="btn btn-secondary btn-sm" data-act="tune-tab" data-mode="current" ${locked ? 'disabled' : ''}>${icon('bolt')}<span>${esc(t('tune.goCurrent'))}</span></button>
              </div>` : `
              <div class="tune-loop-body" role="tabpanel">
                ${loopControls(app, activeLoop, locked, editLocked)}
              </div>
              <section class="console-section">
                <div class="section-head"><span class="eyebrow eyebrow--deck">${esc(t('tune.envelope'))}</span></div>
                ${envelopeFields(session, activeLoop, editLocked)}
              </section>
              <section class="console-section">
                <div class="section-head"><span class="eyebrow eyebrow--deck">${esc(t('tune.model'))}</span></div>
                ${modelContext(session)}
              </section>`}
          </div>
        </aside>

        <section class="tune-right">
          <section class="scope-card" data-scope-card aria-label="${esc(t('scope.live'))}">
            <div class="scope-host" data-scope-host="live"></div>
          </section>
          ${annotationMarkup(app)}
          ${commitPanel(app)}
        </section>
      </div>
    </div>`;
}
