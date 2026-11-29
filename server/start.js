// Starting the server and remembering it.
// <home>/server.json holds the port, pid and token of the last started server,
// so the CLI can find a running server and a restarted one keeps the address
// that open tabs already use. <home>/server.lock allows one server per home.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig } from './config.js';
import { createApp, VERSION } from './server.js';

export const serverFile = (home) => path.join(home, 'server.json');
export const lockFile = (home) => path.join(home, 'server.lock');
const ORPHAN_CHECK_MS = 15_000;

/** Info about the last started server ({port, pid, token, startedAt}), or null. */
export function readServerFile(home) {
  const file = serverFile(home);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file} is not valid JSON (${error.message}); delete it and run txted again`);
  }
}

function writeServerFile(home, info) {
  fs.writeFileSync(serverFile(home), JSON.stringify(info, null, 2) + '\n', { mode: 0o600 });
}

function isAlive(pid) {
  try {
    process.kill(pid, 0); // signal 0 only tests that the process exists
    return true;
  } catch (error) {
    return error.code === 'EPERM'; // exists, owned by someone else
  }
}

// Two txted calls at the same moment would each start a server; the one that
// loses the race for server.json would run on, unreachable. Creating the lock
// file is atomic, so only one start gets through.
function takeLock(home) {
  const file = lockFile(home);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return fs.writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const owner = Number(fs.readFileSync(file, 'utf8'));
      if (owner !== process.pid && isAlive(owner)) {
        throw new Error(`another txted server is starting or running (pid ${owner}); if that is wrong, delete ${file}`);
      }
      fs.rmSync(file, { force: true }); // left by a server that crashed, or by this process
    }
  }
  throw new Error(`could not create ${file}`);
}

/** Record that the server stopped. Port and token stay, so open tabs survive a restart. */
export function recordStopped(home) {
  writeServerFile(home, { ...readServerFile(home), pid: null });
  fs.rmSync(lockFile(home), { force: true });
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
}

/**
 * Stop a server that `txted` can no longer find: its record was deleted (with the state folder, by a reset
 * or an uninstall) or names another server. Without this it runs on unseen, out of reach of `txted --stop`.
 * The record and the lock are left alone: they are not this server's any more. Nothing is logged: the log
 * lives in the same folder and may be gone with it.
 */
function stopWhenOrphaned(server, home, pid, everyMs, onOrphaned) {
  const recorded = () => {
    try {
      return readServerFile(home)?.pid === pid;
    } catch {
      return false; // unreadable: not a record of this server
    }
  };
  const timer = setInterval(() => {
    if (recorded()) return;
    server.close();
    server.closeAllConnections();
    onOrphaned();
  }, everyMs);
  timer.unref(); // the check alone does not keep the process alive
  server.on('close', () => clearInterval(timer));
}

/**
 * Start listening on 127.0.0.1 and record port, pid and token in server.json.
 * Reuses the previous port and token when possible; takes a free port otherwise.
 * Throws if the config is invalid or another server holds the lock.
 * @param {object} options
 * @param {string} options.home  state directory
 * @param {object} options.log   logger from createLogger
 * @param {number} [options.orphanCheckMs]  how often the server checks that it is still the recorded one
 * @param {() => void} [options.onOrphaned]  what to do when it is not; by default the process ends
 */
export async function startServer({ home, log, orphanCheckMs = ORPHAN_CHECK_MS, onOrphaned = () => process.exit(0) }) {
  // Only the user may read the state folder: history holds copies of their documents.
  fs.mkdirSync(home, { recursive: true });
  fs.chmodSync(home, 0o700);
  loadConfig(home); // refuse to start on an invalid config
  takeLock(home);
  try {
    const previous = readServerFile(home);
    const token = previous?.token ?? crypto.randomBytes(24).toString('hex');
    const server = http.createServer(createApp({ home, token, log }));
    try {
      await listen(server, previous?.port ?? 0);
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      await listen(server, 0); // the previous port was taken by another program
    }
    const info = { port: server.address().port, pid: process.pid, token, startedAt: new Date().toISOString() };
    writeServerFile(home, info);
    log.info('start', { port: info.port, pid: info.pid, version: VERSION, home });
    stopWhenOrphaned(server, home, info.pid, orphanCheckMs, onOrphaned);
    return { server, info };
  } catch (error) {
    fs.rmSync(lockFile(home), { force: true });
    throw error;
  }
}
