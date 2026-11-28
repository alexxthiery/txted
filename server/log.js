// JSON-lines event log: one object per line in <home>/server.log.
// Log events and boundaries (start, open, save, error), never file contents.

import fs from 'node:fs';
import path from 'node:path';

const MAX_LOG_BYTES = 5 * 1024 * 1024;

/**
 * @param {object} options
 * @param {string} options.home    txted state directory
 * @param {boolean} [options.echo] also print each line to stdout (--foreground)
 * @param {boolean} [options.debug] record debug-level lines (TXTED_DEBUG=1)
 */
export function createLogger({ home, echo = false, debug = false }) {
  fs.mkdirSync(home, { recursive: true });
  const file = path.join(home, 'server.log');
  // Checked when a server starts: an oversized log is set aside, keeping one previous file.
  if (fs.existsSync(file) && fs.statSync(file).size > MAX_LOG_BYTES) {
    fs.renameSync(file, file + '.1');
  }

  function write(level, event, fields = {}) {
    const line = JSON.stringify({ t: new Date().toISOString(), level, event, ...fields });
    fs.appendFileSync(file, line + '\n');
    if (echo) console.log(line);
  }

  return {
    file,
    info: (event, fields) => write('info', event, fields),
    error: (event, fields) => write('error', event, fields),
    debug: (event, fields) => { if (debug) write('debug', event, fields); },
  };
}
