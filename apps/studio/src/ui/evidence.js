import { t, getLang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum, fmtDuration, clockTime, dateLabel } from '../core/format.js';
import { shortHash } from '../core/evidence.js';

/** Shared evidence / local-archive markup. Keeps views free of storage rules. */

export function shortDigest(hash, n = 12) {
  if (!hash || typeof hash !== 'string') return '—';
  return n >= hash.length ? hash : `${hash.slice(0, n)}…`;
}

export function archiveReasonLabel(reason) {
  const key = `rec.archiveReason.${reason}`;
  const value = t(key);
  return value === key ? t('rec.archiveReason.state') : value;
}

export function planStatusLabel(status) {
  if (!status) return '—';
  const map = { done: 'plan.status.done', cancelled: 'plan.status.cancelled', running: 'plan.status.running', setup: 'plan.status.awaiting' };
  const key = map[status];
  if (!key) return String(status);
  const value = t(key);
  return value === key ? String(status) : value;
}

function timeLabel(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return `${dateLabel(d, getLang())} ${clockTime(d)}`;
  } catch {
    return String(value);
  }
}

export function archiveStateLabel(status) {
  return status === 'sealed' ? t('rec.localSealed') : t('rec.localDraft');
}

export function storeModeLabel(store) {
  if (!store) return '—';
  const s = store.summary();
  if (s.unavailable || !s.persistent) return t('rec.storeMode.memory');
  return t('rec.storeMode.browser');
}

/** Warning/notice strip for degraded or invalid storage. Empty when healthy. */
export function storageBannerMarkup(app) {
  if (!app._archiveLoaded || !app.store) {
    return `<div class="evidence-banner" role="status" aria-label="${esc(t('rec.storageBannerAria'))}">${icon('history')}<span>${esc(t('rec.evidenceStoreLoading'))}</span></div>`;
  }
  const sum = app.store.summary();
  const out = [];
  if (sum.unavailable || !sum.persistent) {
    const msg = sum.reason === 'write-failed'
      ? t('rec.storeWriteFailed')
      : sum.reason === 'unavailable'
        ? t('rec.storeUnavailable')
        : t('rec.storeDegraded');
    out.push(`<div class="evidence-banner evidence-banner--warn" role="status" data-storage-warning="memory" aria-label="${esc(t('rec.storageBannerAria'))}">${icon('alert')}<div><b>${esc(t('rec.storeFallbackTitle'))}</b><span>${esc(msg)}</span></div></div>`);
  }
  if (sum.corruptCount > 0) {
    out.push(`<div class="evidence-banner evidence-banner--warn" role="status" data-storage-warning="corrupt" aria-label="${esc(t('rec.storageBannerAria'))}">${icon('alert')}<div><b>${esc(t('rec.storeCorruptTitle', { n: sum.corruptCount }))}</b><span>${esc(t('rec.storeCorrupt', { n: sum.corruptCount }))}</span></div></div>`);
  }
  return out.join('');
}

function actionButton({ act, iconName, label, focus, runId, extraAttrs = '', disabled = false, title = '', cls = 'btn btn-ghost btn-sm' }) {
  return `<button type="button" class="${cls}" data-act="${esc(act)}" data-run="${esc(runId)}" data-focus-key="${esc(focus)}" ${disabled ? `disabled title="${esc(title)}"` : title ? `title="${esc(title)}"` : ''} ${extraAttrs}>${icon(iconName)}<span>${esc(label)}</span></button>`;
}

function historyMarkup(record, runId, variant) {
  const history = record.manifest.record.history ?? [];
  if (!history.length) return '';
  const prefix = variant === 'plan' ? 'plan-local' : 'evidence';
  const buttons = history.map((entry) => {
    const digest = entry.manifestSha256 ?? entry.sealedHash ?? '—';
    const status = entry.status === 'sealed' ? t('rec.localSealed') : t('rec.localDraft');
    const focus = variant === 'plan' ? `plan-local-prev-${entry.revision}` : `evidence-prev-${runId}-${entry.revision}`;
    return `<button type="button" class="evidence-history-btn" data-act="export-prev-manifest" data-run="${esc(runId)}" data-rev="${entry.revision}" data-focus-key="${esc(focus)}" aria-label="${esc(t('rec.evidenceHistoryAria', { rev: entry.revision, digest }))}" title="${esc(t('rec.evidenceActionPrev'))}">
      <span class="mono">${esc(t('rec.evidenceHistoryItem', { rev: entry.revision, status, digest: shortDigest(digest) }))}</span>${icon('download')}
    </button>`;
  }).join('');
  return `<div class="evidence-history" data-evidence-history data-history-count="${history.length}">
    <span class="eyebrow">${esc(t('rec.evidenceHistory'))}</span>
    ${buttons}
  </div>`;
}

