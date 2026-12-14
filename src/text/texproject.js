// The structure of a LaTeX project, read from source text: which files a
// document pulls in, which file it names as its main one, which engine it asks
// for or is written for, and the TeX code that makes comments visible in the PDF. Pure text.

const MAGIC_LINES = 20; // "% !TEX ..." directives count only this close to the top
const ENGINES = ['pdflatex', 'xelatex', 'lualatex'];
const INCLUDE = /\\(input|include|subfile|bibliography|addbibresource)(?![A-Za-z])\s*\{([^{}]*)\}/g;
const EXTERNAL = /\\z?externaldocument\*?(?![A-Za-z])\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/g;
const KIND = { input: 'input', subfile: 'input', include: 'include', bibliography: 'bib', addbibresource: 'bib' };

/** The text without TeX comments: from a % that is not escaped to the end of the line. */
const withoutComments = (text) => text.replace(/(?<!\\)((?:\\\\)*)%.*$/gm, '$1');

// \newcommand{\name}, \newcommand\name, \def\name, \let\name, \NewDocumentCommand{\name}, and their kin.
const DEFINITION = /\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand|[egx]?def|let)\*?\s*\{?\s*\\([A-Za-z@]+)/g;

/**
 * The commands a LaTeX text defines, without their backslash.
 * @returns {Set<string>}
 */
export function definedCommands(text) {
  return new Set([...withoutComments(text).matchAll(DEFINITION)].map((match) => match[1]));
}

/** `name` with the extension TeX would add when it has none. */
function withExtension(name, extension) {
  const last = name.slice(name.lastIndexOf('/') + 1);
  return last.includes('.') ? name : `${name}.${extension}`;
}

/**
 * The files a LaTeX text pulls in, in order, as written (relative to the
 * folder TeX runs in). `kind` is "input", "include" (writes its own .aux file)
 * or "bib"; `line` is the 0-based line of the command.
 * @returns {{kind: 'input'|'include'|'bib', file: string, line: number}[]}
 */
export function includesOf(text) {
  const source = withoutComments(text); // comments end at the line break, so lines keep their numbers
  const found = [];
  let line = 0;
  let counted = 0;
  for (const match of source.matchAll(INCLUDE)) {
    for (; counted < match.index; counted++) if (source[counted] === '\n') line++;
    const kind = KIND[match[1]];
    for (const name of kind === 'bib' ? match[2].split(',') : [match[2]]) {
      if (name.trim()) found.push({ kind, file: withExtension(name.trim(), kind === 'bib' ? 'bib' : 'tex'), line });
    }
  }
  return found;
}

/**
 * The other documents whose labels a LaTeX text reads (\externaldocument of
 * xr and xr-hyper, \zexternaldocument of zref-xr), as .tex files, as written.
 * @returns {string[]}
 */
export function externalsOf(text) {
  return [...withoutComments(text).matchAll(EXTERNAL)].map((match) => match[1].trim()).filter(Boolean).map((name) => withExtension(name, 'tex'));
}

function magic(text, key) {
  const pattern = new RegExp(`^%\\s*!TEX\\s+${key}\\s*=\\s*(.+?)\\s*$`, 'i');
  for (const line of text.split(/\r?\n/, MAGIC_LINES)) {
    const match = pattern.exec(line);
    if (match) return match[1];
  }
  return null;
}

/** The main file named by a "% !TEX root = ..." line near the top, or null. */
export const magicRoot = (text) => magic(text, 'root');

/** The engine named by a "% !TEX program = ..." line, if it is one txted runs; else null. */
export function magicProgram(text) {
  const program = magic(text, '(?:TS-)?program');
  return ENGINES.includes(program) ? program : null;
}

// What says which engine a paper is written for: packages that run Lua, packages that only XeLaTeX has,
// and packages that load fonts by name, which both of them read.
const LUA_PACKAGES = new Set(['luacode', 'luatexja', 'luatexja-fontspec', 'lualatex-math', 'luamplib', 'luatextra']);
const XETEX_PACKAGES = new Set(['xeCJK', 'mathspec', 'xltxtra', 'xunicode']);
const FONT_PACKAGES = new Set(['fontspec', 'unicode-math', 'polyglossia']);

/**
 * The engine a LaTeX text is written for, when what it loads says so; null when any engine reads it.
 * "xelatex" only for what XeLaTeX alone has (xeCJK, a \XeTeX... primitive). "lualatex" when the text runs Lua, and
 * also when it loads fonts by name (fontspec, unicode-math, \setmainfont), which both engines do: LuaLaTeX finds a
 * font by its name wherever it is installed, XeLaTeX only among the fonts of the system, not those of the TeX installation.
 * A paper made by Pandoc loads fonts by name even where it also has a branch for pdfLaTeX:
 * it was not built with pdfLaTeX, and its text may hold characters pdfLaTeX has no glyph for.
 * @returns {'xelatex'|'lualatex'|null}
 */
export function writtenFor(text) {
  const source = withoutComments(text);
  const packages = [...source.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g)].flatMap((match) => match[1].split(',').map((name) => name.trim()));
  const loads = (names) => packages.some((name) => names.has(name));
  if (loads(LUA_PACKAGES) || /\\directlua(?![A-Za-z])/.test(source)) return 'lualatex';
  if (loads(XETEX_PACKAGES) || /\\XeTeX[a-z]/.test(source)) return 'xelatex';
  if (loads(FONT_PACKAGES) || /\\set(?:main|sans|mono|math)font(?![A-Za-z])/.test(source)) return 'lualatex';
  return null;
}

