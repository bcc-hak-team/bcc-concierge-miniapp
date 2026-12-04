// Стор кейсов трека 1 на MTK (@bcc/mini-toolkit-query): история оплат.
// «Оплата» и «Счёт» пишут сюда через actions и подписаны на изменения —
// история общая и сохраняется между запусками (saveToStorage/restoreFromStorage).

import { mtkFactory } from '@bcc/mini-toolkit-query';

export interface Payment {
  id: number;
  title: string;
  amount: number;
  at: number;
}

interface PaymentsState {
  history: Payment[];
}

const paymentsStore = mtkFactory.createStore<PaymentsState>()({
  name: 't1-payments',
  state: { history: [] },
  reducers: {
    setHistory(state, payload: Payment[]) {
      state.history = payload;
    }
  },
  actions: {
    add(payload: { title: string; amount: number }): Payment {
      const payment: Payment = { id: Date.now(), title: payload.title, amount: payload.amount, at: Date.now() };
      this.reducers.setHistory([payment, ...this.state.history].slice(0, 5));
      this.saveToStorage(['history']).catch((e) => console.error('[paymentsStore] save failed', e));
      return payment;
    },

    /** Поднять историю из хранилища телефона. Повторный вызов безопасен. */
    restore(): Promise<boolean> {
      return this.restoreFromStorage();
    }
  }
});

export default paymentsStore;
