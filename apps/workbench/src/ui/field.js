/**
 * A number that can be typed over. Typing changes nothing until Enter or leaving the field; Escape takes it back.
 * One that cannot be used stays where it was typed, struck through, with what would do beside it: were the
 * old number to come back in its place, the motor would turn at a speed nobody asked for.
 */
import { h } from '../core/dom.js';
import { plain, tx } from '../core/text.js';

let editing = null;
/** What was typed and cannot be used, by field, with the value it was meant to replace. */
const refused = new Map();
export const refusedAt = (key) => refused.has(key);
/** Takes back what was typed into these fields and refused. */
export const forget = (prefix) => { for (const key of refused.keys()) if (key.startsWith(prefix)) refused.delete(key); };

const wanted = (text, min, max) => {
  const [low, high] = [min, max].map((v) => (Number.isFinite(v) ? plain(Number(v.toPrecision(4))) : null));
  if (!Number.isFinite(parse(text)) || (low === null && high === null)) return tx('要填一个数字', 'Needs a number');
  return low === null ? tx(`最大 ${high}`, `At most ${high}`) : high === null ? tx(`最小 ${low}`, `At least ${low}`) : tx(`只能填 ${low} 到 ${high}`, `From ${low} to ${high}`);
};

export const parse = (text) => {
  const clean = text.trim().replace(/[−–]/g, '-').replace(/[，,]/g, '.').replace(/^×10/, '1e');
  return clean === '' ? NaN : Number(clean);
};

/** @param commitOnLeave false where a changed value would reach the motor at once: there only Enter counts. */
export function field({ key, value, label, commit, min = -Infinity, max = Infinity, disabled = false, className = '', commitOnLeave = true, show = plain }) {
  const shown = value === null || value === undefined ? '' : show(value);
  if (refused.has(key) && (disabled || refused.get(key).shown !== shown)) refused.delete(key);
  const no = editing?.key === key ? null : refused.get(key)?.text ?? null;
  const text = editing?.key === key ? editing.text : no ?? shown;
  const bad = (t) => { const v = parse(t); return !Number.isFinite(v) || v < min || v > max; };
  const size = (t) => `width:calc(${Math.max(2, t.length) + 0.4}ch + 20px)`;
  const finish = (input) => {
    if (editing?.key !== key) return;
    const typed = editing.text;
    editing = null;
    const had = refused.delete(key);
    if (typed !== shown && !bad(typed)) { commit(parse(typed)); return; }
    if (typed !== shown) refused.set(key, { text: typed, shown });
    if (typed !== shown || had) input.dispatchEvent(new Event('refused', { bubbles: true }));
  };
  const back = (input) => { editing = null; input.value = shown; input.style = size(shown); input.removeAttribute('aria-invalid'); if (refused.delete(key)) input.dispatchEvent(new Event('refused', { bubbles: true })); };
  const input = h('input', {
    type: 'text', inputMode: 'decimal', autocomplete: 'off', spellcheck: false, className: `amount ${className}`, 'data-key': key, 'aria-label': label, value: text, disabled, style: size(text),
    'aria-invalid': (editing?.key === key || no !== null) && bad(text) ? 'true' : null,
    title: Number.isFinite(min) && Number.isFinite(max) ? `${plain(min)} … ${plain(max)}` : null,
    oninput: (e) => { editing = { key, text: e.target.value }; e.target.style = size(e.target.value); if (bad(e.target.value)) e.target.setAttribute('aria-invalid', 'true'); else e.target.removeAttribute('aria-invalid'); },
    onfocus: (e) => { if (editing?.key !== key) e.target.select(); },
    onblur: (e) => { if (!e.target.isConnected) return; if (commitOnLeave) finish(e.target); else if (editing?.key === key) back(e.target); },
    onkeydown: (e) => {
      if (e.key === 'Enter' && !e.isComposing) finish(e.target);
      if (e.key === 'Escape') { back(e.target); e.target.blur(); }
    },
  });
  return no === null ? input : [input, h('small', { className: 'refused', role: 'alert' }, wanted(no, min, max))];
}

/** A choice written inside a sentence. */
export const choice = ({ key, value, label, options, commit, disabled = false }) => h('select', { 'data-key': key, 'aria-label': label, disabled, onchange: (e) => commit(e.target.value) },
  options.map(([id, name]) => h('option', { value: id, selected: id === value }, name)));

/** A row of choices of which one holds. */
export const segments = ({ label, value, options, commit, disabled = false, prefix }) => h('div', { className: 'segments', role: 'group', 'aria-label': label },
  options.map(([id, name]) => h('button', { 'data-key': `${prefix}-${id}`, 'aria-pressed': String(id === value), disabled: disabled && id !== value, onclick: () => commit(id) }, name)));
