#!/usr/bin/env node
// txted command line: open files in the editor, manage the local server,
// list the comments of a file. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { txtedHome, loadConfig, configFile } from '../server/config.js';
import { createLogger } from '../server/log.js';
import { ROOT, VERSION } from '../server/server.js';
import { startServer, readServerFile, recordStopped } from '../server/start.js';
import { readDocument } from '../server/files.js';
import { paperSyntax } from '../server/texpaper.js';
import { commentList } from '../src/text/comments.js';
import { readComments } from '../src/text/filesyntax.js';
import { fileType } from '../src/text/filetypes.js';

const USAGE = `txted ${VERSION} - Markdown/LaTeX editor with inline comments

  txted <file> [<file> ...]   open files in the browser (starts the server if needed)
  txted comments <file>       print the comments of a file as JSON
  txted --status              show server state and where config, log and history live
  txted --stop                stop the server
  txted --foreground          run the server in this terminal, logging to stdout
  txted --help

Environment:
  TXTED_HOME         state directory (default ~/.txted)
  TXTED_NO_OPEN=1    print the editor URL instead of opening a browser
Read by the server when it starts (no effect on a server that already runs):
  TXTED_DEBUG=1      log every request
  TXTED_NO_DIALOG=1  Save as asks for a path in text instead of the system dialog`;

class UsageError extends Error {}

const home = txtedHome();

/** Info of the running server, or null if none answers. */
async function runningServer() {
  const info = readServerFile(home);
  if (!info) return null;
  try {
    const response = await fetch(`http://127.0.0.1:${info.port}/api/health`, { signal: AbortSignal.timeout(1000) });
    const health = await response.json();
    // Another program may have taken the port since; trust only our own pid.
    return health.pid === info.pid ? info : null;
  } catch {
    return null; // connection refused or timed out: no server
  }
}

/** When a file under `dir` was last changed, however deep: the date of a folder does not move when a file in it is edited. */
function newestMtime(dir) {
  return Math.max(...fs.readdirSync(dir, { recursive: true }).map((name) => fs.statSync(path.join(dir, name)).mtimeMs));
}

function codeChangedSince(isoTime) {
  const newest = Math.max(...['bin', 'server', 'src'].map((dir) => newestMtime(path.join(ROOT, dir))));
  return newest > Date.parse(isoTime);
}

function checkBundle() {
  const bundle = path.join(ROOT, 'dist', 'app.js');
  if (!fs.existsSync(bundle)) {
    throw new Error(`browser bundle missing: run "npm ci" in ${ROOT}`);
  }
  // Only a working copy can be rebuilt. An installed copy has no packages, and
  // its file dates come from unpacking, not from the build.
  const canBuild = fs.existsSync(path.join(ROOT, 'node_modules'));
  if (canBuild && newestMtime(path.join(ROOT, 'src')) > fs.statSync(bundle).mtimeMs) {
    console.error(`warning: src/ is newer than dist/app.js; run "npm run build" in ${ROOT}`);
  }
}

async function startDetached() {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--foreground'], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, TXTED_QUIET: '1' },
  });
  child.unref();
  let exitCode = null;
  child.on('exit', (code) => { exitCode = code; });
  const logFile = path.join(home, 'server.log');
  let checksAfterExit = 0;
  for (let attempt = 0; attempt < 50; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    // Usually our child. If another txted call started a server at the same
    // moment, ours gives way to it (server.lock) and that one is used instead.
    const info = await runningServer();
    if (info) return info;
    if (exitCode !== null && ++checksAfterExit > 10) {
      throw new Error(`server exited with code ${exitCode} while starting; see ${logFile}`);
    }
  }
  throw new Error(`server did not start within 5 s; see ${logFile}`);
}

async function openFiles(files) {
  checkBundle();
  loadConfig(home); // an invalid config is reported here, in the terminal
  const paths = files.map((file) => {
    const resolved = path.resolve(file);
    readDocument(resolved); // fail here, with a clear message, rather than in the browser
    return resolved;
  });
  let info = await runningServer();
  if (info && codeChangedSince(info.startedAt)) {
    // A long-running server would keep serving the code it started with.
    console.error('txted: code changed since the server started, restarting it');
    process.kill(info.pid, 'SIGTERM');
    while (await runningServer()) await new Promise((resolve) => setTimeout(resolve, 50));
    info = null;
  }
  info ??= await startDetached();
  for (const filePath of paths) {
    const url = `http://127.0.0.1:${info.port}/open?path=${encodeURIComponent(filePath)}&token=${info.token}`;
    if (process.env.TXTED_NO_OPEN) {
      console.log(url);
      continue;
    }
    const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
    spawn(opener, [url], { detached: true, stdio: 'ignore' })
      .on('error', (error) => { console.error(`txted: cannot run ${opener}: ${error.message}\nOpen this URL yourself: ${url}`); process.exitCode = 1; })
      .unref();
  }
}

async function foreground() {
  const existing = await runningServer();
  if (existing) throw new Error(`a server is already running (pid ${existing.pid}, port ${existing.port}); run "txted --stop" first`);
  const log = createLogger({ home, echo: !process.env.TXTED_QUIET, debug: Boolean(process.env.TXTED_DEBUG) });
  process.on('uncaughtException', (error) => {
    log.error('crash', { message: error.message, stack: error.stack });
    process.exit(1);
  });
  let started;
  try {
    started = await startServer({ home, log });
  } catch (error) {
    log.error('start-failed', { message: error.message });
    throw error;
  }
  const stop = (signal) => {
    log.info('stop', { signal });
    recordStopped(home);
    started.server.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}

async function status() {
  const info = await runningServer();
  console.log(info ? `server:  running, pid ${info.pid}, http://127.0.0.1:${info.port}` : 'server:  not running');
  console.log(`home:    ${home}`);
  console.log(`config:  ${configFile(home)}${fs.existsSync(configFile(home)) ? '' : ' (not created yet, defaults in use)'}`);
  console.log(`log:     ${path.join(home, 'server.log')}`);
  console.log(`history: ${path.join(home, 'history')}`);
  console.log(`code:    ${ROOT}`);
  loadConfig(home); // report an invalid config here too
}

async function stop() {
  const info = await runningServer();
  if (!info) return console.log('no server running');
  process.kill(info.pid, 'SIGTERM');
  console.log(`stopped server (pid ${info.pid})`);
}

function printComments(file) {
  if (!file) throw new UsageError('usage: txted comments <file>');
  const filePath = path.resolve(file);
  const doc = readDocument(filePath);
  if (doc.isNew) throw new Error(`no such file: ${filePath}`);
  const type = fileType(filePath);
  // Read with the syntax of the file itself, as the editor does; the files are taken as they are on disk.
  const setting = loadConfig(home).syntax[type];
  const read = readComments(doc.content, type, setting, type === 'tex' ? paperSyntax(filePath, setting) : null);
  if (read.problem) throw new Error(`${filePath}: ${read.problem}`);
  console.log(JSON.stringify({ file: filePath, type, comments: commentList(doc.content, read.comments) }, null, 2));
}

async function main(args) {
  const [first, ...rest] = args;
  if (!first || first === '--help' || first === '-h') return console.log(USAGE);
  if (first === '--foreground') return foreground();
  if (first === '--status') return status();
  if (first === '--stop') return stop();
  if (first === 'comments') return printComments(rest[0]);
  if (first.startsWith('--')) throw new UsageError(`unknown option ${first}\n\n${USAGE}`);
  return openFiles(args);
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`txted: ${error.message}`);
  process.exit(error instanceof UsageError ? 2 : 1);
});
