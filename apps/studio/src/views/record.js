import { t, getLang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum, fmtChangeValue, fmtDuration, clockTime, dateLabel } from '../core/format.js';
import { eventText, eventKindLabel, eventAuthorLabel } from '../core/events.js';
import { PARAMETER_BY_ID } from '../data/parameters.js';
import { equivalentBandwidthHz, MOCK_PLANT } from '../session/sim.js';
import {
  archiveReasonLabel,
  archiveStateLabel,
  evidenceBlockMarkup,
  planStatusLabel,
  recordAnnotationSummary,
  shortDigest,
  storageBannerMarkup,
} from '../ui/evidence.js';

const KINDS = ['motion', 'config', 'calibration', 'capture', 'falcon', 'fault', 'system'];

function liveLoopLabel(session) {
  const bw = session.read(108) ?? 0;
  if (bw > 0) return t('rec.loop.auto', { hz: fmtNum(bw, { decimals: 0 }) });
  const kp = session.read(69) ?? 0;
  const hz = equivalentBandwidthHz({ velocityKp: kp, plant: MOCK_PLANT });
  return t('rec.loop.manual', { hz: fmtNum(hz, { decimals: 1 }) });
}

function runTitle(run) {
  if (run.titleKey) return t(run.titleKey);
  if (run.archived) return t('rec.archivedTitle', { reason: archiveReasonLabel(run.archive?.reason ?? run.archiveReason) });
  return run.id;
}

function runSummary(run, session) {
  if (run.live) return t('rec.liveRun.summary', { mode: t(`bench.loop.${session.mode}`), loop: liveLoopLabel(session) });
  if (run.archived) {
    const vars = {
      reason: archiveReasonLabel(run.archive?.reason ?? run.archiveReason),
      output: t(`out.${run.snapshotOutput ?? 'disabled'}`),
      captures: run.captures?.length ?? 0,
    };
    if (run.archive?.planId) {
      return t('rec.archivedSummaryPlan', { ...vars, plan: `${run.archive.planId} · ${planStatusLabel(run.archive.planStatus)}` });
    }
    return t('rec.archivedSummary', vars);
  }
  return run.summaryKey ? t(run.summaryKey) : '';
}

function runDuration(run, session) {
  if (run.live) return session.elapsedS;
  return run.durationS ?? (run.endedAt && run.startedAt ? (run.endedAt - run.startedAt) / 1000 : 0);
}

function runMatches(run, session, query) {
  if (!query) return true;
  const hay = [
    run.id,
    runTitle(run),
    runSummary(run, session),
    run.archive ? `${t('rec.archived')} ${archiveReasonLabel(run.archive.reason)} ${run.archive.planId ?? ''}` : '',
    ...run.events.flatMap((ev) => {
      const x = eventText(ev);
      return [x.title, x.detail, eventKindLabel(ev.kind)];
    }),
  ].join(' ').toLowerCase();
  return hay.includes(query);
}

function formatParamValue(param, value) {
  if (value == null) return t('rec.changeFromUnknown');
  return fmtChangeValue(param, value);
}

function resultTone(result) {
  const r = String(result ?? '').toUpperCase();
  if (['OK', 'APPLIED', 'ACCEPTED', 'COMMITTED'].includes(r)) return 'ok';
  if (r === 'INCONSISTENT') return 'danger';
  if (['CANCELLED', 'CANCELED'].includes(r)) return 'warn';
  return 'neutral';
}

