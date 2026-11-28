// Reading and writing documents on disk.
// The editor works on LF text; line endings and a byte-order mark are detected
// on read and restored on write, so saving never changes them silently.

import fs from 'node:fs';
import path from 'node:path';
import { InvalidInput, ConflictError } from './errors.js';

export const MAX_BYTES = 20 * 1024 * 1024;

/** Split disk text into editor text plus what is needed to write it back. */
export function decodeText(diskText) {
  const bom = diskText.charCodeAt(0) === 0xfeff;
  const text = bom ? diskText.slice(1) : diskText;
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/\n/g) || []).length - crlf;
  const cr = (text.match(/\r(?!\n)/g) || []).length; // old Mac line ends; the editor treats them as line breaks
  const uniformCrlf = crlf > 0 && lf === 0 && cr === 0;
  return {
    content: text.replace(/\r\n?/g, '\n'),
    eol: uniformCrlf ? '\r\n' : '\n',
    bom,
    // More than one kind, or lone CR: cannot be preserved, written back as LF; the editor warns.
    mixedEol: !uniformCrlf && crlf + cr > 0,
  };
}

/** Inverse of decodeText. */
export function encodeText(content, eol, bom) {
  const body = eol === '\r\n' ? content.replace(/\n/g, '\r\n') : content;
  return (bom ? '﻿' : '') + body;
}

/** Modification time in ms, or null when the file does not exist. */
export function mtimeOf(filePath) {
  const stat = fs.statSync(filePath, { throwIfNoEntry: false });
  return stat ? stat.mtimeMs : null;
}

/**
 * Read a document. A path that does not exist yet is a new, empty document.
 * Throws for directories, binary or non-UTF-8 content, and oversized files.
 */
export function readDocument(filePath) {
  if (!path.isAbsolute(filePath)) throw new InvalidInput(`path must be absolute: ${filePath}`);
  const stat = fs.statSync(filePath, { throwIfNoEntry: false });
  if (!stat) {
    if (!fs.existsSync(path.dirname(filePath))) throw new InvalidInput(`folder does not exist: ${path.dirname(filePath)}`);
    return { content: '', eol: '\n', bom: false, mixedEol: false, mtimeMs: null, isNew: true, diskText: '' };
  }
  if (!stat.isFile()) throw new InvalidInput(`not a regular file: ${filePath}`);
  if (stat.size > MAX_BYTES) throw new InvalidInput(`file too large (${stat.size} bytes, limit ${MAX_BYTES}): ${filePath}`);

  const bytes = fs.readFileSync(filePath);
  if (bytes.includes(0)) throw new InvalidInput(`binary file (contains NUL bytes): ${filePath}`);
  let diskText;
  try {
    diskText = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new InvalidInput(`not valid UTF-8 text: ${filePath}`);
  }
  return { ...decodeText(diskText), mtimeMs: stat.mtimeMs, isNew: false, diskText };
}

/** Throws ConflictError unless the file is still as the editor last saw it. */
export function assertUnchanged(filePath, baseMtimeMs) {
  const current = mtimeOf(filePath);
  if (current === baseMtimeMs) return;
  const what = current === null ? 'was deleted' : baseMtimeMs === null ? 'was created' : 'changed';
  throw new ConflictError(`file ${what} on disk since it was loaded: ${filePath}`);
}

/** Write in place (keeps permissions and symlinks). @returns {number} new mtime in ms */
export function writeDocument(filePath, diskText) {
  if (!path.isAbsolute(filePath)) throw new InvalidInput(`path must be absolute: ${filePath}`);
  fs.writeFileSync(filePath, diskText);
  return fs.statSync(filePath).mtimeMs;
}
