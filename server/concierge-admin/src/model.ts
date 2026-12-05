// Цифры из питча FinEx (financial-ai-assistant-coral.vercel.app: слайды pitch/1–4.webp
// и блок «Эффективность AI» на демо-странице). Это допущения и оценки команды, а не
// результат пилота: в админке они всегда подписаны «из презентации» или «модель».

export const MARKET = [
  { value: '$200–340 млрд', text: 'в год — потенциал генеративного AI для банков, 9–15% операционной прибыли', src: 'McKinsey Global Institute' },
  { value: '17% → 29%', text: 'доля AI-агентов в ценности от AI сейчас и к 2028 году', src: 'BCG, 2025' },
  { value: '+10–15%', text: 'к выручке даёт персонализация, у лидеров — до 25%', src: 'McKinsey' },
  { value: '8%', text: 'банков умеют применять ML-прогнозы в кампаниях; привязка к моменту удваивает конверсию', src: 'McKinsey; Bain & Company' }
];

/** Слайд 3: один платёж Air Astana → 10 предложений, propensity по каждому. Порог показа 35%. */
export const PROPENSITY_THRESHOLD = 0.35;
export const PROPENSITY: { label: string; owner: 'bank' | 'partner'; p: number; mvp?: string }[] = [
  { label: 'Страховка выезжающих', owner: 'bank', p: 0.92, mvp: 'insurance' },
  { label: 'eSIM и роуминг', owner: 'partner', p: 0.90, mvp: 'esim' },
  { label: 'Рассрочка 0-0-6 на билеты', owner: 'bank', p: 0.88, mvp: 'installment' },
  { label: 'Такси в аэропорт', owner: 'partner', p: 0.86 },
  { label: 'Счёт в лирах TRY', owner: 'bank', p: 0.81, mvp: 'fx' },
  { label: 'Отель в Стамбуле', owner: 'partner', p: 0.79, mvp: 'hotel' },
  { label: 'Трансфер IST → отель', owner: 'partner', p: 0.77, mvp: 'transfer' },
  { label: 'Карта для поездки', owner: 'bank', p: 0.74, mvp: 'travel_card' },
  { label: 'Копилка «Новая поездка»', owner: 'bank', p: 0.63 },
  { label: 'Бизнес-зал в аэропорту', owner: 'partner', p: 0.58, mvp: 'lounge' }
];

/** Слайд 4: один билет в Турцию (ALA → IST, 185 000 ₸, двое) — доход банка по этапам. */
export const TRIP = {
  total: 23400,
  note: 'Доход банка — оценка команды: комиссия за рассрочку 3%, спред 1%, интерчейндж 1,5% от трат в поездке около 300 000 ₸.',
  stages: [
    { stage: 'В момент оплаты', items: 'Рассрочка 0-0-6, две страховки', value: 14400 },
    { stage: 'За 2 недели', items: 'Лиры, #IronCard, кредитка, bcc plus', value: 7500 },
    { stage: 'Накануне и в поездке', items: 'Тревел-режим, защита покупок', value: 1500 },
    { stage: 'После поездки', items: 'Копилка «Новая поездка»', value: 0, text: 'пассивы' }
  ]
};

/** Демо-страница → «Эффективность AI» → «Категории»: EV всех сценариев за 1 срабатывание. */
export const CATEGORY_EV: { category: string; ev: number }[] = [
  { category: 'Авто', ev: 168000 },
  { category: 'Финансы', ev: 111000 },
  { category: 'Семья', ev: 92000 },
  { category: 'Путешествия', ev: 20000 },
  { category: 'Покупки', ev: 16000 },
  { category: 'Дом', ev: 12000 },
  { category: 'Здоровье', ev: 8000 },
  { category: 'Lifestyle', ev: 8000 },
  { category: 'Безопасность', ev: 0 }
];

export const SCENARIOS_TOTAL = { b2c: 62, b2b: 62 };

/** «Модель эффекта»: параметры по умолчанию — консервативная гипотеза команды (DBS, McKinsey, BCG). */
export interface Params {
  mau: number;
  reach: number;
  ctr: number;
  conv: number;
  control: number;
  revenuePerDeal: number;
  churn: number;
  churnCut: number;
  /** Ниже — только для ROI, в презентации их нет: допущения админки. */
  clientValue: number;
  costPerYear: number;
}

export const DEFAULTS: Params = {
  mau: 1_500_000,
  reach: 0.30,
  ctr: 0.04,
  conv: 0.05,
  control: 0.025,
  revenuePerDeal: 5000,
  churn: 0.08,
  churnCut: 0.12,
  clientValue: 5000,
  costPerYear: 40_000_000
};

export interface Effect {
  reachMonth: number;
  dealsMonth: number;
  controlDealsMonth: number;
  revenueYear: number;
  controlRevenueYear: number;
  incrementalYear: number;
  uplift: number;
  savedClients: number;
  savedValue: number;
  benefitYear: number;
  roi: number;
  paybackMonths: number | null;
  cumulative: { month: number; ai: number; control: number }[];
}

/** Формула из презентации: база × охват × CTR × конверсия × доход × 12. */
export function effect(p: Params): Effect {
  const reachMonth = p.mau * p.reach;
  const opened = reachMonth * p.ctr;
  const dealsMonth = opened * p.conv;
  const controlDealsMonth = opened * p.control;
  const revenueYear = dealsMonth * p.revenuePerDeal * 12;
  const controlRevenueYear = controlDealsMonth * p.revenuePerDeal * 12;
  const incrementalYear = revenueYear - controlRevenueYear;
  const savedClients = p.mau * p.churn * p.churnCut;
  const savedValue = savedClients * p.clientValue;
  const benefitYear = incrementalYear + savedValue;
  const roi = p.costPerYear ? (benefitYear - p.costPerYear) / p.costPerYear : 0;
  const monthlyNet = benefitYear / 12;
  const paybackMonths = monthlyNet > 0 ? p.costPerYear / monthlyNet : null;
  const cumulative = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    ai: (dealsMonth * p.revenuePerDeal * (i + 1)) / 1e6,
    control: (controlDealsMonth * p.revenuePerDeal * (i + 1)) / 1e6
  }));
  return { reachMonth, dealsMonth, controlDealsMonth, revenueYear, controlRevenueYear, incrementalYear, uplift: p.control ? p.conv / p.control - 1 : 0,
    savedClients, savedValue, benefitYear, roi, paybackMonths, cumulative };
}

export const mln = (n: number): string => (n / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' млн ₸';
export const thousands = (n: number): string => (n >= 1000 ? Math.round(n / 1000) + ' тыс' : String(Math.round(n)));
export const int = (n: number): string => Math.round(n).toLocaleString('ru-RU');