function runList(app, filtered, effectiveRunId) {
  const session = app.session;
  if (!filtered.length) {
    return `<div class="run-empty">${icon('search')}<p>${esc(t(app.ui.recQuery.trim() ? 'rec.searchEmpty' : 'rec.noRuns'))}</p></div>`;
  }
  return filtered.map((run) => {
    const active = run.id === effectiveRunId;
    const summary = runSummary(run, session);
    const duration = runDuration(run, session);
    const tags = [];
    if (run.live) tags.push(`<span class="tag tag--ember"><i class="pulse-dot"></i>${esc(t('rec.live'))}</span>`);
    if (run.example) tags.push(`<span class="tag">${esc(t('rec.example'))}</span>`);
    if (run.archived) {
      tags.push(`<span class="tag tag--cobalt">${esc(t('rec.archived'))}</span>`);
      tags.push(`<span class="tag ${run.archive?.status === 'sealed' ? 'tag--jade' : 'tag--amber'}">${esc(archiveStateLabel(run.archive?.status))}</span>`);
    }
    if (run.kind === 'calibration') tags.push(`<span class="tag tag--amber">${esc(t('rec.calibration'))}</span>`);
    return `<button type="button" class="run-item ${active ? 'is-active' : ''}" data-act="rec-select-run" data-run="${esc(run.id)}" data-focus-key="run-${esc(run.id)}" aria-pressed="${active}">
      <span class="run-item-rail" aria-hidden="true"></span>
      <span class="run-item-top"><span class="run-id mono">${esc(run.id)}</span><span class="run-tags">${tags.join('')}</span></span>
      <span class="run-item-title">${esc(runTitle(run))}</span>
      <span class="run-item-summary">${esc(summary)}</span>
      <span class="run-item-meta mono"><span>${esc(clockTime(run.startedAt, { seconds: false }))}</span><span>·</span><span>${esc(run.live ? t('rec.liveNow') : dateLabel(run.startedAt, getLang()))}</span><span>·</span><span ${run.live ? 'data-rec-live-duration' : ''}>${esc(fmtDuration(duration))}</span><span>·</span><span>${esc(t('rec.captures'))} ${run.captures?.length ?? 0}</span></span>
    </button>`;
  }).join('');
}

function storyEvents(run, app, query) {
  if (!run) return [];
  const filter = app.ui.storyKind;
  return run.events.filter((ev) => {
    if (filter !== 'all' && ev.kind !== filter) return false;
    if (!query) return true;
    const text = eventText(ev);
    return `${text.title} ${text.detail} ${eventKindLabel(ev.kind)}`.toLowerCase().includes(query);
  });
}

function storyMarkup(app, run, query) {
  if (!run) return '';
  const allEvents = run.events;
  const searchMatched = query
    ? allEvents.filter((ev) => {
      const x = eventText(ev);
      return `${x.title} ${x.detail} ${eventKindLabel(ev.kind)}`.toLowerCase().includes(query);
    })
    : allEvents;
  const counts = Object.fromEntries(KINDS.map((k) => [k, searchMatched.filter((e) => e.kind === k).length]));
  const visibleKinds = KINDS.filter((k) => counts[k] > 0);
  const events = storyEvents(run, app, query);
  const filterChips = `<div class="story-filters" role="group" aria-label="${esc(t('rec.filter'))}">
    <button type="button" class="filter-chip ${app.ui.storyKind === 'all' ? 'is-active' : ''}" data-act="story-filter" data-kind="all" data-focus-key="story-all">${esc(t('rec.storyAll'))} <span class="mono">${searchMatched.length}</span></button>
    ${visibleKinds.map((k) => `<button type="button" class="filter-chip ${app.ui.storyKind === k ? 'is-active' : ''}" data-act="story-filter" data-kind="${k}" data-focus-key="story-${k}">${esc(t(`rec.storyKind.${k}`))} <span class="mono">${counts[k]}</span></button>`).join('')}
  </div>`;
  let body;
  if (!events.length) {
    body = `<div class="story-empty">${icon('book')}<p>${esc(t('rec.filterEmpty'))}</p></div>`;
  } else {
    body = `<ol class="story-list">${events.map((ev) => {
      const text = eventText(ev);
      const kind = ev.kind;
      const kindLabel = eventKindLabel(kind);
      const authorLabel = eventAuthorLabel(ev);
      // "操作员 操作员" / "FALCON Falcon" repeats the same actor; show the
      // author only when it adds information beyond the event kind.
      const showAuthor = kindLabel.trim().toLowerCase() !== authorLabel.trim().toLowerCase();
      return `<li class="story-item story-item--${esc(kind)}">
        <div class="story-time mono"><span>${esc(clockTime(ev.at))}</span><small>+${esc(fmtNum(ev.elapsedS ?? 0, { decimals: 1 }))} s</small></div>
        <div class="story-rail" aria-hidden="true"><span class="story-dot"></span></div>
        <div class="story-body">
          <div class="story-head">
            <span class="story-kind">${kind === 'falcon' ? icon('spark') : ''}${esc(kindLabel)}</span>
            ${showAuthor ? `<span class="story-author">${esc(authorLabel)}</span>` : ''}
            <span class="story-id mono">${esc(ev.id ?? '')}</span>
          </div>
          <div class="story-title">${esc(text.title)}</div>
          ${text.detail ? `<div class="story-detail">${esc(text.detail)}</div>` : ''}
        </div>
      </li>`;
    }).join('')}</ol>`;
  }
  return `
    <section class="rec-story" aria-label="${esc(t('rec.story'))}">
      <div class="rec-section-head">
        <div><h2 class="rec-section-title">${esc(t('rec.story'))}</h2><p class="rec-section-sub">${esc(t('rec.storySub'))}</p></div>
        <span class="rec-count mono">${esc(t('rec.eventsCount', { n: allEvents.length }))}</span>
      </div>
      ${filterChips}
      ${body}
    </section>`;
}

