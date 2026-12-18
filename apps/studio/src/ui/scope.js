/**
 * Canvas scope shared by live, capture and calibration views. Never samples a
 * device; timestamp gaps break the trace instead of being bridged.
 */
import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { esc, fmtNum, clamp } from '../core/format.js';

const GAP_S = 0.045;
const MIN_WINDOW_S = 1.2;
const MAX_WINDOW_S = 24;
const PRESETS = [3, 5, 10];

export function lanesForMode(mode) {
  const velocity = { id: 'velocity', labelKey: 'scope.lane.velocity', unit: 'rad/s', measured: 'omega', target: 'omegaRef', decimals: 2, minSpan: 0.5 };
  const iq = { id: 'current', labelKey: 'scope.lane.current', unit: 'A', measured: 'iq', target: 'iqRef', decimals: 3, minSpan: 0.2 };
  const id = { id: 'currentId', labelKey: 'scope.lane.currentId', unit: 'A', measured: 'id', target: 'idRef', decimals: 3, minSpan: 0.2 };
  const position = { id: 'position', labelKey: 'scope.lane.position', unit: 'rad', measured: 'theta', target: 'thetaRef', decimals: 2, minSpan: 0.2 };
  if (mode === 'current') return [iq, id, position];
  if (mode === 'position') return [position, velocity, iq];
  if (mode === 'impedance') return [position, velocity, iq];
  return [velocity, iq, position];
}

function resolveColor(name, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch {
    return fallback;
  }
}

function niceStep(span) {
  if (!(span > 0)) return 1;
  const raw = span / 4.2;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const mult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return mult * mag;
}

function tickDecimals(step) {
  if (step < 0.05) return 2;
  if (step < 0.5) return 1;
  return 0;
}

export class ScopeController {
  constructor(host, opts = {}) {
    this.host = host;
    this.opts = opts;
    this.app = opts.app;
    this.session = opts.session;
    this.mode = opts.mode ?? 'live';
    this.toolbarMode = opts.toolbarMode ?? 'bench';
    this.title = opts.title ?? (this.mode === 'capture'
      ? t('scope.capture')
      : this.mode === 'calibration'
        ? t('scope.stageTitle')
        : t('scope.live'));
    this.fixedDomain = this.mode === 'calibration' ? [0, opts.duration ?? 5] : null;
    this.samples = opts.samples ?? null;
    this.lanes = opts.lanes ?? (this.mode === 'live' ? lanesForMode(this.session.mode) : lanesForMode('velocity'));
    this.emptyKeys = opts.empty ?? { titleKey: 'scope.emptyTitle', bodyKey: 'scope.emptyBody' };
    this.initialWindow = opts.initialWindow ?? (this.mode === 'capture' && this.samples?.length
      ? Math.max(0.2, this.samples[this.samples.length - 1].t - this.samples[0].t)
      : 5);
    this.windowS = this.fixedDomain ? this.fixedDomain[1] - this.fixedDomain[0] : this.initialWindow;
    this.offset = 0;
    this.paused = false;
    this.pauseEndT = null;
    const initialView = opts.initialView ?? {};
    this.cursorMode = Boolean(initialView.cursorMode);
    this.cursors = {
      a: Number.isFinite(initialView.cursors?.a) ? initialView.cursors.a : null,
      b: Number.isFinite(initialView.cursors?.b) ? initialView.cursors.b : null,
    };
    this.hover = null;
    this.drag = null;
    this.timeOrigin = this.mode === 'capture' ? (opts.timeOrigin ?? this.samples?.[0]?.t ?? 0) : 0;
    this.interactive = this.mode === 'live' || this.mode === 'capture';
    this.canPanZoom = this.mode === 'live';
    this.dirty = true;
    this.destroyed = false;
    this._empty = true;
    host.classList.add('scope');
    host.innerHTML = this._markup();
    this._cacheEls();
    this._syncCursorButton();
    this._bind();
    this._ro = new ResizeObserver(() => {
      this._resize();
      this.invalidate();
    });
    this._ro.observe(this.canvas);
    this._resize();
    this._loop = this._loop.bind(this);
    this._raf = requestAnimationFrame(this._loop);
  }

