import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum } from '../core/format.js';
import { recordAnnotationSummary } from '../ui/evidence.js';

function cursorText(value, none) {
  return value == null ? none : `${fmtNum(value, { decimals: 2 })} s`;
}

export function renderCapture(app, { run, capture }) {
  const example = Boolean(run?.example);
  const record = app.store?.get(run?.id) ?? null;
  const savedAnn = record?.annotations?.[capture.id] ?? null;
  const cv = app.ui.captureView;
  const draft = cv && cv.runId === run?.id && cv.captureId === capture.id
    ? cv
    : { cursors: savedAnn?.cursors ?? { a: null, b: null }, cursorMode: Boolean(savedAnn?.cursorMode), note: savedAnn?.note ?? '' };
  const a = draft.cursors?.a ?? null;
  const b = draft.cursors?.b ?? null;
  const t1 = cursorText(a, t('cap.notSet'));
  const t2 = cursorText(b, t('cap.notSet'));
  const delta = a != null && b != null ? `${fmtNum(Math.abs(b - a), { decimals: 2 })} s` : t('cap.notSet');
  const summary = record ? recordAnnotationSummary(record, capture.id) : null;
  const live = Boolean(run?.live);
  const archived = !live && !example;
  const hasRecord = Boolean(record);
  const canSave = !example && (live || hasRecord);
  const nextRev = record ? record.revision + 1 : (live ? 2 : 1);
  let stateText;
  let stateTone = 'tag';
  if (example) {
    stateText = t('cap.stateExample');
    stateTone = 'tag tag--cobalt';
  } else if (archived && !hasRecord) {
    stateText = t('rec.evidenceArchivedMissing');
    stateTone = 'tag tag--danger';
  } else if (run?.live && !hasRecord) {
    stateText = t('cap.stateLive');
    stateTone = 'tag tag--amber';
  } else if (summary) {
    stateText = t('cap.stateSaved', { rev: record.revision });
    stateTone = record.status === 'sealed' ? 'tag tag--jade' : 'tag tag--amber';
  } else {
    stateText = t('cap.stateUnsaved', { rev: nextRev });
    stateTone = 'tag tag--amber';
  }
  const sourceLabel = example ? t('rec.sourceExample') : live ? t('rec.sourceLive') : t('rec.sourceArchived');
  const headTag = example
    ? `<span class="tag tag--cobalt">${icon('lock')}${esc(t('cap.readOnly'))}</span>`
    : `<span class="tag tag--cobalt">${icon('lock')}${esc(live ? t('cap.liveTag') : t('cap.localTag'))}</span>`;
  const savedRow = summary
    ? `<div class="capture-saved-row" data-capture-saved-state="saved">
        <span class="eyebrow">${esc(t('cap.savedView'))}</span>
        <span class="mono" data-capture-saved-cursors>${esc(summary.cursors)}</span>
        <span class="capture-saved-note" data-capture-saved-note>${esc(summary.noteText)}</span>
      </div>`
    : `<div class="capture-saved-row" data-capture-saved-state="empty">
        <span class="eyebrow">${esc(t('cap.savedView'))}</span>
        <span class="hint">${esc(example ? t('cap.exampleReadOnly') : run?.live ? t('cap.stateLive') : hasRecord ? t('cap.stateUnsaved', { rev: nextRev }) : t('rec.evidenceArchivedMissing'))}</span>
      </div>`;
  return `
    <div class="overlay-backdrop" data-dismiss="overlay"></div>
    <aside class="sheet capture-sheet" role="dialog" aria-modal="true" aria-labelledby="capture-title" tabindex="-1" data-overlay-panel data-capture-sheet data-capture-id="${esc(capture.id)}">
      <div class="sheet-head">
        <div class="sheet-brand"><span class="capture-glyph" aria-hidden="true">${icon('capture')}</span><div><h2 id="capture-title" class="sheet-title">${esc(t('cap.title'))} · ${esc(t('rec.captureName', { n: capture.n }))}</h2><p class="sheet-sub">${esc(t(example ? 'cap.sub' : 'cap.subEditable'))}</p></div></div>
        <div class="capture-head-tags">${headTag}<button type="button" class="btn btn-ghost btn-icon" data-act="capture-close" data-focus-key="capture-close" aria-label="${esc(t('cap.close'))}">${icon('close')}</button></div>
      </div>
      <div class="sheet-body capture-body">
        <div class="capture-meta-strip">
          <div><span class="eyebrow">${esc(t('cap.run'))}</span><span class="mono">${esc(run?.id ?? '—')}</span></div>
          <div><span class="eyebrow">${esc(t('cap.source'))}</span><span class="mono">${esc(sourceLabel)}</span></div>
          <div><span class="eyebrow">${esc(t('cap.window'))}</span><span class="mono">${esc(t('cap.meta', { from: fmtNum(capture.from, { decimals: 2 }), to: fmtNum(capture.to, { decimals: 2 }), samples: capture.samples?.length ?? 0, rate: capture.sampleRate ?? 100 }))}</span></div>
          <div><span class="eyebrow">${esc(t('cap.gaps'))}</span><span class="mono">${capture.gapCount ? esc(t('rec.captureGaps', { n: capture.gapCount })) : esc(t('cap.noGaps'))}</span></div>
        </div>
        <div class="capture-note">${icon('info')}<span>${esc(t(example ? 'cap.mockNote' : 'cap.mockNote'))}</span></div>
        <section class="scope-card capture-scope-card" data-scope-card aria-label="${esc(t('scope.capture'))}">
          <div class="scope-host" data-scope-host="capture" data-run-id="${esc(run?.id ?? '')}" data-capture-id="${esc(capture.id)}"></div>
        </section>
        <section class="capture-annot" data-capture-annotation aria-labelledby="cap-annot-title">
          <div class="capture-annot-head">
            <div><h3 id="cap-annot-title" class="capture-annot-title">${esc(t('cap.annotationTitle'))}</h3><p class="capture-annot-sub">${esc(t('cap.annotationSub'))}</p></div>
            <span class="${stateTone}" data-capture-state>${esc(stateText)}</span>
          </div>
          <div class="capture-annot-measure" aria-live="polite">
            <div><span class="eyebrow">${esc(t('cap.t1'))}</span><span class="mono" data-capture-t1>${esc(t1)}</span></div>
            <div><span class="eyebrow">${esc(t('cap.t2'))}</span><span class="mono" data-capture-t2>${esc(t2)}</span></div>
            <div><span class="eyebrow">${esc(t('cap.delta'))}</span><span class="mono" data-capture-delta>${esc(delta)}</span></div>
          </div>
          <label class="capture-note-field">
            <span class="eyebrow">${esc(t('cap.noteLabel'))}</span>
            <textarea class="capture-note-input" data-input="capture-note" data-capture-note rows="2" maxlength="240" placeholder="${esc(t('cap.notePlaceholder'))}" ${example ? 'disabled' : ''}>${esc(draft.note ?? '')}</textarea>
            <span class="capture-note-count mono" data-capture-note-count>${esc(t('cap.noteCount', { n: String((draft.note ?? '').length) }))}</span>
          </label>
          ${savedRow}
        </section>
        <p class="capture-foot-note">${esc(t('cap.axisNote'))}</p>
      </div>
      <div class="sheet-foot capture-foot">
        <div class="capture-foot-actions">
          <button type="button" class="btn btn-secondary" data-act="export-capture" data-run="${esc(run?.id ?? '')}" data-capture="${esc(capture.id)}" data-focus-key="capture-export" ${example ? `disabled title="${esc(t('rec.exportExampleDisabled'))}"` : ''}>${icon('download')}<span>${esc(t('cap.exportCsv'))}</span></button>
          <button type="button" class="btn btn-primary" data-act="save-capture-view" data-run="${esc(run?.id ?? '')}" data-capture="${esc(capture.id)}" data-focus-key="capture-save" ${canSave ? '' : `disabled title="${esc(example ? t('cap.exampleReadOnly') : t('rec.evidenceArchivedMissing'))}"`}>${icon('save')}<span>${esc(t('cap.save'))}</span></button>
          <button type="button" class="btn btn-ghost" data-act="capture-close" data-focus-key="capture-close-foot">${esc(t('cap.close'))}</button>
        </div>
      </div>
    </aside>`;
}
