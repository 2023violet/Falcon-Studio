/** i18n：zh 为回退语言。
 *  规则（design-system §4）：data-i 只挂叶子节点；带子元素的标题把文字独立成 span。
 *  data-i-title 同步 title 属性；data-i-aria 同步 aria-label。
 *  视图模块在导入时用 extend({zh,en}) 注入自己的 key；语言切换不重建会话、不清草稿。 */
const STORAGE_KEY = 'falcon-studio.lang';
const LANGS = ['zh', 'en'];

function readStoredLang() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return LANGS.includes(v) ? v : 'zh';
  } catch {
    return 'zh';
  }
}

export function createI18n(initial) {
  const dict = { zh: {}, en: {} };
  let lang = LANGS.includes(initial) ? initial : readStoredLang();
  const listenerSet = new Set();

  function t(key) {
    if (key == null) return '';
    const own = dict[lang]?.[key];
    if (typeof own === 'string') return own;
    const fallback = dict.zh?.[key];
    return typeof fallback === 'string' ? fallback : key;
  }

  /** 带占位符的翻译：tf('generation', {n:2}) → "连接世代 #2" */
  function tf(key, vars = {}) {
    let text = t(key);
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
    return text;
  }

  function localize(root = document) {
    for (const el of root.querySelectorAll('[data-i]')) {
      // 叶子规则：带元素子节点时跳过，避免清空子元素（design-system §5 反模式）
      if (el.children.length > 0) continue;
      el.textContent = t(el.dataset.i);
    }
    for (const el of root.querySelectorAll('[data-i-title]')) {
      el.setAttribute('title', t(el.dataset.iTitle));
    }
    for (const el of root.querySelectorAll('[data-i-aria]')) {
      el.setAttribute('aria-label', t(el.dataset.iAria));
    }
  }

  function setLang(next) {
    if (!LANGS.includes(next) || next === lang) return;
    lang = next;
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* 本地存储不可用时仅本次会话生效，不影响功能 */
    }
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    // 先让视图重渲染动态文本，再统一本地化静态节点
    for (const fn of [...listenerSet]) fn(lang);
    localize(document);
  }

  return {
    get lang() {
      return lang;
    },
    t,
    tf,
    setLang,
    localize,
    /** 只读快照（验证/审计用）：返回 zh/en 词典副本，不暴露内部引用 */
    entries() {
      return { zh: { ...dict.zh }, en: { ...dict.en } };
    },
    /** 注入本视图/本模块的 key；同 key 后注入覆盖先注入（仅模块内部使用） */
    extend(patch) {
      for (const l of LANGS) {
        if (patch[l]) Object.assign(dict[l], patch[l]);
      }
    },
    onChange(fn) {
      listenerSet.add(fn);
      return () => listenerSet.delete(fn);
    },
    dispose() {
      listenerSet.clear();
    },
  };
}
