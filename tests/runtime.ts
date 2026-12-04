// Шим рантайма мини-программы для тестов под Node: глобального `my` и App/Page
// здесь нет — ставим ровно столько, сколько трогают сторы и запросы.
// Импортируется ПЕРВЫМ в каждом тесте.

const g = globalThis as any;
const storage = new Map<string, unknown>();

g.my = {
  request: () => {
    throw new Error('my.request в тестах запрещён: замокайте запрос (endpoint.mockPush) или поставьте транспорт (mtkHost.setTransport)');
  },
  getStorage: (o: any) => o.success && o.success({ data: storage.has(o.key) ? storage.get(o.key) : null }),
  setStorage: (o: any) => {
    storage.set(o.key, o.data);
    if (o.success) o.success({});
  },
  removeStorage: (o: any) => {
    storage.delete(o.key);
    if (o.success) o.success({});
  },
  getStorageSync: (o: any) => ({ data: storage.has(o.key) ? storage.get(o.key) : null }),
  setStorageSync: (o: any) => storage.set(o.key, o.data),
  removeStorageSync: (o: any) => storage.delete(o.key)
};
g.App = g.App || ((o: any) => o);
g.Page = g.Page || ((o: any) => o);
g.Component = g.Component || ((o: any) => o);
g.getApp = g.getApp || (() => ({}));

export function clearStorage(): void {
  storage.clear();
}
