/** The frame: places, source, output state, STOP, and one line of news. */
import { fill, h } from '../core/dom.js';
import { getLocale, tx } from '../core/text.js';
import { faultText } from '../app.js';

export class Shell {
  constructor(app) {
    this.app = app;
    this.bar = h('header', { className: 'bar' });
    this.main = h('main', { id: 'main', tabIndex: -1 });
    this.news = h('p', { className: 'news', role: 'status' });
    this.node = h('div', { className: 'frame' }, this.bar, this.main, this.news);
    addEventListener('keydown', (e) => this.key(e), true);
    let wait = 0;
    addEventListener('resize', () => { cancelAnimationFrame(wait); wait = requestAnimationFrame(() => app.show()); });
  }

  key(e) {
    const { app } = this;
    const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
    // While something moves, the space bar stops it, wherever the focus is.
    if (e.key === ' ' && app.session.moving && !typing) {
      e.preventDefault();
      e.stopImmediatePropagation();
      app.stop();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.isComposing) {
      e.preventDefault();
      app.palette.open();
    }
  }

  say(text) {
    this.news.textContent = text;
    this.news.classList.add('on');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.news.classList.remove('on'), 4200);
  }

  hush() { this.news.classList.remove('on'); }

  translate() { this.placed = null; }

  live() {
    const text = this.stateText();
    if (this.status && this.status.textContent !== text) this.status.textContent = text;
  }

  stateText() {
    const { session } = this.app;
    if (session.state === 'fault') return faultText(session.fault);
    if (session.state === 'running') return tx('电机在转', 'Motor turning');
    if (session.state === 'learning') return tx('标定中，电机在转', 'Calibrating, motor turning');
    if (session.state === 'plan') return tx('按提案运行中', 'Running the plan');
    return tx('输出关闭', 'Output off');
  }

  show(view) {
    const { app } = this;
    const { session } = app;
    const places = [
      ['turntable', tx('转台', 'Turntable')], ['questions', tx('提问', 'Questions')],
      ['motor', tx('电机', 'Motor')], ['parameters', tx('参数', 'Parameters')],
    ];
    const sources = [['board', tx('实板记录', 'Board records')], ['sim', tx('仿真', 'Simulation')]];
    this.status = h('span', { className: `state ${session.state}` }, this.stateText());
    fill(this.bar,
      h('p', { className: 'mark' }, h('svg', { viewBox: '0 0 20 20', width: 18, height: 18, 'aria-hidden': 'true' }, h('circle', { cx: 10, cy: 10, r: 7, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6 })), 'Falcon Studio'),
      h('nav', { 'aria-label': tx('工作区', 'Workspace') }, places.map(([id, name]) => h('button', { 'data-key': `go-${id}`, 'aria-current': app.view === id ? 'page' : null, onclick: () => app.go(id) }, name))),
      app.draft?.author === 'agent' && !(app.view === 'questions' && app.source === 'sim')
        ? h('button', { className: 'offer', 'data-key': 'offer', disabled: session.moving, onclick: () => app.openDraft() }, tx('Agent 提了一份提案', 'An agent proposed a plan')) : null,
      h('div', { className: 'source', role: 'group', 'aria-label': tx('数据来源', 'Data source') },
        sources.map(([id, name]) => h('button', { 'data-key': `source-${id}`, 'aria-pressed': String(app.source === id), disabled: session.moving && app.source !== id, onclick: () => app.setSource(id) }, name))),
      h('div', { className: 'tools' },
        h('button', { className: 'quiet', 'data-key': 'palette', onclick: () => app.palette.open() }, tx('查找', 'Find'), h('kbd', {}, 'Ctrl K')),
        h('button', { className: 'quiet', 'data-key': 'theme', onclick: () => app.setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') }, document.documentElement.dataset.theme === 'dark' ? tx('浅色', 'Light') : tx('深色', 'Dark')),
        h('button', { className: 'quiet', 'data-key': 'language', onclick: () => app.switchLanguage(), lang: getLocale() === 'zh' ? 'en' : 'zh-CN' }, getLocale() === 'zh' ? 'English' : '中文')),
      app.source === 'sim'
        ? h('div', { className: 'power' }, this.status, h('button', { className: `stop ${session.moving ? 'hot' : ''}`, 'data-key': 'stop', onclick: () => app.stop(), title: tx('电机在动时，空格键也能停止', 'While the motor moves, the space bar also stops it') }, tx('停止', 'Stop')))
        : h('div', { className: 'power' }, h('p', { className: 'state' }, tx('只读，不连接设备', 'Read only, no device'))));
    if (this.placed !== view) {
      this.main.replaceChildren(view);
      this.placed = view;
    }
  }
}
