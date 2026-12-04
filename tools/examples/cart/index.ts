import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import cartStore, { PRODUCTS, Product, money, productById, qtyOf, totals } from './cartStore';

// Каталог: список → шторка товара с количеством (input-amount со степперами) →
// стор корзины. Кнопка внизу показывает сумму, бейдж — число позиций.

type Sheet = { open(): Promise<void>; close(): Promise<void> };

BccPage({
  sheet: null as Sheet | null,
  unsubscribe: null as null | (() => void),

  data: {
    items: [] as Array<{ id: number; title: string; caption: string; priceText: string; qty: number }>,
    count: 0,
    sumText: '0',
    product: null as Product | null,
    draftQty: 1,
    draftSumText: '',
    inCart: false
  },

  onLoad() {
    // Подписка сразу отдаёт текущее состояние и потом каждое изменение — в том числе с экрана корзины.
    this.unsubscribe = cartStore.useSubscribe((state) => {
      const t = totals(state.lines);
      this.setData({
        count: t.count,
        sumText: money(t.sum),
        items: PRODUCTS.map((p) => {
          const qty = qtyOf(state.lines, p.id);
          return { id: p.id, title: p.title, caption: qty ? `В корзине: ${qty} шт` : p.description, priceText: money(p.price), qty };
        })
      });
    });
    cartStore.actions.restore().catch((e) => console.error('[cart] restore failed', e));
  },

  onUnload() {
    if (this.unsubscribe) this.unsubscribe();
  },

  setSheetRef(ref: Sheet) {
    this.sheet = ref;
  },

  onOpenProduct(e: { currentTarget: { dataset: { id: number } } }) {
    const product = productById(Number(e.currentTarget.dataset.id));
    if (!product || !this.sheet) return;
    const inCart = qtyOf(cartStore.state.lines, product.id);
    this.setDraft(product, inCart || 1, inCart > 0);
    this.sheet.open();
  },

  setDraft(product: Product, qty: number, inCartNow?: boolean) {
    const inCart = inCartNow === undefined ? this.data.inCart : inCartNow;
    const q = Math.max(0, Math.min(20, Math.round(qty || 0)));
    this.setData({ product, draftQty: q, draftSumText: money(q * product.price), inCart });
  },

  onQtyInput(value: number) {
    if (this.data.product) this.setDraft(this.data.product, value);
  },
  onInc() {
    if (this.data.product) this.setDraft(this.data.product, this.data.draftQty + 1);
  },
  onDec() {
    if (this.data.product) this.setDraft(this.data.product, this.data.draftQty - 1);
  },

  onApplyQty() {
    const product = this.data.product;
    if (!product || (!this.data.draftQty && !this.data.inCart)) return;
    cartStore.actions.setQty({ productId: product.id, qty: this.data.draftQty });
    if (this.sheet) this.sheet.close();
  },

  onOpenCart() {
    my.navigateTo({ url: '/tools/examples/basket/index' });
  }
});
