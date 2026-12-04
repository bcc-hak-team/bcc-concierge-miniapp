// Точка входа мини-приложения.
//
// BccApp — обёртка приложения из дизайн-системы: собирает плагины в одно App().
// themePluginV2 — темы: кладёт текущую тему в globalData и даёт setTheme();
// page-layout на каждом экране сам подхватывает её и перекрашивается.
import BccApp from '@bcc/bcc-design-miniapp/src/core/plugins/appWrapper';
import { themePluginV2 } from '@bcc/bcc-design-miniapp/src/core/plugins/themePlugin';

import { DARK_THEME, hostThemePlugin } from '@shared/api/theme';
import { fontsPlugin } from '@shared/api/fonts';
import { mocksPlugin } from '@shared/api/mocks';

BccApp(
  {
    globalData: {}
  },
  [
    // Стартовая тема для демо — тёмная. Тему супераппа (mpaasTheme) см. DEMO_THEME в theme.ts.
    themePluginV2(DARK_THEME),
    hostThemePlugin,
    fontsPlugin,
    // Рубильник моков запросов MTK из хранилища (экран «Мосты платформы»).
    mocksPlugin
  ]
);
