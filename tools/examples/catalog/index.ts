import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';

// Каталог с поиском и фильтрами: input-search → filter-group (сортировка,
// фильтр-значение со шторкой и крестиком, вкладки категорий) → список или
// widget-empty «ничего не нашли» со сбросом. Всё считает одна функция apply().

type Sheet = { open(): Promise<void>; close(): Promise<void> };
type Sort = 'cashback' | 'name' | 'distance';

interface Partner {
  id: number;
  name: string;
  category: string;
  cashback: number;
  distanceKm: number;
  icon: string;
}

const PARTNERS: Partner[] = [
  { id: 1, name: 'Кофейня «Зерно»', category: 'food', cashback: 10, distanceKm: 0.4, icon: 'foodpackage' },
  { id: 2, name: 'Аптека Плюс', category: 'health', cashback: 5, distanceKm: 1.2, icon: 'shield' },
  { id: 3, name: 'Такси «Жол»', category: 'transport', cashback: 7, distanceKm: 0, icon: 'location' },
  { id: 4, name: 'Пиццерия «Сыр»', category: 'food', cashback: 12, distanceKm: 2.5, icon: 'foodpackage' },
  { id: 5, name: 'Кинотеатр «Арман»', category: 'fun', cashback: 15, distanceKm: 3.1, icon: 'ticket' },
  { id: 6, name: 'Заправка «Qazaq Oil»', category: 'transport', cashback: 3, distanceKm: 0.9, icon: 'location' },
  { id: 7, name: 'Клиника «Здоровье»', category: 'health', cashback: 8, distanceKm: 4.0, icon: 'shield' },
  { id: 8, name: 'Боулинг «Страйк»', category: 'fun', cashback: 9, distanceKm: 5.2, icon: 'ticket' }
];

const CATEGORIES = [
  { id: 'all', label: 'Все' },
  { id: 'food', label: 'Еда' },
  { id: 'transport', label: 'Транспорт' },
  { id: 'health', label: 'Здоровье' },
  { id: 'fun', label: 'Досуг' }
];

const plural = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'партнёр' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'партнёра' : 'партнёров');

function filterPartners(query: string, category: string, minCashback: number, sort: Sort): Partner[] {
  const q = query.trim().toLowerCase();
  const list = PARTNERS.filter(
    (p) => (category === 'all' || p.category === category) && p.cashback >= minCashback && (!q || p.name.toLowerCase().indexOf(q) >= 0)
  );
  return list.sort((a, b) =>
    sort === 'name' ? a.name.localeCompare(b.name, 'ru') : sort === 'distance' ? a.distanceKm - b.distanceKm : b.cashback - a.cashback
  );
}

BccPage({
  sheet: null as Sheet | null,

  data: {
    query: '',
    category: 'all',
    categories: CATEGORIES,
    minCashback: 0,
    draftCashback: 0,
    draftCount: PARTNERS.length,
    /** Что сейчас в шторке: одна шторка на страницу, содержимое меняется. */
    sheetMode: '' as '' | 'sort' | 'cashback',
    sort: 'cashback' as Sort,
    sorts: [
      { name: 'cashback', value: 'cashback', label: 'Сначала больший кэшбэк' },
      { name: 'distance', value: 'distance', label: 'Сначала ближе' },
      { name: 'name', value: 'name', label: 'По алфавиту' }
    ],
    items: [] as Array<{ id: number; name: string; caption: string; cashback: string; icon: string }>,
    foundText: ''
  },

  onLoad() {
    this.apply();
  },

  apply() {
    const list = filterPartners(this.data.query, this.data.category, this.data.minCashback, this.data.sort);
    this.setData({
      items: list.map((p) => ({
        id: p.id,
        name: p.name,
        caption: p.distanceKm ? `${String(p.distanceKm).replace('.', ',')} км` : 'Онлайн',
        cashback: String(p.cashback),
        icon: p.icon
      })),
      foundText: `${list.length} ${plural(list.length)}`
    });
  },

  onQuery(value: string) {
    this.setData({ query: value });
    this.apply();
  },
  onClearQuery() {
    this.setData({ query: '' });
    this.apply();
  },

  onCategory(e: { currentTarget: { dataset: { id: string } } }) {
    this.setData({ category: e.currentTarget.dataset.id });
    this.apply();
  },

  setSheetRef(ref: Sheet) {
    this.sheet = ref;
  },
  onOpenSort() {
    this.setData({ sheetMode: 'sort' });
    if (this.sheet) this.sheet.open();
  },
  onSort(value: Sort) {
    this.setData({ sort: value });
    this.apply();
    if (this.sheet) this.sheet.close();
  },

  onOpenCashback() {
    this.onDraftCashback(this.data.minCashback);
    this.setData({ sheetMode: 'cashback' });
    if (this.sheet) this.sheet.open();
  },
  /** Пока двигают слайдер — показываем, сколько найдётся, но список не трогаем. */
  onDraftCashback(value: number) {
    const v = value || 0;
    this.setData({ draftCashback: v, draftCount: filterPartners(this.data.query, this.data.category, v, this.data.sort).length });
  },
  onApplyCashback() {
    this.setData({ minCashback: this.data.draftCashback });
    this.apply();
    if (this.sheet) this.sheet.close();
  },
  onClearCashback() {
    this.setData({ minCashback: 0 });
    this.apply();
  },

  onReset() {
    this.setData({ query: '', category: 'all', minCashback: 0, sort: 'cashback' });
    this.apply();
  }
});
