import BccPage from '@bcc/bcc-design-miniapp/src/core/plugins/pageWrapper';
import snackbar from '@bcc/bcc-design-miniapp/src/base/snackbar/global';
import { device, isCancelled } from '@shared/api/device';

// Карта в BCC KZ не работает (openLocation — белый экран), поэтому «рядом» —
// это список, отсортированный по расстоянию от телефона. Места у вас придут
// с бэкенда; здесь — пять точек в Алматы. Нет геопозиции — тот же список по
// алфавиту и объяснение, экран не пустой.

interface Place {
  id: number;
  name: string;
  address: string;
  lat: number;
  lon: number;
  /** Часы работы, 'HH:MM'. */
  openTime: string;
  closeTime: string;
}

const PLACES: Place[] = [
  { id: 1, name: 'Зерно на Абая', address: 'пр. Абая, 52', lat: 43.2405, lon: 76.9178, openTime: '08:00', closeTime: '22:00' },
  { id: 2, name: 'Зерно в Есентай', address: 'пр. Аль-Фараби, 77/8', lat: 43.2185, lon: 76.9275, openTime: '10:00', closeTime: '22:00' },
  { id: 3, name: 'Зерно у Арбата', address: 'ул. Жибек Жолы, 85', lat: 43.2617, lon: 76.9453, openTime: '07:30', closeTime: '23:00' },
  { id: 4, name: 'Зерно в Медеу', address: 'ул. Горная, 465', lat: 43.1576, lon: 77.0591, openTime: '09:00', closeTime: '20:00' },
  { id: 5, name: 'Зерно у Байтерека', address: 'ул. Сатпаева, 30А', lat: 43.2381, lon: 76.9095, openTime: '00:00', closeTime: '23:59' }
];

/** Расстояние по прямой в метрах (формула гаверсинусов). */
function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const a = Math.pow(Math.sin(rad(lat2 - lat1) / 2), 2) + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.pow(Math.sin(rad(lon2 - lon1) / 2), 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** 350 → «350 м», 1240 → «1,2 км», 15400 → «15 км». */
function distanceText(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} м`;
  if (m < 10000) return `${(m / 1000).toFixed(1).replace('.', ',')} км`;
  return `${Math.round(m / 1000)} км`;
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

function isOpen(p: Place, now: Date): boolean {
  const t = now.getHours() * 60 + now.getMinutes();
  return t >= minutes(p.openTime) && t < minutes(p.closeTime);
}

BccPage({
  data: {
    locating: true,
    geoError: '',
    caption: '',
    places: [] as Array<Place & { opened: boolean; distanceText: string }>
  },

  onLoad() {
    this.locate();
  },

  async locate() {
    this.setData({ locating: true, geoError: '' });
    const now = new Date();
    try {
      const me = await device.location();
      const places = PLACES.map((p) => ({ ...p, d: distanceM(me.latitude, me.longitude, p.lat, p.lon) }))
        .sort((a, b) => a.d - b.d)
        .map((p) => ({ ...p, opened: isOpen(p, now), distanceText: distanceText(p.d) }));
      this.setData({ locating: false, places, caption: 'Ближайшие сверху' });
    } catch (e) {
      console.error('[nearby] location failed', e);
      const places = PLACES.slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
        .map((p) => ({ ...p, opened: isOpen(p, now), distanceText: '' }));
      this.setData({
        locating: false,
        places,
        caption: 'По алфавиту',
        geoError: isCancelled(e)
          ? 'Вы не дали доступ к геопозиции. Разрешите его в настройках телефона и нажмите «Повторить»'
          : 'Геопозиция недоступна. Показываем все места по алфавиту'
      });
    }
  },

  onPlace(e: { currentTarget: { dataset: { id: number } } }) {
    const place = PLACES.find((p) => p.id === Number(e.currentTarget.dataset.id));
    if (place) snackbar.showSuccess(`${place.name}: ${place.address}`);
  }
});
