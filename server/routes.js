// What each API route does. No HTTP details here: a route gets the request
// URL and a function that reads the JSON body, and returns the reply as data
// or throws (see errors.js). server.js does the transport and access control.

import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, saveConfig, configFile, defaultConfig } from './config.js';
import { snapshot, listSnapshots, readSnapshot } from './history.js';
import { readDocument, writeDocument, assertUnchanged, mtimeOf, decodeText, encodeText } from './files.js';
import { saveDraft, readDraft, deleteDraft, hasDraft } from './drafts.js';
import { listDirectory } from './dirs.js';
import { InvalidInput } from './errors.js';
import { chooseSavePath } from './picker.js';
import { fileType } from '../src/text/filetypes.js';
import { createLatex } from './latex.js';
import { projectComments, projectStructure, paperSyntax, paperCommands } from './texpaper.js';
import { viewFile } from './viewfile.js';

/** The absolute path in the `path` query parameter. */
export function documentPath(url) {
  const filePath = url.searchParams.get('path');
  if (!filePath || !path.isAbsolute(filePath)) throw new InvalidInput('query parameter "path" must be an absolute file path');
  return path.normalize(filePath);
}

/** A reply that is the content of a file, not JSON. `headers` are sent with it. */
export class FileReply {
  constructor(file, contentType, headers = {}) {
    this.file = file;
    this.contentType = contentType;
    this.headers = headers;
  }
}

/** A reply that is a sentence for a person to read in a browser tab, not JSON. */
export class TextReply {
  constructor(status, text) {
    this.status = status;
    this.text = text;
  }
}

/** The LaTeX document in the `path` query parameter. */
function texPath(url) {
  const filePath = documentPath(url);
  if (fileType(filePath) !== 'tex') throw new InvalidInput(`the LaTeX preview is for LaTeX files, not ${path.basename(filePath)}`);
  return filePath;
}

/** A number in the query, checked: a place in a document, never NaN or a fraction of a line. */
function numberParam(url, name, { integer = false } = {}) {
  const value = Number(url.searchParams.get(name) ?? NaN);
  if (!Number.isFinite(value) || value < (integer ? 1 : 0) || (integer && !Number.isInteger(value))) {
    throw new InvalidInput(`query parameter "${name}" must be a ${integer ? 'whole number from 1' : 'number from 0'}`);
  }
  return value;
}

const MAX_PLACES = 5000;
const MAX_STRETCH = 2000; // lines of one comment: each is a lookup
const isVersion = (value) => value === null || typeof value === 'number';

function checkSaveBody(body) {
  const ok = body && typeof body === 'object' && typeof body.content === 'string' &&
    (body.eol === '\n' || body.eol === '\r\n') && typeof body.bom === 'boolean' && isVersion(body.baseMtimeMs);
  if (!ok) throw new InvalidInput('save request must be {content: string, eol: "\\n"|"\\r\\n", bom: boolean, baseMtimeMs: number|null}');
}

/**
 * @param {object} options
 * @param {string} options.home   state directory (config, history, drafts)
 * @param {object} options.log    logger from createLogger
 * @param {Function} [options.choosePath]  save dialog, replaceable in tests
 * @param {object} [options.latex]  LaTeX build service (latex.js), replaceable in tests
 * @returns {Record<string, (url: URL, readBody: () => Promise<any>) => any>} keyed by "METHOD /path"
 */
