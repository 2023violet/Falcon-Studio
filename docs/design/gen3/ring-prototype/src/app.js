import { analyse } from './core/analysis.js';
import { diagnose, strongOrders } from './core/causes.js';

import { propose } from './core/plan.js';
import { getLocale, setLocale, tx } from './core/text.js';
import { loadRuns, readPrefs, saveRuns, writePrefs } from './core/keep.js';
import { QUESTIONS } from './data/questions.js';
import { decode } from './data/recordings.js';
import { DEFAULTS, SimSession } from './sim/session.js';
import { installActions } from './core/actions.js';
import { Palette } from './ui/palette.js';
import { Shell } from './ui/shell.js';
import { palette, reachOf } from './ui/ring.js';
import { Turntable } from './views/turntable.js';
import { Questions } from './views/questions.js';
import { Motor } from './views/motor.js';
import { Parameters } from './views/parameters.js';

export class App {
  constructor(root, recordings, parameters) {
    this.board = decode(recordings);
    this.parameters = parameters;
    this.flaws = {
      cogging: Float32Array.from(this.board.cogging.codes, (c) => c * this.board.cogging.scaleA),
      encoder: this.board.luts.cal9b,
    };
    this.known = {
      polePairs: 7,
      cogging: strongOrders(this.flaws.cogging, 40),
      encoder: strongOrders(this.flaws.encoder, 16),
    };
    this.cache = new WeakMap();
    const prefs = readPrefs();
    setLocale(prefs.locale ?? 'zh');
    this.setTheme(prefs.theme ?? 'auto', false);
    this.source = 'board';
    this.view = 'turntable';
    this.question = QUESTIONS[0];
    this.run = this.find(this.question, this.question.start.row, this.question.start.speed);
    this.simRun = null;
    this.pinned = null;
    this.zoom = 1;
    this.config = { ...DEFAULTS };
    this.draft = null;
    this.nextPlan = 1;
    this.session = new SimSession(this.flaws, { saved: loadRuns(), changed: (what, detail) => this.simChanged(what, detail) });

    this.shell = new Shell(this);
    this.views = { turntable: new Turntable(this), questions: new Questions(this), motor: new Motor(this), parameters: new Parameters(this) };
    root.append(this.shell.node);
    this.palette = new Palette(this);
    document.body.append(this.palette.node);
    this.actions = installActions(this);
    this.show();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.setTheme(this.theme));
    let last = performance.now();
    const tick = (now) => {
      this.session.advance(Math.min(100, now - last));
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  find(question, row, speed) {
    return this.board.runs[question.id].find((r) => r.row === row && r.speed === speed) ?? null;
  }

  analysis(run) {
    if (!run) return null;
    if (!this.cache.has(run)) this.cache.set(run, analyse(run));
    return this.cache.get(run);
  }

  diagnosis(run) { return diagnose(this.analysis(run), this.known); }

  /** Small rings of one question share one scale, so a rounder ring is a rounder turn. */
  reach(run) {
    const peers = this.peers(run);
    return peers.length ? reachOf(peers.map((r) => this.analysis(r))) : 1.5;
  }

  /** The large ring fills its plate with what it shows; the centre is always standstill. */
  stageReach(runs) {
    return Math.max(1.25, reachOf(runs.filter(Boolean).map((r) => this.analysis(r)), 4) * 1.02);
  }

  peers(run) { return run?.origin === 'board' ? this.board.runs[run.question].filter((r) => !r.unstable) : this.session.runs; }

  get current() { return this.source === 'board' ? this.run : this.simRun; }

  // ── What the interface can ask for ─────────────────────────────────────────

  go(view) {
    this.view = view;
    this.shell.hush();
    this.show();
  }

  setSource(source) {
    if (this.session.moving || source === this.source) return;
    this.source = source;
    this.pinned = null;
    this.simRun ??= this.session.runs.at(-1) ?? null;
    this.show();
  }

  select(run) {
    if (run.origin === 'board') {
      this.source = 'board';
      this.question = QUESTIONS.find((q) => q.id === run.question);
      if (this.pinned && this.pinned.question !== run.question) this.pinned = null;
      this.run = run;
    } else {
      this.source = 'sim';
      if (this.pinned?.origin === 'board') this.pinned = null;
      this.simRun = run;
      this.config = { ...run.config };
    }
    this.show();
  }

  pin() {
    this.pinned = this.pinned === this.current ? null : this.current;
    this.show();
  }

  setZoom(zoom) {
    this.zoom = zoom;
    this.show();
  }

  configure(part) {
    this.config = { ...this.config, ...part };
    this.show();
  }

  offer(input, author) {
    const result = propose(input, author);
    if (!result.ok) return result;
    if (this.session.moving) return { ok: false, reasons: ['moving'] };
    // An agent waits its turn: it never replaces a draft and never takes over the screen.
    if (author === 'agent' && this.draft) return { ok: false, reasons: ['draft-open'] };
    this.draft = { ...result.plan, id: this.nextPlan };
    this.nextPlan += 1;
    if (author === 'agent') this.show();
    else this.openDraft();
    return { ok: true, id: this.draft.id };
  }

  openDraft() {
    if (this.session.moving) return;
    this.source = 'sim';
    this.go('questions');
  }

  sign() {
    const refusal = this.session.execute(this.draft, Date.now());
    if (refusal) return this.shell.say(refusalText(refusal));
    this.draft = null;
    this.show();
  }

  dropDraft() {
    this.draft = null;
    this.show();
  }

  startRun() {
    const refusal = this.session.start(this.config);
    if (refusal) this.shell.say(refusalText(refusal));
  }

  learn(kind) {
    const refusal = this.session.learn(kind);
    if (refusal) this.shell.say(refusalText(refusal));
  }

  stop() { this.session.stop(); }

  setTheme(theme, redraw = true) {
    this.theme = theme;
    const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    this.colours = palette();
    if (redraw) { this.remember(); this.show(); }
  }

  switchLanguage() {
    setLocale(getLocale() === 'zh' ? 'en' : 'zh');
    this.remember();
    this.shell.translate();
    this.show();
  }

  remember() { writePrefs({ theme: this.theme, locale: getLocale() }); }

  // ── Redraw ─────────────────────────────────────────────────────────────────

  simChanged(what, detail) {
    if (what === 'live') {
      this.views[this.view].live?.();
      this.shell.live();
      return;
    }
    if (what === 'run') {
      this.simRun = detail;
      saveRuns(this.session);
      this.shell.say(tx(`第 ${detail.number} 次运行已记下`, `Run ${detail.number} recorded`));
    }
    if (what === 'learned') {
      this.config = { ...this.config, [detail]: true };
      this.shell.say(detail === 'cogging' ? tx('齿槽表已学到，只在内存里', 'Cogging table learned, in memory only') : tx('编码器表已学到，只在内存里', 'Encoder table learned, in memory only'));
    }
    if (what === 'state' && detail === 'reboot') {
      const { tables, ...config } = this.session.stored;
      this.config = config;
      this.shell.say(tx('已重启，内存回到保存过的样子', 'Restarted. Memory is back to what was stored'));
    }
    if (what === 'stored') this.shell.say(tx('已保存到仿真设备', 'Saved to the simulated device'));
    if (what === 'state' && detail === 'stopped') this.shell.say(tx('已停止，不会自动恢复', 'Stopped. Nothing resumes by itself'));
    this.show();
  }

  show() {
    this.shell.show(this.views[this.view].node);
    this.views[this.view].show();
  }
}

export const refusalText = (reason) => ({
  fault: tx('先清除故障', 'Clear the fault first'),
  moving: tx('电机还在动，先停止', 'The motor is moving. Stop it first'),
  'no-cogging': tx('还没有齿槽表，先学习一次', 'No cogging table yet. Learn one first'),
  'no-encoder': tx('还没有编码器表，先扫描一次', 'No encoder table yet. Sweep once first'),
  unsigned: tx('还没有签字', 'Not signed yet'),
}[reason] ?? reason);

export const faultText = (fault) => ({
  OVER_SPEED: tx('超速关断', 'Over-speed trip'),
  OVER_CURRENT: tx('过流关断', 'Over-current trip'),
  TRACKING_DIVERGENCE: tx('跟不上指令，已关断', 'Could not follow the command and tripped'),
}[fault] ?? fault);