function planMethodText(method) {
  if (!method?.methodId) return t('rec.evidenceMethodNone');
  return t('rec.evidenceMethodValue', {
    id: method.methodId,
    version: method.methodVersion,
    dur: fmtNum(method.window?.durationS, { decimals: 0 }),
    steady: fmtNum(method.window?.steadyWindowS, { decimals: 0 }),
  });
}

function planSummary(record) {
  const plan = record.manifest.plan;
  if (!plan?.planId) return t('rec.evidencePlanNone');
  return t('rec.evidencePlanValue', { plan: plan.planId, status: planStatusLabel(plan.status) });
}

function sealedLine(record) {
  if (record.status !== 'sealed') return t('rec.evidenceNotSealed');
  return `${timeLabel(record.sealedAt)} · ${shortDigest(record.sealedHash ?? record.manifest.integrity.manifestSha256, 16)}`;
}

/**
 * Record-page evidence block: manifest identity, boundary, provenance summary,
 * revision history and actions (record) or compact strip (plan result).
 */
export function evidenceBlockMarkup(app, runId, { variant = 'record' } = {}) {
  const run = app.session?.getRun(runId) ?? null;
  const rec = app.store?.get(runId) ?? null;
  const plan = variant === 'plan';
  const keyPrefix = plan ? 'plan-local' : 'evidence';
  const blockAttrs = `data-evidence-block data-evidence-run="${esc(runId)}" data-evidence-variant="${variant}"`;
  const aria = plan ? t('plan.evidence.aria') : t('rec.evidenceTitle');

  if (!app._archiveLoaded || !app.store) {
    return `<section class="evidence-block evidence-block--loading" ${blockAttrs} aria-label="${esc(aria)}">${icon('history')}<p>${esc(t('rec.evidenceStoreLoading'))}</p></section>`;
  }

  if (rec?.example || run?.example) {
    return `<section class="evidence-block evidence-block--muted" ${blockAttrs} data-evidence-example="true" aria-label="${esc(aria)}">
      <div class="evidence-head"><div class="evidence-head-main"><h2 class="evidence-title">${esc(t('rec.evidenceTitle'))}</h2></div><span class="tag">${esc(t('rec.example'))}</span></div>
      <p class="evidence-note">${esc(t('rec.evidenceExample'))}</p>
    </section>`;
  }

  if (!rec) {
    const archivedMissing = run && !run.live && !run.example;
    const canSave = !archivedMissing && Boolean(run || app.session);
    return `<section class="evidence-block evidence-block--empty" ${blockAttrs} data-evidence-pending="true" aria-label="${esc(aria)}">
      <div class="evidence-head">
        <div class="evidence-head-main"><h2 class="evidence-title"><span class="mono">${esc(runId)}</span></h2><span class="eyebrow">${esc(t('rec.evidenceEyebrow'))}</span></div>
        <span class="tag tag--amber">${esc(t('rec.localDraft'))}</span>
      </div>
      <p class="evidence-sub">${esc(archivedMissing ? t('rec.evidenceArchivedMissing') : t('rec.evidenceEmptyDraft'))}</p>
      ${canSave || plan ? `<div class="evidence-empty-row">
        ${canSave ? `<span class="evidence-note">${esc(t('rec.evidenceEmptyLive'))}</span>` : ''}
        ${canSave ? actionButton({ act: 'save-local-snapshot', iconName: 'save', label: t('rec.saveSnapshot'), focus: plan ? 'plan-local-save' : `evidence-save-${runId}`, runId, cls: 'btn btn-primary btn-sm' }) : ''}
        ${plan ? actionButton({ act: 'plan-open-record', iconName: 'history', label: t('plan.evidence.open'), focus: 'plan-evidence-open-record', runId }) : ''}
      </div>` : ''}
    </section>`;
  }

  const m = rec.manifest;
  const manifestHash = m.integrity.manifestSha256;
  const aspect = rec.status === 'sealed' ? 'tag--jade' : 'tag--amber';
  const stateLabel = archiveStateLabel(rec.status);
  const actions = [];
  const focus = (name) => `${keyPrefix}-${name}`;
  const manifestBtn = actionButton({ act: 'export-manifest', iconName: 'download', label: t(plan ? 'plan.evidence.export' : 'rec.evidenceActionManifest'), focus: plan ? focus('manifest') : `evidence-manifest-${runId}`, runId });
  const reportBtn = actionButton({ act: 'export-report', iconName: 'fileText', label: t(plan ? 'plan.evidence.report' : 'rec.evidenceActionReport'), focus: plan ? focus('report') : `evidence-report-${runId}`, runId });
  const copyBtn = actionButton({ act: 'copy-summary', iconName: 'copy', label: t(plan ? 'plan.evidence.copy' : 'rec.evidenceActionCopy'), focus: plan ? focus('copy') : `evidence-copy-${runId}`, runId });
  const sealed = rec.status === 'sealed';
  const sealBtn = actionButton({ act: 'seal-record', iconName: 'shield', label: t(sealed ? (plan ? 'plan.evidence.sealed' : 'rec.evidenceActionSealed') : (plan ? 'plan.evidence.seal' : 'rec.evidenceActionSeal')), focus: plan ? focus('seal') : `evidence-seal-${runId}`, runId, disabled: sealed, title: sealed ? t('rec.evidenceSealDisabled') : '', cls: sealed || plan ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm' });
  if (plan) {
    actions.push(manifestBtn, reportBtn, copyBtn, sealBtn);
    actions.push(actionButton({ act: 'plan-open-record', iconName: 'history', label: t('plan.evidence.open'), focus: 'plan-evidence-open-record', runId }));
  } else {
    actions.push(manifestBtn, reportBtn, copyBtn, sealBtn);
    if (rec.artifacts.some((a) => a.role === 'plan-export')) {
      actions.push(actionButton({ act: 'export-record-plan', iconName: 'fileText', label: t('rec.evidenceRecordPlan'), focus: `evidence-plan-${runId}`, runId }));
    }
  }

  const artifactsCount = rec.artifacts.length;
  const bytes = rec.artifacts.reduce((sum, a) => sum + (Number(a.bytes) || 0), 0);
  const captureCount = m.windows.captures.length;
  const windowCount = m.windows.plan ? 1 : 0;

  if (plan) {
    const method = m.plan?.evaluation?.method;
    const history = m.record.history ?? [];
    return `<section class="evidence-block evidence-block--plan" ${blockAttrs} data-evidence-manifest="${esc(manifestHash)}" data-evidence-revision="${rec.revision}" data-evidence-status="${esc(rec.status)}" aria-label="${esc(aria)}">
      <div class="evidence-head">
        <div class="evidence-head-main">
          <h2 class="evidence-title"><span class="mono">${esc(rec.id)}</span></h2>
          <span class="eyebrow">${esc(t('plan.evidence.title'))} · ${esc(t('rec.storeTag'))}</span>
        </div>
        <div class="evidence-tags">
          <span class="tag ${aspect}">${esc(stateLabel)}</span>
          <span class="tag mono">${esc(t('rec.revShort', { rev: rec.revision }))}</span>
          ${history.length ? `<span class="tag">${esc(t('plan.evidence.prior', { n: history.length }))}</span>` : ''}
        </div>
      </div>
      <div class="evidence-plan-grid">
        <div class="evidence-plan-cell"><span class="eyebrow">${esc(t('plan.evidence.manifest'))}</span><span class="mono" title="${esc(manifestHash)}">${esc(shortDigest(manifestHash, 20))}</span></div>
        <div class="evidence-plan-cell"><span class="eyebrow">${esc(t('rec.evidenceSavedAt'))}</span><span class="mono">${esc(timeLabel(rec.updatedAt))}${rec.status === 'sealed' ? ` · ${esc(t('plan.evidence.sealedAt', { time: timeLabel(rec.sealedAt) }))}` : ''}</span></div>
        <div class="evidence-plan-cell evidence-plan-cell--wide"><span class="eyebrow">${esc(t('plan.evidence.method'))}</span><span class="mono">${esc(planMethodText(method))}</span></div>
        <div class="evidence-plan-cell"><span class="eyebrow">${esc(t('plan.evidence.windows'))}</span><span class="mono">${esc(t('rec.evidenceWindowsValue', { windows: windowCount, captures: captureCount }))}</span></div>
        <div class="evidence-plan-cell"><span class="eyebrow">${esc(t('plan.evidence.artifacts'))}</span><span class="mono">${esc(t('plan.evidence.artifactsValue', { n: artifactsCount, bytes }))}</span></div>
      </div>
      ${history.length ? historyMarkup(rec, rec.id, 'plan') : ''}
      <div class="evidence-plan-actions">
        <div class="evidence-actions">${actions.join('')}</div>
        <span class="evidence-plan-hint">${esc(t('plan.evidence.hint'))}</span>
      </div>
    </section>`;
  }

  return `<section class="evidence-block" ${blockAttrs} data-evidence-manifest="${esc(manifestHash)}" data-evidence-revision="${rec.revision}" data-evidence-status="${esc(rec.status)}" aria-label="${esc(aria)}">
    <div class="evidence-head">
      <div class="evidence-head-main">
        <h2 class="evidence-title"><span class="mono">${esc(rec.id)}</span></h2>
        <span class="eyebrow">${esc(t('rec.evidenceEyebrow'))} · ${esc(t('rec.storeTag'))}</span>
      </div>
      <div class="evidence-tags">
        <span class="tag ${aspect}">${esc(stateLabel)}</span>
        <span class="tag mono">${esc(t('rec.revShort', { rev: rec.revision }))}</span>
      </div>
    </div>
    <p class="evidence-boundary">${icon('shield')}<span>${esc(t('rec.evidenceBoundaryValue'))}</span></p>
    <dl class="evidence-grid">
      <div class="evidence-cell"><dt>${esc(t('rec.evidenceManifest'))}</dt><dd class="mono" title="${esc(manifestHash)}">${esc(shortDigest(manifestHash, 24))}</dd></div>
      <div class="evidence-cell"><dt>${esc(t('rec.evidencePlan'))}</dt><dd>${esc(planSummary(rec))}</dd></div>
      <div class="evidence-cell"><dt>${esc(t('rec.evidenceMethod'))}</dt><dd title="${esc(planMethodText(m.plan?.evaluation?.method))}">${esc(planMethodText(m.plan?.evaluation?.method))}</dd></div>
      <div class="evidence-cell"><dt>${esc(t('rec.evidenceConfig'))}</dt><dd class="mono" title="${esc(m.provenance.configuration.fingerprint)}">${esc(shortDigest(m.provenance.configuration.fingerprint, 16))}</dd></div>
      <div class="evidence-cell"><dt>${esc(t('rec.evidenceWindows'))}</dt><dd>${esc(t('rec.evidenceWindowsValue', { windows: windowCount, captures: captureCount }))}</dd></div>
      <div class="evidence-cell"><dt>${esc(t('rec.evidenceArtifacts'))} / ${esc(t('rec.evidenceAnnotations'))}</dt><dd>${esc(t('rec.evidenceContentValue', { artifacts: artifactsCount, annotations: rec.manifest.annotations.length }))}</dd></div>
      <div class="evidence-cell"><dt>${esc(t('rec.evidenceSavedAt'))}</dt><dd>${esc(timeLabel(rec.updatedAt))}</dd></div>
      <div class="evidence-cell"><dt>${esc(t('rec.evidenceSealedAt'))}</dt><dd>${esc(sealedLine(rec))}</dd></div>
    </dl>
    ${historyMarkup(rec, rec.id, 'record')}
    <div class="evidence-actions">${actions.join('')}</div>
  </section>`;
}

/** Connect screen: the latest local record (or empty/loading state). */
export function connectArchiveMarkup(app) {
  const tag = `<span class="tag">${esc(t('connect.local.tag'))}</span>`;
  if (!app._archiveLoaded || !app.store) {
    return `<article class="source-card source-card--local" data-connect-local aria-busy="true">
      <div class="source-rail" aria-hidden="true"></div>
      <div class="source-main">
        <div class="source-top"><span class="source-mark" aria-hidden="true">${icon('history')}</span>${tag}<span class="source-code mono">${esc(t('connect.local.code'))}</span></div>
        <h2 class="source-name">${esc(t('connect.local.name'))}</h2>
        <p class="source-desc">${esc(t('connect.local.loading'))}</p>
      </div>
    </article>`;
  }
  const list = app.store.list();
  const latest = list[0] ?? null;
  const sum = app.store.summary();
  const banner = storageBannerMarkup(app);
  const foot = `<div class="source-foot source-foot--local"><span>${icon('lock')} ${esc(t('connect.local.foot'))}</span>`;
  if (!latest) {
    return `<article class="source-card source-card--local" data-connect-local data-connect-empty="true">
      <div class="source-rail" aria-hidden="true"></div>
      <div class="source-main">
        <div class="source-top"><span class="source-mark" aria-hidden="true">${icon('history')}</span>${tag}<span class="source-code mono">${esc(t('connect.local.code'))}</span></div>
        <h2 class="source-name">${esc(t('connect.local.empty'))}</h2>
        <p class="source-desc">${esc(t('connect.local.emptyDesc'))}</p>
        ${banner}
        <div class="source-foot source-foot--local">
          <span>${icon('lock')} ${esc(t('connect.local.note'))}</span>
          <button type="button" class="btn btn-secondary source-enter" data-act="enter" data-focus-key="connect-local-enter"><span>${esc(t('connect.local.emptyAction'))}</span>${icon('arrowRight')}</button>
        </div>
      </div>
    </article>`;
  }
  const state = archiveStateLabel(latest.status);
  const latestLine = t('connect.local.latest', { id: latest.id, rev: latest.revision, status: state });
  const countLine = t('connect.local.count', { n: list.length });
  const savedLine = t('connect.local.saved', { time: timeLabel(latest.updatedAt) });
  const meta = t('rec.evidenceStats', {
    windows: latest.manifest.windows.plan ? 1 : 0,
    captures: latest.manifest.windows.captures.length,
    artifacts: latest.artifacts.length,
    annotations: latest.manifest.annotations.length,
  });
  return `<article class="source-card source-card--local" data-connect-local data-connect-run="${esc(latest.id)}" data-connect-revision="${latest.revision}" data-connect-status="${esc(latest.status)}">
    <div class="source-rail" aria-hidden="true"></div>
    <div class="source-main">
      <div class="source-top">
        <span class="source-mark" aria-hidden="true">${icon('history')}</span>${tag}
        <span class="tag ${latest.status === 'sealed' ? 'tag--jade' : 'tag--amber'}">${esc(state)}</span>
        <span class="source-code mono">${esc(t('connect.local.code'))}</span>
      </div>
      <h2 class="source-name">${esc(t('connect.local.name'))}</h2>
      <p class="source-desc">${esc(t('connect.local.desc'))}</p>
      ${banner}
      <div class="connect-local-meta">
        <div class="connect-local-line">
          <span class="connect-local-id mono">${esc(latestLine)}</span>
          <span class="connect-local-sub">${esc(countLine)} · ${esc(savedLine)}</span>
        </div>
        <div class="connect-local-line connect-local-line--quiet">
          <span class="connect-local-hash mono" title="${esc(latest.manifest.integrity.manifestSha256)}">manifest ${esc(shortDigest(latest.manifest.integrity.manifestSha256, 16))}</span>
          <span class="connect-local-sub">${esc(meta)}</span>
        </div>
      </div>
      <div class="source-foot source-foot--local">
        <span>${icon('lock')} ${esc(t('connect.local.note'))}</span>
        <button type="button" class="btn btn-primary source-enter" data-act="open-latest-record" data-focus-key="connect-open-record"><span>${esc(t('connect.local.action'))}</span>${icon('arrowRight')}</button>
      </div>
    </div>
  </article>`;
}

export function recordAnnotationSummary(record, captureId) {
  if (!record) return null;
  const ann = record.annotations?.[captureId] ?? null;
  if (!ann) return null;
  const a = ann.cursors?.a;
  const b = ann.cursors?.b;
  const cursors = a != null && b != null
    ? t('cap.cursorSummary', { a: fmtNum(a, { decimals: 2 }), b: fmtNum(b, { decimals: 2 }), d: fmtNum(Math.abs(b - a), { decimals: 2 }) })
    : a != null
      ? t('cap.cursorSummaryOne', { a: fmtNum(a, { decimals: 2 }) })
      : t('cap.cursorSummaryNone');
  return { cursors, note: ann.note ?? '', noteText: ann.note ? t('cap.savedNote', { note: ann.note }) : t('cap.savedNoNote') };
}

export function formatLocalDuration(seconds) {
  try {
    return fmtDuration(seconds ?? 0);
  } catch {
    return '—';
  }
}
