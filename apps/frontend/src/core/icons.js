/** 自绘图标集引用（sprite 定义在 index.html；规范见 design-system §3：16px 网格、1.4px 笔画、零依赖）。
 *  禁止引入图标库、禁止 emoji 作图标。 */
export const icons = {
  svg(name, size = 14) {
    return `<svg class="ic" width="${size}" height="${size}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  },
  /** 图标集清单（用于测试/文档核对） */
  names: [
    'gear', 'sun', 'moon', 'monitor', 'chevd', 'chevr', 'link', 'check', 'clock', 'rec',
    'pulse', 'layer', 'zero', 'warn', 'play', 'reset', 'scale', 'expand', 'stop', 'github',
  ],
};
