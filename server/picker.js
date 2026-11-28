// Native "Save as" dialog.
// On macOS the system save panel is shown through osascript; it lets the user
// browse folders and asks itself before replacing an existing file.
// Other systems report that no dialog is available and the page asks for a
// path in text instead. Set TXTED_NO_DIALOG=1 to force that (tests, ssh).

import { execFile } from 'node:child_process';
import path from 'node:path';

// File name and folder arrive as arguments, never spliced into the script,
// so quotes or backslashes in a path cannot change what the script does.
// No "activate" before the dialog: measured on macOS 15, it delays the panel
// by 2 s (0.4 s without) and does not make it the active window anyway.
export const SAVE_PANEL_SCRIPT = `
on run argv
	set chosen to choose file name with prompt "Save as" default name (item 1 of argv) default location (POSIX file (item 2 of argv))
	return POSIX path of chosen
end run`;

const USER_CANCELLED = '(-128)'; // AppleScript error number for a cancelled dialog

/**
 * Ask the user where to save, starting from the folder and name of `currentPath`.
 * @param {string} currentPath  absolute path of the open document
 * @returns {Promise<{available: boolean, path: string|null}>}
 *   available: false when this system has no dialog; path: null when cancelled
 */
export function chooseSavePath(currentPath, { platform = process.platform, env = process.env, run = execFile } = {}) {
  if (platform !== 'darwin' || env.TXTED_NO_DIALOG) return Promise.resolve({ available: false, path: null });
  const args = ['-e', SAVE_PANEL_SCRIPT, path.basename(currentPath), path.dirname(currentPath)];
  return new Promise((resolve, reject) => {
    run('osascript', args, (error, stdout, stderr) => {
      if (!error) return resolve({ available: true, path: stdout.replace(/\r?\n$/, '') });
      if (String(stderr).includes(USER_CANCELLED)) return resolve({ available: true, path: null });
      reject(new Error(`the save dialog failed: ${String(stderr).trim() || error.message}`));
    });
  });
}
