// File type of a path. The type selects the comment syntax (config.syntax[type])
// and the editor language mode. Add an extension here to support a new file kind.

/** Every file type; config.syntax must define a comment syntax for each. */
export const FILE_TYPES = ['md', 'tex'];

const TEX_EXTENSIONS = new Set(['.tex', '.sty', '.cls', '.bib']);

/**
 * @param {string} path
 * @returns {'tex'|'md'} 'md' is the default for every other extension
 */
export function fileType(path) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  const extension = dot === -1 ? '' : name.slice(dot).toLowerCase();
  return TEX_EXTENSIONS.has(extension) ? 'tex' : 'md';
}
