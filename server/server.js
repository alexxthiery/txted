// HTTP request handler: static page, JSON API, access control.
// Uses Node built-ins only. Document, config and history logic live in their
// own modules; this file only routes requests and turns errors into responses.
// Listening on a port is start.js.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig, saveConfig, configFile } from './config.js';
import { snapshot, listSnapshots, readSnapshot } from './history.js';
import { readDocument, writeDocument, assertUnchanged, mtimeOf, decodeText, encodeText } from './files.js';
import { InvalidInput, ConflictError } from './errors.js';
import { chooseSavePath } from './picker.js';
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

/** A refusal with its own HTTP status. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function statusOf(error) {
  if (error instanceof HttpError) return error.status;
  if (error instanceof InvalidInput) return 400;
  if (error instanceof ConflictError) return 409;
  return 500;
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
  // A page on another site can post text/plain or form data without asking; JSON it cannot.
  if (!String(req.headers['content-type']).startsWith('application/json')) {
    throw new HttpError(415, 'request body must be sent as application/json');
  }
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
    throw new InvalidInput(`request body is not valid JSON: ${error.message}`);
  }
}

// Digests have equal length whatever was sent, as timingSafeEqual requires.
const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();
const sameToken = (given, expected) => crypto.timingSafeEqual(digest(given), digest(expected));

function cookieValue(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [key, value] = part.trim().split('=');
    if (key === name) return value;
  }
  return undefined;
}

// Requests must come from the editor page itself or from a non-browser client
// (the CLI). Refused: a foreign Host header (a site that resolves its own name
// to 127.0.0.1), and any request a browser marks as started by another origin.
// A page served from another port of this machine is the same "site", so the
// browser would attach our cookie to its requests; the origin check stops it.
function checkCaller(req, port) {
  const { host, origin } = req.headers;
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) throw new HttpError(403, 'unexpected Host header');
  const site = req.headers['sec-fetch-site'];
  if ((site && site !== 'same-origin' && site !== 'none') || (origin && origin !== `http://${host}`)) {
    throw new HttpError(403, 'requests from other pages are not accepted');
  }
}

function documentPath(url) {
  const filePath = url.searchParams.get('path');
  if (!filePath || !path.isAbsolute(filePath)) throw new InvalidInput('query parameter "path" must be an absolute file path');
  return path.normalize(filePath);
}

function checkSaveBody(body) {
  const ok = body && typeof body === 'object' &&
    typeof body.content === 'string' &&
    (body.eol === '\n' || body.eol === '\r\n') &&
    typeof body.bom === 'boolean' &&
    (body.baseMtimeMs === null || typeof body.baseMtimeMs === 'number');
  if (!ok) throw new InvalidInput('save request must be {content: string, eol: "\\n"|"\\r\\n", bom: boolean, baseMtimeMs: number|null}');
}

/**
 * Build the request handler.
 * @param {object} options
 * @param {string} options.home   state directory (config, history)
 * @param {string} options.token  secret that authorises a browser
 * @param {object} options.log    logger from createLogger
 * @param {Function} [options.choosePath]  save dialog, replaceable in tests
 */
export function createApp({ home, token, log, choosePath = chooseSavePath }) {
  const historyDir = path.join(home, 'history');

  const api = {
    'GET /api/file': (url) => {
      const filePath = documentPath(url);
      const { diskText, ...doc } = readDocument(filePath);
      // Keep what is on disk before the user (or an agent) changes it further.
      const snapshotId = doc.isNew ? null : snapshot(historyDir, filePath, diskText);
      log.info('open', { path: filePath, bytes: Buffer.byteLength(diskText), snapshot: snapshotId });
      return { path: filePath, type: fileType(filePath), ...doc };
    },
    'GET /api/stat': (url) => ({ mtimeMs: mtimeOf(documentPath(url)) }),
    'PUT /api/file': async (url, req) => {
      const filePath = documentPath(url);
      const body = await readJsonBody(req);
      checkSaveBody(body);
      assertUnchanged(filePath, body.baseMtimeMs);
      const diskText = encodeText(body.content, body.eol, body.bom);
      // History first, so that neither text can be lost by this write: what
      // the file holds now (a version the editor never loaded, or a file being
      // replaced by Save as), then the new text.
      const existing = readDocument(filePath);
      if (!existing.isNew) snapshot(historyDir, filePath, existing.diskText);
      const snapshotId = snapshot(historyDir, filePath, diskText);
      const mtimeMs = writeDocument(filePath, diskText);
      log.info('save', { path: filePath, bytes: Buffer.byteLength(diskText), snapshot: snapshotId });
      return { mtimeMs };
    },
    // Opens the system save dialog and waits for the user's choice.
    'POST /api/choose-save-path': async (url, req) => {
      const body = await readJsonBody(req);
      if (typeof body?.path !== 'string' || !path.isAbsolute(body.path)) {
        throw new InvalidInput('request must be {path: absolute path of the open document}');
      }
      return choosePath(body.path);
    },
    'GET /api/config': () => ({ config: loadConfig(home), file: configFile(home) }),
    'PUT /api/config': async (url, req) => {
      const config = await readJsonBody(req);
      saveConfig(home, config);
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
    checkCaller(req, port);
    log.debug('request', { method: req.method, url: url.pathname });

    if (req.method === 'GET' && STATIC_FILES[url.pathname]) return sendStatic(res, STATIC_FILES[url.pathname]);
    if (req.method === 'GET' && url.pathname === '/api/health') return sendJson(res, 200, { ok: true, pid: process.pid });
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
      const status = statusOf(error);
      const fields = { method: req.method, url: req.url.split('?')[0], status, message: error.message };
      // A refused request is routine; only a failure of the server itself is an error.
      if (status < 500) log.info('request-refused', fields);
      else log.error('request-failed', fields);
      if (res.headersSent) return res.end();
      sendJson(res, status, { error: error.message });
    }
  };
}
