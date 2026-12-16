import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum } from '../core/format.js';

const ANSWER_KEYS = { why: 'falcon.answerWhy', next: 'falcon.answerNext', prev: 'falcon.answerPrev', fallback: 'falcon.answerFallback' };

export function falconAnswerFor(input) {
  const q = String(input ?? '').trim().toLowerCase();
  if (!q) return 'fallback';
  if (/纹波|波动|抖动|ripple|why|why important/.test(q)) return 'why';
  if (/下一步|接下来|next|what next|建议/.test(q)) return 'next';
  if (/基线|对比|差异|区别|prev|baseline|compare/.test(q)) return 'prev';
  return 'fallback';
}

export function renderFalcon(app) {
  const session = app.session;
  const obs = session.observation;
  const busyCal = session.calibration.state !== 'idle';
  const planRunning = session.planRun?.status === 'running';
  const rate = 100;
  let observationHtml = '';
  if (busyCal) {
    observationHtml = `<div class="falcon-obs falcon-obs--busy"><div class="falcon-obs-mark">${icon('gauge')}</div><div><div class="falcon-obs-title">${esc(t('falcon.busyTitle'))}</div><p>${esc(t('falcon.busyBody'))}</p></div></div>`;
  } else if (planRunning) {
    observationHtml = `<div class="falcon-obs falcon-obs--busy"><div class="falcon-obs-mark">${icon('sliders')}</div><div><div class="falcon-obs-title">${esc(t('plan.executing'))}</div><p>${esc(t('note.planRunning'))}</p></div></div>`;
  } else if (obs) {
    const bad = obs.severity === 'bad';
    observationHtml = `
      <div class="falcon-obs ${bad ? 'falcon-obs--bad' : 'falcon-obs--ok'}">
        <div class="falcon-obs-top">
          <span class="eyebrow ${bad ? 'eyebrow--ember' : ''}">${esc(t('falcon.observe'))}</span>
          <span class="falcon-obs-state">${icon(bad ? 'alert' : 'checkCircle')}<span>${esc(bad ? t('falcon.rippleBadTitle') : t('falcon.rippleGoodTitle'))}</span></span>
        </div>
        <h3 class="falcon-obs-title">${esc(t(bad ? 'falcon.rippleBadTitle' : 'falcon.rippleGoodTitle'))}</h3>
        <p class="falcon-obs-body">${esc(t(bad ? 'falcon.rippleBadBody' : 'falcon.rippleGoodBody', {
          speed: fmtNum(obs.speed, { decimals: 2 }),
          rms: fmtNum(obs.sigma, { decimals: 2 }),
          pct: obs.pct == null ? '—' : fmtNum(obs.pct, { decimals: 1 }),
          limit: fmtNum(obs.band, { decimals: 2 }),
        }))}</p>
        <div class="falcon-obs-metrics">
          <div><span class="eyebrow">${esc(t('falcon.evidence'))}</span><span class="mono">${esc(t('falcon.evidenceWindow', { from: fmtNum(obs.from, { decimals: 1 }), to: fmtNum(obs.to, { decimals: 1 }), samples: obs.samples, rate }))}</span></div>
          <div><span class="eyebrow">${esc(t('falcon.reviewBand'))}</span><span class="mono">${esc(t('falcon.reviewBandValue'))} · ${esc(fmtNum(obs.band, { decimals: 2 }))} rad/s</span></div>
        </div>
        <div class="falcon-obs-foot">${icon('info')}<span>${esc(t('falcon.mockNote'))}</span></div>
        <div class="falcon-evidence-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-act="falcon-evidence">${icon('history')}<span>${esc(t('falcon.reviewObservation'))}</span></button>
        </div>
      </div>
      ${bad ? `<div class="falcon-plan-card">
        <div class="falcon-plan-head">
          <div>
            <span class="eyebrow eyebrow--ember">${esc(t('falcon.suggest'))}</span>
            <h3>${esc(t('falcon.planName'))}</h3>
          </div>
          <span class="tag tag--ember">P-014</span>
        </div>
        <p>${esc(t('falcon.planSummary'))}</p>
        <div class="falcon-plan-tags"><span class="tag tag--deck">${esc(t('falcon.planTags'))}</span><span class="tag tag--deck">${esc(t('plan.noSave'))}</span></div>
        <div class="falcon-plan-actions">
          <button type="button" class="btn btn-primary" data-act="open-plan" data-focus-key="falcon-open-plan">${icon('sliders')}<span>${esc(t('falcon.reviewPlan'))}</span></button>
          <span class="falcon-analyze-only">${icon('lock')}<span>${esc(t('falcon.analyzeOnly'))}</span></span>
        </div>
      </div>` : `<div class="falcon-good-note">${icon('info')}<span>${esc(t('falcon.analyzeOnly'))} · ${esc(t('falcon.mockNote'))}</span></div>`}
    `;
  } else if (session.effectiveOutput === 'running') {
    observationHtml = `<div class="falcon-obs falcon-obs--busy"><div class="falcon-obs-mark">${icon('activity')}</div><div><div class="falcon-obs-title">${esc(t('note.reading'))}</div><p>${esc(t('falcon.noMotionBody'))}</p></div></div>`;
  } else {
    observationHtml = `<div class="falcon-obs falcon-obs--empty"><div class="falcon-obs-mark">${icon('wave')}</div><div><div class="falcon-obs-title">${esc(t('falcon.noMotionTitle'))}</div><p>${esc(t('falcon.noMotionBody'))}</p></div></div>`;
  }
  const answer = app.ui.falconAnswer;
  const answerHtml = answer ? `
    <div class="falcon-answer" role="status">
      <div class="falcon-answer-head"><span class="eyebrow">${esc(t(`falcon.answer${answer === 'why' ? 'Why' : answer === 'next' ? 'Next' : answer === 'prev' ? 'Prev' : 'Fallback'}Title`))}</span><span class="tag tag--cobalt">${esc(t('falcon.scriptedTag'))}</span></div>
      <p>${esc(t(ANSWER_KEYS[answer]))}</p>
      ${answer === 'next' ? `<button type="button" class="btn btn-secondary btn-sm" data-act="open-plan">${icon('sliders')}<span>${esc(t('falcon.reviewPlan'))}</span></button>` : ''}
      <div class="falcon-answer-foot">${esc(t('falcon.answerSource'))} · ${esc(t('falcon.noModel'))}</div>
    </div>` : '';
  return `
    <div class="overlay-backdrop" data-dismiss="overlay"></div>
    <aside class="sheet falcon-sheet" role="dialog" aria-modal="true" aria-labelledby="falcon-title" tabindex="-1" data-overlay-panel>
      <div class="sheet-head">
        <div class="sheet-brand"><span class="falcon-glyph" aria-hidden="true">${icon('spark')}</span><div><span class="eyebrow eyebrow--ember">${esc(t('falcon.eyebrow'))}</span><h2 id="falcon-title" class="sheet-title">${esc(t('falcon.title'))}</h2></div></div>
        <button type="button" class="btn btn-ghost btn-icon" data-act="close-overlay" data-focus-key="falcon-close" aria-label="${esc(t('common.close'))}">${icon('close')}</button>
      </div>
      <div class="sheet-body falcon-body">
        <div class="falcon-context"><span class="state" data-tone="${obs ? (obs.severity === 'bad' ? 'ember' : 'ok') : 'neutral'}"><i class="led"></i>${esc(t('falcon.context', { gen: session.connection.generation, count: 3 }))}</span><span class="tag tag--cobalt">${esc(t('falcon.previewTag'))}</span></div>
        <p class="falcon-sub">${esc(t('falcon.sub'))}</p>
        ${observationHtml}
        <section class="falcon-ask" aria-label="${esc(t('falcon.ask'))}">
          <div class="falcon-ask-head"><span class="eyebrow">${esc(t('falcon.ask'))}</span><span class="falcon-scripted-note">${esc(t('falcon.askHint'))}</span></div>
          <div class="falcon-prompts">
            <button type="button" class="prompt-chip" data-act="falcon-prompt" data-answer="why" data-focus-key="falcon-prompt-why">${esc(t('falcon.promptWhy'))}</button>
            <button type="button" class="prompt-chip" data-act="falcon-prompt" data-answer="next" data-focus-key="falcon-prompt-next">${esc(t('falcon.promptNext'))}</button>
            <button type="button" class="prompt-chip" data-act="falcon-prompt" data-answer="prev" data-focus-key="falcon-prompt-prev">${esc(t('falcon.promptPrev'))}</button>
          </div>
          <div class="falcon-ask-row">
            <input class="input" type="text" placeholder="${esc(t('falcon.askPlaceholder'))}" value="${esc(app.ui.falconInput ?? '')}" data-input="falcon-input" data-focus-key="falcon-ask" aria-label="${esc(t('falcon.askLabel'))}" autocomplete="off">
            <button type="button" class="btn btn-primary" data-act="falcon-send" data-focus-key="falcon-send">${icon('arrowRight')}<span>${esc(t('falcon.askSend'))}</span></button>
          </div>
          ${answerHtml}
          <p class="falcon-hint">${esc(t('falcon.askHint'))}</p>
        </section>
      </div>
      <div class="sheet-foot falcon-foot">
        <span class="falcon-foot-text">${icon('lock')}<span>${esc(t('falcon.footer'))}</span></span>
      </div>
    </aside>`;
}
