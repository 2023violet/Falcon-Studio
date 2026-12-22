/** A number that can be typed over. Typing changes nothing until Enter or leaving the field; Escape takes it back. */
import { h } from '../core/dom.js';
import { plain } from '../core/text.js';

let editing = null;

export const parse = (text) => {
  const clean = text.trim().replace(/[−–]/g, '-').replace(/[，,]/g, '.').replace(/^×10/, '1e');
  return clean === '' ? NaN : Number(clean);
};

/** @param commitOnLeave false where a changed value would reach the motor at once: there only Enter counts. */
export function field({ key, value, label, commit, min = -Infinity, max = Infinity, disabled = false, className = '', commitOnLeave = true, show = plain }) {
  const shown = value === null || value === undefined ? '' : show(value);
  const text = editing?.key === key ? editing.text : shown;
  const bad = (t) => { const v = parse(t); return !Number.isFinite(v) || v < min || v > max; };
  const size = (t) => `width:calc(${Math.max(2, t.length) + 0.4}ch + 20px)`;
  const finish = (input) => {
    if (editing?.key !== key) return;
    const typed = editing.text;
    editing = null;
    if (typed === shown || bad(typed)) { input.value = shown; input.style = size(shown); input.removeAttribute('aria-invalid'); if (typed !== shown) commit(value); return; }
    commit(parse(typed));
  };
  return h('input', {
    type: 'text', inputMode: 'decimal', autocomplete: 'off', spellcheck: false, className: `amount ${className}`, 'data-key': key, 'aria-label': label, value: text, disabled, style: size(text),
    'aria-invalid': editing?.key === key && bad(text) ? 'true' : null,
    title: Number.isFinite(min) && Number.isFinite(max) ? `${plain(min)} … ${plain(max)}` : null,
    oninput: (e) => { editing = { key, text: e.target.value }; e.target.style = size(e.target.value); if (bad(e.target.value)) e.target.setAttribute('aria-invalid', 'true'); else e.target.removeAttribute('aria-invalid'); },
    onfocus: (e) => { if (editing?.key !== key) e.target.select(); },
    onblur: (e) => { if (!e.target.isConnected) return; if (commitOnLeave) finish(e.target); else if (editing?.key === key) { editing = null; e.target.value = shown; e.target.style = size(shown); } },
    onkeydown: (e) => {
      if (e.key === 'Enter' && !e.isComposing) finish(e.target);
      if (e.key === 'Escape') { editing = null; e.target.value = shown; e.target.blur(); }
    },
  });
}

/** A choice written inside a sentence. */
export const choice = ({ key, value, label, options, commit, disabled = false }) => h('select', { 'data-key': key, 'aria-label': label, disabled, onchange: (e) => commit(e.target.value) },
  options.map(([id, name]) => h('option', { value: id, selected: id === value }, name)));

/** A row of choices of which one holds. */
export const segments = ({ label, value, options, commit, disabled = false, prefix }) => h('div', { className: 'segments', role: 'group', 'aria-label': label },
  options.map(([id, name]) => h('button', { 'data-key': `${prefix}-${id}`, 'aria-pressed': String(id === value), disabled: disabled && id !== value, onclick: () => commit(id) }, name)));
