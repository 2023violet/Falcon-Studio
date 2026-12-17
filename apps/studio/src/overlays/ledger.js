import { t, getLang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtParam, fmtNum } from '../core/format.js';
import { PARAMETERS, PARAM_GROUPS } from '../data/parameters.js';

function groupLabel(group) {
  return getLang() === 'zh' ? group.labelZh : group.label;
}

function compactInput(value) {
  if (value == null || !Number.isFinite(Number(value))) return '';
  const n = Number(value);
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 100) return String(Number(n.toFixed(2)));
  if (abs >= 1) return String(Number(n.toFixed(4)));
  return String(Number(n.toFixed(6)));
}

function accessTag(access) {
  const cls = access === 'ro' ? '' : access === 'rw' ? 'tag--cobalt' : access === 'trim' ? 'tag--amber' : 'tag--ember';
  return `<span class="tag ${cls}">${esc(t(`access.${access}`))}</span>`;
}

export function renderLedger(app) {
  const s = app.session;
  const q = app.ui.ledgerQuery.trim().toLowerCase();
  const group = app.ui.ledgerGroup;
  const openSet = app.ui.ledgerOpen;
  const changes = s.getChanges();
  const changesMap = new Map(changes.map((c) => [c.id, c.to]));
  const effBw = s.drafts.has(108) ? s.drafts.get(108) : s.read(108) ?? 0;
  const cwDraft = s.drafts.has(104);
  const canWrite = s.output === 'disabled' && s.calibration.state === 'idle' && !s.pending && s.planRun?.status !== 'running';

  const match = (p) => {
    if (group !== 'all' && p.group !== group) return false;
    if (!q) return true;
    const g = PARAM_GROUPS.find((x) => x.id === p.group);
    return [p.id, p.name, p.brief, p.access, p.unitText, g?.label ?? '', g?.labelZh ?? '', String(p.rangeText ?? '')].join(' ').toLowerCase().includes(q);
  };
  const filtered = PARAMETERS.filter(match);
  const groupsToShow = group === 'all' ? PARAM_GROUPS : PARAM_GROUPS.filter((g) => g.id === group);

  const lockFor = (p) => {
    if (!p.editable) return null;
    if ([69, 70, 71].includes(p.id) && effBw > 0) return 'tune.derivedGainLock';
    if ([64, 65, 66, 67].includes(p.id) && cwDraft) return 'tune.currentGainLock';
    return null;
  };

  const rowHtml = (p) => {
    const isOpen = openSet.has(p.id);
    const display = changesMap.has(p.id) ? changesMap.get(p.id) : s.read(p.id);
    const draft = s.drafts.has(p.id);
    const lockKey = lockFor(p);
    const notice = app.ui.ledgerNotice?.id === p.id ? app.ui.ledgerNotice : null;
    const valuePart = p.editable
      ? `<input class="input input--num ledger-input" type="number" step="any" value="${esc(compactInput(display))}" title="${esc(lockKey ? t(lockKey) : display == null ? '' : fmtParam(p, display))}" data-change="ledger-edit" data-id="${p.id}" data-focus-key="ledger-input-${p.id}" aria-label="${esc(p.name)}" ${lockKey ? 'disabled' : ''}>
         <span class="ledger-unit mono">${esc(p.unitText ?? '')}</span>`
      : `<span class="ledger-ro mono ${display == null ? 'is-unknown' : ''}" title="${display == null ? esc(t('tune.ledger.notRead')) : ''}">${esc(display == null ? '—' : fmtParam(p, display))}</span>
         <span class="ledger-unit mono">${esc(p.unitText ?? '')}</span>`;
    return `<div class="ledger-row ${isOpen ? 'is-open' : ''} ${draft ? 'has-draft' : ''}" data-ledger-row="${p.id}">
      <div class="ledger-row-head">
        <button type="button" class="ledger-toggle" data-act="ledger-toggle" data-id="${p.id}" data-focus-key="ledger-toggle-${p.id}" aria-expanded="${isOpen}">
          <span class="ledger-id mono">#${String(p.id).padStart(3, '0')}</span>
          <span class="ledger-name mono">${esc(p.name)}</span>
          <span class="ledger-badges">${p.derivedFrom != null ? `<span class="tag tag--cobalt">${esc(t('tune.derivedTag'))}</span>` : accessTag(p.access)}${draft ? `<span class="tag tag--ember">${esc(t('tune.ledger.draft'))}</span>` : ''}${lockKey ? `<span class="ledger-lock" title="${esc(t(lockKey))}">${icon('lock')}</span>` : ''}</span>
        </button>
        <div class="ledger-value">${valuePart}</div>
        <button type="button" class="ledger-chevron" data-act="ledger-toggle" data-id="${p.id}" aria-label="${esc(p.name)}" aria-expanded="${isOpen}">${icon('chevronDown')}</button>
      </div>
      ${isOpen ? `<div class="ledger-detail">
        <p class="ledger-brief"><b>${esc(t('tune.ledger.brief'))}</b> ${esc(p.brief ?? '')}</p>
        <div class="ledger-meta">
          <span><b>${esc(t('tune.ledger.access'))}</b> ${esc(t(`access.${p.access}`))}${p.access === 'ro' ? '' : p.editable ? ` · ${esc(t('tune.editParam'))}` : ''}</span>
          <span><b>${esc(t('tune.ledger.range'))}</b> <span class="mono">${esc(p.rangeText ?? '—')}</span>${p.unitText ? ` ${esc(p.unitText)}` : ''}</span>
          <span><b>${esc(t('tune.ledger.persist'))}</b> ${esc(p.editable ? (p.persisted ? t('tune.ledger.persisted') : t('tune.ledger.ram')) : '—')}</span>
          ${p.derivedFrom != null ? `<span><b>${esc(t('tune.derivedTag'))}</b> ${esc(t('tune.ledger.derived', { id: p.derivedFrom }))}</span>` : ''}
        </div>
        ${lockKey ? `<div class="ledger-note ledger-note--lock">${icon('lock')}<span>${esc(t(lockKey))}</span></div>` : ''}
        ${notice ? `<div class="ledger-note ${notice.kind === 'error' ? 'ledger-note--error' : 'ledger-note--warn'}">${icon(notice.kind === 'error' ? 'alert' : 'info')}<span>${esc(t(notice.key, notice.vars))}</span></div>` : ''}
        ${p.access === 'trim' ? `<div class="ledger-note">${icon('info')}<span>${esc(t('tune.ledger.trims'))}</span></div>` : ''}
      </div>` : ''}
    </div>`;
  };

  const groupSections = groupsToShow.map((g) => {
    const rows = filtered.filter((p) => p.group === g.id);
    if (!rows.length) return '';
    return `<section class="ledger-group" aria-label="${esc(groupLabel(g))}">
      <div class="ledger-group-head"><span class="eyebrow">${esc(groupLabel(g))}</span><span class="ledger-group-count mono">${rows.length} / ${PARAM_GROUPS.find((x) => x.id === g.id).count}</span></div>
      <div class="ledger-group-rows">${rows.map(rowHtml).join('')}</div>
    </section>`;
  }).filter(Boolean).join('');

  const groupChips = [
    { id: 'all', label: t('tune.ledger.all'), count: PARAMETERS.length },
    ...PARAM_GROUPS.map((g) => ({ id: g.id, label: groupLabel(g), count: g.count })),
  ];
  const drafts = s.drafts.size;
  const saveDisabled = !canWrite || drafts > 0 || !(s.tuningUnsaved || s.calUnsaved);
  const applyDisabled = !canWrite || drafts === 0;
  let stateText = '';
  if (!canWrite) stateText = `<span class="ledger-state ledger-state--lock">${icon('lock')}<span>${esc(t('tune.reviewLocked'))}</span></span>`;
  else if (s.effectiveOutput !== 'disabled') stateText = `<span class="ledger-state ledger-state--lock">${icon('lock')}<span>${esc(t('tune.reviewLocked'))}</span></span>`;
  else if (drafts > 0) stateText = `<span class="ledger-state">${esc(t('tune.reviewDirtyDrafts', { n: drafts }))}</span>`;
  else if (s.tuningUnsaved || s.calUnsaved) stateText = `<span class="ledger-state ledger-state--warn">${icon('info')}<span>${esc(s.tuningUnsaved ? t('tune.unsavedRam') : t('cal.unsaved'))}</span></span>`;
  else stateText = `<span class="ledger-state">${esc(t('tune.storeSeq', { seq: s.saveSeq }))}</span>`;

  return `
    <div class="overlay-backdrop" data-dismiss="overlay"></div>
    <aside class="sheet ledger-sheet" role="dialog" aria-modal="true" aria-labelledby="ledger-title" tabindex="-1" data-overlay-panel>
      <div class="sheet-head ledger-head">
        <div class="sheet-brand"><span class="ledger-glyph" aria-hidden="true">${icon('list')}</span><div><h2 id="ledger-title" class="sheet-title">${esc(t('tune.ledger.title'))}</h2><p class="sheet-sub">${esc(t('tune.ledger.sub', { commit: 'f528d65' }))}</p></div></div>
        <button type="button" class="btn btn-ghost btn-icon" data-act="ledger-close" data-focus-key="ledger-close" aria-label="${esc(t('tune.ledger.close'))}">${icon('close')}</button>
      </div>
      <div class="ledger-toolbar">
        <div class="rec-search ledger-search">
          <span class="rec-search-icon" aria-hidden="true">${icon('search')}</span>
          <input class="input" type="search" placeholder="${esc(t('tune.ledger.search'))}" aria-label="${esc(t('tune.ledger.search'))}" value="${esc(app.ui.ledgerQuery)}" data-input="ledger-query" data-focus-key="ledger-search" autocomplete="off" spellcheck="false">
        </div>
        <div class="ledger-groups" role="group" aria-label="${esc(t('tune.ledger.group'))}">
          ${groupChips.map((g) => `<button type="button" class="filter-chip ${group === g.id ? 'is-active' : ''}" data-act="ledger-group" data-group="${g.id}" data-focus-key="ledger-group-${g.id}">${esc(g.label)} <span class="mono">${g.count}</span></button>`).join('')}
        </div>
        <div class="ledger-toolbar-meta"><span class="eyebrow">${esc(t('tune.ledger.count', { n: filtered.length, total: PARAMETERS.length }))}</span><span class="ledger-source-note">${esc(t('tune.ledger.sourceNote'))}</span></div>
      </div>
      <div class="sheet-body ledger-body">
        ${groupSections || `<div class="ledger-empty">${icon('search')}<p>${esc(t('tune.ledger.empty'))}</p></div>`}
      </div>
      <div class="sheet-foot ledger-foot">
        <div class="ledger-foot-state">${stateText}</div>
        <div class="ledger-foot-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-act="ledger-discard" data-focus-key="ledger-discard" ${drafts === 0 || !canWrite ? 'disabled' : ''}>${esc(t('tune.revert'))}</button>
          <button type="button" class="btn btn-secondary" data-act="ledger-save" data-focus-key="ledger-save" ${saveDisabled ? 'disabled' : ''} title="${esc(drafts > 0 ? t('tune.saveBlockedDrafts') : '')}">${icon('download')}<span>${esc(t('tune.save'))}</span></button>
          <button type="button" class="btn btn-primary" data-act="ledger-apply" data-focus-key="ledger-apply" ${applyDisabled ? 'disabled' : ''}>${icon('check')}<span>${esc(t('tune.apply'))}</span></button>
          <button type="button" class="btn btn-ghost btn-sm" data-act="ledger-close">${esc(t('common.close'))}</button>
        </div>
      </div>
    </aside>`;
}
