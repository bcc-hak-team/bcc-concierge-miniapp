// Демо-данные консьержа: персоны, ленты операций и сценарии срабатывания.
// Всё синтетическое. Позже сценарий и суммы будет отдавать бэкенд (детектор паттернов + агенты).

export type Mode = 'b2c' | 'b2b';

export interface Operation {
  id: string;
  icon: string;
  title: string;
  subtitle: string;
  amount: number;
}

export interface Persona {
  id: string;
  mode: Mode;
  name: string;
  role: string;
  initials: string;
  balance: number;
  feed: Operation[];
}

export interface Action {
  id: string;
  title: string;
  price: number;
  hint?: string;
}

export interface Agent {
  name: string;
  result: string;
}

export interface Scenario {
  id: string;
  mode: Mode;
  personaId: string;
  danger?: boolean;
  operation: Operation;
  island: string;
  pattern: string;
  confidence: number;
  agents: Agent[];
  message: string;
  signals: string[];
  actions: Action[];
  propensity: number;
  bankRevenue: number;
}

export const PERSONAS: Persona[] = [
  {
    id: 'traveler',
    mode: 'b2c',
    name: 'Айгерим',
    role: 'Частый путешественник',
    initials: 'АС',
    balance: 1845300,
    feed: [
      { id: 't1', icon: 'card', title: 'Starbucks Esentai', subtitle: 'Кафе · MCC 5814', amount: -2900 },
      { id: 't2', icon: 'location', title: 'Yandex Go', subtitle: 'Такси · MCC 4121', amount: -1850 },
      { id: 't3', icon: 'wallet', title: 'Зарплата', subtitle: 'Зачисление', amount: 890000 }
    ]
  },
  {
    id: 'young',
    mode: 'b2c',
    name: 'Алина',
    role: 'Молодой специалист',
    initials: 'АМ',
    balance: 186700,
    feed: [
      { id: 'y1', icon: 'card', title: 'Spotify', subtitle: 'Подписка · MCC 5815', amount: -1690 },
      { id: 'y2', icon: 'card', title: 'Invictus Fitness', subtitle: 'Фитнес · MCC 7997', amount: -24000 },
      { id: 'y3', icon: 'wallet', title: 'Зарплата', subtitle: 'Зачисление', amount: 380000 }
    ]
  },
  {
    id: 'horeca',
    mode: 'b2b',
    name: 'ИП «Coffee Point»',
    role: 'Кофейня, 3 точки',
    initials: 'CP',
    balance: 2140000,
    feed: [
      { id: 'h1', icon: 'wallet', title: 'Эквайринг POS', subtitle: 'Поступления за день', amount: 612000 },
      { id: 'h2', icon: 'card', title: 'Coffee Roasters KZ', subtitle: 'Зерно · MCC 5499', amount: -640000 },
      { id: 'h3', icon: 'card', title: 'Food Master', subtitle: 'Молоко · MCC 5451', amount: -184000 }
    ]
  },
  {
    id: 'seller',
    mode: 'b2b',
    name: 'ТОО «Nomad Goods»',
    role: 'Селлер на маркетплейсах',
    initials: 'NG',
    balance: 18450000,
    feed: [
      { id: 's1', icon: 'wallet', title: 'Kaspi Магазин', subtitle: 'Выплата за продажи', amount: 8420000 },
      { id: 's2', icon: 'card', title: 'СДЭК', subtitle: 'Логистика · MCC 4215', amount: -412000 },
      { id: 's3', icon: 'card', title: 'Meta Ads', subtitle: 'Реклама · $1 200', amount: -606000 }
    ]
  }
];

