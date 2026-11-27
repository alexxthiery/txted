// HTTP server: static page, JSON API, access control.
// Uses Node built-ins only. Document, config and history logic live in their
// own modules; this file only routes requests and turns errors into responses.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig, saveConfig, configFile } from './config.js';
import { snapshot, listSnapshots, readSnapshot } from './history.js';
import {
  readDocument, writeDocument, assertUnchanged, mtimeOf, decodeText, encodeText, ConflictError,
} from './files.js';
import { fileType } from '../src/filetypes.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const STATIC_FILES = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['dist/app.js', 'text/javascript; charset=utf-8'],
  '/app.css': ['dist/app.css', 'text/css; charset=utf-8'],
  '/app.js.map': ['dist/app.js.map', 'application/json'],
  '/app.css.map': ['dist/app.css.map', 'application/json'],
};
const MAX_BODY_BYTES = 50 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function sendStatic(res, [relative, contentType]) {
  const file = path.join(ROOT, relative);
  if (!fs.existsSync(file)) throw new HttpError(500, `${relative} is missing: run "npm run build" in ${ROOT}`);
  res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(file));
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'request body too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (error) {
    throw new HttpError(400, `request body is not valid JSON: ${error.message}`);
  }
}

function sameToken(given, expected) {
  if (typeof given !== 'string' || given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

function cookieValue(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [key, value] = part.trim().split('=');
    if (key === name) return value;
  }
  return undefined;
}

function documentPath(url) {
  const filePath = url.searchParams.get('path');
  if (!filePath || !path.isAbsolute(filePath)) throw new HttpError(400, 'query parameter "path" must be an absolute file path');
  return path.normalize(filePath);
}

function checkSaveBody(body) {
  const ok = body && typeof body === 'object' &&
    typeof body.content === 'string' &&
    (body.eol === '\n' || body.eol === '\r\n') &&
    typeof body.bom === 'boolean' &&
    (body.baseMtimeMs === null || typeof body.baseMtimeMs === 'number');
  if (!ok) throw new HttpError(400, 'save request must be {content: string, eol: "\\n"|"\\r\\n", bom: boolean, baseMtimeMs: number|null}');
}

/**
 * Build the request handler.
 * @param {object} options
 * @param {string} options.home   state directory (config, history)
 * @param {string} options.token  secret that authorises a browser
 * @param {object} options.log    logger from createLogger
 */
export function createApp({ home, token, log }) {
  const historyDir = path.join(home, 'history');

  const api = {
    'GET /api/file': (url) => {
      const filePath = documentPath(url);
      const { diskText, ...doc } = readDocument(filePath);
      // Keep what is on disk before the user (or an agent) changes it further.
      const snapshotId = doc.isNew ? null : snapshot(historyDir, filePath, diskText);
      log.info('open', { path: filePath, bytes: diskText.length, snapshot: snapshotId });
      return { path: filePath, type: fileType(filePath), ...doc };
    },
    'GET /api/stat': (url) => ({ mtimeMs: mtimeOf(documentPath(url)) }),
    'PUT /api/file': async (url, req) => {
      const filePath = documentPath(url);
      const body = await readJsonBody(req);
      checkSaveBody(body);
      assertUnchanged(filePath, body.baseMtimeMs);
      const diskText = encodeText(body.content, body.eol, body.bom);
      // The new text is stored in history before the file is overwritten,
      // so a failed write cannot lose it.
      const snapshotId = snapshot(historyDir, filePath, diskText);
      const mtimeMs = writeDocument(filePath, diskText);
      log.info('save', { path: filePath, bytes: diskText.length, snapshot: snapshotId });
      return { mtimeMs };
    },
    'GET /api/config': () => ({ config: loadConfig(home), file: configFile(home) }),
    'PUT /api/config': async (url, req) => {
      const config = await readJsonBody(req);
      try {
        saveConfig(home, config);
      } catch (error) {
        throw new HttpError(400, error.message);
      }
      log.info('config-saved', {});
      return { config };
    },
    'GET /api/history': (url) => ({ snapshots: listSnapshots(historyDir, documentPath(url)) }),
    'GET /api/history/item': (url) => {
      const diskText = readSnapshot(historyDir, documentPath(url), url.searchParams.get('id'));
      return { content: decodeText(diskText).content };
    },
  };

  async function route(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    const port = req.socket.localPort;
    // A page on another site can make the browser call 127.0.0.1 under its own
    // host name (DNS rebinding); such requests carry a foreign Host header.
    if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) {
      throw new HttpError(403, 'unexpected Host header');
    }
    log.debug('request', { method: req.method, url: url.pathname });

    if (req.method === 'GET' && STATIC_FILES[url.pathname]) return sendStatic(res, STATIC_FILES[url.pathname]);
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, pid: process.pid, version: VERSION });
    }
    if (req.method === 'GET' && url.pathname === '/open') {
      // Entry point used by the CLI: trade the token for a cookie, then show the editor.
      if (!sameToken(url.searchParams.get('token'), token)) throw new HttpError(403, 'invalid token: open files with the txted command');
      res.writeHead(302, {
        'Set-Cookie': `txted_${port}=${token}; HttpOnly; SameSite=Strict; Path=/`,
        Location: `/?path=${encodeURIComponent(documentPath(url))}`,
      });
      return res.end();
    }

    const handler = api[`${req.method} ${url.pathname}`];
    if (!handler) throw new HttpError(404, `no such route: ${req.method} ${url.pathname}`);
    if (!sameToken(cookieValue(req, `txted_${port}`), token)) {
      throw new HttpError(403, 'not authorised: open files with the txted command');
    }
    return sendJson(res, 200, await handler(url, req));
  }

  return async function handle(req, res) {
    try {
      await route(req, res);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : error instanceof ConflictError ? 409 : 500;
      const extra = error instanceof ConflictError ? { mtimeMs: error.mtimeMs } : error.extra || {};
      log.error('request-failed', { method: req.method, url: req.url.split('?')[0], status, message: error.message });
      if (res.headersSent) return res.end();
      sendJson(res, status, { error: error.message, ...extra });
    }
  };
}

export function serverFile(home) {
  return path.join(home, 'server.json');
}

/** Info about the last started server, or null. */
export function readServerFile(home) {
  const file = serverFile(home);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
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
 * Start listening on 127.0.0.1 and record port, pid and token in server.json.
 * Reuses the previous port and token when possible, so that editor tabs left
 * open across a restart keep working.
 */
export async function startServer({ home, log, port }) {
  fs.mkdirSync(home, { recursive: true });
  loadConfig(home); // refuse to start on an invalid config
  const previous = readServerFile(home);
  const token = previous?.token ?? crypto.randomBytes(24).toString('hex');
  const server = http.createServer(createApp({ home, token, log }));

  const wanted = port ?? previous?.port ?? 0;
  try {
    await listen(server, wanted);
  } catch (error) {
    // An explicitly requested port must be honoured or fail.
    if (error.code !== 'EADDRINUSE' || port !== undefined) throw error;
    await listen(server, 0);
  }

  const info = { port: server.address().port, pid: process.pid, token, version: VERSION, startedAt: new Date().toISOString() };
  fs.writeFileSync(serverFile(home), JSON.stringify(info, null, 2) + '\n', { mode: 0o600 });
  log.info('start', { port: info.port, pid: info.pid, version: VERSION, home });
  return { server, info };
}
