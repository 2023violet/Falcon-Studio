/** The command box: every action and every parameter by name. It never covers or disables the motor and its STOP. */
import { fill, h } from '../core/dom.js';
import { tx } from '../core/text.js';

export class Palette {
  constructor(app) {
    this.app = app;
    this.index = 0;
    this.input = h('input', { type: 'text', autocomplete: 'off', spellcheck: false, role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'found', oninput: () => { this.index = 0; this.list(); }, onkeydown: (e) => this.key(e) });
    this.found = h('ul', { id: 'found', role: 'listbox' });
    this.box = h('div', { className: 'palette', role: 'dialog' }, this.input, this.found);
    this.node = h('div', { className: 'scrim', hidden: true, onpointerdown: (e) => { if (e.target === this.node) { e.preventDefault(); this.close(); } } }, this.box);
  }

  get shown() { return !this.node.hidden; }

  open() {
    if (this.shown) return;
    this.before = document.activeElement;
    this.input.value = '';
    this.index = 0;
    this.changedAt = -Infinity;
    this.input.placeholder = tx('想做什么，或找哪个参数', 'What to do, or which parameter');
    this.input.setAttribute('aria-label', this.input.placeholder);
    this.box.setAttribute('aria-label', tx('查找操作和参数', 'Find an action or a parameter'));
    this.found.setAttribute('aria-label', tx('找到的操作', 'Actions found'));
    this.node.hidden = false;
    this.list();
    this.input.focus();
  }

  close() {
    if (!this.shown) return;
    this.node.hidden = true;
    const key = this.before?.dataset?.key;
    (this.before?.isConnected ? this.before : key && document.querySelector(`[data-key="${CSS.escape(key)}"]`))?.focus?.();
  }

  matches() {
    const words = this.input.value.trim().toLowerCase();
    const hits = this.app.actions.filter((a) => a.when() && `${a.title()} ${a.id}`.toLowerCase().includes(words));
    const parameters = words ? this.app.parameterActions.filter((a) => a.when() && a.search.toLowerCase().includes(words)) : [];
    // STOP keeps the first place, so that nothing else can slide under a pointer resting on it.
    return [...hits.sort((a, b) => (b.id === 'motor.stop') - (a.id === 'motor.stop')), ...parameters];
  }

  /** The motor's state changed under the open list: the choice stays on the same action, or is nowhere. */
  refresh() {
    if (!this.shown) return;
    const chosen = this.hits[this.index]?.id;
    const hits = this.matches();
    if (hits.length === this.hits.length && hits.every((a, i) => a.id === this.hits[i].id && a.title() === this.titles[i])) return;
    this.index = hits.findIndex((a) => a.id === chosen);
    this.changedAt = performance.now();
    this.list();
  }

  /** What is listed is what Enter does: `hits` are the actions on the screen, never worked out again. */
  list() {
    const hits = this.matches();
    this.hits = hits;
    this.titles = hits.map((a) => a.title());
    this.index = Math.min(this.index, hits.length - 1);
    fill(this.found, hits.length ? hits.map((a, i) => h('li', { id: `found-${i}`, role: 'option', 'aria-selected': String(i === this.index), onpointerdown: () => { this.pressed = a.id; }, onclick: () => { if (this.pressed === a.id) this.run(a, i); } }, a.title(),
      a.power === 'motion' ? h('span', {}, tx('电机会动', 'the motor moves')) : a.power === 'store' ? h('span', {}, tx('会写入设备', 'writes to the device')) : null)) : h('li', { className: 'none' }, tx('没有这个操作或参数', 'No such action or parameter')));
    if (hits[this.index]) this.input.setAttribute('aria-activedescendant', `found-${this.index}`); else this.input.removeAttribute('aria-activedescendant');
    this.found.children[this.index]?.scrollIntoView({ block: 'nearest' });
  }

  key(e) {
    if (e.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      this.index = Math.max(0, this.index + step);
      this.list();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (this.hits[this.index]) this.run(this.hits[this.index], this.index);
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      this.close();
    }
  }

  /** Does what the line said when it was chosen. If the motor has made it something else since, it is listed anew instead. */
  run(action, i) {
    const harmless = action.power === 'read' || action.id === 'motor.stop';
    if (!harmless && (!action.when() || action.title() !== this.titles[i] || performance.now() - (this.changedAt ?? -Infinity) < 500)) { this.refresh(); return; }
    this.close();
    action.run();
  }
}
