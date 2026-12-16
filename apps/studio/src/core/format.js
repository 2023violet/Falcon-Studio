/** Formatting helpers shared by views, session and tests. */

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min ?? 0;
  if (min != null && value < min) return min;
  if (max != null && value > max) return max;
  return value;
}

const SUP = { '-': '⁻', '+': '⁺', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const sup = (n) => String(Math.abs(n)).split('').map((c) => SUP[c] ?? c).join('');

/** Engineering-facing numeric string. Unknown is always an em dash, never zero. */
export function fmtNum(value, { decimals = 2, sci = false, sign = false, group = false, pad = false } = {}) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  let body;
  if (sci && n !== 0 && (Math.abs(n) < 0.01 || Math.abs(n) >= 100000)) {
    const exp = Math.floor(Math.log10(Math.abs(n)));
    const mant = n / 10 ** exp;
    const mantDecimals = Math.max(0, decimals - 1);
    body = `${mant.toFixed(mantDecimals)} × 10${exp < 0 ? '⁻' : ''}${sup(exp)}`;
  } else {
    body = n.toFixed(decimals);
    if (body.startsWith('-') && Number(body) === 0) body = body.slice(1);
    if (group) {
      const [whole, frac] = body.split('.');
      body = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac != null ? `.${frac}` : '');
    }
  }
  if (sign && n > 0) return `+${body}`;
  return body.replace('-', '−');
}

/** One compact string for parameter readback (used in ledger + changeset). */
export function fmtParam(param, value) {
  if (param.type === 'u32') return value == null ? '—' : fmtNum(value, { decimals: 0, group: true });
  return fmtNum(value, { decimals: param.decimals ?? 2, sci: Boolean(param.sci) });
}

/**
 * Change-log formatter: keeps useful resolution for the loop gains without
 * inventing precision the parameter definition does not own.
 */
const CHANGE_DECIMALS = new Map([[69, 6], [70, 4], [71, 3]]);
export function fmtChangeValue(param, value) {
  if (value == null) return '—';
  const decimals = CHANGE_DECIMALS.get(param.id);
  if (decimals != null) return fmtNum(value, { decimals });
  return fmtParam(param, value);
}

export function withUnit(text, unit) {
  if (!unit) return text;
  return `${text} ${unit}`;
}

export function fmtInt(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return Math.round(Number(value)).toLocaleString('en-US');
}

export function fmtDuration(totalSeconds, { hours = false } = {}) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return hours || h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function clockTime(ms, { seconds = true } = {}) {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return seconds ? `${hh}:${mm}:${String(d.getSeconds()).padStart(2, '0')}` : `${hh}:${mm}`;
}

export function dateLabel(ms, lang = 'zh') {
  const d = new Date(ms);
  if (lang === 'zh') return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Parse user numeric input; returns null when not a finite number. */
export function parseNumberInput(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const text = String(raw ?? '').trim().replace(/[−–]/g, '-').replace(/,/g, '');
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function plural(n, one, many) {
  return Number(n) === 1 ? one : many;
}

/** Convert unknown tree values into safe JSON (no undefined leaked into DOM). */
export function safeJson(value) {
  return JSON.stringify(value, (_key, v) => (v === undefined ? null : v), 2);
}
