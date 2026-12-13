/**
 * 轻量偏好持久化（零依赖，CONTRACT §7.8）。
 *
 * 只存 **UI 布局/视图偏好**（参数面板形态、设备面板覆盖/压挤、底部面板覆盖/压挤与页签），
 * 绝不存设备事实、安全状态、草稿值或任何可能被误当作事实的数据。
 *
 * 设计要点：
 * - 白名单 key：未知 key 不写入，避免把界面状态当通用存储；
 * - 读取失败（无 storage / JSON 损坏 / 越权访问）一律退化为默认值，不抛错；
 * - 写入失败（隐私模式 / 配额）静默忽略：偏好丢失不影响功能；
 * - onChange 通知同进程内订阅者（视图可即时同步，不必轮询）。
 */

const NAMESPACE = 'falcon.prefs.v1';

/** 允许持久化的偏好 key（新增 key 必须在此登记）。 */
export const PREF_KEYS = Object.freeze([
  'paramsMode', // 'fixed' | 'collapsed'
  'deviceDock', // boolean：设备面板压挤
  'bottomSqueeze', // boolean：底部面板压挤
  'bottomTab', // 'events' | 'records'
]);

const ALLOWED = new Set(PREF_KEYS);

function sanitize(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of PREF_KEYS) {
    if (!(key in raw)) continue;
    const value = raw[key];
    if (key === 'paramsMode') {
      if (value === 'fixed' || value === 'collapsed') out[key] = value;
    } else if (key === 'deviceDock' || key === 'bottomSqueeze') {
      if (typeof value === 'boolean') out[key] = value;
    } else if (key === 'bottomTab') {
      if (value === 'events' || value === 'records') out[key] = value;
    }
  }
  return out;
}

/**
 * @param {{getItem?:Function,setItem?:Function,removeItem?:Function}|null} storage
 * @returns {{get:(key:string,fallback?:any)=>any,set:(key:string,value:any)=>boolean,clear:()=>void,onChange:(fn:Function)=>Function,all:()=>object}}
 */
export function createPrefs(storage) {
  const store =
    storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function'
      ? storage
      : null;
  const listeners = new Set();
  let cache = null;

  function readAll() {
    if (cache) return cache;
    let parsed = {};
    if (store) {
      try {
        const raw = store.getItem(NAMESPACE);
        parsed = raw ? JSON.parse(raw) : {};
      } catch (_) {
        parsed = {};
      }
    }
    cache = sanitize(parsed);
    return cache;
  }

  function persist(next) {
    cache = next;
    if (!store) return;
    try {
      store.setItem(NAMESPACE, JSON.stringify(next));
    } catch (_) {
      /* 隐私模式/配额：偏好写入失败不影响功能 */
    }
  }

  return {
    get(key, fallback = null) {
      if (!ALLOWED.has(key)) return fallback;
      const all = readAll();
      return Object.prototype.hasOwnProperty.call(all, key) ? all[key] : fallback;
    },
    set(key, value) {
      if (!ALLOWED.has(key)) return false;
      const candidate = sanitize({ [key]: value });
      if (!(key in candidate)) return false;
      const next = { ...readAll(), [key]: candidate[key] };
      persist(next);
      for (const fn of [...listeners]) {
        try {
          fn(key, candidate[key]);
        } catch (_) {
          /* 订阅者异常不得影响偏好写入 */
        }
      }
      return true;
    },
    clear() {
      persist({});
      for (const fn of [...listeners]) {
        try {
          fn(null, null);
        } catch (_) {
          /* ignore */
        }
      }
    },
    onChange(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    all: () => ({ ...readAll() }),
  };
}
