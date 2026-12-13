/** 极简事件总线：视图之间只通过具名事件通信，禁止跨视图直接改 DOM。
 *  订阅返回解除函数；dispose 时清空。 */
export function createBus() {
  const listeners = new Map();

  return {
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type)?.delete(fn);
    },
    emit(type, payload) {
      const set = listeners.get(type);
      if (!set) return;
      // 复制一份，允许监听器在回调中取消订阅
      for (const fn of [...set]) fn(payload);
    },
    dispose() {
      listeners.clear();
    },
  };
}
