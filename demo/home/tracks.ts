// Треки и кейсы. Главная показывает треки, страница трека (demo/track) — его кейсы.
// Убрали кейс — уберите и его строку здесь, и его страницы в app.json.

export interface ShowcaseCase {
  title: string;
  description: string;
  icon: string;
  path: string;
}

export interface ShowcaseTrack {
  id: string;
  /** Короткое имя — заголовок страницы трека. */
  name: string;
  icon: string;
  title: string;
  caption: string;
  cases: ShowcaseCase[];
}

export const TRACKS: ShowcaseTrack[] = [
  {
    id: 't1',
    name: 'Платежи',
    icon: 'wallet',
    title: 'Трек 1. Экосистема и платежи',
    caption: 'Клиентские сценарии, оплата через платёжную шторку',
    cases: [
      { title: 'Оплата', description: 'Сумма → шторка → результат', icon: 'card', path: '/cases/t1-payments/pages/pay/index' },
      { title: 'Счёт в ресторане', description: 'Выбрать блюда, разделить, оплатить', icon: 'receipt-1', path: '/cases/t1-payments/pages/bill/index' }
    ]
  },
  {
    id: 't2',
    name: 'AI',
    icon: 'star',
    title: 'Трек 2. AI в SuperApp',
    caption: 'Модель за бэкендом команды, в мини-приложении — только интерфейс',
    cases: [
      { title: 'AI-помощник', description: 'Чат с моделью через ваш бэкенд', icon: 'chat', path: '/cases/t2-ai/pages/assistant/index' }
    ]
  },
  {
    id: 't3',
    name: 'Платформа',
    icon: 'settings',
    title: 'Трек 3. Платформа',
    caption: 'Мосты супераппа, безопасность, согласия, DevEx',
    cases: [
      { title: 'Мосты платформы', description: 'Вызовы и сценарии моков', icon: 'settings', path: '/cases/t3-platform/pages/bridges/index' },
      { title: 'Согласия', description: 'Экран согласий перед сервисом', icon: 'shield', path: '/cases/t3-platform/pages/consent/index' }
    ]
  }
];

export function findTrack(id: string): ShowcaseTrack | undefined {
  return TRACKS.find((t) => t.id === id);
}

/** «1 кейс», «2 кейса», «5 кейсов». */
export function casesLabel(n: number): string {
  const d = n % 10, h = n % 100;
  const word = d === 1 && h !== 11 ? 'кейс' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'кейса' : 'кейсов';
  return `${n} ${word}`;
}
