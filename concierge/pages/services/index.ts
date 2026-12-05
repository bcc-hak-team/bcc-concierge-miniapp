import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { themeCls } from '../../core/theme';

// Вкладка «Сервисы» из таб-бара главной: все разделы банка.
// Все плитки доступны через локальные страницы или сценарий консьержа.
const BANK = [
  { id: 'payments', icon: 'card', title: 'Платежи', tone: 'brand', url: '', prompt: 'Оплати коммуналку' },
  { id: 'transfers', icon: 'transfer', title: 'Переводы', tone: 'brand', url: '/concierge/pages/family/index' },
  { id: 'cards', icon: 'bankcards', title: 'Карты', tone: 'blue', url: '', prompt: 'Покажи мои карты' },
  { id: 'credit', icon: 'cash', title: 'Кредиты', tone: 'yellow', url: '/concierge/pages/afford/index' },
  { id: 'deposit', icon: 'safebox', title: 'Депозиты', tone: 'brand', url: '/concierge/pages/money/index' },
  { id: 'travel', icon: 'airplaneup', title: 'Travel', tone: 'blue', url: '', prompt: 'Подготовь меня к поездке в Стамбул' },
  { id: 'insurance', icon: 'insurance', title: 'Страхование', tone: 'coral', url: '', prompt: 'Подбери страховку для поездки' },
  { id: 'invest', icon: 'chartgraph', title: 'Инвестиции', tone: 'brand', url: '', prompt: 'Расскажи, как начать инвестировать' },
  { id: 'safety', icon: 'shield', title: 'Безопасность', tone: 'coral', url: '/concierge/pages/guard/index' },
  { id: 'utilities', icon: 'communal', title: 'Коммуналка', tone: 'yellow', url: '/concierge/pages/agent/index' },
  { id: 'toy', icon: 'gift', title: 'Той-касса', tone: 'coral', url: '/concierge/pages/toy/index' },
  { id: 'subs', icon: 'repeat', title: 'Подписки', tone: 'blue', url: '/concierge/pages/money/index?tab=subs' },
  { id: 'business', icon: 'shop', title: 'Бизнес', tone: 'gray', url: '/concierge/pages/business/index' },
  { id: 'gov', icon: 'gov', title: 'Госуслуги', tone: 'gray', url: '', prompt: 'Какие госуслуги можно оплатить через банк?' },
  { id: 'bonus', icon: 'reward', title: 'Бонусы', tone: 'yellow', url: '', prompt: 'Как использовать кешбэк и бонусы?' },
  { id: 'market', icon: 'shoppingbag', title: 'Маркет', tone: 'blue', url: '', prompt: 'Подскажи, как выбрать покупку по моему бюджету' }
];

BccPage({
  data: {
    th: themeCls(), bank: BANK, ai: BANK.length },
  onService(e: any) {
    const s = BANK.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    if (!s) return;
    if (s.url) my.navigateTo({ url: s.url });
    else my.navigateTo({ url: '/concierge/pages/chat/index?q=' + encodeURIComponent(s.prompt || ('Помоги с разделом «' + s.title + '»')) });
  }
});
