/** 数值/单位显示：未知或无效一律显示 "—"，不显示 0 冒充事实（PRD 数据可信红线）。
 *  数值列用等宽数字由 CSS 负责；本模块只负责字符串。 */
export const format = {
  /** 固定小数位；非有限值 → "—" */
  num(v, digits = 2) {
    return Number.isFinite(v) ? v.toFixed(digits) : '—';
  },

  numOrDash(v, digits = 2) {
    return this.num(v, digits);
  },

  /** 整数千分位（缓冲/序列/丢包等计数值） */
  int(v) {
    return Number.isFinite(v) ? Math.trunc(v).toLocaleString('en-US') : '—';
  },

  /** 时间显示：秒 → "1.200 s" */
  time(sec, digits = 3) {
    return Number.isFinite(sec) ? `${sec.toFixed(digits)} s` : '—';
  },

  /** 0..1 → 百分比文本 */
  percent(ratio, digits = 0) {
    return Number.isFinite(ratio) ? `${(ratio * 100).toFixed(digits)}%` : '—';
  },

  clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  },
};
