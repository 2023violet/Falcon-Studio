/**
 * 通用 roving tabindex 导航（零依赖，CONTRACT §7.12）。
 *
 * 用于"单选组/列表"的键盘方向键：调用方把当前焦点下标、按键、选项数传入，
 * 返回应聚焦/选中的新下标；非导航键返回 -1（调用方不 preventDefault）。
 *
 * 语义：左右/上下循环，Home/End 到两端；非法当前下标按 0 处理。
 * 不依赖 DOM，便于单元测试；底部面板筛选 chips 与参数组树共用同一实现。
 */
export function nextRovingIndex(currentIndex, key, count) {
  if (!Number.isInteger(count) || count <= 0) return -1;
  const idx =
    Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < count ? currentIndex : 0;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (idx + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (idx - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return -1;
}