  // ── markup ────────────────────────────────────────────────────────────────
  _markup() {
    let controls = '';
    if (this.mode === 'live') {
      controls += `<button type="button" class="scope-btn" data-scope-act="pause" aria-pressed="false" title="${esc(t('scope.toolbar.pauseTitle'))}">${icon('pause')}<span class="scope-pause-label">${esc(t('scope.toolbar.pause'))}</span></button>`;
      controls += `<span class="scope-seg" role="group" aria-label="${esc(t('scope.toolbar.window'))}">${PRESETS.map((n) => `<button type="button" data-scope-act="window" data-window="${n}" aria-pressed="${n === this.initialWindow ? 'true' : 'false'}">${n}s</button>`).join('')}</span>`;
      controls += `<button type="button" class="scope-btn" data-scope-act="cursor" aria-pressed="false">${icon('target')}<span>${esc(t('scope.toolbar.measure'))}</span></button>`;
      controls += `<button type="button" class="scope-btn" data-scope-act="record" aria-pressed="false">${icon('record')}<span class="scope-rec-label">${esc(t('scope.toolbar.record'))}</span></button>`;
      if (this.toolbarMode === 'tune') controls += this._testControls();
    } else {
      controls += `<button type="button" class="scope-btn" data-scope-act="cursor" aria-pressed="false">${icon('target')}<span>${esc(t('scope.toolbar.measure'))}</span></button>`;
    }
    return `
      <div class="scope-head">
        <div class="scope-head-main">
          <div class="scope-title-wrap">
            <div class="scope-title-line">
              <span class="scope-title">${esc(this.title)}</span>
              <span class="scope-rate mono">${esc(t('scope.rateBadge', { rate: 100 }))}</span>
              ${this.mode === 'capture' ? `<span class="tag tag--cobalt">${esc(t('common.readOnly'))}</span>` : ''}
              ${this.mode === 'calibration' ? `<span class="tag tag--ember">${esc(t('cal.accelerated'))}</span>` : ''}
            </div>
          </div>
          <div class="scope-actions">${controls}</div>
        </div>
        <div class="scope-legend">${this.lanes.map((lane, i) => `
          <span class="scope-legend-item" data-lane-legend="${i}">
            <i class="scope-dot scope-dot--measured" aria-hidden="true"></i>
            <span class="scope-legend-name">${esc(t(lane.labelKey))}</span>
            <b class="scope-legend-val mono">—</b>
            <span class="scope-legend-unit">${esc(lane.unit)}</span>
            <span class="scope-legend-target mono" data-lane-target="${i}"></span>
          </span>`).join('')}
        </div>
      </div>
      <div class="scope-canvas-wrap">
        <canvas class="scope-canvas" tabindex="0" role="img" aria-label="${esc(t('scope.aria', { lanes: this.lanes.map((l) => t(l.labelKey)).join('、') }))}"></canvas>
        <div class="scope-empty" hidden>
          <div class="scope-empty-mark" aria-hidden="true">${icon('wave')}</div>
          <div class="scope-empty-title">${esc(t(this.emptyKeys.titleKey))}</div>
          <div class="scope-empty-body">${esc(t(this.emptyKeys.bodyKey))}</div>
        </div>
        <div class="scope-hover mono" hidden></div>
        <div class="scope-flags"></div>
      </div>
      <div class="scope-measure" hidden></div>
      <div class="scope-hint">${esc(this.mode === 'live' ? t('scope.readout.hint') : t('scope.hint.static'))}</div>
    `;
  }

  _testControls() {
    const s = this.session;
    if (s.pending) {
      const labels = { arm: 'bench.arming', start: 'bench.starting', stop: 'bench.stopping', clear: 'bench.clearing', reconnect: 'device.reconnecting' };
      return `<button type="button" class="scope-btn scope-btn--test" disabled>${icon('play')}<span>${esc(t(labels[s.pending.action] ?? 'bench.starting'))}</span></button>`;
    }
    if (s.calibration.state !== 'idle') {
      return `<button type="button" class="scope-btn scope-btn--test" disabled>${icon('gauge')}<span>${esc(t('out.calibrating'))}</span></button>`;
    }
    if (s.output === 'disabled') {
      return `<button type="button" class="scope-btn scope-btn--test scope-btn--primary" data-scope-act="arm">${icon('play')}<span>${esc(t('bench.arm'))}</span></button>`;
    }
    if (s.output === 'armed') {
      return `<button type="button" class="scope-btn scope-btn--test scope-btn--primary" data-scope-act="start">${icon('bolt')}<span>${esc(t('bench.start'))}</span></button><button type="button" class="scope-btn scope-btn--test" data-scope-act="stop">${esc(t('bench.disarm'))}</button>`;
    }
    if (s.output === 'running') {
      return `<button type="button" class="scope-btn scope-btn--test scope-btn--stop" data-scope-act="stop">${icon('stop')}<span>${esc(t('scope.toolbar.stopTest'))}</span></button>`;
    }
    if (s.output === 'fault') {
      return `<button type="button" class="scope-btn scope-btn--test scope-btn--primary" data-scope-act="clear-fault">${icon('refresh')}<span>${esc(t('bench.clearFault'))}</span></button>`;
    }
    return '';
  }

