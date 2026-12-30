/** Theme + language preferences. View preferences only; no device facts or secrets. */
const KEY = 'falcon.studio.gen2.prefs';

const defaults = { theme: 'light', lang: 'zh' };
const THEMES = ['light', 'dark', 'system'];

export function loadPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return { ...defaults };
    return {
      theme: THEMES.includes(raw.theme) ? raw.theme : defaults.theme,
      lang: ['zh', 'en'].includes(raw.lang) ? raw.lang : defaults.lang,
    };
  } catch {
    return { ...defaults };
  }
}

export function savePrefs(prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ theme: prefs.theme, lang: prefs.lang }));
  } catch {
    /* Preferences are best-effort; a failed write must not affect the bench. */
  }
}

/** Resolve "system" against the current OS appearance. */
export function resolveTheme(theme) {
  if (theme === 'system') {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  }
  return theme === 'dark' ? 'dark' : 'light';
}

export function applyTheme(theme) {
  const resolved = resolveTheme(theme);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themePref = theme;
  document.documentElement.style.colorScheme = resolved;
  return resolved;
}

export function applyLang(lang) {
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
}
