// Корзина на MTK: один стор на два экрана (каталог и корзина). Оба подписаны
// на изменения — счётчик на каталоге и список в корзине обновляются сами.
// saveToStorage — корзина переживает перезапуск приложения.

import { mtkFactory } from '@bcc/mini-toolkit-query';

export interface Product {
  id: number;
  title: string;
  description: string;
  price: number;
  image: string;
}

export interface CartLine {
  productId: number;
  qty: number;
}

interface CartState {
  lines: CartLine[];
}

export const PRODUCTS: Product[] = [
  { id: 1, title: 'Капучино', description: '300 мл, двойной эспрессо и молоко', price: 1500, image: '/assets/examples/product.jpg' },
  { id: 2, title: 'Латте', description: '400 мл, мягкий и молочный', price: 1700, image: '/assets/examples/product.jpg' },
  { id: 3, title: 'Круассан', description: 'Сливочное масло, выпекаем утром', price: 1200, image: '/assets/examples/placeholder.png' },
  { id: 4, title: 'Сырники', description: 'Три штуки со сметаной', price: 2400, image: '/assets/examples/placeholder.png' },
  { id: 5, title: 'Лимонад', description: '500 мл, облепиха и мята', price: 1900, image: '/assets/examples/placeholder.png' }
];

export const productById = (id: number) => PRODUCTS.find((p) => p.id === id);

const cartStore = mtkFactory.createStore<CartState>()({
  name: 'example-cart',
  state: { lines: [] },
  reducers: {
    setLines(state, payload: CartLine[]) {
      state.lines = payload;
    }
  },
  actions: {
    /** Поставить количество; 0 — убрать из корзины. */
    setQty(payload: { productId: number; qty: number }): void {
      const rest = this.state.lines.filter((l) => l.productId !== payload.productId);
      const lines = payload.qty > 0 ? [...rest, { productId: payload.productId, qty: payload.qty }] : rest;
      this.reducers.setLines(lines.sort((a, b) => a.productId - b.productId));
      this.saveToStorage(['lines']).catch((e) => console.error('[cart] save failed', e));
    },

    clear(): void {
      this.reducers.setLines([]);
      this.saveToStorage(['lines']).catch((e) => console.error('[cart] save failed', e));
    },

    restore(): Promise<boolean> {
      return this.restoreFromStorage();
    }
  }
});

export const qtyOf = (lines: CartLine[], productId: number) => {
  const line = lines.find((l) => l.productId === productId);
  return line ? line.qty : 0;
};

export const totals = (lines: CartLine[]) =>
  lines.reduce(
    (acc, l) => {
      const p = productById(l.productId);
      return p ? { count: acc.count + l.qty, sum: acc.sum + l.qty * p.price } : acc;
    },
    { count: 0, sum: 0 }
  );

export const money = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export default cartStore;
