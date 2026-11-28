// Drafts: the unsaved text of a document, kept under <home>/drafts/ so that a
// file switch, a closed tab or a crash does not lose it. A draft never touches
// the document itself; it is offered back when the document is opened again.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/** Where the draft of `filePath` is stored. */
export function draftFile(home, filePath) {
  const hash = crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 12);
  return path.join(home, 'drafts', `${path.basename(filePath)}-${hash}.json`);
}

/**
 * @param {{content: string, baseMtimeMs: number|null}} draft  the editor text, and the
 *   modification time of the disk version it was typed on (null for a file not yet on disk)
 * @returns {string} time the draft was stored (ISO)
 */
export function saveDraft(home, filePath, { content, baseMtimeMs }) {
  const file = draftFile(home, filePath);
  const savedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ path: filePath, content, baseMtimeMs, savedAt }));
  return savedAt;
}

/** @returns {{content: string, baseMtimeMs: number|null, savedAt: string}|null} */
export function readDraft(home, filePath) {
  const file = draftFile(home, filePath);
  if (!fs.existsSync(file)) return null;
  try {
    const { content, baseMtimeMs, savedAt } = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { content, baseMtimeMs, savedAt };
  } catch (error) {
    throw new Error(`${file} is not valid JSON (${error.message}); it holds unsaved text of ${filePath}`);
  }
}

export function hasDraft(home, filePath) {
  return fs.existsSync(draftFile(home, filePath));
}

/** @returns {boolean} whether there was a draft */
export function deleteDraft(home, filePath) {
  const file = draftFile(home, filePath);
  if (!fs.existsSync(file)) return false;
  fs.rmSync(file);
  return true;
}