export const SCENARIOS: Scenario[] = [
  {
    id: 'travel',
    mode: 'b2c',
    personaId: 'traveler',
    operation: { id: 'op-travel', icon: 'website', title: 'Air Astana', subtitle: 'Авиабилеты · ALA → IST 15.05', amount: -185000 },
    island: 'Рейс в Стамбул 15 мая',
    pattern: 'Подготовка к поездке за рубеж',
    confidence: 94,
    agents: [
      { name: 'Travel', result: 'Рейс KC 911, прилёт 10:40' },
      { name: 'Страхование', result: 'Покрытие $50 000 — 2 500 ₸' },
      { name: 'Связь', result: 'Роуминг «Турция 7 дней»' }
    ],
    message: 'Вижу рейс в Стамбул 15 мая. Собрал для вас всё к поездке — оформить одним тапом?',
    signals: ['Авиабилет по международному маршруту', 'Нет активной страховки выезжающих', 'Роуминг не подключён'],
    actions: [
      { id: 'a1', title: 'Страховка выезжающих', price: 2500 },
      { id: 'a2', title: 'Трансфер IST → отель', price: 12900 },
      { id: 'a3', title: 'Роуминг «Турция 7 дней»', price: 4990 }
    ],
    propensity: 87,
    bankRevenue: 3400
  },
  {
    id: 'fraud',
    mode: 'b2c',
    personaId: 'young',
    danger: true,
    operation: { id: 'op-fraud', icon: 'shield', title: 'Unknown Exchange Ltd', subtitle: 'Криптобиржа · 03:12 · IP Нидерланды', amount: -950000 },
    island: 'Перевод на паузе',
    pattern: 'Признаки мошенничества',
    confidence: 96,
    agents: [
      { name: 'Антифрод', result: 'Операция заморожена' },
      { name: 'Поведение', result: 'Скорость ввода нетипична' },
      { name: 'Звонки', result: 'Незнакомый звонок за 4 мин до перевода' }
    ],
    message: 'Мы приостановили перевод 950 000 ₸: похоже на действия мошенников. Это вы? Никому не сообщайте коды из SMS.',
    signals: ['Новое устройство и VPN', 'Ночь, сумма больше 90% остатка', 'Звонок с незнакомого номера перед переводом'],
    actions: [],
    propensity: 95,
    bankRevenue: 0
  },
  {
    id: 'cashgap',
    mode: 'b2b',
    personaId: 'horeca',
    operation: { id: 'op-cashgap', icon: 'card', title: 'ТРЦ Dostyk Plaza', subtitle: 'Аренда 3 точек · декабрь', amount: -950000 },
    island: 'Кассовый разрыв через 5 дней',
    pattern: 'Не хватит на зарплату 10-го числа',
    confidence: 89,
    agents: [
      { name: 'Cash-flow', result: 'Минимум остатка −1,4 млн ₸ 9 декабря' },
      { name: 'Скоринг', result: 'Овердрафт 3 млн ₸ одобрен' },
      { name: 'Платежи', result: '2 платежа поставщикам можно сдвинуть' }
    ],
    message: 'Через 5 дней не хватит ~1,4 млн ₸ на зарплату. Подключить овердрафт и перенести 2 платежа поставщикам?',
    signals: ['Прогноз остатка: −1,4 млн ₸ 9 декабря', 'Зарплата 10-го числа', 'Эквайринг ниже плана на 12%'],
    actions: [
      { id: 'b1', title: 'Овердрафт 3 млн ₸', price: 0, hint: 'платите за дни использования' },
      { id: 'b2', title: 'Перенос 2 платежей', price: 0, hint: 'без штрафов' }
    ],
    propensity: 88,
    bankRevenue: 96000
  },
  {
    id: 'idle',
    mode: 'b2b',
    personaId: 'seller',
    operation: { id: 'op-idle', icon: 'wallet', title: 'Конец дня', subtitle: 'Остаток на текущем счёте', amount: 15000000 },
    island: 'Деньги лежат без дохода',
    pattern: 'Простаивающая ликвидность',
    confidence: 90,
    agents: [
      { name: 'Казначейство', result: 'Овернайт 13,5% годовых' },
      { name: 'Cash-flow', result: 'Неснижаемый резерв 4 млн ₸' }
    ],
    message: 'Каждую ночь на счёте ~15 млн ₸ без дохода. Включить авто-овернайт? Это ≈ 165 000 ₸ в месяц.',
    signals: ['Остаток больше 10 млн ₸ 22 ночи из 30', 'Нет депозитов', 'Платёжный календарь предсказуем'],
    actions: [
      { id: 'c1', title: 'Авто-овернайт 13,5%', price: 0, hint: '≈ +165 000 ₸/мес' },
      { id: 'c2', title: 'Резерв 4 млн ₸ на счёте', price: 0 }
    ],
    propensity: 89,
    bankRevenue: 55000
  }
];

const nf = (n: number) => String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export function money(n: number): string {
  return (n < 0 ? '−' : n > 0 ? '+' : '') + nf(n) + ' ₸';
}

export function plain(n: number): string {
  return nf(n) + ' ₸';
}
