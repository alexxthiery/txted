// Everything outside the editor that the page logic (logic/disk.js,
// logic/unsaved.js) needs, as the browser provides it: server calls, banners,
// dialogs, navigation, timers. Tests pass stand-ins of the same shape.

import { api } from '../logic/api.js';
import { showBanner, clearBanner, showError } from './banners.js';

export const browserIo = {
  api,
  showBanner,
  clearBanner,
  showError,
  prompt: (message, value) => window.prompt(message, value),
  confirm: (message) => window.confirm(message),
  openFile: (path) => { location.search = `?path=${encodeURIComponent(path)}`; },
  /** Run `run` after `ms`; returns a function that cancels it. */
  later: (run, ms) => { const id = setTimeout(run, ms); return () => clearTimeout(id); },
};
