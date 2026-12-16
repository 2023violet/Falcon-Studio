import { t, getLang } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum, fmtChangeValue, fmtDuration, clockTime, dateLabel } from '../core/format.js';
import { eventText, eventKindLabel, eventAuthorLabel } from '../core/events.js';
import { PARAMETER_BY_ID } from '../data/parameters.js';
import { modeName } from '../ui/parts.js';
import { equivalentBandwidthHz, MOCK_PLANT } from '../session/sim.js';

const KINDS = ['motion', 'config', 'calibration', 'capture', 'falcon', 'fault', 'system'];

function liveLoopLabel(session) {
  const bw = session.read(108) ?? 0;
  if (bw > 0) return t('rec.loop.auto', { hz: fmtNum(bw, { decimals: 0 }) });
  const kp = session.read(69) ?? 0;
  const hz = equivalentBandwidthHz({ velocityKp: kp, plant: MOCK_PLANT });
  return t('rec.loop.manual', { hz: fmtNum(hz, { decimals: 1 }) });
}

function runTitle(run) {
  return run.titleKey ? t(run.titleKey) : run.id;
}

function runSummary(run, session) {
  if (run.live) return t('rec.liveRun.summary', { mode: modeName(session.mode), loop: liveLoopLabel(session) });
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
    body = `<div class="story-empty">${icon('book')}<p>${esc(t(query ? 'rec.filterEmpty' : 'rec.filterEmpty'))}</p></div>`;
  } else {
    body = `<ol class="story-list">${events.map((ev) => {
      const text = eventText(ev);
      const kind = ev.kind;
      return `<li class="story-item story-item--${esc(kind)}">
        <div class="story-time mono"><span>${esc(clockTime(ev.at))}</span><small>+${esc(fmtNum(ev.elapsedS ?? 0, { decimals: 1 }))} s</small></div>
        <div class="story-rail" aria-hidden="true"><span class="story-dot"></span></div>
        <div class="story-body">
          <div class="story-head">
            <span class="story-kind">${kind === 'falcon' ? icon('spark') : ''}${esc(eventKindLabel(kind))}</span>
            <span class="story-author">${esc(eventAuthorLabel(ev))}</span>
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
        <div><span class="eyebrow">STORY</span><h2 class="rec-section-title">${esc(t('rec.story'))}</h2><p class="rec-section-sub">${esc(t('rec.storySub'))}</p></div>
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
  const rows = [];
  if (recording) {
    rows.push(`<div class="capture-row capture-row--recording">
      <div class="capture-icon">${icon('recordDot')}</div>
      <div class="capture-main">
        <div class="capture-name"><span class="pulse-dot"></span>${esc(t('rec.recordingNow'))} <span class="mono" data-rec-live-time>REC 0:00</span></div>
        <div class="capture-meta">${esc(t('rec.recordingSub'))}</div>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" data-act="stop-recording" data-focus-key="rec-stop-recording">${icon('stop')}<span>${esc(t('rec.stopRecording'))}</span></button>
    </div>`);
  }
  for (const cap of captures) {
    const meta = t('rec.captureSub', { samples: cap.samples?.length ?? 0, rate: cap.sampleRate ?? 100, duration: fmtNum(cap.duration, { decimals: 1 }) });
    rows.push(`<div class="capture-row">
      <div class="capture-icon">${icon('capture')}</div>
      <div class="capture-main">
        <div class="capture-name">${esc(t('rec.captureName', { n: cap.n }))}<span class="tag tag--jade">${esc(t('rec.captureStatus.complete'))}</span>${cap.gapCount ? `<span class="tag tag--amber">${esc(t('rec.captureGaps', { n: cap.gapCount }))}</span>` : ''}</div>
        <div class="capture-meta mono">${esc(meta)}</div>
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
      <div class="rec-card-head"><div><span class="eyebrow">CAPTURES</span><h2 class="rec-section-title">${esc(t('rec.captures'))}</h2></div><span class="rec-count mono">${captures.length}</span></div>
      <p class="rec-card-sub">${esc(t('rec.capturesSub'))}</p>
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
      <div class="rec-card-head"><div><span class="eyebrow">CHANGES</span><h2 class="rec-section-title">${esc(t('rec.changes'))}</h2></div><span class="rec-count mono">${groups.reduce((a, g) => a + g.changes.length, 0)}</span></div>
      <p class="rec-card-sub">${esc(t('rec.changesSub'))}</p>
      <div class="change-list">${body}</div>
    </section>`;
}

function trafficMarkup(run) {
  const rows = run?.traffic ?? [];
  return `
    <section class="rec-traffic" aria-label="${esc(t('rec.traffic'))}">
      <div class="rec-section-head">
        <div><span class="eyebrow">PROTOCOL</span><h2 class="rec-section-title">${esc(t('rec.traffic'))}</h2><p class="rec-section-sub">${esc(t('rec.trafficSub'))}</p></div>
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
      <p class="traffic-caption">${icon('info')}<span>${esc(t('rec.trafficNote'))}</span></p>
    </section>`;
}

function factsMarkup(app, run) {
  const session = app.session;
  const live = Boolean(run.live);
  const out = live ? t(`out.${session.effectiveOutput}`) : t('out.disabled');
  const facts = [
    { labelKey: 'rec.fact.source', value: live ? 'Mock · Virtual Motor' : 'Mock archive' },
    { labelKey: 'rec.fact.device', value: `${session.device.name} · Mock` },
    { labelKey: 'rec.fact.firmware', value: session.device.firmware },
    { labelKey: 'rec.fact.protocol', value: 'UART V1 · 1' },
    { labelKey: 'rec.fact.control', value: live ? 'Operator' : 'Mock archive' },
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

function detailMarkup(app, run) {
  const session = app.session;
  const summary = runSummary(run, session);
  const tags = [];
  if (run.live) tags.push(`<span class="tag tag--ember"><i class="pulse-dot"></i>${esc(t('rec.live'))}</span>`);
  if (run.example) tags.push(`<span class="tag">${esc(t('rec.example'))}</span>`);
  if (run.kind === 'calibration') tags.push(`<span class="tag tag--amber">${esc(t('rec.calibration'))}</span>`);
  const example = Boolean(run.example);
  return `
    <div class="rec-detail" data-rec-detail data-rec-live data-run-id="${esc(run.id)}">
      <header class="rec-head">
        <div class="rec-head-top">
          <div class="rec-head-tags"><span class="eyebrow">${esc(t('rec.eyebrow'))} · ${esc(run.id)}</span>${tags.join('')}</div>
          <div class="rec-head-actions">
            ${example ? `<span class="readonly-note">${icon('lock')}<span>${esc(t('rec.exampleReadOnly'))}</span></span>` : ''}
            <button type="button" class="btn btn-secondary btn-sm" data-act="export-run" data-focus-key="rec-export-run" ${example ? `disabled title="${esc(t('rec.exportExampleDisabled'))}"` : ''}>${icon('download')}<span>${esc(t('rec.exportRun'))}</span></button>
          </div>
        </div>
        <h1 class="rec-title">${esc(runTitle(run))}</h1>
        <p class="rec-summary">${esc(summary)}</p>
        ${factsMarkup(app, run)}
      </header>
      <div class="rec-grid">
        ${storyMarkup(app, run, app.ui.recQuery.trim().toLowerCase())}
        <aside class="rec-rail">
          ${capturesMarkup(app, run)}
          ${changesMarkup(app, run)}
        </aside>
      </div>
      ${trafficMarkup(run)}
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
    || (filter === 'calibration' && r.kind === 'calibration');
  const filtered = allRuns.filter((r) => matchesFilter(r) && runMatches(r, session, q));
  let run = session.getRun(app.state.selectedRunId);
  if (!run || !filtered.some((r) => r.id === run.id)) run = filtered[0] ?? null;
  const filters = [
    { id: 'all', key: 'rec.runFilter.all', count: allRuns.length },
    { id: 'live', key: 'rec.runFilter.live', count: allRuns.filter((r) => r.live).length },
    { id: 'examples', key: 'rec.runFilter.examples', count: allRuns.filter((r) => r.example).length },
    { id: 'calibration', key: 'rec.runFilter.calibration', count: allRuns.filter((r) => r.kind === 'calibration').length },
  ];
  return `
    <div class="view rec-view" data-view="record">
      <aside class="rec-list-col" aria-label="${esc(t('rec.runs'))}">
        <div class="rec-list-head">
          <span class="eyebrow">${esc(t('rec.eyebrow'))}</span>
          <h1 class="rec-list-title">${esc(t('rec.title'))}</h1>
          <p class="rec-list-sub">${esc(t('rec.sub'))}</p>
          <div class="rec-search">
            <span class="rec-search-icon" aria-hidden="true">${icon('search')}</span>
            <input class="input" type="search" placeholder="${esc(t('rec.search'))}" aria-label="${esc(t('rec.search'))}" value="${esc(app.ui.recQuery)}" data-input="rec-query" data-focus-key="rec-search" autocomplete="off" spellcheck="false">
          </div>
          <div class="rec-filters" role="group" aria-label="${esc(t('rec.runs'))}">
            ${filters.map((f) => `<button type="button" class="filter-chip ${filter === f.id ? 'is-active' : ''}" data-act="rec-filter" data-filter="${f.id}" data-focus-key="rec-filter-${f.id}">${esc(t(f.key))} <span class="mono">${f.count}</span></button>`).join('')}
          </div>
          <div class="rec-list-meta"><span>${icon('book')} ${esc(t('rec.mockArchive'))}</span><span class="mono">${filtered.length} / ${allRuns.length}</span></div>
        </div>
        <div class="run-list">${runList(app, filtered, run?.id)}</div>
        <div class="rec-list-foot">${icon('info')}<span>${esc(t('rec.factsNote'))}</span></div>
      </aside>
      <section class="rec-detail-col" aria-label="${esc(t('rec.title'))}">
        ${run ? detailMarkup(app, run) : `<div class="rec-detail-empty"><div class="rec-empty-mark">${icon('search')}</div><h2>${esc(t('rec.searchEmpty'))}</h2><p>${esc(t('rec.sub'))}</p></div>`}
      </section>
    </div>`;
}
