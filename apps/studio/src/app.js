import { MockBench } from './session/mock-bench.js';
import { CALIBRATION_STAGE_MODEL, stageLanes, deriveLoopGains, equivalentBandwidthHz, MOCK_PLANT } from './session/sim.js';
import { t, setLang, getLang } from './core/i18n.js';
import { loadPrefs, savePrefs, applyTheme, applyLang, resolveTheme } from './core/theme.js';
import { icon, brandMark } from './core/icons.js';
import { esc, fmtNum, fmtParam, fmtDuration, clockTime, parseNumberInput } from './core/format.js';
import { PARAMETER_BY_ID, PARAMETERS } from './data/parameters.js';
import { ScopeController } from './ui/scope.js';
import { readoutBandInner, annotationMarkup, outputInfo, modeName, calPhaseInfo, annotationCategory, annotationLiveText, falconDotInfo } from './ui/parts.js';
import { renderConnect } from './views/connect.js';
import { renderBench } from './views/bench.js';
import { renderTune } from './views/tune.js';
import { renderCalibrate } from './views/calibrate.js';
import { renderRecord } from './views/record.js';
import { renderFalcon, falconAnswerFor } from './overlays/falcon.js';
import { renderPlan } from './overlays/plan.js';
import { renderDevice } from './overlays/device.js';
import { renderLedger } from './overlays/ledger.js';
import { renderCapture } from './overlays/capture.js';
import { renderSettings } from './overlays/settings.js';
import { renderPalette } from './overlays/palette.js';
import { buildCaptureCsv, buildRunExport, buildPlanExport, downloadCsv, downloadJson, downloadText, safeFileStem } from './core/export.js';
import { createLocalRunStore } from './core/run-store.js';
import { allocateRunId, applyAnnotationEdit, buildAutoRecord, recordToRunView, refreshRunViewArchive, sealRecord } from './core/run-archive.js';
import { buildCopySummary, buildReadableReport, manifestFilename, reportFilename } from './core/evidence.js';

const AUTOSAVE_REASON = {
  change: 'state',
  applied: 'apply',
  saved: 'save',
  'calibration-done': 'calibration',
  record: 'capture',
  'plan-done': 'plan-done',
  'plan-cancelled': 'plan-cancel',
  reconnect: 'reconnect',
  fault: 'fault',
};

const AUTOSAVE_PRIORITY = {
  state: 1,
  apply: 2,
  save: 3,
  calibration: 4,
  capture: 5,
  stop: 6,
  reconnect: 7,
  'plan-cancel': 8,
  'plan-done': 9,
  fault: 10,
  annotation: 11,
  manual: 12,
  seal: 13,
};

/** Advance a scenario session in the same 50 ms steps the live loop uses (tick caps dt at 500 ms). */
function advance(session, ms) {
  let left = ms;
  while (left > 0) {
    const step = Math.min(50, left);
    session.tick(step);
    left -= step;
  }
}

function cssEscape(value) {
  try {
    return window.CSS?.escape ? window.CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&');
  } catch {
    return String(value);
  }
}

function freshUi() {
  return {
    calStageId: 'encoder',
    calAck: false,
    recQuery: '',
    recFilter: 'all',
    storyKind: 'all',
    falconAnswer: null,
    falconInput: '',
    paletteQuery: '',
    paletteIndex: 0,
    planAuth: false,
    deleteConfirm: null,
    captureView: null,
    ledgerQuery: '',
    ledgerGroup: 'all',
    ledgerOpen: new Set(),
    ledgerNotice: null,
  };
}

function navMarkup(app) {
  const items = [
    { view: 'bench', key: 'nav.bench', icon: 'activity' },
    { view: 'tune', key: 'nav.tune', icon: 'sliders' },
    { view: 'calibrate', key: 'nav.calibrate', icon: 'target' },
    { view: 'record', key: 'nav.record', icon: 'history' },
  ];
  return `<nav class="mast-nav" aria-label="${esc(t('nav.bench'))} · ${esc(t('nav.tune'))} · ${esc(t('nav.calibrate'))} · ${esc(t('nav.record'))}">
    ${items.map((it) => `<button type="button" class="mast-nav-btn ${app.state.view === it.view ? 'is-active' : ''}" data-act="nav" data-view="${it.view}" data-focus-key="nav-${it.view}" aria-current="${app.state.view === it.view ? 'page' : 'false'}">${icon(it.icon)}<span>${esc(t(it.key))}</span></button>`).join('')}
  </nav>`;
}

function topbarMarkup(app) {
  const s = app.session;
  const info = outputInfo(s);
  const dot = falconDotInfo(s);
  return `<header class="masthead">
    <button type="button" class="mast-brand" data-act="nav" data-view="bench" data-focus-key="top-brand" aria-label="Falcon Studio — ${esc(t('nav.bench'))}">
      ${brandMark('brandmark--mast')}
      <span class="mast-brand-text"><span class="brand-word">Falcon Studio</span><span class="mast-tag mono">GEN 2 · <span class="mast-preview">${esc(t('common.preview'))}</span></span></span>
    </button>
    ${navMarkup(app)}
    <div class="mast-right">
      <button type="button" class="mast-tool mast-falcon" data-act="open-falcon" data-focus-key="top-falcon" title="${esc(t('top.falconAria'))}">${icon('spark')}<span>${esc(t('top.falcon'))}</span><i class="falcon-dot" data-falcon-dot data-tone="${dot.tone}" title="${esc(dot.text)}"></i></button>
      <button type="button" class="mast-tool mast-cmd" data-act="open-palette" data-focus-key="top-palette" title="${esc(t('top.commands'))}">${icon('search')}<span>${esc(t('top.commands'))}</span><kbd>Ctrl K</kbd></button>
      <button type="button" class="btn-icon mast-icon" data-act="open-settings" data-focus-key="top-settings" aria-label="${esc(t('top.settings'))}" title="${esc(t('top.settings'))}">${icon('settings')}</button>
      <button type="button" class="device-chip" data-act="open-device" data-focus-key="top-device" title="${esc(t('top.device'))}">
        <i class="device-chip-led" data-tone="${info.tone}"></i>
        <span class="device-chip-text"><span class="device-chip-name">Mock</span><span class="device-chip-meta mono">${esc(t('status.gen', { n: String(s.connection.generation).padStart(2, '0') }))}</span></span>
        ${icon('chevronDown')}
      </button>
      <button type="button" class="stop-btn" data-act="stop" data-focus-key="top-stop" title="${esc(t('top.stopTitle'))}" aria-label="${esc(t('top.stop'))}">${icon('stop')}<span>STOP</span></button>
    </div>
  </header>`;
}

function statusbarMarkup(app) {
  const s = app.session;
  const info = outputInfo(s);
  return `<footer class="statusbar" aria-label="${esc(t('status.mock'))}">
    <div class="status-left">
      <span class="status-item status-mock"><i class="status-led"></i>${esc(t('status.mock'))}</span>
      <span class="status-item status-wire">${esc(t('status.noWire'))}</span>
      <span class="status-item status-gen mono">${esc(t('status.gen', { n: String(s.connection.generation).padStart(2, '0') }))}</span>
      <span class="status-item status-stream" title="${esc(t('status.streamTitle'))}">${esc(t('status.stream'))}</span>
      <span class="status-item mono" data-status-out></span>
      <span class="status-item" data-status-faults></span>
      <span class="status-item status-rec" data-status-rec hidden></span>
    </div>
    <div class="status-right">
      <span class="status-item" title="${esc(t('status.ownerTitle'))}">${icon('unlock')}<span>${esc(t('status.owner'))}</span></span>
      <span class="status-item mono" data-status-seq></span>
      <span class="status-item status-preview">${esc(t('common.preview'))}</span>
    </div>
  </footer>`;
}

function workspaceHtml(app) {
  const views = { bench: renderBench, tune: renderTune, calibrate: renderCalibrate, record: renderRecord };
  const viewHtml = (views[app.state.view] ?? renderBench)(app);
  return `${topbarMarkup(app)}<main class="workspace" id="workspace" tabindex="-1">${viewHtml}</main>${statusbarMarkup(app)}<div id="toasts" class="toast-stack" role="status" aria-live="polite" aria-atomic="false"></div>`;
}

export class App {
  constructor() {
    this.prefs = loadPrefs();
    setLang(this.prefs.lang);
    applyLang(this.prefs.lang);
    applyTheme(this.prefs.theme);
    this.state = { screen: 'connect', view: 'bench', overlay: null, selectedRunId: 'R-042' };
    this.ui = freshUi();
    this.session = null;
    this.store = null;
    this._archiveLoaded = false;
    this._archiveLoading = true;
    this._archiveReady = this._openArchive();
    this._saveChain = Promise.resolve();
    this._autosaveTimer = null;
    this._autosaveReason = null;
    this._autosavePriority = 0;
    this._autosaveSession = null;
    this._preparingSession = false;
    this._entering = false;
    this.scopes = [];
    this._needsRender = false;
    this._dispatching = false;
    this._focusNext = null;
    this._overlayReturnFocus = null;
    this._eventToasts = [];
    this._annotationCat = null;
    this._lastAnnotationHtml = null;
    this._pendingBeforeTick = null;
    this._composing = false;
    this._bindGlobal();
    this._setupMedia();
    this._timer = setInterval(() => this._tick(), 50);
    this.render();
  }

  // ── local archive / evidence persistence ──────────────────────────────────
  async _openArchive() {
    try {
      this.store = createLocalRunStore();
      await this.store.open();
    } catch {
      try {
        this.store = createLocalRunStore({ backend: null });
        await this.store.open();
      } catch {
        this.store = null;
      }
    }
    this._archiveLoaded = Boolean(this.store);
    this._archiveLoading = false;
    // A workspace session may have been installed while IndexedDB was opening.
    if (this.session) this._refreshArchived(this.session);
    if (this.state.screen === 'connect' || this.state.screen === 'workspace') this.render();
  }

  _refreshArchived(session = this.session) {
    if (!session) return;
    session.archivedRuns = this.store ? this.store.list().map(recordToRunView) : [];
  }

  _sessionOptions(extra = {}) {
    const records = this.store ? this.store.list() : [];
    return {
      archivedRuns: records.map(recordToRunView),
      runId: allocateRunId([...records.map((r) => r.id), 'R-040', 'R-041']),
      ...extra,
    };
  }

  _cancelAutosave() {
    if (this._autosaveTimer) clearTimeout(this._autosaveTimer);
    this._autosaveTimer = null;
    this._autosaveReason = null;
    this._autosavePriority = 0;
    this._autosaveSession = null;
  }

