// File paths as text, for the file explorer. Pure, no DOM.
// The server is the authority on what exists; this only compares and splits.

/** Folder of a path: '/a/b/c.md' -> '/a/b'; a top-level path gives '/'. */
export const dirname = (path) => path.slice(0, Math.max(1, path.lastIndexOf('/')));

/** Last part of a path: '/a/b/c.md' -> 'c.md'. */
export const basename = (path) => path.slice(path.lastIndexOf('/') + 1);

/** Whether `path` is `folder` itself or lies below it. */
export function isInside(folder, path) {
  if (path === folder) return true;
  return path.startsWith(folder.endsWith('/') ? folder : folder + '/');
}

/** The folders from `root` (excluded) down to `folder` (included); empty when `folder` is not below `root`. */
export function foldersDownTo(root, folder) {
  const chain = [];
  for (let current = folder; current !== root && isInside(root, current); current = dirname(current)) chain.unshift(current);
  return chain;
}

/** Where the file tree starts: the remembered folder if the open file is in it, else the file's own folder. */
export function explorerRoot(remembered, fileFolder) {
  return remembered && isInside(remembered, fileFolder) ? remembered : fileFolder;
}

/** The orders the file tree can be shown in, with the label of each. */
export const SORT_ORDERS = { name: 'Name', modified: 'Last modified', type: 'Type' };

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const extensionOf = (name) => (name.lastIndexOf('.') > 0 ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '');
const COMPARE = {
  name: byName,
  modified: (a, b) => b.mtimeMs - a.mtimeMs || byName(a, b), // newest first
  type: (a, b) => extensionOf(a.name).localeCompare(extensionOf(b.name)) || byName(a, b),
};

/**
 * Entries of a folder in the given order, folders always before files.
 * @param {{name: string, kind: 'dir'|'file', mtimeMs: number}[]} entries  not modified
 * @param {keyof SORT_ORDERS} order
 */
export function sortEntries(entries, order) {
  const compare = COMPARE[order];
  if (!compare) throw new Error(`unknown sort order: ${order}`);
  const of = (kind) => entries.filter((entry) => entry.kind === kind).sort(compare);
  return [...of('dir'), ...of('file')];
}

/** How long before `now` the time `ms` was, in a few characters: "now", "5 min", "3 h", "13 d", "6 wk", "1 yr". */
export function ago(ms, now) {
  const minutes = Math.max(0, now - ms) / 60000;
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h`;
  const days = minutes / 60 / 24;
  if (days < 14) return `${Math.round(days)} d`;
  if (days < 365) return `${Math.round(days / 7)} wk`;
  return `${Math.round(days / 365)} yr`;
}

/** The absolute path a relative name points to from `folder` ("." and ".." resolved); an absolute name stays. */
export function resolvePath(folder, name) {
  const parts = [];
  for (const part of (name.startsWith('/') ? name : `${folder}/${name}`).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return `/${parts.join('/')}`;
}