/** Whether this text is a main document (has a \documentclass that is not commented out). */
export const isRootDocument = (text) => /\\documentclass(?![A-Za-z])/.test(withoutComments(text));

/**
 * The main file a subfile names, as written: \documentclass[main.tex]{subfiles}. null for any other text.
 * A subfile builds alone, with the preamble of that file.
 */
export function subfileMain(text) {
  const name = /\\documentclass\s*\[([^\]]*)\]\s*\{subfiles\}/.exec(withoutComments(text))?.[1].trim();
  return name ? withExtension(name, 'tex') : null;
}

/**
 * TeX code, run before the document, that shows commented text in the comment
 * color in the PDF. The document need not define the comment macro, and may.
 * Empty when the comment syntax is not a macro with two arguments.
 * @param {{open: string, mid: string, close: string}} syntax
 * @param {string} color  "#rrggbb"
 */
export function pretexFor(syntax, color) {
  const name = /^\\([A-Za-z]+)\{$/.exec(syntax.open.trim())?.[1];
  if (!name || syntax.mid.trim() !== '}{' || syntax.close.trim() !== '}') return '';
  const rgb = [1, 3, 5].map((at) => (parseInt(color.slice(at, at + 2), 16) / 255).toFixed(3)).join(',');
  // The rule: what builds with the paper's own definition, "#1", builds here.
  // No group around the text: a comment may start in one cell of a table or of an alignment and end in another.
  // The color is switched on, and the one in force before is put back by hand where the comment ends, and once more
  // after each group it ended in without having started there (a formula or a list entered halfway).
  const shown = `\\long\\def\\txted@shown#1{\\global\\let\\txted@before\\current@color\\xdef\\txted@level{\\the\\currentgrouplevel}\\color[rgb]{${rgb}}#1\\txted@restore}` +
    '\\def\\txted@restore{\\let\\current@color\\txted@before\\set@color\\ifnum\\currentgrouplevel>\\txted@level\\relax\\aftergroup\\txted@restore\\fi}';
  // Inside a formula the macro is "#1" itself, reached by expansion alone: anything before the text would stop x^\cmt{2}{...}.
  // Robust, so that a title is written to the table of contents as it stands; for the bookmarks of the PDF it is "#1" again.
  const macro = `\\DeclareRobustCommand{\\${name}}[2]{\\ifmmode\\expandafter\\@firstoftwo\\else\\expandafter\\@secondoftwo\\fi{#1}{\\txted@shown{#1}}}`;
  return `\\makeatletter${shown}\\AtBeginDocument{\\providecommand{\\${name}}[2]{#1}\\ifdefined\\color${macro}\\fi` +
    `\\ifdefined\\pdfstringdefDisableCommands\\pdfstringdefDisableCommands{\\def\\${name}#1#2{#1}}\\fi}\\makeatother` +
    // Load a color package at the end of the preamble, where the document's own choice is already made.
    '\\ifdefined\\AddToHook\\AddToHook{begindocument/before}{\\RequirePackage{xcolor}}\\fi';
}
