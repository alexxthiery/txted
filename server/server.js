// HTTP request handler: static page, access control, errors as responses.
// Uses Node built-ins only. What each API route does is routes.js; listening
// on a port is start.js.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRoutes, documentPath, FileReply, TextReply } from './routes.js';
import { InvalidInput, ConflictError } from './errors.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const STATIC_FILES = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['dist/app.js', 'text/javascript; charset=utf-8'],
  '/app.css': ['dist/app.css', 'text/css; charset=utf-8'],
  '/app.js.map': ['dist/app.js.map', 'application/json'],
  '/app.css.map': ['dist/app.css.map', 'application/json'],
  '/pdf.worker.js': ['dist/pdf.worker.js', 'text/javascript; charset=utf-8'], // pdf.js reads PDFs in a worker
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

/**
 * Build the request handler.
 * @param {object} options
 * @param {string} options.home   state directory (config, history, drafts)
 * @param {string} options.token  secret that authorises a browser
 * @param {object} options.log    logger from createLogger
 * @param {Function} [options.choosePath]  save dialog, replaceable in tests
 * @param {object} [options.latex]  LaTeX build service, replaceable in tests
 */
export function createApp({ home, token, log, choosePath, latex }) {
  const api = createRoutes({ home, log, choosePath, latex });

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
    const reply = await handler(url, () => readJsonBody(req));
    // nosniff: the browser shows a file as the type named here, whatever its content looks like.
    const plain = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (reply instanceof FileReply) {
      res.writeHead(200, { 'Content-Type': reply.contentType, ...plain, ...reply.headers });
      return res.end(fs.readFileSync(reply.file));
    }
    if (reply instanceof TextReply) {
      res.writeHead(reply.status, { 'Content-Type': 'text/plain; charset=utf-8', ...plain });
      return res.end(reply.text);
    }
    return sendJson(res, 200, reply);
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
