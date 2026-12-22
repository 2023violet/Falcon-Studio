/** The command box: every action by name. */
import { fill, h } from '../core/dom.js';
import { tx } from '../core/text.js';

export class Palette {
  constructor(app) {
    this.app = app;
    this.index = 0;
    this.input = h('input', { type: 'text', autocomplete: 'off', spellcheck: false, role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'found', oninput: () => { this.index = 0; this.list(); }, onkeydown: (e) => this.key(e) });
    this.found = h('ul', { id: 'found', role: 'listbox' });
    this.node = h('dialog', { className: 'palette', onclick: (e) => { if (e.target === this.node) this.node.close(); } }, h('div', {}, this.input, this.found));
  }

  open() {
    this.input.value = '';
    this.index = 0;
    this.input.placeholder = tx('想做什么', 'What do you want to do');
    this.input.setAttribute('aria-label', this.input.placeholder);
    this.list();
    if (!this.node.open) this.node.showModal();
    this.input.focus();
  }

  matches() {
    const words = this.input.value.trim().toLowerCase();
    return this.app.actions.filter((a) => a.when() && `${a.title()} ${a.id}`.toLowerCase().includes(words));
  }

  list() {
    const hits = this.matches();
    this.index = Math.max(0, Math.min(this.index, hits.length - 1));
    fill(this.found, hits.length ? hits.map((a, i) => h('li', { id: `found-${i}`, role: 'option', 'aria-selected': String(i === this.index), onclick: () => this.run(a) }, a.title(),
      a.power === 'motion' ? h('span', {}, tx('会让电机转动', 'moves the motor')) : a.power === 'store' ? h('span', {}, tx('会改动存储', 'writes storage')) : null)) : h('li', { className: 'none' }, tx('没有这个操作', 'No such action')));
    this.input.setAttribute('aria-activedescendant', hits.length ? `found-${this.index}` : '');
    this.found.children[this.index]?.scrollIntoView({ block: 'nearest' });
  }

  key(e) {
    if (e.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      this.index += step;
      this.list();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const action = this.matches()[this.index];
      if (action) this.run(action);
    }
  }

  run(action) {
    this.node.close();
    action.run();
  }
}
