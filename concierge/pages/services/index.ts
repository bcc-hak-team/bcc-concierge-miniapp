import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { themeCls } from '../../core/theme';

// Вкладка «Сервисы» из таб-бара главной: все разделы банка.
// Все сервисы банка. url — раздел, где помогает консьерж (✨); без url — раздел супераппа.
const BANK = [
  { id: 'payments', icon: 'card', title: 'Платежи', tone: 'brand', url: '' },
  { id: 'transfers', icon: 'transfer', title: 'Переводы', tone: 'brand', url: '/concierge/pages/family/index' },
  { id: 'cards', icon: 'bankcards', title: 'Карты', tone: 'blue', url: '' },
  { id: 'credit', icon: 'cash', title: 'Кредиты', tone: 'yellow', url: '/concierge/pages/afford/index' },
  { id: 'deposit', icon: 'safebox', title: 'Депозиты', tone: 'brand', url: '/concierge/pages/money/index' },
  { id: 'travel', icon: 'airplaneup', title: 'Travel', tone: 'blue', url: '' },
  { id: 'insurance', icon: 'insurance', title: 'Страхование', tone: 'coral', url: '' },
  { id: 'invest', icon: 'chartgraph', title: 'Инвестиции', tone: 'brand', url: '' },
  { id: 'safety', icon: 'shield', title: 'Безопасность', tone: 'coral', url: '' },
  { id: 'utilities', icon: 'communal', title: 'Коммуналка', tone: 'yellow', url: '/concierge/pages/agent/index' },
  { id: 'toy', icon: 'gift', title: 'Той-касса', tone: 'coral', url: '/concierge/pages/toy/index' },
  { id: 'subs', icon: 'repeat', title: 'Подписки', tone: 'blue', url: '/concierge/pages/money/index?tab=subs' },
  { id: 'business', icon: 'shop', title: 'Бизнес', tone: 'gray', url: '/concierge/pages/business/index' },
  { id: 'gov', icon: 'gov', title: 'Госуслуги', tone: 'gray', url: '' },
  { id: 'bonus', icon: 'reward', title: 'Бонусы', tone: 'yellow', url: '' },
  { id: 'market', icon: 'shoppingbag', title: 'Маркет', tone: 'blue', url: '' }
];

BccPage({
  data: {
    th: themeCls(), bank: BANK, ai: BANK.filter((x) => x.url).length },
  onService(e: any) {
    const s = BANK.filter((x) => x.id === e.currentTarget.dataset.id)[0];
    if (!s) return;
    if (s.id === 'safety') snackbar.showSuccess('Антифрод срабатывает сам при подозрительном переводе — кликать не нужно');
    else if (s.url) my.navigateTo({ url: s.url });
    else snackbar.showSuccess('«' + s.title + '» — раздел супераппа BCC, в демо не открывается');
  }
});
