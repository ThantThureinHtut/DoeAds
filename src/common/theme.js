const api = globalThis.browser || globalThis.chrome;
const THEME_KEY = 'appearanceTheme';
export const DEFAULT_THEME = 'light';

export async function saveTheme(theme) {
  await api.storage.local.set({ [THEME_KEY]: theme });
}

export function initTheme(onChange) {
  const deviceTheme = window.matchMedia('(prefers-color-scheme: dark)');
  let theme = DEFAULT_THEME;
  let updated = false;

  function apply() {
    document.documentElement.dataset.theme = theme === 'system'
      ? (deviceTheme.matches ? 'dark' : 'light')
      : theme;
  }

  function read(value) {
    theme = value === 'dark' || value === 'system' ? value : DEFAULT_THEME;
    apply();
    onChange?.(theme);
  }

  deviceTheme.addEventListener('change', apply);
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[THEME_KEY]) return;
    updated = true;
    read(changes[THEME_KEY].newValue);
  });

  return api.storage.local.get(THEME_KEY).then(
    (settings) => { if (!updated) read(settings[THEME_KEY]); },
    () => { if (!updated) read(DEFAULT_THEME); },
  );
}
