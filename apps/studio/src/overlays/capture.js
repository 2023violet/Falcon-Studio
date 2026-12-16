import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum } from '../core/format.js';

export function renderCapture(app, { run, capture }) {
  const example = Boolean(run?.example);
  return `
    <div class="overlay-backdrop" data-dismiss="overlay"></div>
    <aside class="sheet capture-sheet" role="dialog" aria-modal="true" aria-labelledby="capture-title" tabindex="-1" data-overlay-panel>
      <div class="sheet-head">
        <div class="sheet-brand"><span class="capture-glyph" aria-hidden="true">${icon('capture')}</span><div><span class="eyebrow">${esc(t('cap.eyebrow'))}</span><h2 id="capture-title" class="sheet-title">${esc(t('cap.title'))} · ${esc(t('rec.captureName', { n: capture.n }))}</h2><p class="sheet-sub">${esc(t('cap.sub'))}</p></div></div>
        <div class="capture-head-tags"><span class="tag tag--cobalt">${icon('lock')}${esc(t('cap.readOnly'))}</span><button type="button" class="btn btn-ghost btn-icon" data-act="capture-close" data-focus-key="capture-close" aria-label="${esc(t('cap.close'))}">${icon('close')}</button></div>
      </div>
      <div class="sheet-body capture-body">
        <div class="capture-meta-strip">
          <div><span class="eyebrow">${esc(t('rec.runSelected'))}</span><span class="mono">${esc(run?.id ?? '—')}</span></div>
          <div><span class="eyebrow">${esc(t('rec.fact.source'))}</span><span class="mono">${esc(example ? 'Mock archive' : 'Mock')}</span></div>
          <div><span class="eyebrow">${esc(t('rec.captures'))}</span><span class="mono">${esc(t('cap.meta', { from: fmtNum(capture.from, { decimals: 2 }), to: fmtNum(capture.to, { decimals: 2 }), samples: capture.samples?.length ?? 0, rate: capture.sampleRate ?? 100 }))}</span></div>
          <div><span class="eyebrow">GAPS</span><span class="mono">${capture.gapCount ? esc(t('rec.captureGaps', { n: capture.gapCount })) : '0'}</span></div>
        </div>
        <div class="capture-note">${icon('info')}<span>${esc(t('cap.mockNote'))}</span></div>
        <section class="scope-card capture-scope-card" data-scope-card aria-label="${esc(t('scope.capture'))}">
          <div class="scope-host" data-scope-host="capture" data-run-id="${esc(run?.id ?? '')}" data-capture-id="${esc(capture.id)}"></div>
        </section>
        <p class="capture-foot-note">${esc(t('cap.axisNote'))}</p>
      </div>
      <div class="sheet-foot capture-foot">
        <span class="falcon-foot-text">${icon('lock')}<span>${esc(t('cap.readOnly'))}</span></span>
        <div class="capture-foot-actions">
          <button type="button" class="btn btn-secondary" data-act="export-capture" data-run="${esc(run?.id ?? '')}" data-capture="${esc(capture.id)}" data-focus-key="capture-export" ${example ? `disabled title="${esc(t('rec.exportExampleDisabled'))}"` : ''}>${icon('download')}<span>${esc(t('cap.exportCsv'))}</span></button>
          <button type="button" class="btn btn-ghost" data-act="capture-close" data-focus-key="capture-close-foot">${esc(t('cap.close'))}</button>
        </div>
      </div>
    </aside>`;
}
