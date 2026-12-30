/** 外观三态：跟随系统 / 浅 / 深。切换只改 token，不重建设备会话（design-system §4）。
 *  [data-theme] 由 tokens.css 消费；单一事实源：theme.mode。 */
const STORAGE_KEY = 'falcon-studio.theme';
const MODES = ['system', 'light', 'dark'];

function readStoredMode() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return MODES.includes(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

export function createTheme(initial) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  let mode = MODES.includes(initial) ? initial : readStoredMode();
  const listenerSet = new Set();

  const effective = () => (mode === 'system' ? (mq.matches ? 'dark' : 'light') : mode);

  function notify() {
    const detail = { mode, effective: effective() };
    for (const fn of [...listenerSet]) fn(detail);
  }

  function apply() {
    document.documentElement.dataset.theme = effective();
    notify();
  }

  function onSystemChange() {
    if (mode === 'system') apply();
  }

  function set(next) {
    if (!MODES.includes(next)) return;
    mode = next;
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      /* 本地存储不可用：仅本次会话生效 */
    }
    apply();
  }

  mq.addEventListener('change', onSystemChange);
  apply(); // 首帧前写入 data-theme，避免闪烁

  return {
    get mode() {
      return mode;
    },
    get effective() {
      return effective();
    },
    set,
    onChange(fn) {
      listenerSet.add(fn);
      return () => listenerSet.delete(fn);
    },
    dispose() {
      mq.removeEventListener('change', onSystemChange);
      listenerSet.clear();
    },
  };
}