  _scheduleAutosave(reason = 'state', delay = 120) {
    if (this.state.screen !== 'workspace' || !this.session || !this._archiveLoaded || !this.store || this._preparingSession) return;
    const run = this.session.currentRun;
    if (!run || run.example) return;
    const priority = AUTOSAVE_PRIORITY[reason] ?? 0;
    if (this._autosaveTimer) {
      if (priority < this._autosavePriority) return;
      clearTimeout(this._autosaveTimer);
    }
    this._autosaveReason = reason;
    this._autosavePriority = priority;
    this._autosaveSession = this.session;
    this._autosaveTimer = setTimeout(() => {
      this._autosaveTimer = null;
      const pendingReason = this._autosaveReason ?? 'state';
      const pendingSession = this._autosaveSession;
      this._autosaveReason = null;
      this._autosaveSession = null;
      this._autosavePriority = 0;
      if (pendingSession && this.session === pendingSession && this.state.screen === 'workspace') {
        this._enqueueAutosave(pendingReason, pendingSession, { manual: false });
      }
    }, delay);
  }

  _enqueueAutosave(reason = 'state', session = this.session, { manual = false } = {}) {
    if (!this._archiveLoaded || !this.store || !session) return Promise.resolve(null);
    const run = session.currentRun;
    if (!run || run.example) return Promise.resolve(null);
    const runId = run.id;
    const task = this._saveChain.then(async () => {
      if (!this.store) return null;
      const previous = this.store.get(runId);
      let record;
      try {
        record = buildAutoRecord({
          run: session.currentRun,
          session,
          now: Date.now(),
          reason: reason ?? 'state',
          existing: previous,
        });
      } catch (error) {
        this.toast(t('rec.storeWriteFailed'), 'error');
        return null;
      }
      let meta;
      try {
        meta = await this.store.putRecord(record);
      } catch (error) {
        this.toast(t('rec.storeWriteFailed'), 'error');
        return null;
      }
      this._afterRecordSaved(record, meta, session, { manual, previous });
      return { record, meta };
    });
    this._saveChain = task.catch(() => null);
    return task;
  }

  async _flushAutosave(reason = 'state', { force = true, manual = false } = {}) {
    if (!this._archiveLoaded || !this.store || !this.session) return null;
    if (this._autosaveTimer) {
      clearTimeout(this._autosaveTimer);
      this._autosaveTimer = null;
      reason = this._autosaveReason ?? reason;
      this._autosaveReason = null;
      this._autosaveSession = null;
      this._autosavePriority = 0;
    } else if (!force) {
      return null;
    }
    const session = this.session;
    const result = await this._enqueueAutosave(reason, session, { manual });
    await this._saveChain;
    return result;
  }

  _afterRecordSaved(record, meta, session, { manual = false, previous = null } = {}) {
    this._refreshArchived(session);
    if (meta?.evicted?.length) {
      this.toast(t('rec.evicted', { max: this.store?.maxRecords ?? 20, ids: meta.evicted.map((e) => e.id).join(', ') }), 'warn');
    }
    if (meta?.reason === 'write-failed' || (meta && (!meta.persistent || meta.degraded))) {
      if (meta.reason === 'write-failed') this.toast(t('rec.storeWriteFailed'), 'error');
    }
    if (manual) {
      if (previous?.status === 'sealed') this.toast(t('rec.savedNewRevision', { rev: record.revision }), 'ok');
      else this.toast(t('rec.savedDraft', { id: record.id, rev: record.revision }), 'ok');
    }
    const typing = this.state.overlay?.type === 'capture';
    if (!typing) {
      const recordView = this.state.screen === 'workspace' && this.state.view === 'record' && this.state.selectedRunId === record.id;
      if (recordView || this.state.overlay?.type === 'plan') this.render();
    }
    return { record, meta };
  }

  // ── plumbing ──────────────────────────────────────────────────────────────
  _bindGlobal() {
    document.addEventListener('click', (e) => this._onClick(e));
    document.addEventListener('input', (e) => this._onInput(e));
    document.addEventListener('change', (e) => this._onChange(e));
    document.addEventListener('keydown', (e) => this._onKeyDown(e));
    document.addEventListener('compositionstart', () => { this._composing = true; });
    document.addEventListener('compositionend', (e) => {
      this._composing = false;
      const el = e.target.closest?.('[data-input]');
      if (el && ['palette-query', 'ledger-query', 'rec-query'].includes(el.dataset.input)) this._handleSearchInput(el.dataset.input, el.value);
      if (el?.dataset.input === 'capture-note') this._applyCaptureNote(el);
    });
  }

  _setupMedia() {
    try {
      this._mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => {
        if (this.prefs.theme === 'system') {
          applyTheme('system');
          this.scopes.forEach((s) => s.invalidate());
        }
      };
      if (this._mq.addEventListener) this._mq.addEventListener('change', onChange);
      else if (this._mq.addListener) this._mq.addListener(onChange);
    } catch { /* Media queries unavailable: "system" falls back to light. */ }
  }

  _onSessionEvent(evt) {
    if (this._preparingSession) return;
    if (evt.type !== 'observation' && evt.type !== 'plan-cleared') {
      const reason = AUTOSAVE_REASON[evt.type];
      if (reason) this._scheduleAutosave(reason, evt.type === 'change' ? 160 : 120);
    }
    if (this._dispatching) return;
    if (evt.type === 'observation') return;
    if (evt.type === 'calibration-done') {
      const stage = t(`cal.step.${evt.stageId}`);
      this._eventToasts.push({ message: t(evt.success ? 'toast.calStageDone' : 'toast.calStageFailed', { stage }), tone: evt.success ? 'ok' : 'error' });
    } else if (evt.type === 'reconnect') {
      this._eventToasts.push({ message: t('toast.reconnected', { n: this.session.connection.generation }), tone: 'ok' });
    }
    this._needsRender = true;
  }

  _subscribe(session) {
    session.subscribe((evt) => this._onSessionEvent(evt));
  }

  _tick() {
    if (this.state.screen !== 'workspace' || !this.session) return;
    const prevPending = this.session.pending ? { action: this.session.pending.action } : null;
    this.session.tick(50);
    if (prevPending && !this.session.pending) {
      const map = { arm: 'toast.armed', start: 'toast.started', stop: 'toast.stopped', clear: 'toast.faultCleared' };
      if (map[prevPending.action]) this._eventToasts.push({ message: t(map[prevPending.action]), tone: 'ok' });
    }
    if (this._needsRender) {
      this.render();
    } else {
      this._afterTick();
    }
    this._flushEventToasts();
  }

  _flushEventToasts() {
    while (this._eventToasts.length) {
      const item = this._eventToasts.shift();
      this.toast(item.message, item.tone);
    }
  }