function capturesMarkup(app, run) {
  const captures = run?.captures ?? [];
  const recording = run?.live && app.session.recording;
  const example = Boolean(run?.example);
  const record = app.store?.get(run?.id) ?? null;
  const rows = [];
  if (recording) {
    rows.push(`<div class="capture-row capture-row--recording">
      <div class="capture-icon">${icon('recordDot')}</div>
      <div class="capture-main">
        <div class="capture-name"><span class="pulse-dot"></span>${esc(t('rec.recordingNow'))} <span class="mono" data-rec-live-time>${esc(t('scope.recordingBadge', { time: '00:00' }))}</span></div>
        <div class="capture-meta">${esc(t('rec.recordingSub'))}</div>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" data-act="stop-recording" data-focus-key="rec-stop-recording">${icon('stop')}<span>${esc(t('rec.stopRecording'))}</span></button>
    </div>`);
  }
  for (const cap of captures) {
    const meta = t('rec.captureSub', { samples: cap.samples?.length ?? 0, rate: cap.sampleRate ?? 100, duration: fmtNum(cap.duration, { decimals: 1 }) });
    const ann = record ? recordAnnotationSummary(record, cap.id) : null;
    let annotRow;
    if (ann) {
      const note = ann.note.length > 64 ? `${ann.note.slice(0, 64)}…` : ann.note;
      annotRow = `<div class="capture-annot-summary" data-capture-annot="${esc(cap.id)}" data-capture-stored="true">
        <span class="tag tag--amber">${esc(t('cap.savedView'))}</span>
        <span class="mono" data-capture-annot-cursors>${esc(ann.cursors)}</span>
        <span class="capture-annot-note" data-capture-annot-note title="${esc(ann.note)}">${esc(note ? t('cap.savedNote', { note }) : t('cap.savedNoNote'))}</span>
      </div>`;
    } else if (record || example) {
      annotRow = `<div class="capture-annot-summary capture-annot-summary--empty" data-capture-annot="${esc(cap.id)}" data-capture-stored="false">
        <span class="eyebrow">${esc(t('cap.savedView'))}</span>
        <span class="hint">${esc(example ? t('cap.exampleReadOnly') : t('cap.noAnnotation'))}</span>
      </div>`;
    } else {
      annotRow = '';
    }
    rows.push(`<div class="capture-row">
      <div class="capture-icon">${icon('capture')}</div>
      <div class="capture-main">
        <div class="capture-name">${esc(t('rec.captureName', { n: cap.n }))}<span class="tag tag--jade">${esc(t('rec.captureStatus.complete'))}</span>${cap.gapCount ? `<span class="tag tag--amber">${esc(t('rec.captureGaps', { n: cap.gapCount }))}</span>` : ''}</div>
        <div class="capture-meta mono">${esc(meta)}</div>
        ${annotRow}
      </div>
      <div class="capture-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-act="open-capture" data-run="${esc(run.id)}" data-capture="${esc(cap.id)}" data-focus-key="capture-view-${esc(cap.id)}">${icon('wave')}<span>${esc(t('rec.viewCapture'))}</span></button>
        <button type="button" class="btn btn-ghost btn-sm" data-act="export-capture" data-run="${esc(run.id)}" data-capture="${esc(cap.id)}" data-focus-key="capture-csv-${esc(cap.id)}" ${example ? `disabled title="${esc(t('rec.exportExampleDisabled'))}"` : ''}>${icon('download')}<span>${esc(t('rec.exportCsvShort'))}</span></button>
      </div>
    </div>`);
  }
  if (!rows.length) {
    rows.push(`<div class="rec-empty-inline">${icon('capture')}<span>${esc(t('rec.noCaptures'))}</span></div>`);
  }
  return `
    <section class="rec-card rec-captures" aria-label="${esc(t('rec.captures'))}">
      <div class="rec-card-head"><h2 class="rec-section-title">${esc(t('rec.captures'))}</h2><span class="rec-count mono">${captures.length}</span></div>
      <div class="capture-list">${rows.join('')}</div>
    </section>`;
}

