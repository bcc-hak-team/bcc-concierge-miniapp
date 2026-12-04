// Шрифты дизайн-системы. @font-face уже есть в стилях ДС, но на части
// устройств рендер подхватывает шрифт надёжнее через my.loadFontFace —
// поэтому дублируем загрузку здесь. Файлы лежат в /assets/fonts.

const FONTS: Array<{ family: string; source: string; weight?: string }> = [
  { family: 'SuisseIntl', source: '/assets/fonts/suisse-intl/SuisseIntl-Regular.woff2', weight: '400' },
  { family: 'SuisseIntl', source: '/assets/fonts/suisse-intl/SuisseIntl-Medium.woff2', weight: '500' },
  { family: 'SuisseIntl', source: '/assets/fonts/suisse-intl/SuisseIntl-Semibold.woff2', weight: '600' },
  { family: 'SuisseIntl', source: '/assets/fonts/suisse-intl/SuisseIntl-Bold.woff2', weight: '700' },
  { family: 'Roboto Flex', source: '/assets/fonts/roboto-flex/Roboto-Flex-latin.woff2' },
  { family: 'Roboto Flex', source: '/assets/fonts/roboto-flex/roboto-cyrillic-2.woff2' }
];

export const fontsPlugin = () => ({
  onLaunch() {
    if (typeof my.loadFontFace !== 'function') return;
    FONTS.forEach((f) => {
      my.loadFontFace({
        family: f.family,
        source: `url("${f.source}")`,
        global: true,
        desc: f.weight ? { weight: f.weight } : {},
        // В симуляторе BCCGalaxy loadFontFace не умеет локальные пути и падает —
        // там шрифт уже пришёл из @font-face стилей ДС, так что молчим.
        fail: () => undefined
      } as any);
    });
  }
});
