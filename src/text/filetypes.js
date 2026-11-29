// File type of a path. The type selects the comment syntax (config.syntax[type])
// and the editor language mode. Add an extension here to support a new file kind.

/** Every file type; config.syntax must define a comment syntax for each. */
export const FILE_TYPES = ['md', 'tex'];

const TEX_EXTENSIONS = new Set(['.tex', '.sty', '.cls', '.bib']);
const OTHER_DOCUMENTS = new Set(['.md', '.markdown', '.qmd', '.txt']);

function extensionOf(path) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

/**
 * @param {string} path
 * @returns {'tex'|'md'} 'md' is the default for every other extension
 */
export function fileType(path) {
  return TEX_EXTENSIONS.has(extensionOf(path)) ? 'tex' : 'md';
}

/** Whether the file explorer offers this file: Markdown, LaTeX and plain text, by extension. */
export function isDocument(path) {
  const extension = extensionOf(path);
  return TEX_EXTENSIONS.has(extension) || OTHER_DOCUMENTS.has(extension);
}
