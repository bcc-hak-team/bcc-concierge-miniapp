import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import { identityBridge } from '@shared/api/platform';

// Согласия перед передачей данных партнёру. Обязательные согласия блокируют
// кнопку; в журнал (у вас — на бэкенд) уходит, что и когда принято.

interface Consent {
  id: string;
  title: string;
  required: boolean;
  checked: boolean;
}

const CONSENTS: Consent[] = [
  { id: 'personal', title: 'Передать имя и телефон партнёру', required: true, checked: false },
  { id: 'offer', title: 'Принимаю условия оферты сервиса', required: true, checked: false },
  { id: 'marketing', title: 'Получать предложения партнёра', required: false, checked: false }
];

const canAccept = (list: Consent[]) => list.every((c) => !c.required || c.checked);

BccPage({
  data: {
    consents: CONSENTS,
    canAccept: false,
    done: false,
    summary: ''
  },

  onToggle(e: { currentTarget: { dataset: { name: string } } }) {
    const id = e.currentTarget.dataset.name;
    const consents = this.data.consents.map((c) => (c.id === id ? { ...c, checked: !c.checked } : c));
    this.setData({ consents, canAccept: canAccept(consents), done: false });
  },

  async onAccept() {
    const user = await identityBridge.getIdentity();
    const accepted = this.data.consents.filter((c) => c.checked).map((c) => c.id);
    console.log('[consent]', { user: user.bankUserId, accepted, at: new Date().toISOString() });
    this.setData({ done: true, summary: `Приняты: ${accepted.join(', ')}` });
  }
});
