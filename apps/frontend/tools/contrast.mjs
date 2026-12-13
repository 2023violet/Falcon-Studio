/**
 * 对比度计算工具（仅测试/审计用，不进入产品运行时）。
 *
 * 依据 WCAG 2.x 相对亮度与对比度公式：
 *   L = 0.2126R + 0.7152G + 0.0722B（R/G/B 先做 sRGB 线性化）
 *   ratio = (Llight + 0.05) / (Ldark + 0.05)
 *
 * 支持 '#rgb' / '#rrggbb' / 'rgb(r, g, b)' / 'rgba(r g b / a)' 等常见形式。
 */

const NAMED = { white: '#ffffff', black: '#000000', transparent: '#00000000' };

/** 解析颜色为 {r,g,b,a}（0..1）；无法解析返回 null。 */
export function parseColor(input) {
  if (typeof input !== 'string') return null;
  let text = input.trim().toLowerCase();
  if (NAMED[text]) text = NAMED[text];
  if (text.startsWith('#')) {
    let hex = text.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = hex.split('').map((ch) => ch + ch).join('');
    if (hex.length !== 6 && hex.length !== 8) return null;
    const channel = (index) => parseInt(hex.slice(index, index + 2), 16) / 255;
    return { r: channel(0), g: channel(2), b: channel(4), a: hex.length === 8 ? channel(6) : 1 };
  }
  const match = text.match(/^rgba?\(([^)]+)\)$/);
  if (!match) return null;
  const parts = match[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const channel = (value) => (value.endsWith('%') ? Number.parseFloat(value) / 100 : Number.parseFloat(value) / 255);
  const a = parts.length >= 4 ? Number.parseFloat(parts[3]) : 1;
  if (![parts[0], parts[1], parts[2]].every((value) => Number.isFinite(Number.parseFloat(value)))) return null;
  return { r: channel(parts[0]), g: channel(parts[1]), b: channel(parts[2]), a: Number.isFinite(a) ? a : 1 };
}

/** sRGB 线性化后的相对亮度。 */
export function relativeLuminance(color) {
  const parsed = typeof color === 'string' ? parseColor(color) : color;
  if (!parsed) return NaN;
  const linear = (value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(parsed.r) + 0.7152 * linear(parsed.g) + 0.0722 * linear(parsed.b);
}

/** 两色对比度（1..21）；任一无法解析返回 NaN。 */
export function contrastRatio(foreground, background) {
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  if (!Number.isFinite(l1) || !Number.isFinite(l2)) return NaN;
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
