/** Language and number formatting. Both languages sit side by side at the place they are used. */

let locale = 'zh';

export const setLocale = (next) => {
  locale = next;
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
};
export const getLocale = () => locale;
export const tx = (zh, en) => (locale === 'zh' ? zh : en);

/** Fixed digits, with a real minus sign. */
export function num(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return tx('未知', 'unknown');
  const text = value.toFixed(digits);
  return Number(text) === 0 ? text.replace('-', '') : text.replace('-', '−');
}

/** Digits that suit the size: three significant, never scientific. */
export function fit(value) {
  const size = Math.abs(value);
  return num(value, size >= 100 ? 0 : size >= 10 ? 1 : size >= 1 ? 2 : 3);
}

/** An angle within one turn, and how many whole turns lie before it. */
export function turned(degrees, digits = 1) {
  const turns = Math.floor(Number(degrees.toFixed(digits)) / 360);
  return { angle: `${num(degrees - turns * 360, digits)}°`, turns: turns ? tx(`${turns > 0 ? '+' : '−'}${Math.abs(turns)} 圈`, `${turns > 0 ? '+' : '−'}${Math.abs(turns)} turn${Math.abs(turns) > 1 ? 's' : ''}`) : '' };
}

/** A parameter value as an engineer would write it. */
export function plain(value) {
  if (value === null) return null;
  if (Number.isInteger(value)) return String(value).replace('-', '−');
  const size = Math.abs(value);
  if (size < 1e-3) {
    const [m, e] = value.toExponential(3).split('e');
    return `${Number(m)}×10${[...String(Number(e))].map((c) => '⁻⁰¹²³⁴⁵⁶⁷⁸⁹'['-0123456789'.indexOf(c)]).join('')}`;
  }
  return String(Number(value.toPrecision(4))).replace('-', '−');
}