function changesMarkup(app, run) {
  const groups = run?.changes ?? [];
  const body = groups.length
    ? groups.map((group) => `<div class="change-group">
        <div class="change-group-head"><span class="mono">${esc(clockTime(group.at))}</span><span class="mono">+${esc(fmtNum(group.elapsedS ?? 0, { decimals: 1 }))} s</span><span class="tag">${esc(group.source === 'calibration' ? t('rec.calibration') : group.source === 'plan' ? 'P-014' : t('nav.tune'))}</span></div>
        ${group.changes.map((c) => {
          const param = PARAMETER_BY_ID.get(c.id);
          const name = param?.name ?? `id ${c.id}`;
          const unit = param?.unitText ?? '';
          return `<div class="change-row">
            <span class="change-id mono">#${String(c.id).padStart(3, '0')}</span>
            <span class="change-name mono">${esc(name)}</span>
            <span class="change-vals mono"><span class="change-from">${esc(formatParamValue(param ?? {}, c.from))}</span>${icon('arrowRight')}<b>${esc(formatParamValue(param ?? {}, c.to))}</b> ${esc(unit)}</span>
          </div>`;
        }).join('')}
      </div>`).join('')
    : `<div class="rec-empty-inline">${icon('sliders')}<span>${esc(t('rec.noChanges'))}</span></div>`;
  return `
    <section class="rec-card rec-changes" aria-label="${esc(t('rec.changes'))}">
      <div class="rec-card-head"><h2 class="rec-section-title">${esc(t('rec.changes'))}</h2><span class="rec-count mono">${groups.reduce((a, g) => a + g.changes.length, 0)}</span></div>
      <div class="change-list">${body}</div>
    </section>`;
}

