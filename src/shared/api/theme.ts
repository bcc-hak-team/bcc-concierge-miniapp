// Тема приложения.
//
// Дизайн-система держит тему в globalData (её кладёт themePluginV2 из app.js),
// page-layout ставит класс темы на экран и перекрашивает его при смене.
// Суперапп передаёт свою тему в параметрах запуска: mpaasTheme=dark|light.

export const LIGHT_THEME = 'g-root_theme_bcc-light';
export const DARK_THEME = 'g-root_theme_bcc-dark';

type LaunchQuery = Record<string, string> | string | undefined;

/** mpaasTheme из query: хост отдаёт его и объектом, и строкой `a=b&c=d`. */
const readParam = (query: LaunchQuery, name: string): string | undefined => {
  if (!query) return undefined;
  if (typeof query === 'string') {
    const pair = query.split('&').find((p) => p.split('=')[0] === name);
    return pair ? decodeURIComponent(pair.split('=')[1] || '') : undefined;
  }
  return query[name];
};

export const themeFromLaunch = (options?: { query?: LaunchQuery }): string | null => {
  const raw = readParam(options && options.query, 'mpaasTheme');
  if (raw === 'dark') return DARK_THEME;
  if (raw === 'light') return LIGHT_THEME;
  return null;
};

/**
 * Демо-режим: стартуем в светлой теме и не даём теме супераппа её перебить,
 * чтобы начальный экран был одинаковым. Тёмную можно включить переключателем темы.
 * Для боевого режима поставьте false — тогда побеждает mpaasTheme.
 */
export const DEMO_THEME_LOCK = true;

type ThemeApp = { globalData: { theme?: string }; setTheme(theme: string): void };

/** Плагин приложения: в onLaunch берёт тему супераппа, если она пришла. */
export const hostThemePlugin = () => ({
  onLaunch(this: ThemeApp, options: { query?: LaunchQuery }) {
    if (DEMO_THEME_LOCK) return;
    const theme = themeFromLaunch(options);
    if (theme && theme !== this.globalData.theme) this.setTheme(theme);
  }
});

/** Переключить тему вручную (например, тумблером на витрине). */
export const toggleTheme = (): string => {
  const app = getApp() as unknown as ThemeApp;
  const next = app.globalData.theme === DARK_THEME ? LIGHT_THEME : DARK_THEME;
  app.setTheme(next);
  return next;
};

export const isDark = (): boolean =>
  (getApp() as unknown as ThemeApp).globalData.theme === DARK_THEME;
