// Version history: timestamped copies of a document under <home>/history/.
// One folder per document; nothing here is ever pruned or overwritten.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { InvalidInput } from './errors.js';

const ID_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;

function folderFor(historyDir, filePath) {
  const hash = crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 12);
  return path.join(historyDir, `${path.basename(filePath)}-${hash}`);
}

function idFromTime(ms) {
  return new Date(ms).toISOString().replace(/[:.]/g, '-');
}

function timeFromId(id) {
  return id.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z');
}

/** Snapshot ids of a document, newest first. */
function snapshotIds(folder) {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).filter((name) => ID_PATTERN.test(name)).sort().reverse();
}

/**
 * Keep a copy of `text` unless it equals the newest snapshot.
 * @returns {string|null} id of the new snapshot, or null when nothing changed
 */
export function snapshot(historyDir, filePath, text) {
  const folder = folderFor(historyDir, filePath);
  const [newest] = snapshotIds(folder);
  if (newest && fs.readFileSync(path.join(folder, newest), 'utf8') === text) return null;

  fs.mkdirSync(folder, { recursive: true });
  // Record which document the folder belongs to, for people browsing it.
  fs.writeFileSync(path.join(folder, 'source-path.txt'), filePath + '\n');
  // Ids must increase even for two snapshots in the same millisecond.
  let time = Date.now();
  if (newest) time = Math.max(time, Date.parse(timeFromId(newest)) + 1);
  const id = idFromTime(time);
  fs.writeFileSync(path.join(folder, id), text, { flag: 'wx' });
  return id;
}

/** @returns {{id: string, time: string, bytes: number}[]} newest first */
export function listSnapshots(historyDir, filePath) {
  const folder = folderFor(historyDir, filePath);
  return snapshotIds(folder).map((id) => ({
    id,
    time: timeFromId(id),
    bytes: fs.statSync(path.join(folder, id)).size,
  }));
}

export function readSnapshot(historyDir, filePath, id) {
  // The id comes from the browser: accept only our own id shape, never a path.
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new InvalidInput(`invalid snapshot id: ${JSON.stringify(id)}`);
  const file = path.join(folderFor(historyDir, filePath), id);
  if (!fs.existsSync(file)) throw new InvalidInput(`no snapshot ${id} for ${filePath}`);
  return fs.readFileSync(file, 'utf8');
}