export function createRoutes({ home, log, choosePath = chooseSavePath, latex = createLatex({ home, log }) }) {
  const historyDir = path.join(home, 'history');

  /** What `read` finds in the paper a LaTeX file belongs to; `none` for another file, or when the paper cannot be read. */
  function ofPaper(filePath, event, none, read) {
    if (fileType(filePath) !== 'tex') return none;
    try {
      return read();
    } catch (error) {
      if (!error.syscall) throw error; // not a refusal of the file system: a fault of ours
      // A folder around the file that cannot be read must not keep the file from opening.
      log.error(event, { path: filePath, code: error.code, message: error.message });
      return none;
    }
  }
  /** The comment syntax of the paper a LaTeX file belongs to, or null (see paperSyntax). */
  const syntaxOfPaper = (filePath) => ofPaper(filePath, 'paper-syntax', null, () => paperSyntax(filePath, loadConfig(home).syntax.tex, home));
  /** The commands that the other files of its paper define (see paperCommands). */
  const commandsOfPaper = (filePath) => ofPaper(filePath, 'paper-commands', [], () => paperCommands(filePath, home));

  return {
    'GET /api/file': (url) => {
      const filePath = documentPath(url);
      const { diskText, ...doc } = readDocument(filePath);
      // Keep what is on disk before the user (or an agent) changes it further.
      const snapshotId = doc.isNew ? null : snapshot(historyDir, filePath, diskText);
      log.info('open', { path: filePath, bytes: Buffer.byteLength(diskText), snapshot: snapshotId });
      // `draft`: unsaved text kept from an earlier session, for the page to offer back.
      // `paperSyntax`: how the first comment of this file is written when it is a file of a paper that has comments.
      // `paperCommands`: what the other files of that paper define: a comment macro among them needs no definition here.
      return { path: filePath, type: fileType(filePath), ...doc, draft: readDraft(home, filePath), paperSyntax: syntaxOfPaper(filePath), paperCommands: commandsOfPaper(filePath) };
    },
    'GET /api/stat': (url) => ({ mtimeMs: mtimeOf(documentPath(url)) }),
    'PUT /api/file': async (url, readBody) => {
      const filePath = documentPath(url);
      const body = await readBody();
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
      deleteDraft(home, filePath); // nothing is unsaved any more
      log.info('save', { path: filePath, bytes: Buffer.byteLength(diskText), snapshot: snapshotId });
      return { mtimeMs };
    },

    'PUT /api/draft': async (url, readBody) => {
      const filePath = documentPath(url);
      const body = await readBody();
      if (typeof body?.content !== 'string' || !isVersion(body.baseMtimeMs)) {
        throw new InvalidInput('draft request must be {content: string, baseMtimeMs: number|null}');
      }
      return { savedAt: saveDraft(home, filePath, body) };
    },
    // With ?discard=1 the user is throwing the unsaved text away: it goes to history first, so it can be found again.
    'DELETE /api/draft': (url) => {
      const filePath = documentPath(url);
      const draft = url.searchParams.get('discard') ? readDraft(home, filePath) : null;
      if (draft) snapshot(historyDir, filePath, draft.content);
      return { deleted: deleteDraft(home, filePath) };
    },

    // A file a document links to, or a picture it shows: opened in a browser tab, so a refusal is words, not JSON.
    'GET /api/view': (url) => {
      const filePath = documentPath(url);
      try {
        const { file, contentType, headers } = viewFile(filePath);
        log.info('view', { path: filePath });
        return new FileReply(file, contentType, headers);
      } catch (error) {
        if (!(error instanceof InvalidInput)) throw error;
        return new TextReply(404, `txted cannot show this file: ${error.message}`);
      }
    },

    'GET /api/dir': (url) => listDirectory(documentPath(url), (filePath) => hasDraft(home, filePath)),
    // Opens the system save dialog and waits for the user's choice.
    'POST /api/choose-save-path': async (url, readBody) => {
      const body = await readBody();
      if (typeof body?.path !== 'string' || !path.isAbsolute(body.path)) {
        throw new InvalidInput('request must be {path: absolute path of the open document}');
      }
      return choosePath(body.path);
    },

    'GET /api/config': () => ({ config: loadConfig(home), defaults: defaultConfig(), file: configFile(home) }),
    'PUT /api/config': async (url, readBody) => {
      const config = await readBody();
      saveConfig(home, config);
      log.info('config-saved', {});
      return { config };
    },
    // LaTeX preview: the PDF of the main document that the file belongs to.
    'POST /api/latex/build': (url) => {
      const fresh = url.searchParams.get('fresh');
      if (fresh !== null && fresh !== '1') throw new InvalidInput('query parameter "fresh" must be 1 when it is given (build from nothing)');
      return latex.build(texPath(url), { fresh: fresh === '1' });
    },
    'GET /api/latex/pdf': (url) => {
      const pdf = latex.pdfFile(texPath(url));
      if (!fs.existsSync(pdf)) throw new InvalidInput('no PDF has been built for this document yet');
      return new FileReply(pdf, 'application/pdf');
    },
    'GET /api/latex/to-pdf': async (url) => ({ place: await latex.toPdf(texPath(url), numberParam(url, 'line', { integer: true })) }),
    // Many lines at once: the notes beside the PDF ask for every comment of the paper.
    'POST /api/latex/places': async (url, readBody) => {
      const body = await readBody();
      const ok = Array.isArray(body?.lines) && body.lines.length <= MAX_PLACES &&
        body.lines.every((item) => typeof item?.file === 'string' && path.isAbsolute(item.file) && Number.isInteger(item.line) && item.line >= 1 &&
          (item.to === undefined || (Number.isInteger(item.to) && item.to >= item.line && item.to - item.line <= MAX_STRETCH)));
      if (!ok) throw new InvalidInput(`request must be {lines: [{file: absolute path, line: whole number from 1, to: optional last line of the stretch, at most ${MAX_STRETCH} lines further}]}, at most ${MAX_PLACES} lines`);
      return { places: await latex.places(texPath(url), body.lines) };
    },
    'GET /api/latex/to-source': async (url) => ({
      source: await latex.toSource(texPath(url), numberParam(url, 'page', { integer: true }), numberParam(url, 'x'), numberParam(url, 'y')),
    }),

    'GET /api/latex/comments': (url) => projectComments(home, texPath(url)),
    'GET /api/latex/outline': (url) => projectStructure(home, texPath(url)),

    'GET /api/history': (url) => ({ snapshots: listSnapshots(historyDir, documentPath(url)) }),
    'GET /api/history/item': (url) => {
      const diskText = readSnapshot(historyDir, documentPath(url), url.searchParams.get('id'));
      return { content: decodeText(diskText).content };
    },
  };
}