  toast(message, tone = 'neutral') {
    const host = document.getElementById('toasts');
    if (!host) {
      this._eventToasts.push({ message, tone });
      return;
    }
    const iconName = tone === 'error' ? 'alert' : tone === 'ok' ? 'checkCircle' : tone === 'warn' ? 'info' : 'info';
    const el = document.createElement('div');
    el.className = `toast toast--${tone}`;
    el.innerHTML = `${icon(iconName)}<span>${esc(message)}</span>`;
    host.appendChild(el);
    while (host.children.length > 4) host.firstElementChild?.remove();
    setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 220);
    }, 3400);
  }

  _renderShell() {
    const root = document.getElementById('app');
    const overlay = this._overlayHtml();
    root.innerHTML = `${workspaceHtml(this)}${overlay ? `<div class="overlay-root" data-overlay-root>${overlay}</div>` : ''}`;
    // A modal overlay must isolate the page behind it, except for the global
    // STOP control, which stays reachable while a dialog is open.
    if (overlay) {
      for (const sel of ['.mast-brand', '.mast-nav', '.mast-tool', '.mast-icon', '.device-chip', '#workspace', '.statusbar', '.skip-link']) {
        document.querySelectorAll(sel).forEach((el) => { el.inert = true; });
      }
    } else {
      const skip = document.querySelector('.skip-link');
      if (skip) skip.inert = false;
    }
  }

  render() {
    this._needsRender = false;
    const keepToasts = [...(document.getElementById('toasts')?.children ?? [])];
    const active = document.activeElement;
    const activeKey = active?.dataset?.focusKey ?? null;
    const target = this._focusNext ?? (activeKey ? `[data-focus-key="${cssEscape(activeKey)}"]` : null);
    this._focusNext = null;
    this._destroyScopes();
    this._annotationCat = null;
    this._lastAnnotationHtml = null;
    document.title = `Falcon Studio — ${getLang() === 'zh' ? '运动控制工作台' : 'Motion engineering workspace'} · ${t('common.preview')}`;
    const skip = document.querySelector('.skip-link');
    if (skip) {
      skip.textContent = t('common.skip');
      skip.setAttribute('href', this.state.screen === 'connect' ? '#connect-main' : '#workspace');
    }
    const root = document.getElementById('app');
    if (!root) return;
    if (this.state.screen === 'connect') {
      root.innerHTML = `${renderConnect(this)}<div id="toasts" class="toast-stack" role="status" aria-live="polite" aria-atomic="false"></div>`;
    } else {
      this._renderShell();
    }
    const toastHost = document.getElementById('toasts');
    if (toastHost && keepToasts.length) {
      for (const el of keepToasts) toastHost.appendChild(el);
    }
    this._mountScopes();
    this._afterTick();
    this._afterRender(target);
  }

  _afterRender(selector) {
    let el = null;
    if (selector === 'view') {
      el = document.querySelector('#workspace [data-view]');
      if (el && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    } else if (selector) {
      el = document.querySelector(selector);
    }
    if (!el && this.state.overlay) el = document.querySelector('[data-overlay-panel]');
    if (!el && this.state.overlay?.type === 'palette') el = document.getElementById('palette-input');
    if (el) {
      try { el.focus({ preventScroll: true }); } catch { el.focus?.(); }
    }
    if (this.state.overlay?.type === 'palette') {
      document.querySelector('.palette-item.is-active')?.scrollIntoView({ block: 'nearest' });
    }
  }

  _destroyScopes() {
    for (const sc of this.scopes) {
      try { sc.destroy(); } catch { /* ignore */ }
    }
    this.scopes = [];
  }

  _mountScopes() {
    for (const host of document.querySelectorAll('[data-scope-host]')) {
      const kind = host.dataset.scopeHost;
      if (kind === 'live') {
        const sc = new ScopeController(host, {
          app: this,
          session: this.session,
          mode: 'live',
          toolbarMode: this.state.view === 'tune' ? 'tune' : 'bench',
          onAction: (a) => this.handleScopeAction(a),
        });
        this.scopes.push(sc);
      } else if (kind === 'capture') {
        const run = this.session.getRun(host.dataset.runId);
        const capture = run?.captures?.find((c) => c.id === host.dataset.captureId);
        if (!capture) continue;
        const view = this.ui.captureView && this.ui.captureView.runId === run.id && this.ui.captureView.captureId === capture.id
          ? this.ui.captureView
          : this._buildCaptureDraft(run, capture);
        const initialView = {
          cursorMode: Boolean(view.cursorMode),
          cursors: {
            a: view.cursors?.a == null ? null : capture.from + view.cursors.a,
            b: view.cursors?.b == null ? null : capture.from + view.cursors.b,
          },
        };
        const sc = new ScopeController(host, {
          app: this,
          session: this.session,
          mode: 'capture',
          samples: capture.samples,
          timeOrigin: capture.from,
          toolbarMode: 'capture',
          initialView,
          onViewChange: (state) => {
            const cur = this.ui.captureView;
            if (!cur || cur.runId !== run.id || cur.captureId !== capture.id) return;
            const duration = capture.to - capture.from;
            const toRelative = (value) => {
              if (!Number.isFinite(value)) return null;
              return Math.round(Math.max(0, Math.min(duration, value - capture.from)) * 1000) / 1000;
            };
            cur.cursors = { a: toRelative(state.cursors?.a), b: toRelative(state.cursors?.b) };
            cur.cursorMode = Boolean(state.cursorMode);
            this._syncCaptureDraftDom(cur);
            this._markCaptureDirty();
          },
        });
        this.scopes.push(sc);
      } else if (kind === 'calibration') {
        const stageId = host.dataset.calStage;
        const sc = new ScopeController(host, {
          app: this,
          session: this.session,
          mode: 'calibration',
          toolbarMode: 'calibration',
          duration: CALIBRATION_STAGE_MODEL[stageId]?.durationS ?? 5,
          lanes: stageLanes(stageId),
          getSamples: () => this._calScopeSamples(stageId),
          empty: { titleKey: 'cal.traceEmptyTitle', bodyKey: stageId === 'cogging' ? 'cal.traceEmptyBodyCogging' : 'cal.traceEmptyBody' },
        });
        this.scopes.push(sc);
      }
    }
  }

  _calScopeSamples(stageId) {
    const s = this.session;
    const cal = s.calibration;
    if ((cal.state === 'running' || cal.state === 'cancelling') && cal.stageId === stageId) {
      return (cal.trace?.samples ?? []).filter((x) => x.t <= cal.elapsed + 0.001);
    }
    if (s.calLastTrace?.stageId === stageId) return s.calLastTrace.trace.samples;
    return [];
  }

  _afterTick() {
    if (this.state.screen !== 'workspace' || !this.session) return;
    const s = this.session;
    // Bench readout band
    const readout = document.querySelector('[data-readout-band]');
    if (readout && this.state.view === 'bench') readout.innerHTML = readoutBandInner(s);
    // Annotation: replace only when the state category changes; update text in place otherwise.
    const ann = document.querySelector('[data-annotation]');
    if (ann) {
      const cat = annotationCategory(s);
      if (cat !== this._annotationCat) {
        const focused = document.activeElement;
        const fk = focused && ann.contains(focused) ? focused.dataset.focusKey : null;
        ann.outerHTML = annotationMarkup(this);
        this._annotationCat = cat;
        if (fk) document.querySelector(`[data-focus-key="${cssEscape(fk)}"]`)?.focus();
      } else {
        const live = annotationLiveText(s);
        if (live) {
          const bodyEl = ann.querySelector('.annotation-body');
          if (bodyEl) bodyEl.textContent = live.body;
          const metaEl = ann.querySelector('.annotation-meta');
          if (metaEl) metaEl.textContent = live.meta;
        }
      }
    }
    // top bar Falcon dot
    const dot = document.querySelector('[data-falcon-dot]');
    if (dot) {
      const info = falconDotInfo(s);
      dot.dataset.tone = info.tone;
      dot.title = info.text;
    }
    // status bar
    const outEl = document.querySelector('[data-status-out]');
    if (outEl) outEl.textContent = `${t('status.output')} · ${t(`out.${s.effectiveOutput}Short`)}`;
    const faultEl = document.querySelector('[data-status-faults]');
    if (faultEl) {
      const n = s.fault ? 1 : 0;
      faultEl.textContent = n ? t('status.faults', { n }) : t('status.faultsNone');
      faultEl.dataset.tone = n ? 'danger' : 'neutral';
    }
    const recEl = document.querySelector('[data-status-rec]');
    if (recEl) {
      recEl.hidden = !s.recording;
      if (s.recording) recEl.textContent = t('status.recording', { time: this._recClock() });
    }
    const seqEl = document.querySelector('[data-status-seq]');
    if (seqEl) seqEl.textContent = t('status.store', { seq: s.saveSeq });
    // scopes
    this.scopes.forEach((sc) => sc.invalidate());
    // plan progress
    if (s.planRun?.status === 'running') {
      const fill = document.querySelector('[data-plan-progress]');
      if (fill) {
        const pct = Math.round((s.planRun.progress ?? 0) * 100);
        fill.style.width = `${pct}%`;
        fill.closest('[role="progressbar"]')?.setAttribute('aria-valuenow', String(pct));
        const pctEl = document.querySelector('.plan-percent');
        if (pctEl) pctEl.textContent = `${pct}%`;
        const tgtEl = document.querySelector('.plan-live-target .mono');
        if (tgtEl) tgtEl.textContent = `${fmtNum(s.targets.velocity.omega, { decimals: 1 })} rad/s · ${t('mode.velocity')}`;
      }
    }
    // calibration progress
    if (s.calibration.state === 'running' || s.calibration.state === 'cancelling') {
      const fill = document.querySelector('[data-cal-progress]');
      if (fill) {
        const pct = Math.max(0, Math.min(100, (s.calibration.elapsed / Math.max(0.1, s.calibration.durationS)) * 100));
        fill.style.width = `${pct}%`;
        fill.closest('[role="progressbar"]')?.setAttribute('aria-valuenow', String(Math.round(pct)));
        const el = document.querySelector('[data-cal-elapsed]');
        if (el) el.textContent = fmtNum(s.calibration.elapsed, { decimals: 1 });
        const phaseEl = document.querySelector('[data-cal-phase]');
        if (phaseEl) {
          const phase = calPhaseInfo(s);
          phaseEl.textContent = `${phase.label}${phase.total ? ` · ${phase.index}/${phase.total}` : ''}`;
        }
      }
    }
    // record live timers
    const recTimeEl = document.querySelector('[data-rec-live-time]');
    if (recTimeEl) recTimeEl.textContent = t('scope.recordingBadge', { time: this._recClock() });
    document.querySelectorAll('[data-rec-live-duration]').forEach((el) => { el.textContent = fmtDuration(s.elapsedS); });
    if (this.state.view === 'record') {
      const liveCounts = document.querySelectorAll('.run-item .run-item-meta');
      // capture counts and titles are refreshed on structural events; timers above update continuously.
    }
    // calibration header percentage (static at render time; keep it live with the run)
    if (s.calibration.state === 'running' || s.calibration.state === 'cancelling') {
      const headerPct = document.querySelector('[data-cal-progress-text]');
      if (headerPct) headerPct.textContent = `${Math.max(0, Math.min(100, Math.round((s.calibration.elapsed / Math.max(0.1, s.calibration.durationS)) * 100)))}%`;
    }
  }

  _recClock() {
    if (!this.session?.recording) return '0:00';
    const sec = Math.floor(this.session.recordingElapsedS());
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }

  _overlayHtml() {
    const o = this.state.overlay;
    if (!o) return '';
    switch (o.type) {
      case 'falcon': return renderFalcon(this);
      case 'plan': return renderPlan(this);
      case 'device': return renderDevice(this);
      case 'ledger': return renderLedger(this);
      case 'capture': {
        const { run, capture } = this._captureFromOverlay();
        return capture ? renderCapture(this, { run, capture }) : '';
      }
      case 'settings': return renderSettings(this);
      case 'palette': return renderPalette(this, this.paletteFiltered(), this.ui.paletteIndex);
      default: return '';
    }
  }

  _captureFromOverlay() {
    const o = this.state.overlay;
    if (!o || o.type !== 'capture') return { run: null, capture: null };
    const run = this.session?.getRun(o.runId) ?? null;
    const capture = run?.captures?.find((c) => c.id === o.captureId) ?? null;
    if (run && capture && (!this.ui.captureView || this.ui.captureView.runId !== run.id || this.ui.captureView.captureId !== capture.id)) {
      this.ui.captureView = this._buildCaptureDraft(run, capture);
    }
    return { run, capture };
  }

  _buildCaptureDraft(run, capture) {
    const record = this.store?.get(run?.id) ?? null;
    const ann = record?.annotations?.[capture?.id] ?? null;
    return {
      runId: run?.id ?? null,
      captureId: capture?.id ?? null,
      cursors: { a: ann?.cursors?.a ?? null, b: ann?.cursors?.b ?? null },
      cursorMode: Boolean(ann?.cursorMode),
      note: ann?.note ?? '',
    };
  }

  // ── overlays / navigation ─────────────────────────────────────────────────
  openOverlay(spec) {
    if (this.state.overlay?.type === 'plan' && this.session?.planRun?.status === 'running') {
      this.toast(t('plan.executing'), 'warn');
      return;
    }
    if (!this.state.overlay) {
      const active = document.activeElement;
      const fk = active?.dataset?.focusKey;
      this._overlayReturnFocus = fk ? `[data-focus-key="${cssEscape(fk)}"]` : null;
    }
    this.state.overlay = spec;
    if (spec.type === 'palette') {
      this.ui.paletteQuery = '';
      this.ui.paletteIndex = 0;
    }
    if (spec.type === 'plan') this.ui.planAuth = false;
    this._focusNext = spec.type === 'palette' ? '#palette-input'
      : spec.type === 'ledger' ? '[data-focus-key="ledger-search"]'
        : '[data-overlay-panel]';
    this.render();
  }

  closeOverlay() {
    const o = this.state.overlay;
    if (!o) return;
    if (o.type === 'plan' && this.session?.planRun?.status === 'running') {
      this.toast(t('plan.executing'), 'warn');
      return;
    }
    if (o.type === 'plan' && o.returnTo === 'falcon') {
      this.state.overlay = { type: 'falcon' };
      this._focusNext = '[data-overlay-panel]';
      this.render();
      return;
    }
    this.state.overlay = null;
    if (o.type === 'capture') this.ui.captureView = null;
    this._focusNext = this._overlayReturnFocus ?? 'view';
    this._overlayReturnFocus = null;
    this.render();
  }

  go(view) {
    if (!this.session) return;
    if (this.session.planRun?.status === 'running' && this.state.overlay?.type === 'plan') {
      this.toast(t('plan.executing'), 'warn');
      return;
    }
    this.state.view = view;
    this.state.overlay = null;
    this._overlayReturnFocus = null;
    this._focusNext = 'view';
    this.render();
  }

  async enterWorkspace() {
    if (this._entering) return;
    this._entering = true;
    try {
      await this._archiveReady;
      this._installSession(new MockBench(this._sessionOptions()), { view: 'bench' });
    } finally {
      this._entering = false;
    }
  }

  _installSession(session, { view = 'bench', calStageId = null, selectedRunId = null } = {}) {
    this._cancelAutosave();
    this.session = session;
    this._refreshArchived(session);
    this._subscribe(session);
    this.state.screen = 'workspace';
    this.state.view = view;
    this.state.overlay = null;
    this.state.selectedRunId = selectedRunId ?? session.currentRun.id;
    this.ui = freshUi();
    if (calStageId) this.ui.calStageId = calStageId;
    this._overlayReturnFocus = null;
    this._needsRender = false;
    this._eventToasts = [];
    this._focusNext = 'view';
    this.render();
  }

  _prepareSession(options, fn) {
    const s = new MockBench(options);
    const prev = this._dispatching;
    this._dispatching = true;
    this._preparingSession = true;
    try { fn?.(s); } finally { this._preparingSession = false; this._dispatching = prev; }
    return s;
  }

  async _loadScenario(key, label) {
    if (!this._archiveLoaded) await this._archiveReady;
    if (this.session) {
      await this._flushAutosave('state', { force: false });
      await this._saveChain;
    }
    const base = this._sessionOptions();
    let session;
    let view = 'bench';
    let calStageId = null;
    let toastMsg = t('toast.scenarioApplied', { name: label });
    if (key === 'reset') {
      session = new MockBench(base);
      toastMsg = t('toast.scenarioReset');
    } else if (key === 'running') {
      session = this._prepareSession(base, (s) => {
        s.arm(); advance(s, 360);
        s.start(); advance(s, 360);
        advance(s, 3000);
      });
    } else if (key === 'fault') {
      session = this._prepareSession(base, (s) => {
        s.arm(); advance(s, 360);
        s.start(); advance(s, 500);
        s.injectFault('overcurrent');
        advance(s, 250);
      });
    } else if (key === 'manual') {
      session = new MockBench(base);
      view = 'tune';
    } else if (key === 'cal8') {
      session = this._prepareSession({ ...base, cal8Outcome: 'inconsistent' }, (s) => {
        s.startCalibration('cogging', { shaftClear: true });
        advance(s, 5400);
      });
      view = 'calibrate';
      calStageId = 'cogging';
    } else if (key === 'cal9running') {
      session = this._prepareSession(base, (s) => {
        s.startCalibration('encoder', { shaftClear: true });
        advance(s, 1700);
      });
      view = 'calibrate';
      calStageId = 'encoder';
    } else if (key === 'gap') {
      session = this._prepareSession(base, (s) => {
        s.arm(); advance(s, 360);
        s.start(); advance(s, 360);
        advance(s, 3100);
        s.injectGap(180);
        advance(s, 600);
      });
    } else if (key === 'planDone') {
      session = this._prepareSession(base, (s) => {
        s.startPlan({ authorized: true });
        advance(s, 6200);
      });
      view = 'tune';
    } else {
      session = new MockBench(base);
    }
    this._installSession(session, { view, calStageId });
    if (key === 'fault') this._scheduleAutosave('fault', 120);
    else if (key === 'planDone') this._scheduleAutosave('plan-done', 120);
    else if (key === 'cal8') this._scheduleAutosave('calibration', 120);
    this.toast(toastMsg, 'info');
  }

  // ── event delegation ─────────────────────────────────────────────────────
  _onClick(ev) {
    if (ev.target.closest('[data-dismiss="overlay"]')) {
      this.closeOverlay();
      return;
    }
    const el = ev.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const act = el.dataset.act;
    const s = this.session;
    switch (act) {
      case 'enter': this.enterWorkspace(); break;
      case 'cycle-theme': this._cycleTheme(); break;
      case 'toggle-lang': this._toggleLang(); break;
      case 'board-unavailable': this.toast(t('connect.boardUnavailable'), 'warn'); break;
      case 'replay-unavailable': this.toast(t('connect.replayUnavailable'), 'warn'); break;
      case 'nav': this.go(el.dataset.view); break;
      case 'open-falcon': this.openOverlay({ type: 'falcon' }); break;
      case 'open-palette': this.openOverlay({ type: 'palette' }); break;
      case 'open-settings': this.openOverlay({ type: 'settings' }); break;
      case 'open-device': this.openOverlay({ type: 'device' }); break;
      case 'open-ledger': this.openOverlay({ type: 'ledger' }); break;
      case 'open-plan': this._openPlan(); break;
      case 'close-overlay': this.closeOverlay(); break;
      case 'capture-close': this.closeOverlay(); break;
      case 'plan-close': this._doPlanClose(); break;
      case 'plan-cancel': this._doPlanCancel(); break;
      case 'plan-authorize': this._doPlanAuthorize(); break;
      case 'export-plan': this._doExportPlan(); break;
      case 'plan-open-record': this._doPlanOpenRecord(el.dataset.run); break;
  case 'plan-review-tuning': this._doPlanReviewTuning(); break;
  case 'plan-restart': this._doPlanRestart(); break;
  case 'arm': this._doArm(); break;
      case 'start': this._doStart(); break;
      case 'stop': this._doStop(); break;
      case 'clear-fault': this._doClearFault(); break;
      case 'set-mode': this._doSetMode(el.dataset.mode); break;
      case 'tune-tab': this._doSetMode(el.dataset.mode); break;
      case 'set-target': this._doSetTarget(el.dataset.field, Number(el.dataset.value)); break;
      case 'tune-mode-auto': this._doTuneMode(true); break;
      case 'tune-mode-manual': this._doTuneMode(false); break;
      case 'tune-discard': this._doDiscard('tune'); break;
      case 'tune-apply': this._doApply('tune'); break;
      case 'tune-save': this._doSave('tune'); break;
      case 'cal-select': this._doCalSelect(el.dataset.stage); break;
      case 'cal-run': this._doCalRun(); break;
      case 'cal-cancel': this._doCalCancel(); break;
      case 'cal-save': this._doSave('cal'); break;
      case 'ledger-toggle': this._doLedgerToggle(Number(el.dataset.id)); break;
      case 'ledger-group': this._doLedgerGroup(el.dataset.group); break;
      case 'ledger-discard': this._doDiscard('ledger'); break;
      case 'ledger-apply': this._doApply('ledger'); break;
      case 'ledger-save': this._doSave('ledger'); break;
      case 'ledger-close': this.closeOverlay(); break;
      case 'rec-select-run': this._doSelectRun(el.dataset.run); break;
      case 'rec-filter': this._doRecFilter(el.dataset.filter); break;
      case 'story-filter': this._doStoryFilter(el.dataset.kind); break;
      case 'open-latest-record': this._doOpenLatestRecord(); break;
      case 'save-local-snapshot': this._doSaveLocalSnapshot(el.dataset.run); break;
      case 'rec-delete-run': this._doRequestDeleteRun(el.dataset.run); break;
      case 'rec-delete-confirm': this._doDeleteRun(el.dataset.run); break;
      case 'rec-delete-cancel': this._doCancelDelete(); break;
      case 'rec-clear-records': this._doRequestClearRecords(); break;
      case 'rec-clear-confirm': this._doClearRecords(); break;
      case 'rec-clear-cancel': this._doCancelDelete(); break;
      case 'save-capture-view': this._doSaveCaptureView(el.dataset.run, el.dataset.capture); break;
      case 'export-manifest': this._doExportManifest(el.dataset.run); break;
      case 'export-report': this._doExportReport(el.dataset.run); break;
      case 'copy-summary': this._doCopySummary(el.dataset.run); break;
      case 'seal-record': this._doSealRecord(el.dataset.run); break;
      case 'export-prev-manifest': this._doExportPrevManifest(el.dataset.run, Number(el.dataset.rev)); break;
      case 'export-record-plan': this._doExportRecordPlan(el.dataset.run); break;
      case 'open-capture': this._openCapture(el.dataset.run, el.dataset.capture); break;
      case 'export-capture': this._doExportCapture(el.dataset.run, el.dataset.capture); break;
      case 'export-run': this._doExportRun(); break;
      case 'stop-recording': this._doRecordStop(); break;
      case 'device-reconnect': this._doReconnect(); break;
      case 'device-copy': this._doCopyDossier(); break;
      case 'disconnect': this._doDisconnect(); break;
      case 'falcon-prompt': this.ui.falconAnswer = el.dataset.answer; this.ui.falconInput = ''; this._focusNext = '[data-overlay-panel]'; this.render(); break;
      case 'falcon-send': this._doFalconSend(); break;
      case 'falcon-evidence': this._doFalconEvidence(); break;
      case 'set-theme': this._setTheme(el.dataset.theme); break;
      case 'set-lang': this._setLang(el.dataset.lang); break;
      case 'palette-run': {
        const item = this.paletteFiltered().find((x) => x.id === el.dataset.id);
        if (item) this._executePaletteItem(item);
        break;
      }
      default:
        break;
    }
  }

  _onInput(ev) {
    const el = ev.target.closest('[data-input]');
    if (!el) return;
    const name = el.dataset.input;
    if (name === 'target-range') {
      if (!this.session) return;
      this.session.setTarget({ [el.dataset.field]: Number(el.value) });
      const big = document.getElementById('bench-target-value');
      if (big) big.value = String(Number(el.value));
      const min = Number(el.min); const max = Number(el.max);
      el.style.setProperty('--pct', `${Math.max(0, Math.min(100, ((Number(el.value) - min) / (max - min)) * 100))}%`);
      return;
    }
    if (name === 'tune-bandwidth') {
      if (!this.session) return;
      const value = Number(el.value);
      if (el.dataset.mode === 'current') {
        this.session.stageDraft(104, value);
        const bw = this.session.drafts.has(108) ? this.session.drafts.get(108) : this.session.read(108) ?? 0;
        const g = deriveLoopGains({ currentBandwidthHz: value, velocityBandwidthHz: bw > 0 ? bw : 60, plant: MOCK_PLANT });
        this.session.stageDraft(64, g.currentKpD);
        this.session.stageDraft(65, g.currentKpQ);
        this.session.stageDraft(66, g.currentKi);
        this.session.stageDraft(67, g.currentKi);
        const out = document.querySelector('[data-tune-bw-out="current"]');
        if (out) out.textContent = fmtNum(value, { decimals: 0 });
      } else {
        this.session.stageDraft(108, value);
        if (value > 0) {
          const cw = this.session.drafts.has(104) ? this.session.drafts.get(104) : this.session.read(104) ?? 150;
          const g = deriveLoopGains({ currentBandwidthHz: cw, velocityBandwidthHz: value, plant: MOCK_PLANT });
          this.session.stageDraft(69, g.velocityKp);
          this.session.stageDraft(70, g.velocityKi);
          this.session.stageDraft(71, g.positionKp);
        }
        const out = document.querySelector('[data-tune-bw-out="velocity"]');
        if (out) out.textContent = fmtNum(value, { decimals: 0 });
      }
      const min = Number(el.min); const max = Number(el.max);
      el.style.setProperty('--pct', `${Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100))}%`);
      return;
    }
    if (name === 'falcon-input') {
      this.ui.falconInput = el.value;
      return;
    }
    if (name === 'capture-note') {
      this._applyCaptureNote(el);
      return;
    }
    if (['palette-query', 'ledger-query', 'rec-query'].includes(name)) {
      if (this._composing || ev.isComposing) return;
      this._handleSearchInput(name, el.value);
    }
  }

  _handleSearchInput(name, value) {
    if (name === 'palette-query') {
      this.ui.paletteQuery = value;
      this.ui.paletteIndex = 0;
    } else if (name === 'ledger-query') {
      this.ui.ledgerQuery = value;
      this.ui.ledgerNotice = null;
    } else if (name === 'rec-query') {
      this.ui.recQuery = value;
    }
    this.render();
  }

  _applyCaptureNote(el) {
    const value = String(el?.value ?? '').slice(0, 240);
    if (this.ui.captureView) this.ui.captureView.note = value;
    const count = el?.closest?.('.capture-note-field')?.querySelector('[data-capture-note-count]') ?? document.querySelector('[data-capture-note-count]');
    if (count) count.textContent = t('cap.noteCount', { n: String(value.length) });
    this._markCaptureDirty();
  }

  _markCaptureDirty() {
    const o = this.state.overlay;
    if (o?.type !== 'capture') return;
    const run = this.session?.getRun(o.runId);
    if (!run || run.example) return;
    if (!run.live && !this._recordFor(run.id)) return;
    const state = document.querySelector('[data-capture-state]');
    if (state) state.textContent = t('cap.stateDirty');
  }

  _syncCaptureDraftDom(view) {
    const a = view?.cursors?.a ?? null;
    const b = view?.cursors?.b ?? null;
    const none = t('cap.notSet');
    const fmt = (v) => (v == null ? none : `${fmtNum(v, { decimals: 2 })} s`);
    const set = (selector, text) => {
      const el = document.querySelector(selector);
      if (el) el.textContent = text;
    };
    set('[data-capture-t1]', fmt(a));
    set('[data-capture-t2]', fmt(b));
    set('[data-capture-delta]', a != null && b != null ? `${fmtNum(Math.abs(b - a), { decimals: 2 })} s` : none);
  }

  _onChange(ev) {
    const el = ev.target.closest('[data-change]');
    if (!el) return;
    const name = el.dataset.change;
    switch (name) {
      case 'target-number': this._doTargetNumber(el.dataset.field, el.value); break;
      case 'target-range': this.render(); break;
      case 'tune-bandwidth': this.render(); break;
      case 'tune-num': this._doTuneValue(Number(el.dataset.id), el.value, Number(el.dataset.scale) || 1); break;
      case 'plan-auth': this.ui.planAuth = el.checked; this.render(); break;
      case 'cal-ack': this.ui.calAck = el.checked; this.render(); break;
      case 'ledger-edit': this._doLedgerEdit(Number(el.dataset.id), el.value); break;
      default: break;
    }
  }

  _commitInput(el) {
    const name = el?.dataset?.change;
    if (!name) return;
    if (name === 'tune-num') this._doTuneValue(Number(el.dataset.id), el.value, Number(el.dataset.scale) || 1);
    else if (name === 'target-number') this._doTargetNumber(el.dataset.field, el.value);
    else if (name === 'ledger-edit') this._doLedgerEdit(Number(el.dataset.id), el.value);
  }

  _onKeyDown(ev) {
    if (ev.isComposing || ev.keyCode === 229 || this._composing) return;
    const overlay = this.state.overlay;
    const target = ev.target;
    const isPalette = overlay?.type === 'palette';
    // Command palette shortcut
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      if (this.state.screen !== 'workspace') return;
      ev.preventDefault();
      if (overlay?.type === 'palette') this.closeOverlay();
      else if (overlay) return;
      else this.openOverlay({ type: 'palette' });
      return;
    }
    if (ev.key === 'Tab' && overlay) {
      this._trapOverlayTab(ev);
      return;
    }
    const inPalette = !!target?.closest?.('.palette');
    if (isPalette && inPalette) {
      const items = this.paletteFiltered();
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (!items.length) return;
        const dir = ev.key === 'ArrowDown' ? 1 : -1;
        this.ui.paletteIndex = (this.ui.paletteIndex + dir + items.length) % items.length;
        this.render();
        return;
      }
      if (ev.key === 'Enter') {
        ev.preventDefault();
        const item = items[this.ui.paletteIndex];
        if (item) this._executePaletteItem(item);
        return;
      }
    }
    if (ev.key === 'Escape') {
      if (this.state.overlay) {
        ev.preventDefault();
        this.closeOverlay();
      }
      return;
    }
    if (target?.dataset?.input === 'falcon-input' && ev.key === 'Enter') {
      ev.preventDefault();
      this._doFalconSend();
      return;
    }
    if (ev.key === 'Enter' && target?.matches?.('input[data-change]')) {
      ev.preventDefault();
      this._commitInput(target);
      return;
    }
    if (this.state.screen === 'connect' && ev.key === 'Enter' && !target?.closest?.('button, input, a, select, textarea')) {
      ev.preventDefault();
      this.enterWorkspace();
    }
  }

  // Keep keyboard focus inside the open overlay, with the masthead STOP as the
  // one deliberate exception so a modal never takes away the emergency stop.
  _trapOverlayTab(ev) {
    const panel = document.querySelector('[data-overlay-panel]');
    if (!panel) return;
    const items = [...panel.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')]
      .filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0);
    const stop = document.querySelector('.stop-btn');
    const cycle = stop && !stop.disabled ? [...items, stop] : items;
    if (!cycle.length) return;
    ev.preventDefault();
    const at = cycle.indexOf(document.activeElement);
    let next;
    if (ev.shiftKey) next = at <= 0 ? cycle[cycle.length - 1] : cycle[at - 1];
    else next = at < 0 || at === cycle.length - 1 ? cycle[0] : cycle[at + 1];
    next.focus();
  }

  // ── output actions ────────────────────────────────────────────────────────
  _errorText(code) {
    const map = {
      alreadyDisabled: 'toast.alreadyDisabled',
      modeLocked: 'toast.modeLocked',
      faultBlocked: 'bench.faultBlocked',
      faultLatched: 'toast.faultLatched',
      busy: 'cal.busyNow',
      notArmed: 'bench.armFirst',
      notAuthorized: 'plan.notAuthorized',
      noDrafts: 'toast.noDrafts',
      noChanges: 'toast.noCalTune',
      draftsPending: 'toast.saveDraftsFirst',
      outputActive: 'tune.applyBlocked',
      shaftNotConfirmed: 'toast.calAckRequired',
      notRunnable: 'cal.storedNote',
      precondition: 'cal.pre.missing',
      alreadyRecording: 'toast.cannotNow',
      notRecording: 'toast.cannotNow',
      empty: 'toast.cannotNow',
    };
    return t(map[code] ?? 'toast.cannotNow');
  }

  _doArm() {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.arm());
    this.render();
    if (res.ok) this.toast(t('toast.armPending'), 'info');
    else this.toast(this._errorText(res.code), 'error');
  }

  _doStart() {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.start());
    this.render();
    if (res.ok) this.toast(t('toast.startPending'), 'info');
    else this.toast(this._errorText(res.code), 'error');
  }

  _doStop() {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.stop());
    this.render();
    if (res.ok) {
      if (res.code === 'planStopped') this.toast(t('toast.planStopped'), 'warn');
      else if (res.abortedCalibration) this.toast(t('cal.cancelled'), 'warn');
      else if (res.alreadyPending) this.toast(t('toast.stopPending'), 'info');
      else this.toast(t('toast.stopPending'), 'info');
    } else {
      this.toast(this._errorText(res.code), res.code === 'alreadyDisabled' ? 'info' : res.code === 'faultLatched' ? 'warn' : 'error');
    }
  }

  _doClearFault() {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.clearFault());
    this.render();
    if (!res.ok) this.toast(this._errorText(res.code), 'error');
  }

  _dispatch(fn) {
    this._dispatching = true;
    try {
      return fn();
    } finally {
      this._dispatching = false;
    }
  }

  handleScopeAction(action) {
    if (action === 'arm') return this._doArm();
    if (action === 'start') return this._doStart();
    if (action === 'stop') return this._doStop();
    if (action === 'clear-fault') return this._doClearFault();
    if (action === 'start-recording') return this._doRecordStart();
    if (action === 'stop-recording') return this._doRecordStop();
    return undefined;
  }

  _doSetMode(mode) {
    if (!mode || !this.session) return;
    const res = this._dispatch(() => this.session.setMode(mode));
    this.render();
    if (res.ok) {
      if (res.capture) this.toast(t('toast.captureSaved', { n: res.capture.n, duration: fmtNum(res.capture.duration, { decimals: 1 }) }), 'ok');
      else if (!res.unchanged) this.toast(t('toast.modeChanged', { mode: t(`mode.${mode}`) }), 'ok');
    } else this.toast(this._errorText(res.code), 'error');
  }

  _doTargetNumber(field, raw) {
    const s = this.session;
    if (!s || !field) return;
    const parsed = parseNumberInput(raw);
    if (parsed === null) {
      this.render();
      this.toast(t('toast.invalidValue'), 'error');
      return;
    }
    const res = s.setTarget({ [field]: parsed });
    this.render();
    if (res.ok && res.clamped) {
      this.toast(t('toast.valueClamped', { value: fmtNum(res.target[field], { decimals: 2 }) }), 'warn');
    } else if (!res.ok) {
      this.toast(this._errorText(res.code), 'error');
    }
  }

  _doSetTarget(field, value) {
    if (!this.session || !field) return;
    this.session.setTarget({ [field]: value });
    this.render();
  }

  // ── tuning ────────────────────────────────────────────────────────────────
  _doTuneMode(auto) {
    const s = this.session;
    if (!s) return;
    if (auto) {
      const bw = s.drafts.has(108) ? s.drafts.get(108) : s.read(108) ?? 0;
      if (bw <= 0) {
        const kp = s.drafts.has(69) ? s.drafts.get(69) : s.read(69) ?? 0;
        let hz = equivalentBandwidthHz({ velocityKp: kp, plant: MOCK_PLANT });
        if (!(hz > 0)) hz = 60;
        hz = Math.round(Math.max(10, Math.min(100, hz)));
        s.stageDraft(108, hz);
        const g = deriveLoopGains({ currentBandwidthHz: s.config.currentBandwidthHz, velocityBandwidthHz: hz, plant: MOCK_PLANT });
        s.stageDraft(69, g.velocityKp);
        s.stageDraft(70, g.velocityKi);
        s.stageDraft(71, g.positionKp);
      }
    } else {
      const bw = s.drafts.has(108) ? s.drafts.get(108) : s.read(108) ?? 0;
      if (bw > 0) {
        const g = deriveLoopGains({ currentBandwidthHz: s.config.currentBandwidthHz, velocityBandwidthHz: bw, plant: MOCK_PLANT });
        s.stageDraft(69, g.velocityKp);
        s.stageDraft(70, g.velocityKi);
        s.stageDraft(71, g.positionKp);
      }
      s.stageDraft(108, 0);
    }
    this.render();
  }

  _doTuneValue(id, raw, scale = 1) {
    const s = this.session;
    if (!s) return;
    if (scale !== 1) {
      const parsed = parseNumberInput(raw);
      if (parsed === null) {
        this.render();
        this.toast(t('toast.invalidValue'), 'error');
        return;
      }
      raw = String(parsed * scale);
    }
    const res = s.stageDraft(id, raw);
    const param = PARAMETER_BY_ID.get(id);
    this.render();
    if (!res.ok) {
      if (res.error === 'allowed') this.toast(t('tune.ledger.allowed', { allowed: (res.allowed ?? []).join(' / ') }), 'error');
      else if (res.error === 'readonly') this.toast(t('tune.ledger.noEdit'), 'error');
      else this.toast(t('toast.invalidValue'), 'error');
      return;
    }
    if (res.clamped) this.toast(t('toast.valueClamped', { value: param ? fmtParam(param, res.value) : String(res.value) }), 'warn');
  }

  _doDiscard(where) {
    this.session?.discardAllDrafts();
    this.ui.ledgerNotice = null;
    if (where === 'ledger') this._focusNext = '[data-focus-key="ledger-search"]';
    this.render();
    this.toast(t('toast.draftDiscarded'), 'info');
  }

  _doApply(where) {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.applyDrafts());
    this.ui.ledgerNotice = null;
    this.render();
    if (res.ok) {
      this.toast(where === 'ledger' ? t('toast.ledgerApplied', { n: res.changes.length }) : t('toast.tuningApplied', { n: res.changes.length }), 'ok');
    } else {
      this.toast(this._errorText(res.code), 'error');
    }
  }

  _doSave(where) {
    const s = this.session;
    if (!s) return;
    const includesCal = s.calUnsaved;
    const res = this._dispatch(() => s.saveToDevice());
    this.ui.ledgerNotice = null;
    this.render();
    if (res.ok) {
      const msg = where === 'cal' || includesCal ? t('toast.calSaved', { seq: res.seq }) : t('toast.tuningSaved', { seq: res.seq });
      this.toast(msg, 'ok');
    } else {
      this.toast(this._errorText(res.code), 'error');
    }
  }

  _doLedgerToggle(id) {
    if (this.ui.ledgerOpen.has(id)) this.ui.ledgerOpen.delete(id);
    else this.ui.ledgerOpen.add(id);
    this.ui.ledgerNotice = null;
    this.render();
  }

  _doLedgerGroup(group) {
    this.ui.ledgerGroup = group;
    this.ui.ledgerNotice = null;
    this.render();
  }

  _doLedgerEdit(id, raw) {
    const s = this.session;
    if (!s) return;
    this.ui.ledgerOpen.add(id);
    const res = s.stageDraft(id, raw);
    const param = PARAMETER_BY_ID.get(id);
    if (!res.ok) {
      const notice = res.error === 'allowed'
        ? { id, kind: 'error', key: 'tune.ledger.allowed', vars: { allowed: (res.allowed ?? []).join(' / ') } }
        : res.error === 'readonly'
          ? { id, kind: 'error', key: 'tune.ledger.noEdit', vars: {} }
          : { id, kind: 'error', key: 'toast.invalidValue', vars: {} };
      this.ui.ledgerNotice = notice;
    } else if (res.clamped) {
      this.ui.ledgerNotice = { id, kind: 'warn', key: 'toast.valueClamped', vars: { value: param ? fmtParam(param, res.value) : String(res.value) } };
    } else {
      this.ui.ledgerNotice = null;
    }
    this.render();
  }

  // ── calibration ───────────────────────────────────────────────────────────
  _doCalSelect(stage) {
    if (!['baseline', 'inertia', 'encoder', 'cogging'].includes(stage)) return;
    if (this.session.calibration.stageId && this.session.calibration.stageId !== stage) return;
    this.ui.calStageId = stage;
    this.ui.calAck = false;
    this._focusNext = `[data-focus-key="cal-stage-${stage}"]`;
    this.render();
  }

  _doCalRun() {
    const s = this.session;
    const stage = this.ui.calStageId;
    if (!s) return;
    if (s.drafts.size > 0) {
      this.toast(t('cal.draftsBlocked', { n: s.drafts.size }), 'error');
      return;
    }
    if (!this.ui.calAck) {
      this.toast(t('toast.calAckRequired'), 'error');
      return;
    }
    const res = this._dispatch(() => s.startCalibration(stage, { shaftClear: true }));
    this.ui.calAck = false;
    this.render();
    if (!res.ok) this.toast(this._errorText(res.code), 'error');
  }

  _doCalCancel() {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.requestCancelCalibration());
    this.render();
    if (!res.ok) this.toast(this._errorText(res.code), 'error');
  }

  // ── recording / export ────────────────────────────────────────────────────
  _doRecordStart() {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.startRecording());
    this.render();
    if (res.ok) this.toast(t('toast.recordStarted'), 'ok');
    else this.toast(this._errorText(res.code), 'error');
  }

  _doRecordStop() {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.stopRecording());
    this.render();
    if (res.ok) this.toast(t('toast.captureSaved', { n: res.capture.n, duration: fmtNum(res.capture.duration, { decimals: 1 }) }), 'ok');
    else this.toast(this._errorText(res.code), 'info');
  }

  _doSelectRun(id) {
    if (!this.session?.getRun(id)) return;
    this.state.selectedRunId = id;
    this.ui.storyKind = 'all';
    this.ui.deleteConfirm = null;
    this.render();
  }

  _doRecFilter(filter) {
    this.ui.recFilter = filter;
    this.ui.deleteConfirm = null;
    this.render();
  }

  _doStoryFilter(kind) {
    this.ui.storyKind = kind;
    this.render();
  }

  _openCapture(runId, captureId) {
    const run = this.session?.getRun(runId);
    const capture = run?.captures?.find((c) => c.id === captureId);
    if (!capture) {
      this.toast(t('rec.noCaptureForRun'), 'warn');
      return;
    }
    this.ui.captureView = this._buildCaptureDraft(run, capture);
    this.openOverlay({ type: 'capture', runId, captureId });
  }

  _recordFor(runId) {
    return this.store?.get(runId) ?? null;
  }

  async _doExportCapture(runId, captureId) {
    const s = this.session;
    const run = s?.getRun(runId ?? this.state.selectedRunId);
    const capture = run?.captures?.find((c) => c.id === captureId);
    if (!run || !capture) {
      this.toast(t('rec.noCaptureForRun'), 'warn');
      return;
    }
    if (run.example) {
      this.toast(t('rec.exportExampleDisabled'), 'warn');
      return;
    }
    if (run.live) await this._flushAutosave('state');
    const artifact = this._recordFor(run.id)?.artifacts?.find((a) => a.id === `capture-${capture.id}`);
    if (artifact) {
      downloadText(artifact.filename, artifact.text, artifact.mime);
      this.toast(t('toast.csvExported'), 'ok');
      return;
    }
    if (run.archived) {
      this.toast(t('rec.evidenceDownloadBlocked'), 'warn');
      return;
    }
    const csv = buildCaptureCsv(capture, { firmware: s.device.firmware });
    downloadCsv(`falcon-${safeFileStem(run.id)}-capture-${capture.n}-mock.csv`, csv);
    this.toast(t('toast.csvExported'), 'ok');
  }

  async _doExportRun() {
    const s = this.session;
    const run = s?.getRun(this.state.selectedRunId);
    if (!run) return;
    if (run.example) {
      this.toast(t('rec.exportExampleDisabled'), 'warn');
      return;
    }
    if (run.live) await this._flushAutosave('state');
    const artifact = this._recordFor(run.id)?.artifacts?.find((a) => a.id === 'run-export');
    if (artifact) {
      downloadText(artifact.filename, artifact.text, artifact.mime);
      this.toast(t('toast.runExported'), 'ok');
      return;
    }
    if (run.archived) {
      this.toast(t('rec.evidenceDownloadBlocked'), 'warn');
      return;
    }
    const data = buildRunExport(run, s);
    downloadJson(`falcon-${safeFileStem(run.id)}-mock-run.json`, data);
    this.toast(t('toast.runExported'), 'ok');
  }

  async _doExportPlan() {
    const s = this.session;
    if (!s) return;
    const run = s.planRun;
    const status = run?.status ?? 'setup';
    if (status === 'done' || status === 'cancelled') {
      await this._flushAutosave('plan-done');
      const artifact = this._recordFor(s.currentRun.id)?.artifacts?.find((a) => a.id === 'plan-export');
      if (artifact) {
        downloadText(artifact.filename, artifact.text, artifact.mime);
        this.toast(t('plan.exported'), 'ok');
        return;
      }
    }
    const data = buildPlanExport({
      session: s,
      evaluation: run?.status === 'done' ? run.result : null,
      changes: run?.changes ?? [],
      authorized: run?.authorized ?? this.ui.planAuth,
      status,
    });
    downloadJson('falcon-P-014-mock-plan.json', data);
    this.toast(t('plan.exported'), 'ok');
  }

  async _doSaveLocalSnapshot(runId) {
    const s = this.session;
    if (!s) return;
    if (!this._archiveLoaded) await this._archiveReady;
    const run = s.getRun(runId ?? this.state.selectedRunId);
    if (!run || run.example || !run.live) {
      if (run?.example) this.toast(t('rec.exportExampleDisabled'), 'warn');
      return;
    }
    await this._flushAutosave('manual', { manual: true });
    await this._saveChain;
  }

  async _doOpenLatestRecord() {
    if (!this._archiveLoaded) await this._archiveReady;
    const latest = this.store?.list()[0] ?? null;
    if (!latest) {
      this.toast(t('rec.noLocalRecords'), 'info');
      return;
    }
    if (this._entering) return;
    this._entering = true;
    try {
      if (this.session) {
        await this._flushAutosave('state', { force: false });
        await this._saveChain;
      }
      const session = new MockBench(this._sessionOptions());
      this._installSession(session, { view: 'record', selectedRunId: latest.id });
    } finally {
      this._entering = false;
    }
  }

  _doRequestDeleteRun(runId) {
    const rec = this._recordFor(runId);
    const run = this.session?.getRun(runId);
    if (!rec || !run || run.live) return;
    this.ui.deleteConfirm = { kind: 'delete', runId };
    this._focusNext = '[data-focus-key="rec-delete-confirm"]';
    this.render();
  }

  _doCancelDelete() {
    const kind = this.ui.deleteConfirm?.kind;
    this.ui.deleteConfirm = null;
    if (kind === 'clear') this._focusNext = '[data-focus-key="rec-clear-records"]';
    else this._focusNext = '[data-focus-key="rec-delete-run"]';
    this.render();
  }

  async _doDeleteRun(runId) {
    if (this.ui.deleteConfirm?.kind !== 'delete' || this.ui.deleteConfirm.runId !== runId) return;
    if (!this.store) return;
    if (!this._archiveLoaded) await this._archiveReady;
    await this._saveChain;
    const result = await this.store.deleteRecord(runId);
    this.ui.deleteConfirm = null;
    this._refreshArchived();
    if (this.state.selectedRunId === runId) this.state.selectedRunId = this.session?.currentRun?.id ?? 'R-042';
    const exists = this.session?.getRun(this.state.selectedRunId);
    if (!exists) this.state.selectedRunId = this.session?.currentRun?.id ?? 'R-042';
    this._focusNext = 'view';
    this.render();
    if (result?.reason === 'write-failed') this.toast(t('rec.storeWriteFailed'), 'error');
    else this.toast(t(result?.removed ? 'rec.deleted' : 'rec.storeWriteFailed', { id: runId }), result?.removed ? 'ok' : 'error');
  }

  _doRequestClearRecords() {
    const sum = this.store?.summary?.() ?? null;
    if (!sum || (sum.count === 0 && sum.corruptCount === 0)) return;
    this.ui.deleteConfirm = { kind: 'clear' };
    this._focusNext = '[data-focus-key="rec-clear-confirm"]';
    this.render();
  }

  async _doClearRecords() {
    if (this.ui.deleteConfirm?.kind !== 'clear') return;
    if (!this.store) return;
    if (!this._archiveLoaded) await this._archiveReady;
    this._cancelAutosave();
    await this._saveChain;
    const before = this.store.summary();
    const n = before.count;
    const corrupt = before.corruptCount ?? 0;
    const result = await this.store.clearRecords();
    this.ui.deleteConfirm = null;
    this._refreshArchived();
    if (this.session && !this.session.getRun(this.state.selectedRunId)) {
      this.state.selectedRunId = this.session.currentRun.id;
    }
    this._focusNext = 'view';
    this.render();
    if (result?.reason === 'write-failed') this.toast(t('rec.storeWriteFailed'), 'error');
    else if (result?.cleared) this.toast(n === 0 && corrupt > 0 ? t('rec.clearedCorrupt', { n: corrupt }) : t('rec.cleared', { n }), 'ok');
    else this.toast(t('rec.storeWriteFailed'), 'error');
  }

  _doExportManifest(runId) {
    const rec = this._recordFor(runId);
    if (!rec) {
      this.toast(t('rec.evidenceNeedDraft'), 'warn');
      return;
    }
    const name = manifestFilename(rec.id, rec.revision);
    downloadJson(name, rec.manifest);
    this.toast(t('rec.evidenceManifestExported', { name }), 'ok');
  }

  _doExportPrevManifest(runId, revision) {
    const rec = this._recordFor(runId);
    const entry = rec?.history?.find((h) => h.revision === revision);
    if (!entry?.manifest) {
      this.toast(t('rec.evidenceDownloadBlocked'), 'warn');
      return;
    }
    downloadJson(manifestFilename(runId, revision), entry.manifest);
    this.toast(t('rec.evidencePrevExported', { rev: revision }), 'ok');
  }

  _doExportReport(runId) {
    const rec = this._recordFor(runId);
    if (!rec) {
      this.toast(t('rec.evidenceNeedDraft'), 'warn');
      return;
    }
    const name = reportFilename(rec.id, rec.revision);
    const text = buildReadableReport(rec.manifest, { lang: getLang() });
    downloadText(name, text, 'text/markdown;charset=utf-8');
    this.toast(t('rec.evidenceReportExported', { name }), 'ok');
  }

  _doCopySummary(runId) {
    const rec = this._recordFor(runId);
    if (!rec) {
      this.toast(t('rec.evidenceNeedDraft'), 'warn');
      return;
    }
    const text = buildCopySummary(rec.manifest, { lang: getLang() });
    const done = (ok) => this.toast(
      ok ? t('rec.evidenceCopied', { n: text.length }) : t('rec.evidenceCopyFailed'),
      ok ? 'ok' : 'error',
    );
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => done(true)).catch(() => done(this._legacyCopy(text)));
    } else {
      done(this._legacyCopy(text));
    }
  }

  async _doSealRecord(runId) {
    if (!this._archiveLoaded) await this._archiveReady;
    if (!this.store) {
      this.toast(t('rec.storeWriteFailed'), 'error');
      return;
    }
    const s = this.session;
    if (s && this.state.screen === 'workspace') {
      const run = s.getRun(runId);
      if (run?.live) await this._flushAutosave('state');
      else await this._saveChain;
    }
    const rec = this._recordFor(runId);
    if (!rec) {
      this.toast(t('rec.evidenceNeedDraft'), 'warn');
      return;
    }
    if (rec.status === 'sealed') {
      this.toast(t('rec.sealAlready'), 'info');
      return;
    }
    let sealed;
    try {
      sealed = sealRecord(rec, Date.now());
    } catch {
      this.toast(t('rec.storeWriteFailed'), 'error');
      return;
    }
    let meta;
    try {
      meta = await this.store.putRecord(sealed.record);
    } catch {
      this.toast(t('rec.storeWriteFailed'), 'error');
      return;
    }
    this._refreshArchived();
    if (this.state.overlay?.type === 'plan' || (this.state.view === 'record' && this.state.selectedRunId === runId)) this.render();
    if (meta?.evicted?.length) {
      this.toast(t('rec.evicted', { max: this.store.maxRecords ?? 20, ids: meta.evicted.map((e) => e.id).join(', ') }), 'warn');
    }
    if (meta?.reason === 'write-failed') {
      this.toast(t('rec.storeWriteFailed'), 'error');
      return;
    }
    this.toast(t('rec.sealedToast', { id: runId, rev: sealed.record.revision }), 'ok');
  }

  _doExportRecordPlan(runId) {
    const artifact = this._recordFor(runId)?.artifacts?.find((a) => a.id === 'plan-export');
    if (!artifact) {
      this.toast(t('rec.noArchivedPlan'), 'warn');
      return;
    }
    downloadText(artifact.filename, artifact.text, artifact.mime);
    this.toast(t('rec.evidencePlanExported'), 'ok');
  }

  async _doSaveCaptureView(runId, captureId) {
    const o = this.state.overlay;
    if (!o || o.type !== 'capture' || o.runId !== runId || o.captureId !== captureId) return;
    const s = this.session;
    const run = s?.getRun(runId);
    const capture = run?.captures?.find((c) => c.id === captureId);
    if (!run || !capture) return;
    if (run.example) {
      this.toast(t('cap.exampleReadOnly'), 'warn');
      return;
    }
    if (!this._archiveLoaded) await this._archiveReady;
    if (!this.store) {
      this.toast(t('rec.storeWriteFailed'), 'error');
      return;
    }
    if (!this.ui.captureView || this.ui.captureView.runId !== runId || this.ui.captureView.captureId !== captureId) {
      this.ui.captureView = this._buildCaptureDraft(run, capture);
    }
    if (run.live) {
      if (this._autosaveTimer) {
        await this._flushAutosave('capture');
      } else {
        await this._saveChain;
        if (!this._recordFor(runId)) await this._flushAutosave('capture');
      }
    } else {
      await this._flushAutosave('state', { force: false });
      await this._saveChain;
    }
    let rec = this._recordFor(runId);
    if (!rec && run.live) {
      await this._enqueueAutosave('capture', s, { manual: false });
      await this._saveChain;
      rec = this._recordFor(runId);
    }
    if (!rec) {
      this.toast(t(run.archived ? 'rec.evidenceArchivedMissing' : 'rec.evidenceNeedDraft'), 'warn');
      return;
    }
    const prevStatus = rec.status;
    let next;
    try {
      next = applyAnnotationEdit({
        record: rec,
        captureId,
        view: {
          cursors: this.ui.captureView.cursors,
          cursorMode: this.ui.captureView.cursorMode,
          note: this.ui.captureView.note,
        },
        now: Date.now(),
      });
    } catch {
      this.toast(t('rec.storeWriteFailed'), 'error');
      return;
    }
    let meta;
    try {
      meta = await this.store.putRecord(next);
    } catch {
      this.toast(t('rec.storeWriteFailed'), 'error');
      return;
    }
    this._refreshArchived();
    const ann = next.annotations?.[captureId] ?? null;
    this.ui.captureView = {
      runId,
      captureId,
      cursors: { a: ann?.cursors?.a ?? null, b: ann?.cursors?.b ?? null },
      cursorMode: Boolean(ann?.cursorMode),
      note: ann?.note ?? '',
    };
    if (meta?.evicted?.length) {
      this.toast(t('rec.evicted', { max: this.store.maxRecords ?? 20, ids: meta.evicted.map((e) => e.id).join(', ') }), 'warn');
    }
    if (meta?.reason === 'write-failed') {
      this.toast(t('rec.storeWriteFailed'), 'error');
    } else {
      this.toast(t(prevStatus === 'sealed' ? 'cap.savedNewToast' : 'cap.savedToast', { rev: next.revision }), 'ok');
    }
    this._focusNext = '[data-focus-key="capture-save"]';
    this.render();
  }

  // ── plan ──────────────────────────────────────────────────────────────────
  _openPlan() {
    if (this.session?.planRun?.status === 'running') {
      this.state.overlay = { type: 'plan', returnTo: 'falcon' };
      this._focusNext = '[data-overlay-panel]';
      this.render();
      return;
    }
    const returnTo = this.state.overlay?.type === 'falcon' ? 'falcon' : null;
    this.state.overlay = { type: 'plan', returnTo };
    this.ui.planAuth = false;
    this._focusNext = '[data-overlay-panel]';
    this.render();
  }

  _doPlanAuthorize() {
    const s = this.session;
    if (!s) return;
    if (!this.ui.planAuth) {
      this.toast(t('plan.notAuthorized'), 'error');
      return;
    }
    const res = this._dispatch(() => s.startPlan({ authorized: true }));
    this.ui.planAuth = false;
    this.render();
    if (res.ok) this.toast(t('toast.planStarted'), 'ok');
    else this.toast(this._errorText(res.code), 'error');
  }

  _doPlanCancel() {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.cancelPlan('operator'));
    this.render();
    if (res.ok) this.toast(t('toast.planCancelled'), 'warn');
    else this.toast(this._errorText(res.code), 'error');
  }

  _doPlanClose() {
    this.closeOverlay();
  }

  async _doPlanOpenRecord(runId) {
    const s = this.session;
    if (s && runId) {
      await this._flushAutosave('state', { force: false });
      await this._saveChain;
    } else if (s && (s.planRun?.status === 'done' || s.planRun?.status === 'cancelled') && !this._recordFor(s.currentRun.id)) {
      await this._flushAutosave('plan-done');
    }
    this.state.overlay = null;
    this._overlayReturnFocus = null;
    this.state.view = 'record';
    if (s) this.state.selectedRunId = runId && s.getRun(runId) ? runId : s.currentRun.id;
    this.ui.storyKind = 'all';
    this.ui.deleteConfirm = null;
    this._focusNext = 'view';
    this.render();
  }

  _doPlanReviewTuning() {
    this.state.overlay = null;
    this._overlayReturnFocus = null;
    this.state.view = 'tune';
    this._focusNext = 'view';
    this.render();
  }

  _doPlanRestart() {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.clearPlanRun());
    this.ui.planAuth = false;
    if (res.ok) this._focusNext = '[data-focus-key="plan-auth"]';
    this.render();
    if (!res.ok) this.toast(this._errorText(res.code), 'error');
  }

  // ── device ────────────────────────────────────────────────────────────────
  _doReconnect() {
    const s = this.session;
    if (!s) return;
    const res = this._dispatch(() => s.reconnect());
    this.render();
    if (res.ok) this.toast(t('toast.reconnectPending'), 'info');
    else this.toast(this._errorText(res.code), 'error');
  }

  _doCopyDossier() {
    const s = this.session;
    if (!s) return;
    const snap = s.dossierSnapshot();
    const restored = snap.store.restored ? t('copy.restored') : t('copy.notRestored');
    const saved = snap.tuning.unsaved ? t('copy.unsaved') : t('copy.saved');
    const gains = snap.tuning.manual ? t('copy.gainsManual') : t('copy.gainsAuto', { bw: fmtNum(snap.tuning.bandwidthHz, { decimals: 0 }) });
    const lines = [
      t('copy.header'),
      t('copy.device', { name: s.device.name, fw: s.device.firmware, protocol: s.device.protocol }),
      t('copy.session', { session: snap.session, gen: snap.generation }),
      t('copy.source'),
      t('copy.output', { state: t(`out.${snap.output}`), fault: snap.fault ? ` · ${snap.fault}` : '' }),
      t('copy.mode', { mode: t(`mode.${snap.mode}`) }),
      t('copy.store', { seq: snap.store.sequence, restored }),
      t('copy.tuning', { rev: snap.tuning.revision, saved, gains }),
      t('copy.parameters', { fp: snap.parameters.fingerprint, commit: s.device.snapshot?.commit ?? 'f528d65' }),
      t('copy.mockOnly'),
    ];
    const text = lines.join('\n');
    const done = (ok) => this.toast(t(ok ? 'device.copied' : 'toast.copyFailed'), ok ? 'ok' : 'error');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => done(true)).catch(() => done(this._legacyCopy(text)));
    } else {
      done(this._legacyCopy(text));
    }
  }

  _legacyCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  async _doDisconnect() {
    const s = this.session;
    if (s?.recording) this._dispatch(() => s.stopRecording());
    if (s && this._archiveLoaded && this.store) {
      await this._flushAutosave('state', { force: false });
      await this._saveChain;
    }
    this._cancelAutosave();
    this.state.screen = 'connect';
    this.state.overlay = null;
    this.state.view = 'bench';
    this.session = null;
    this.ui.deleteConfirm = null;
    this.ui.captureView = null;
    this._destroyScopes();
    this._focusNext = '[data-focus-key="connect-enter"]';
    this.render();
    this.toast(t('toast.disconnected'), 'info');
  }

  // ── Falcon ────────────────────────────────────────────────────────────────
  _doFalconSend() {
    const answer = falconAnswerFor(this.ui.falconInput);
    this.ui.falconAnswer = answer;
    this.ui.falconInput = '';
    this._focusNext = '[data-focus-key="falcon-ask"]';
    this.render();
  }

  _doFalconEvidence() {
    this.state.overlay = null;
    this._overlayReturnFocus = null;
    this.state.view = 'record';
    if (this.session) this.state.selectedRunId = this.session.currentRun.id;
    this.ui.storyKind = 'all';
    this._focusNext = 'view';
    this.render();
  }

  // ── preferences ───────────────────────────────────────────────────────────
  _setTheme(theme) {
    if (!['light', 'dark', 'system'].includes(theme)) return;
    this.prefs.theme = theme;
    savePrefs(this.prefs);
    applyTheme(theme);
    this.render();
  }

  _cycleTheme() {
    const order = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(this.prefs.theme) + 1) % order.length];
    this._setTheme(next);
  }

  _setLang(lang) {
    if (!['zh', 'en'].includes(lang)) return;
    this.prefs.lang = lang;
    setLang(lang);
    applyLang(lang);
    savePrefs(this.prefs);
    this._focusNext = this.state.overlay?.type === 'settings' ? `[data-focus-key="settings-lang-${lang}"]` : null;
    this.render();
  }

  _toggleLang() {
    this._setLang(this.prefs.lang === 'zh' ? 'en' : 'zh');
  }

  // ── command palette ───────────────────────────────────────────────────────
  _paletteItems() {
    const s = this.session;
    if (!s) return [];
    const nav = [
      { id: 'go-bench', group: 'nav', label: t('palette.go.bench'), icon: 'activity', action: 'nav', view: 'bench', keywords: 'bench workbench 工作台' },
      { id: 'go-tune', group: 'nav', label: t('palette.go.tune'), icon: 'sliders', action: 'nav', view: 'tune', keywords: 'tune pid gain 整定 调参' },
      { id: 'go-calibrate', group: 'nav', label: t('palette.go.calibrate'), icon: 'target', action: 'nav', view: 'calibrate', keywords: 'calibrate calibration cal 校准' },
      { id: 'go-record', group: 'nav', label: t('palette.go.record'), icon: 'history', action: 'nav', view: 'record', keywords: 'record history capture 记录' },
    ];
    const actions = [
      { id: 'act-arm', group: 'actions', label: t('palette.act.arm'), icon: 'play', action: 'arm', keywords: 'arm arm output 使能' },
      { id: 'act-start', group: 'actions', label: t('palette.act.start'), icon: 'bolt', action: 'start', keywords: 'start run 运行 启动' },
      { id: 'act-stop', group: 'actions', label: t('palette.act.stop'), icon: 'stop', action: 'stop', keywords: 'stop inhibit 停止', danger: true },
      { id: 'act-run-test', group: 'actions', label: t('palette.act.runTest'), icon: 'activity', action: 'run-test', keywords: 'run test 测试' },
      s.recording
        ? { id: 'act-record-stop', group: 'actions', label: t('palette.act.recordStop'), icon: 'stop', action: 'record-stop', keywords: 'record stop capture 记录' }
        : { id: 'act-record-start', group: 'actions', label: t('palette.act.recordStart'), icon: 'record', action: 'record-start', keywords: 'record capture 记录 采集' },
      { id: 'act-ledger', group: 'actions', label: t('palette.act.ledger'), icon: 'list', action: 'ledger', keywords: 'ledger parameters 参数 台账' },
      { id: 'act-device', group: 'actions', label: t('palette.act.device'), icon: 'activity', action: 'device', keywords: 'device dossier 设备 档案' },
      { id: 'act-falcon', group: 'actions', label: t('palette.act.falcon'), icon: 'spark', action: 'falcon', keywords: 'falcon assistant 助手' },
      { id: 'act-settings', group: 'actions', label: t('palette.act.settings'), icon: 'settings', action: 'settings', keywords: 'settings preferences 设置' },
      { id: 'act-theme', group: 'actions', label: t('palette.act.theme'), icon: 'moon', action: 'theme', keywords: 'theme dark light 主题 外观' },
      { id: 'act-disconnect', group: 'actions', label: t('palette.act.disconnect'), icon: 'plug', action: 'disconnect', keywords: 'disconnect close 断开', danger: true },
    ];
    const falcon = [
      { id: 'falcon-explain', group: 'falcon', label: t('palette.act.explain'), icon: 'spark', action: 'falcon-explain', keywords: 'falcon explain ripple 纹波 解释' },
      { id: 'falcon-plan', group: 'falcon', label: t('palette.act.planDirect'), icon: 'sliders', action: 'open-plan', keywords: 'plan p-014 计划 falcon' },
    ];
    const scenarios = [
      { id: 'sc-running', group: 'scenarios', label: t('palette.sc.running'), icon: 'activity', action: 'scenario', scenario: 'running', keywords: 'running 3 rad/s 60 hz 运行中' },
      { id: 'sc-fault', group: 'scenarios', label: t('palette.sc.fault'), icon: 'alert', action: 'scenario', scenario: 'fault', keywords: 'fault overcurrent 故障 过流' },
      { id: 'sc-manual', group: 'scenarios', label: t('palette.sc.manual'), icon: 'sliders', action: 'scenario', scenario: 'manual', keywords: 'manual gain bandwidth 0 手动 增益' },
      { id: 'sc-cal8', group: 'scenarios', label: t('palette.sc.cal8'), icon: 'alert', action: 'scenario', scenario: 'cal8', keywords: 'cal-8 cogging refused inconsistent 拒绝 齿槽' },
      { id: 'sc-cal9running', group: 'scenarios', label: t('palette.sc.calRunning'), icon: 'gauge', action: 'scenario', scenario: 'cal9running', keywords: 'cal-9 running encoder 运行中 编码器' },
      { id: 'sc-gap', group: 'scenarios', label: t('palette.sc.gap'), icon: 'wave', action: 'scenario', scenario: 'gap', keywords: 'gap telemetry 缺口 遥测' },
      { id: 'sc-planDone', group: 'scenarios', label: t('palette.sc.planDone'), icon: 'checkCircle', action: 'scenario', scenario: 'planDone', keywords: 'plan done 80 unsaved 计划 完成' },
      { id: 'sc-reset', group: 'scenarios', label: t('palette.sc.reset'), icon: 'refresh', action: 'scenario', scenario: 'reset', keywords: 'reset initial 重置 初始' },
    ];
    return [...nav, ...actions, ...falcon, ...scenarios];
  }

  paletteFiltered() {
    const q = this.ui.paletteQuery.trim().toLowerCase();
    const items = this._paletteItems();
    const out = q ? items.filter((it) => `${it.label} ${it.keywords ?? ''}`.toLowerCase().includes(q)) : items;
    if (this.ui.paletteIndex >= out.length) this.ui.paletteIndex = Math.max(0, out.length - 1);
    if (this.ui.paletteIndex < 0) this.ui.paletteIndex = 0;
    return out;
  }

  _executePaletteItem(item) {
    const label = item.label;
    if (item.action === 'nav') {
      this.go(item.view);
      return;
    }
    if (item.action === 'scenario') {
      this._loadScenario(item.scenario, label);
      return;
    }
    // Close the palette before dispatching an action that renders.
    this.state.overlay = null;
    switch (item.action) {
      case 'arm': this._doArm(); break;
      case 'start': this._doStart(); break;
      case 'stop': this._doStop(); break;
      case 'run-test':
        if (this.session.output === 'disabled') this._doArm();
        else if (this.session.output === 'armed') this._doStart();
        else if (this.session.output === 'fault') this.toast(t('bench.faultBlocked'), 'error');
        else { this.render(); this.toast(t('toast.cannotNow'), 'info'); }
        break;
      case 'record-start': this._doRecordStart(); break;
      case 'record-stop': this._doRecordStop(); break;
      case 'ledger': this.openOverlay({ type: 'ledger' }); break;
      case 'device': this.openOverlay({ type: 'device' }); break;
      case 'falcon': this.openOverlay({ type: 'falcon' }); break;
      case 'settings': this.openOverlay({ type: 'settings' }); break;
      case 'theme': this._setTheme(resolveTheme(this.prefs.theme) === 'dark' ? 'light' : 'dark'); break;
      case 'disconnect': this._doDisconnect(); break;
      case 'falcon-explain':
        this.state.overlay = { type: 'falcon' };
        this.ui.falconAnswer = 'why';
        this.ui.falconInput = '';
        this._focusNext = '[data-overlay-panel]';
        this.render();
        break;
      case 'open-plan': this._openPlanFromPalette(); break;
      default: this.render(); break;
    }
  }

  _openPlanFromPalette() {
    this.state.overlay = { type: 'plan', returnTo: null };
    this.ui.planAuth = false;
    this._focusNext = '[data-overlay-panel]';
    this.render();
  }
}