  _cacheEls() {
    this.el = {
      pause: this.host.querySelector('[data-scope-act="pause"]'),
      windowBtns: [...this.host.querySelectorAll('[data-scope-act="window"]')],
      cursorBtn: this.host.querySelector('[data-scope-act="cursor"]'),
      recBtn: this.host.querySelector('[data-scope-act="record"]'),
      recLabel: this.host.querySelector('.scope-rec-label'),
      pauseLabel: this.host.querySelector('.scope-pause-label'),
      canvas: this.host.querySelector('canvas'),
      wrap: this.host.querySelector('.scope-canvas-wrap'),
      empty: this.host.querySelector('.scope-empty'),
      hover: this.host.querySelector('.scope-hover'),
      flags: this.host.querySelector('.scope-flags'),
      measure: this.host.querySelector('.scope-measure'),
      hint: this.host.querySelector('.scope-hint'),
      legendVals: [...this.host.querySelectorAll('.scope-legend-val')],
      legendTargets: [...this.host.querySelectorAll('[data-lane-target]')],
      legendItems: [...this.host.querySelectorAll('[data-lane-legend]')],
    };
    this.canvas = this.el.canvas;
    this.ctx = this.canvas.getContext('2d');
  }

  _bind() {
    this.host.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-scope-act]');
      if (!btn || !this.host.contains(btn)) return;
      const act = btn.dataset.scopeAct;
      if (act === 'pause') this._togglePause();
      else if (act === 'window') this._setWindow(Number(btn.dataset.window));
      else if (act === 'cursor') this._toggleCursor();
      else if (act === 'cursor-clear') this._clearCursors();
      else if (act === 'record') this.opts.onAction?.(this.session.recording ? 'stop-recording' : 'start-recording');
      else if (act === 'arm') this.opts.onAction?.('arm');
      else if (act === 'start') this.opts.onAction?.('start');
      else if (act === 'stop') this.opts.onAction?.('stop');
      else if (act === 'clear-fault') this.opts.onAction?.('clear-fault');
    });
    this.el.measure?.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-scope-act="cursor-clear"]')) this._clearCursors();
    });
    this.canvas.addEventListener('pointerdown', (ev) => this._onPointerDown(ev));
    this.canvas.addEventListener('pointermove', (ev) => this._onPointerMove(ev));
    this.canvas.addEventListener('pointerup', (ev) => this._onPointerUp(ev));
    this.canvas.addEventListener('pointercancel', (ev) => this._onPointerUp(ev));
    this.canvas.addEventListener('pointerleave', () => this._clearHover());
    this.canvas.addEventListener('wheel', (ev) => {
      if (!this.canPanZoom) return;
      ev.preventDefault();
      const rect = this.canvas.getBoundingClientRect();
      const factor = Math.exp(ev.deltaY * 0.0012);
      this._zoomAt(ev.clientX - rect.left, factor);
    }, { passive: false });
    this.canvas.addEventListener('dblclick', () => {
      if (this.canPanZoom) this._resetView();
    });
    this.canvas.addEventListener('keydown', (ev) => this._onKeyDown(ev));
  }

  // ── data access ──────────────────────────────────────────────────────────
  allSamples() {
    if (this.mode === 'live') return this.session.liveSamples;
    if (this.mode === 'capture') return this.samples ?? [];
    return this.opts.getSamples?.() ?? [];
  }

  _liveEnd(samples) {
    return samples.length ? samples[samples.length - 1].t : 0;
  }

  domain() {
    if (this.fixedDomain) return [...this.fixedDomain];
    const samples = this.allSamples();
    if (samples.length === 0) return [0, this.windowS];
    const firstT = samples[0].t;
    const liveEnd = this._liveEnd(samples);
    let endT = this.paused ? (this.pauseEndT ?? liveEnd) : liveEnd - this.offset;
    let startT = endT - this.windowS;
    if (startT < firstT) {
      startT = firstT;
      endT = Math.min(liveEnd, startT + this.windowS);
    }
    if (endT > liveEnd) endT = liveEnd;
    if (endT - startT < 0.05) endT = Math.min(liveEnd, startT + 0.05);
    return [startT, endT];
  }

  _setEndT(newEnd) {
    if (this.fixedDomain) return;
    const samples = this.allSamples();
    if (!samples.length) return;
    const firstT = samples[0].t;
    const liveEnd = this._liveEnd(samples);
    let endT = clamp(newEnd, firstT + Math.min(this.windowS, liveEnd - firstT), liveEnd);
    if (this.windowS >= liveEnd - firstT) endT = liveEnd;
    if (this.paused) this.pauseEndT = endT;
    else this.offset = Math.max(0, liveEnd - endT);
  }

  _zoomAt(px, factor) {
    if (!this.canPanZoom) return;
    const samples = this.allSamples();
    if (!samples.length) return;
    const [start, end] = this.domain();
    const w = Math.max(1, this.cssW - 12 - 54);
    const frac = clamp((px - 12) / w, 0, 1);
    const anchor = start + frac * (end - start);
    const nextWindow = clamp(this.windowS * factor, MIN_WINDOW_S, MAX_WINDOW_S);
    let newEnd = anchor + (1 - frac) * nextWindow;
    this.windowS = nextWindow;
    this._setEndT(newEnd);
    this.invalidate();
  }

  _setWindow(sec) {
    if (!this.canPanZoom) return;
    if (!PRESETS.includes(sec)) return;
    this.windowS = sec;
    if (this.paused && this.pauseEndT != null) {
      this._setEndT(this.pauseEndT);
    } else {
      this.offset = 0;
    }
    this.invalidate();
  }

  _resetView() {
    this.windowS = this.initialWindow;
    this.offset = 0;
    if (this.paused) this.pauseEndT = this._liveEnd(this.allSamples());
    this.invalidate();
  }

  _togglePause() {
    if (this.mode !== 'live') return;
    if (this.paused) {
      this.paused = false;
      this.pauseEndT = null;
      this.offset = 0;
    } else {
      this.paused = true;
      this.pauseEndT = this.domain()[1];
    }
    this.invalidate();
  }

  _toggleCursor() {
    this.cursorMode = !this.cursorMode;
    if (!this.cursorMode) this.cursors = { a: null, b: null };
    this._syncCursorButton();
    this._notifyView();
    this.invalidate();
  }

  _clearCursors() {
    this.cursors = { a: null, b: null };
    this._notifyView();
    this.invalidate();
  }

  /** Current measurable view state (capture replay persists this with annotations). */
  getViewState() {
    return { cursorMode: this.cursorMode, cursors: { ...this.cursors } };
  }

  _notifyView() {
    try {
      this.opts.onViewChange?.(this.getViewState());
    } catch {
      /* View persistence must never break scope drawing. */
    }
  }

  _syncCursorButton() {
    if (this.el.cursorBtn) {
      this.el.cursorBtn.setAttribute('aria-pressed', String(this.cursorMode));
      this.el.cursorBtn.classList.toggle('is-active', this.cursorMode);
    }
    this.canvas.classList.toggle('is-cursor', this.cursorMode);
  }

  // ── pointer / keyboard ────────────────────────────────────────────────────
  _pos(ev) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  _plotRect() {
    const W = this.cssW;
    const H = this.cssH;
    return { left: 12, right: W - 54, top: 8, bottom: H - 24, width: Math.max(10, W - 66), height: Math.max(10, H - 32) };
  }

  _nearestSample(t) {
    const samples = this.allSamples();
    if (!samples.length) return null;
    let best = null;
    let bestD = Infinity;
    for (const s of samples) {
      if (s.t > this.domain()[1] + 0.02) break;
      const d = Math.abs(s.t - t);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  _onPointerDown(ev) {
    if (ev.button !== 0) return;
    const p = this._pos(ev);
    this.drag = {
      x: p.x, y: p.y, moved: false, startedAt: performance.now(),
      domain: this.domain(), pointerId: ev.pointerId, shift: ev.shiftKey,
    };
    try { this.canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
  }

  _onPointerMove(ev) {
    const p = this._pos(ev);
    if (this.drag) {
      const dx = p.x - this.drag.x;
      if (Math.abs(dx) > 4 || Math.abs(p.y - this.drag.y) > 4) this.drag.moved = true;
      if (this.drag.moved && this.canPanZoom) {
        const [start, end] = this.drag.domain;
        const plotW = Math.max(10, this.cssW - 66);
        this._setEndT(end - (dx / plotW) * (end - start));
      }
    }
    this._updateHover(p, ev);
    this.invalidate();
  }

  _onPointerUp(ev) {
    if (!this.drag) return;
    const drag = this.drag;
    this.drag = null;
    try { this.canvas.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
    if (!drag.moved && this.cursorMode) {
      const p = this._pos(ev);
      const [start, end] = this.domain();
      const plot = this._plotRect();
      const frac = clamp((p.x - plot.left) / plot.width, 0, 1);
      const time = start + frac * (end - start);
      const sample = this._nearestSample(time);
      if (!sample) return;
      if (ev.shiftKey) this.cursors.a = sample.t;
      else if (this.cursors.a == null) this.cursors.a = sample.t;
      else if (this.cursors.b == null) this.cursors.b = sample.t;
      else {
        this.cursors.a = sample.t;
        this.cursors.b = null;
      }
      this._notifyView();
      this.invalidate();
    }
  }

  _onKeyDown(ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
    if (ev.key === 'Escape') {
      this._clearCursors();
      if (this.cursorMode) this._toggleCursor();
      return;
    }
    if (ev.key === 'p' || ev.key === 'P') {
      this._togglePause();
      ev.preventDefault();
      return;
    }
    if (!this.canPanZoom) return;
    const [start, end] = this.domain();
    const step = (end - start) * 0.12;
    if (ev.key === 'ArrowLeft') {
      this._setEndT(end - step);
      ev.preventDefault();
    } else if (ev.key === 'ArrowRight') {
      this._setEndT(end + step);
      ev.preventDefault();
    } else if (ev.key === '+' || ev.key === '=') {
      this._zoomAt(this._plotRect().left + this._plotRect().width / 2, 0.8);
      ev.preventDefault();
    } else if (ev.key === '-' || ev.key === '_') {
      this._zoomAt(this._plotRect().left + this._plotRect().width / 2, 1.25);
      ev.preventDefault();
    } else if (ev.key === 'Home') {
      this._resetView();
      ev.preventDefault();
    }
  }

  _updateHover(p, ev) {
    if (!this.cssW) return;
    const plot = this._plotRect();
    const [start, end] = this.domain();
    if (p.x < plot.left - 4 || p.x > plot.right + 4 || p.y < 0 || p.y > this.cssH) {
      this._clearHover();
      return;
    }
    const frac = clamp((p.x - plot.left) / plot.width, 0, 1);
    const tGuess = start + frac * (end - start);
    const sample = this._nearestSample(tGuess);
    if (!sample) {
      this._clearHover();
      return;
    }
    this.hover = { sample, x: p.x, y: p.y };
    if (this.el.hover) {
      const wrapW = this.el.wrap.clientWidth;
      const idx = this.lanes.map((lane, i) => {
        const val = sample[lane.measured];
        if (val == null || !Number.isFinite(val)) return '';
        return `<span class="hover-item"><i class="hover-dot"></i>${esc(t(lane.labelKey))} <b>${esc(fmtNum(val, { decimals: lane.decimals }))}</b> ${esc(lane.unit)}</span>`;
      }).join('');
      this.el.hover.innerHTML = `<span class="hover-time">t ${esc((sample.t - this.timeOrigin).toFixed(2))} s</span>${idx}`;
      this.el.hover.hidden = false;
      const left = clamp(p.x + 14, 6, Math.max(6, wrapW - 320));
      this.el.hover.style.left = `${left}px`;
      this.el.hover.style.top = '8px';
    }
  }

  _clearHover() {
    this.hover = null;
    if (this.el.hover) this.el.hover.hidden = true;
  }

  // ── resize ────────────────────────────────────────────────────────────────
  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssW = rect.width;
    this.cssH = rect.height;
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.dpr = dpr;
    this.dirty = true;
  }

  invalidate() {
    this.dirty = true;
  }

  _loop() {
    if (this.destroyed) return;
    this._raf = requestAnimationFrame(this._loop);
    if (this.dirty && this.host.isConnected) {
      this.dirty = false;
      this._draw();
    }
  }

  // ── chrome state ──────────────────────────────────────────────────────────
  _syncChrome(samples, visible, latest) {
    const empty = samples.length < 2;
    this._empty = empty;
    if (this.el.empty) this.el.empty.hidden = !empty;
    if (this.el.hover && empty) this.el.hover.hidden = true;
    this.laneValues = latest;
    this.lanes.forEach((lane, i) => {
      const val = latest ? latest[lane.measured] : null;
      const target = latest && lane.target ? latest[lane.target] : null;
      if (this.el.legendVals[i]) this.el.legendVals[i].textContent = val == null || !Number.isFinite(val) ? '—' : fmtNum(val, { decimals: lane.decimals });
      const targetEl = this.el.legendTargets[i];
      if (targetEl) {
        if (target == null || !Number.isFinite(target)) targetEl.textContent = '';
        else targetEl.textContent = `${t('scope.legend.target')} ${fmtNum(target, { decimals: lane.decimals })}`;
      }
      this.el.legendItems[i]?.classList.toggle('is-empty', empty);
    });
    if (this.el.pause && this.mode === 'live') {
      const label = this.paused ? t('scope.toolbar.resume') : t('scope.toolbar.pause');
      const iconName = this.paused ? 'play' : 'pause';
      if (this.el.pauseLabel) this.el.pauseLabel.textContent = label;
      this.el.pause.setAttribute('aria-pressed', String(this.paused));
      this.el.pause.classList.toggle('is-active', this.paused);
      this.el.pause.innerHTML = `${icon(iconName)}<span class="scope-pause-label">${esc(label)}</span>`;
      this.el.pauseLabel = this.el.pause.querySelector('.scope-pause-label');
      this.el.pause.setAttribute('aria-label', this.paused ? t('scope.toolbar.resume') : t('scope.toolbar.pause'));
      this.el.pause.title = label;
    }
    if (this.el.windowBtns) {
      for (const b of this.el.windowBtns) {
        b.setAttribute('aria-pressed', String(Math.abs(this.windowS - Number(b.dataset.window)) < 0.01));
      }
    }
    if (this.el.recBtn) {
      const rec = this.session?.recording;
      this.el.recBtn.classList.toggle('is-recording', !!rec);
      this.el.recBtn.setAttribute('aria-pressed', String(!!rec));
      if (this.el.recLabel) {
        this.el.recLabel.textContent = rec ? t('scope.recordingBadge', { time: this._recTime() }) : t('scope.toolbar.record');
        this.el.recBtn.title = rec ? t('scope.toolbar.recording') : t('scope.toolbar.recordTitle');
      }
    }
    if (this.el.flags) {
      const flags = [];
      if (this.mode === 'live' && this.paused) flags.push(`<span class="scope-flag scope-flag--paused">${esc(t('scope.pausedBadge'))}</span>`);
      if (this.mode === 'live' && this.session?.recording) flags.push(`<span class="scope-flag scope-flag--rec">● ${esc(t('scope.recordingBadge', { time: this._recTime() }))}</span>`);
      this.el.flags.innerHTML = flags.join('');
    }
    if (this.el.measure) this._syncMeasure(samples);
    this._syncCursorButton();
  }

  _recTime() {
    const s = Math.floor(this.session?.recordingElapsedS?.() ?? 0);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  _sampleAt(time) {
    const samples = this.allSamples();
    let best = null;
    let bestD = Infinity;
    for (const s of samples) {
      const d = Math.abs(s.t - time);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  _syncMeasure(samples) {
    const el = this.el.measure;
    if (!el) return;
    const show = this.cursorMode || this.cursors.a != null;
    el.hidden = !show;
    if (!show) return;
    const { a, b } = this.cursors;
    if (a == null) {
      el.innerHTML = `<span class="measure-text">${esc(t('scope.cursor.setA'))}</span>`;
      return;
    }
    const sa = this._sampleAt(a);
    if (b == null) {
      el.innerHTML = `<span class="measure-text mono">T1 ${esc((a - this.timeOrigin).toFixed(2))} s</span><span class="measure-hint">${esc(t('scope.cursor.setB'))}</span>`;
      return;
    }
    const sb = this._sampleAt(b);
    const dt = Math.abs(b - a);
    let parts = `<span class="measure-text mono">T1 ${esc((a - this.timeOrigin).toFixed(2))} s · T2 ${esc((b - this.timeOrigin).toFixed(2))} s · ${esc(t('scope.cursor.delta'))} ${esc(dt.toFixed(3))} s</span>`;
    if (sa && sb) {
      for (const lane of this.lanes) {
        const va = sa[lane.measured];
        const vb = sb[lane.measured];
        if (va == null || vb == null || !Number.isFinite(va) || !Number.isFinite(vb)) continue;
        parts += `<span class="measure-item">Δ${esc(t(lane.labelKey))} <b>${esc(fmtNum(vb - va, { decimals: lane.decimals }))}</b> ${esc(lane.unit)}</span>`;
      }
    }
    parts += `<button type="button" class="measure-clear" data-scope-act="cursor-clear">${esc(t('scope.cursor.clear'))}</button>`;
    el.innerHTML = parts;
  }

  // ── drawing ───────────────────────────────────────────────────────────────
  _draw() {
    if (!this.canvas) return;
    if (!this.cssW || !this.cssH) {
      this._resize();
      if (!this.cssW || !this.cssH) return;
    }
    const ctx = this.ctx;
    const W = this.cssW;
    const H = this.cssH;
    const samples = this.allSamples();
    const [start, end] = this.domain();
    const plot = this._plotRect();
    const latest = samples.length
      ? (this.fixedDomain
          ? samples[samples.length - 1]
          : samples.reduce((best, s) => (s.t <= end + 0.015 && (!best || s.t > best.t) ? s : best), null) ?? samples[samples.length - 1])
      : null;
    this._syncChrome(samples, [start, end], latest);

    const dpr = this.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = {
      bg: resolveColor('--scope-bg', '#fbf9f4'),
      grid: resolveColor('--scope-grid', 'rgba(0,0,0,.07)'),
      gridStrong: resolveColor('--scope-grid-strong', 'rgba(0,0,0,.13)'),
      axis: resolveColor('--scope-axis', '#8b8578'),
      ink: resolveColor('--ink', '#1b1a16'),
      ink2: resolveColor('--ink-2', '#504d44'),
      ink3: resolveColor('--ink-3', '#797467'),
      ember: resolveColor('--ember', '#e5591f'),
      cobalt: resolveColor('--cobalt', '#2c50c8'),
      cursor: resolveColor('--cursor', '#34322b'),
      cursorB: resolveColor('--cursor-b', '#6a6559'),
      amber: resolveColor('--amber', '#b9772a'),
      paper: resolveColor('--paper', '#f2efe7'),
      mono: resolveColor('--font-mono', 'monospace'),
      ui: resolveColor('--font-ui', 'sans-serif'),
    };
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = css.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'middle';

    const n = this.lanes.length;
    const laneH = (H - 8 - 24) / n;
    // vertical grid + time labels
    const span = Math.max(0.0001, end - start);
    const step = niceStep(span);
    ctx.font = `500 9.5px ${css.mono}`;
    ctx.fillStyle = css.axis;
    ctx.strokeStyle = css.grid;
    ctx.lineWidth = 1;
    const firstTick = Math.ceil((start - 1e-9) / step) * step;
    for (let tick = firstTick; tick <= end + 1e-9; tick += step) {
      const x = plot.left + ((tick - start) / span) * plot.width;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, 8);
      ctx.lineTo(Math.round(x) + 0.5, H - 24);
      ctx.stroke();
      const shown = tick - this.timeOrigin;
      const label = `${shown.toFixed(tickDecimals(step))}s`;
      ctx.textAlign = 'center';
      ctx.fillText(label, clamp(x, 18, W - 20), H - 10);
    }

    if (samples.length < 2) {
      this._drawEmptyGrid(ctx, plot, laneH, css);
      return;
    }

    const visible = samples.filter((s) => s.t >= start - 2.2 && s.t <= end + 0.08);
    const laneValues = [];
    this.lanes.forEach((lane, i) => {
      const top = 8 + i * laneH;
      const yTop = top + 20;
      const yBottom = top + laneH - 10;
      const values = [];
      for (const s of visible) {
        const a = s[lane.measured];
        const b = lane.target ? s[lane.target] : null;
        if (a != null && Number.isFinite(a) && s.t >= start - 0.06 && s.t <= end + 0.06) values.push(a);
        if (b != null && Number.isFinite(b) && s.t >= start - 0.06 && s.t <= end + 0.06) values.push(b);
      }
      let vmin;
      let vmax;
      if (values.length) {
        vmin = Math.min(...values);
        vmax = Math.max(...values);
      } else {
        vmin = -0.5;
        vmax = 0.5;
      }
      const minSpan = lane.minSpan ?? 0.2;
      if (vmax - vmin < minSpan) {
        const c = (vmax + vmin) / 2;
        vmin = c - minSpan / 2;
        vmax = c + minSpan / 2;
      }
      const pad = (vmax - vmin) * 0.1;
      vmin -= pad;
      vmax += pad;
      laneValues.push({ vmin, vmax, top, yTop, yBottom });
      const yOf = (v) => yBottom - ((v - vmin) / (vmax - vmin)) * (yBottom - yTop);

      // lane separator
      if (i > 0) {
        ctx.strokeStyle = css.grid;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(top) + 0.5);
        ctx.lineTo(W, Math.round(top) + 0.5);
        ctx.stroke();
      }
      // horizontal guides
      for (const f of [0, 0.5, 1]) {
        const y = yTop + (yBottom - yTop) * f;
        ctx.strokeStyle = f === 0.5 ? css.grid : css.grid;
        ctx.beginPath();
        ctx.moveTo(plot.left, Math.round(y) + 0.5);
        ctx.lineTo(plot.right, Math.round(y) + 0.5);
        ctx.stroke();
        const val = vmax - (vmax - vmin) * f;
        ctx.fillStyle = css.axis;
        ctx.textAlign = 'right';
        ctx.font = `500 9.5px ${css.mono}`;
        ctx.fillText(fmtNum(val, { decimals: spanDigits(vmax - vmin) }), W - 8, clamp(y, 12, H - 28));
      }
      // lane label
      ctx.textAlign = 'left';
      ctx.fillStyle = css.ink2;
      ctx.font = `600 10.5px ${css.ui}`;
      ctx.fillText(`${t(lane.labelKey)}`, plot.left, top + 10);
      const labelW = ctx.measureText(`${t(lane.labelKey)}`).width;
      ctx.fillStyle = css.axis;
      ctx.font = `500 9.5px ${css.mono}`;
      ctx.fillText(lane.unit, plot.left + labelW + 6, top + 10);

      // data clipped to plot
      ctx.save();
      ctx.beginPath();
      ctx.rect(plot.left, 8, plot.width, H - 32);
      ctx.clip();
      const xOf = (s) => plot.left + ((s.t - start) / span) * plot.width;
      const segments = (field) => {
        const out = [];
        let cur = [];
        for (const s of visible) {
          const v = s[field];
          if (v == null || !Number.isFinite(v)) {
            if (cur.length > 1) out.push(cur);
            cur = [];
            continue;
          }
          if (cur.length && s.t - cur[cur.length - 1].t > GAP_S) {
            if (cur.length > 1) out.push(cur);
            cur = [];
          }
          cur.push(s);
        }
        if (cur.length > 1) out.push(cur);
        return out;
      };
      const measuredSegs = segments(lane.measured);
      // soft area under measured
      ctx.globalAlpha = 0.11;
      ctx.fillStyle = css.ember;
      for (const seg of measuredSegs) {
        ctx.beginPath();
        seg.forEach((s, j) => {
          const x = xOf(s);
          const y = yOf(s[lane.measured]);
          if (j === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.lineTo(xOf(seg[seg.length - 1]), yBottom);
        ctx.lineTo(xOf(seg[0]), yBottom);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // target / command (cobalt dashed)
      if (lane.target) {
        const targetSegs = segments(lane.target);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = css.cobalt;
        ctx.globalAlpha = 0.92;
        ctx.lineWidth = 1.35;
        for (const seg of targetSegs) {
          ctx.beginPath();
          seg.forEach((s, j) => {
            const x = xOf(s);
            const y = yOf(s[lane.target]);
            if (j === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
        }
        ctx.restore();
      }
      // measured
      ctx.strokeStyle = css.ember;
      ctx.lineWidth = 1.7;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const seg of measuredSegs) {
        ctx.beginPath();
        seg.forEach((s, j) => {
          const x = xOf(s);
          const y = yOf(s[lane.measured]);
          if (j === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
      // hover line
      if (this.hover && this.hover.sample) {
        const hx = xOf(this.hover.sample);
        ctx.strokeStyle = css.ink3;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(hx) + 0.5, 8);
        ctx.lineTo(Math.round(hx) + 0.5, H - 24);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // cursor lines
      for (const [key, val, color] of [['a', this.cursors.a, css.cursor], ['b', this.cursors.b, css.cursorB]]) {
        if (val == null) continue;
        const cx = plot.left + ((val - start) / span) * plot.width;
        if (cx < plot.left - 1 || cx > plot.right + 1) continue;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(Math.round(cx) + 0.5, 8);
        ctx.lineTo(Math.round(cx) + 0.5, H - 24);
        ctx.stroke();
        ctx.restore();
        // badge
        const label = key === 'a' ? 'T1' : 'T2';
        const bx = clamp(cx - 11, plot.left, W - 28);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(bx, 10, 22, 14, 3);
        ctx.fill();
        ctx.fillStyle = css.paper;
        ctx.font = `700 9px ${css.mono}`;
        ctx.textAlign = 'center';
        ctx.fillText(label, bx + 11, 17.5);
      }
      ctx.restore();
    });
    // Telemetry gaps: shade and label each break instead of hiding it. The pen
    // already breaks at the same threshold; the marker makes the deliberate
    // "no data" interval legible in screenshots and reviews.
    if (this.mode !== 'calibration') {
      const near = samples.filter((s) => s.t >= start - 0.05 && s.t <= end + 0.05);
      for (let i = 1; i < near.length; i += 1) {
        const prev = near[i - 1];
        const cur = near[i];
        const gap = cur.t - prev.t;
        if (gap <= GAP_S) continue;
        const xa = plot.left + ((prev.t - start) / span) * plot.width;
        const xb = plot.left + ((cur.t - start) / span) * plot.width;
        if (xb < plot.left || xa > plot.right) continue;
        const left = Math.max(plot.left, xa);
        const right = Math.min(plot.right, xb);
        ctx.save();
        ctx.fillStyle = css.amber;
        ctx.globalAlpha = 0.12;
        ctx.fillRect(left, 8, right - left, H - 32);
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = css.amber;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        for (const gx of [xa, xb]) {
          if (gx < plot.left - 0.5 || gx > plot.right + 0.5) continue;
          ctx.beginPath();
          ctx.moveTo(Math.round(gx) + 0.5, 8);
          ctx.lineTo(Math.round(gx) + 0.5, H - 24);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        const label = t('scope.gapLabel', { s: gap.toFixed(2) });
        ctx.font = `600 8.5px ${css.ui}`;
        const tw = ctx.measureText(label).width;
        const bx = clamp((left + right) / 2 - tw / 2 - 5, plot.left + 2, Math.max(plot.left + 2, plot.right - tw - 12));
        ctx.globalAlpha = 0.94;
        ctx.fillStyle = css.bg;
        ctx.beginPath();
        ctx.roundRect(bx, 11, tw + 10, 15, 3);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = css.amber;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 5, 18.5);
        ctx.restore();
      }
    }
    this.laneValues = laneValues;
  }

  _drawEmptyGrid(ctx, plot, laneH, css) {
    const H = this.cssH;
    ctx.strokeStyle = css.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i < this.lanes.length; i += 1) {
      const top = 8 + i * laneH;
      if (i > 0) {
        ctx.beginPath();
        ctx.moveTo(0, Math.round(top) + 0.5);
        ctx.lineTo(this.cssW, Math.round(top) + 0.5);
        ctx.stroke();
      }
    }
    ctx.fillStyle = css.axis;
    ctx.font = `500 9px ${css.mono}`;
    ctx.textAlign = 'center';
    ctx.fillText('—', this.cssW / 2, H - 10);
  }

  destroy() {
    this.destroyed = true;
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._ro) this._ro.disconnect();
  }
}

function spanDigits(span) {
  if (span < 0.2) return 3;
  if (span < 2) return 2;
  if (span < 20) return 1;
  return 0;
}
