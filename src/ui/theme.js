// Light or dark. The system setting decides until the user picks one with the
// switch; the choice is then remembered in this browser.

const KEY = 'txted.theme';
const THEMES = ['light', 'dark'];

/** The theme to show, from what is stored and what the system prefers. */
export const pickTheme = (stored, systemPrefersDark) => (THEMES.includes(stored) ? stored : systemPrefersDark ? 'dark' : 'light');

export const otherTheme = (theme) => (theme === 'dark' ? 'light' : 'dark');

/**
 * Apply the theme to the page and make `button` switch it. Browser only.
 * @param {HTMLElement} button
 * @param {(theme: 'light'|'dark') => void} onChange  called now and on every change
 */
export function createThemeSwitch(button, onChange) {
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const current = () => pickTheme(localStorage.getItem(KEY), system.matches);
  function show() {
    const theme = current();
    document.documentElement.dataset.theme = theme;
    button.title = `Switch to the ${otherTheme(theme)} theme`;
    onChange(theme);
  }
  button.addEventListener('click', () => {
    localStorage.setItem(KEY, otherTheme(current()));
    show();
  });
  system.addEventListener('change', show); // follows the system while no choice is stored
  show();
}