function trafficMarkup(run) {
  const rows = run?.traffic ?? [];
  return `
    <section class="rec-traffic" aria-label="${esc(t('rec.traffic'))}">
      <div class="rec-section-head">
        <div><h2 class="rec-section-title">${esc(t('rec.traffic'))}</h2><p class="rec-section-sub">${esc(t('rec.trafficSub'))}</p></div>
        <span class="rec-count mono">${esc(t('rec.trafficCount', { n: rows.length }))}</span>
      </div>
      ${rows.length ? `<div class="traffic-wrap">
        <table class="traffic-table">
          <thead><tr><th scope="col">${esc(t('rec.trafficCol.t'))}</th><th scope="col">${esc(t('rec.trafficCol.message'))}</th><th scope="col">${esc(t('rec.trafficCol.seq'))}</th><th scope="col">${esc(t('rec.trafficCol.result'))}</th><th scope="col">${esc(t('rec.trafficCol.note'))}</th></tr></thead>
          <tbody>
            ${rows.map((x) => `<tr>
              <td class="mono">${fmtNum(x.t, { decimals: 2 })}</td>
              <td><span class="traffic-name mono">${esc(x.name)}</span><span class="traffic-id mono">${esc(x.id)}</span></td>
              <td class="mono">${esc(x.seq ?? '—')}</td>
              <td><span class="traffic-result traffic-result--${resultTone(x.result)}">${esc(x.result)}</span></td>
              <td class="traffic-note">${esc(x.note ?? '')}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>` : `<div class="rec-empty-inline">${icon('terminal')}<span>${esc(t('rec.noTraffic'))}</span></div>`}
    </section>`;
}

function factsMarkup(app, run) {
  const session = app.session;
  const live = Boolean(run.live);
  const archived = Boolean(run.archived);
  const record = archived ? app.store?.get(run.id) ?? null : null;
  const prov = record?.manifest?.provenance ?? null;
  const outKey = live ? session.effectiveOutput : archived ? (run.snapshotOutput ?? 'disabled') : 'disabled';
  const out = t(`out.${outKey}`);
  const facts = [
    { labelKey: 'rec.fact.source', value: live ? t('rec.sourceLive') : archived ? t('rec.sourceArchived') : t('rec.sourceExample') },
    { labelKey: 'rec.fact.device', value: `${prov?.device?.name ?? session.device.name} · Mock` },
    { labelKey: 'rec.fact.firmware', value: prov?.device?.firmware ?? session.device.firmware },
    { labelKey: 'rec.fact.protocol', value: prov?.device?.protocol ?? 'UART V1' },
    { labelKey: 'rec.fact.control', value: live ? t('rec.controlOperator') : archived ? t('rec.controlArchived') : t('rec.controlExample') },
    { labelKey: 'rec.fact.started', value: clockTime(run.startedAt) },
    { labelKey: 'rec.fact.duration', value: fmtDuration(runDuration(run, session)) },
    { labelKey: 'rec.fact.captures', value: String(run.captures?.length ?? 0) },
    { labelKey: 'rec.fact.changes', value: String(run.changes?.reduce((a, g) => a + g.changes.length, 0) ?? 0) },
    { labelKey: 'rec.fact.outputEnd', value: out },
  ];
  return `<dl class="rec-facts" aria-label="${esc(t('rec.facts'))}">
    ${facts.map((f) => `<div class="rec-fact"><dt>${esc(t(f.labelKey))}</dt><dd class="mono" ${live && f.labelKey === 'rec.fact.duration' ? 'data-rec-live-duration' : ''}>${esc(f.value)}</dd></div>`).join('')}
  </dl>`;
}

function archiveNoticeMarkup(app, run) {
  const rec = app.store?.get(run.id);
  return `<div class="rec-archive-notice" data-rec-archive-notice role="status">
    ${icon('history')}
    <span>${esc(t('rec.archivedNotice'))}</span>
    ${rec ? `<span class="mono rec-archive-digest" title="${esc(rec.manifest.integrity.manifestSha256)}">rev ${rec.revision} · ${esc(shortDigest(rec.manifest.integrity.manifestSha256, 12))} · ${esc(archiveStateLabel(rec.status))}</span>` : ''}
  </div>`;
}

function detailMarkup(app, run) {
  const session = app.session;
  const summary = runSummary(run, session);
  const record = app.store?.get(run.id) ?? null;
  const confirm = app.ui.deleteConfirm;
  const tags = [];
  if (run.live) tags.push(`<span class="tag tag--ember"><i class="pulse-dot"></i>${esc(t('rec.live'))}</span>`);
  if (run.archived) {
    tags.push(`<span class="tag tag--cobalt">${esc(t('rec.archived'))}</span>`);
    tags.push(`<span class="tag ${run.archive?.status === 'sealed' ? 'tag--jade' : 'tag--amber'}">${esc(archiveStateLabel(run.archive?.status))}</span>`);
  }
  if (run.example) tags.push(`<span class="tag">${esc(t('rec.example'))}</span>`);
  if (run.example) tags.push(`<span class="tag">${esc(t('common.readOnly'))}</span>`);
  if (run.kind === 'calibration') tags.push(`<span class="tag tag--amber">${esc(t('rec.calibration'))}</span>`);
  const example = Boolean(run.example);
  const archived = Boolean(run.archived);
  const deleteOpen = confirm?.kind === 'delete' && confirm.runId === run.id;
  return `
    <div class="rec-detail" data-rec-detail data-rec-live data-run-id="${esc(run.id)}">
      <header class="rec-head">
        <div class="rec-head-top">
          <div class="rec-head-tags"><span class="run-id mono">${esc(run.id)}</span>${tags.join('')}</div>
          <div class="rec-head-actions">
            ${!example && run.live ? `<button type="button" class="btn btn-ghost btn-sm" data-act="save-local-snapshot" data-run="${esc(run.id)}" data-focus-key="rec-save-local">${icon('save')}<span>${esc(t('rec.saveSnapshot'))}</span></button>` : ''}
            <button type="button" class="btn btn-ghost btn-sm" data-act="export-run" data-focus-key="rec-export-run" ${example ? `disabled title="${esc(t('rec.exportExampleDisabled'))}"` : ''}>${icon('download')}<span>${esc(t('rec.exportRun'))}</span></button>
            ${archived ? `<button type="button" class="btn btn-outline-danger btn-sm" data-act="rec-delete-run" data-run="${esc(run.id)}" data-focus-key="rec-delete-run">${icon('trash')}<span>${esc(t('rec.deleteRun'))}</span></button>` : ''}
          </div>
        </div>
        <h1 class="rec-title">${esc(runTitle(run))}</h1>
        <p class="rec-summary">${esc(summary)}</p>
        ${archived ? archiveNoticeMarkup(app, run) : ''}
        ${deleteOpen ? `<div class="confirm-strip" data-confirm="delete" role="alertdialog" aria-label="${esc(t('rec.deleteRun'))}">
          ${icon('alert')}
          <span>${esc(t('rec.deleteConfirm', { id: run.id }))}</span>
          <button type="button" class="btn btn-stop btn-sm" data-act="rec-delete-confirm" data-run="${esc(run.id)}" data-focus-key="rec-delete-confirm">${esc(t('rec.deleteYes'))}</button>
          <button type="button" class="btn btn-secondary btn-sm" data-act="rec-delete-cancel" data-focus-key="rec-delete-cancel">${esc(t('rec.deleteNo'))}</button>
        </div>` : ''}
        ${factsMarkup(app, run)}
      </header>
      ${evidenceBlockMarkup(app, run.id)}
      <div class="rec-grid">
        <div class="rec-main">
          ${storyMarkup(app, run, app.ui.recQuery.trim().toLowerCase())}
          ${trafficMarkup(run)}
        </div>
        <aside class="rec-rail">
          ${capturesMarkup(app, run)}
          ${changesMarkup(app, run)}
        </aside>
      </div>
    </div>`;
}

export function renderRecord(app) {
  const session = app.session;
  const q = app.ui.recQuery.trim().toLowerCase();
  const filter = app.ui.recFilter;
  const allRuns = session.getRuns();
  const matchesFilter = (r) => filter === 'all'
    || (filter === 'live' && r.live)
    || (filter === 'examples' && r.example)
    || (filter === 'local' && r.archived)
    || (filter === 'calibration' && r.kind === 'calibration');
  const filtered = allRuns.filter((r) => matchesFilter(r) && runMatches(r, session, q));
  let run = session.getRun(app.state.selectedRunId);
  if (!run || !filtered.some((r) => r.id === run.id)) run = filtered[0] ?? null;
  const localCount = allRuns.filter((r) => r.archived).length;
  const confirm = app.ui.deleteConfirm;
  const store = app.store;
  const storeSum = store?.summary?.() ?? null;
  const filters = [
    { id: 'all', key: 'rec.runFilter.all', count: allRuns.length },
    { id: 'live', key: 'rec.runFilter.live', count: allRuns.filter((r) => r.live).length },
    { id: 'local', key: 'rec.runFilter.local', count: localCount },
    { id: 'examples', key: 'rec.runFilter.examples', count: allRuns.filter((r) => r.example).length },
    { id: 'calibration', key: 'rec.runFilter.calibration', count: allRuns.filter((r) => r.kind === 'calibration').length },
  ];
  const clearOpen = confirm?.kind === 'clear';
  return `
    <div class="view rec-view" data-view="record">
      <aside class="rec-list-col" aria-label="${esc(t('rec.runs'))}">
        <div class="rec-list-head">
          <h1 class="rec-list-title">${esc(t('rec.title'))}</h1>
          <p class="rec-list-sub">${esc(t('rec.sub'))}</p>
          ${storageBannerMarkup(app)}
          <div class="rec-search">
            <span class="rec-search-icon" aria-hidden="true">${icon('search')}</span>
            <input class="input" type="search" placeholder="${esc(t('rec.search'))}" aria-label="${esc(t('rec.search'))}" value="${esc(app.ui.recQuery)}" data-input="rec-query" data-focus-key="rec-search" autocomplete="off" spellcheck="false">
          </div>
          <div class="rec-filters" role="group" aria-label="${esc(t('rec.runs'))}">
            ${filters.map((f) => `<button type="button" class="filter-chip ${filter === f.id ? 'is-active' : ''}" data-act="rec-filter" data-filter="${f.id}" data-focus-key="rec-filter-${f.id}">${esc(t(f.key))} <span class="mono">${f.count}</span></button>`).join('')}
          </div>
          <div class="rec-list-meta"><span>${icon('book')} ${esc(t('rec.mockArchive'))}</span><span class="mono">${esc(t('rec.listMetaLocal', { local: localCount, shown: filtered.length, all: allRuns.length }))}</span></div>
          <div class="rec-archive-controls">
            <span class="rec-store-mode">${icon('lock')} ${esc(t('rec.storeMode', { mode: store ? (storeSum.persistent && !storeSum.unavailable ? t('rec.storeMode.browser') : t('rec.storeMode.memory')) : t('rec.evidenceStoreLoading') }))}</span>
            <button type="button" class="btn btn-ghost btn-sm" data-act="rec-clear-records" data-focus-key="rec-clear-records" ${storeSum && (storeSum.count > 0 || storeSum.corruptCount > 0) ? '' : 'disabled'}>${icon('trash')}<span>${esc(t('rec.clearRecords'))}</span></button>
          </div>
          ${clearOpen ? `<div class="confirm-strip confirm-strip--list" data-confirm="clear" role="alertdialog" aria-label="${esc(t('rec.clearRecords'))}">
            ${icon('alert')}
            <span>${esc(t('rec.clearConfirm', { n: storeSum?.count ?? 0 }))}${storeSum?.corruptCount ? ` ${esc(t('rec.storeCorrupt', { n: storeSum.corruptCount }))}` : ''}</span>
            <button type="button" class="btn btn-stop btn-sm" data-act="rec-clear-confirm" data-focus-key="rec-clear-confirm">${esc(t('rec.clearYes'))}</button>
            <button type="button" class="btn btn-secondary btn-sm" data-act="rec-clear-cancel" data-focus-key="rec-clear-cancel">${esc(t('rec.clearNo'))}</button>
          </div>` : ''}
        </div>
        <div class="run-list">${runList(app, filtered, run?.id)}</div>
        <div class="rec-list-foot">${icon('info')}<span>${esc(localCount ? t('rec.localEvidenceNote') : t('rec.factsNote'))}</span></div>
      </aside>
      <section class="rec-detail-col" aria-label="${esc(t('rec.title'))}">
        ${run ? detailMarkup(app, run) : `<div class="rec-detail-empty"><div class="rec-empty-mark">${icon('search')}</div><h2>${esc(t('rec.searchEmpty'))}</h2><p>${esc(t('rec.sub'))}</p></div>`}
      </section>
    </div>`;
}
