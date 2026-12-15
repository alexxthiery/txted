// LaTeX builds for the preview: runs latexmk on the main document of a file,
// keeps every build file under the state folder, reports the errors, and
// answers lookups between a source line and a place in the PDF (synctex).
// Node built-ins only. Text rules are in src/text/ (texproject.js, texlog.js, synctex.js).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { findProject } from './texroot.js';
import { commentSyntaxes, commentSpans } from './texpaper.js';
import { loadConfig } from './config.js';
import { magicProgram, writtenFor, pretexFor } from '../src/text/texproject.js';
import { parseLog, changedSources } from '../src/text/texlog.js';
import { parseViewLines, typesetLines, parseEdit } from '../src/text/synctex.js';

// Where TeX is usually installed. A server started from Finder has a bare PATH.
const TEX_FOLDERS = ['/Library/TeX/texbin', '/usr/local/bin', '/opt/homebrew/bin', '/usr/bin'];
const ENGINE_FLAG = { pdflatex: '-pdf', xelatex: '-pdfxe', lualatex: '-pdflua' };
const BUILD_TIMEOUT_MS = 120_000;
const LOOKUP_TIMEOUT_MS = 5_000;
const LOOKUPS_AT_ONCE = 8; // synctex processes running together
const MAX_OUTPUT_CHARS = 200_000;

/** The folders searched for TeX programs: the user's PATH, then the usual places. */
export function searchPath(env = process.env) {
  return [...new Set([...(env.PATH ?? '').split(':').filter(Boolean), ...TEX_FOLDERS])].join(':');
}

/** Absolute path of the program `name` in the folders of `folders` ("a:b:c"), or null. */
export function findTool(name, folders) {
  for (const folder of folders.split(':')) {
    const candidate = path.join(folder, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // not in this folder, or not runnable: try the next one
    }
  }
  return null;
}

/** Run a program without a shell. Resolves with its exit code and output; a run over `timeoutMs` is killed. */
function runProcess(command, args, { cwd, env, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let timedOut = false;
    const keep = (chunk) => { if (stdout.length < MAX_OUTPUT_CHARS) stdout += chunk; };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, timedOut }); });
  });
}

/** Folder that holds the build files (.aux, .log, .pdf, ...) of the main document `root`. */
export function buildFolder(home, root) {
  return path.join(home, 'build', crypto.createHash('sha256').update(root).digest('hex').slice(0, 16));
}

/**
 * The engine a paper is typeset with: the one its main file names ("% !TEX program = ..."), else the one
 * its files are written for (see writtenFor: the preamble may be a file of its own), else pdfLaTeX.
 * @param {{root: string, files: Iterable<string>}} project  see findProject
 */
function engineOf(project) {
  const named = magicProgram(fs.readFileSync(project.root, 'utf8'));
  if (named) return named;
  // Read as one text: what only XeLaTeX has, in one file, must outweigh fonts by name in another.
  const texts = [...project.files].filter((file) => file.endsWith('.tex') && fs.existsSync(file)).map((file) => fs.readFileSync(file, 'utf8'));
  return writtenFor(texts.join('\n')) ?? 'pdflatex';
}

const mtimeOrNull = (file) => (fs.existsSync(file) ? fs.statSync(file).mtimeMs : null);
const textOrEmpty = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
const stemOf = (root) => path.basename(root).replace(/\.tex$/, '');
const lastLines = (text, count) => text.split(/\r?\n/).filter((line) => line.trim()).slice(-count).join('\n');

/**
 * @param {object} options
 * @param {string} options.home  state directory; builds go to <home>/build/
 * @param {object} options.log   logger from createLogger
 * @param {Function} [options.run]    process runner, replaceable in tests
 * @param {Function} [options.tools]  (name, folders) => path of a program or null, replaceable in tests
 */
export function createLatex({ home, log, run = runProcess, tools = findTool }) {
  const queues = new Map(); // main file -> {running, waiting}: builds in progress
  const turns = new Map(); // main file -> its last latexmk run, finished or not
  const forced = new Set(); // "document, .aux of another": pairs for which a full run was asked already

  /** Paths that belong to the main document of `filePath`. */
  function placesOf(filePath) {
    const project = findProject(filePath);
    const folder = buildFolder(home, project.root);
    const stem = stemOf(project.root);
    return { project, folder, rootDir: path.dirname(project.root), pdf: path.join(folder, `${stem}.pdf`), logFile: path.join(folder, `${stem}.log`) };
  }

  /** One latexmk run on a main document, with what it needs in place. `fresh`: from nothing, see build. */
  function runLatexmk({ project, folder, rootDir }, latexmk, folders, fresh) {
    const { root } = project;
    // Here and not earlier: this is the document's turn, no other run is writing in the folder.
    if (fresh) fs.rmSync(folder, { recursive: true, force: true });
    fs.mkdirSync(folder, { recursive: true });
    // TeX writes an .aux file per \include, in the same sub-folder, and does not create folders.
    for (const sub of project.auxFolders) fs.mkdirSync(path.join(folder, sub), { recursive: true });

    // A latexmkrc that sets the output mode is the project's own choice of engine.
    const ownSetup = ['latexmkrc', '.latexmkrc'].some((name) => {
      const file = path.join(rootDir, name);
      return fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('$pdf_mode');
    });
    const config = loadConfig(home);
    // Each file of the paper may write its comments in its own syntax.
    const pretex = commentSyntaxes(project.files, config.syntax.tex).map((syntax) => pretexFor(syntax, config.color)).join('');
    // The labels of other documents (\externaldocument) are in their build folders: TeX is told to look there.
    const others = project.externals.map((file) => buildFolder(home, file));
    // latexmk does not notice that an .aux file it once missed can now be found, and answers "nothing to do".
    const read = textOrEmpty(path.join(folder, `${stemOf(root)}.fls`));
    const news = project.externals.map((file, index) => path.join(others[index], `${stemOf(file)}.aux`))
      .filter((aux) => fs.existsSync(aux) && !read.includes(aux) && !forced.has(`${root}\n${aux}`));
    for (const aux of news) forced.add(`${root}\n${aux}`);
    const args = [
      ...(ownSetup ? [] : [ENGINE_FLAG[engineOf(project)]]),
      ...(news.length ? ['-g'] : []),
      '-synctex=1', '-interaction=nonstopmode', '-file-line-error', `-outdir=${folder}`,
      ...(pretex ? [`-usepretex=${pretex}`] : []),
      path.basename(root),
    ];
    // max_print_line: TeX wraps log lines at 79 characters otherwise, cutting file names in two.
    const env = { ...process.env, PATH: folders, max_print_line: '10000' };
    if (others.length) env.TEXINPUTS = [...others, process.env.TEXINPUTS ?? ''].join(':'); // ends with what was searched before
    return run(latexmk, args, { cwd: rootDir, env, timeoutMs: BUILD_TIMEOUT_MS });
  }

  /**
   * Typeset a main document, after any run on it that is under way: it may be asked for itself and
   * for a document that reads its labels at once, and two runs in one folder corrupt each other's files.
   */
  function typeset(places, latexmk, folders, fresh = false) {
    const { root } = places.project;
    const turn = (turns.get(root) ?? Promise.resolve()).then(() => runLatexmk(places, latexmk, folders, fresh));
    turns.set(root, turn.catch(() => {}));
    return turn;
  }

  async function compile(places, fresh) {
    const { project, rootDir, pdf, logFile } = places;
    const { root } = project;
    const folders = searchPath();
    const latexmk = tools('latexmk', folders);
    if (!latexmk) {
      return { root, ok: false, errors: [], changed: [], pdf: mtimeOrNull(pdf), ms: 0, problem: 'latexmk was not found. The LaTeX preview needs a TeX installation (TeX Live or MacTeX).' };
    }
    const started = Date.now();
    // The documents whose labels this one reads come first. Only they: what they read in turn is their own matter.
    const unbuilt = [];
    for (const other of project.externals) {
      const outcome = await typeset(placesOf(other), latexmk, folders);
      if (outcome.code !== 0 || outcome.timedOut) unbuilt.push(path.basename(other));
    }
    const { code, stdout, timedOut } = await typeset(places, latexmk, folders, fresh);
    const ms = Date.now() - started;

    const errors = timedOut || !fs.existsSync(logFile) ? [] :
      parseLog(fs.readFileSync(logFile, 'utf8')).map((error) => ({ ...error, file: path.resolve(rootDir, error.file) }));
    const result = { root, ok: code === 0, errors, changed: changedSources(stdout), pdf: mtimeOrNull(pdf), ms };
    if (timedOut) result.problem = `the build took longer than ${BUILD_TIMEOUT_MS / 1000} s and was stopped`;
    else if (code !== 0 && errors.length === 0) result.problem = `the build failed. latexmk said:\n${lastLines(stdout, 6)}`;
    else if (unbuilt.length) result.problem = `${unbuilt.join(', ')} did not build: references into ${unbuilt.length === 1 ? 'it' : 'them'} may show as "??". Open ${unbuilt.length === 1 ? 'it' : 'them'} to see why.`;
    log.info('latex-build', { root, ok: result.ok, errors: errors.length, ms, fresh });
    return result;
  }

  /**
   * Build the main document of `filePath` from the files on disk.
   * One build at a time per document; requests made during a build share the next one.
   * `fresh`: from nothing. The build files of the document (its folder under the state folder, the PDF with it)
   * are removed first: one that an earlier run left broken is otherwise read again by every later run.
   * @param {string} filePath
   * @param {{fresh?: boolean}} [options]
   * @returns {Promise<{root: string, ok: boolean, errors: object[], changed: string[], pdf: number|null, ms: number, problem?: string}>}
   *   `changed`: the source files whose change caused this build (empty when nothing had to be built);
   *   `pdf`: version (modification time) of the PDF now available, or null if there is none;
   *   `problem`: a failure that is not an error in the document.
   */
  function build(filePath, { fresh = false } = {}) {
    const places = placesOf(filePath);
    const queue = queues.get(places.project.root) ?? { running: null, waiting: null, fresh: false };
    queues.set(places.project.root, queue);
    queue.fresh ||= fresh; // whoever shares the next build gets it from nothing as well
    const launch = () => {
      const clean = queue.fresh;
      queue.fresh = false;
      queue.running = compile(placesOf(filePath), clean).finally(() => { queue.running = null; });
      return queue.running;
    };
    if (!queue.running && !queue.waiting) return launch();
    queue.waiting ??= (queue.running ?? Promise.resolve()).catch(() => {}).then(() => { queue.waiting = null; return launch(); });
    return queue.waiting;
  }

  /** The built PDF of the main document of `filePath` (it may not exist yet). */
  const pdfFile = (filePath) => placesOf(filePath).pdf;

  async function lookup(places, args) {
    const synctex = tools('synctex', searchPath());
    if (!synctex || !fs.existsSync(places.pdf)) return null;
    return (await run(synctex, args, { cwd: places.rootDir, env: process.env, timeoutMs: LOOKUP_TIMEOUT_MS })).stdout;
  }

  const located = new Map(); // PDF file -> {version, known: Map(line and file -> its typeset lines), spans: see commentSpans}

  /**
   * Where source lines are in the PDF: one answer per `{file, line}` (line 1-based), in the order asked.
   * With `to`, the item is a stretch of lines, the text of a comment: its answer also has `lines`, every
   * typeset line the stretch is on, the first of which is the place itself.
   * A line is looked up once per build of the PDF, a few lookups at a time.
   * @param {string} filePath  a file of the document
   * @param {{file: string, line: number, to?: number}[]} wanted
   * @returns {Promise<({page: number, x: number, y: number, width: number, height: number, lines?: object[]} | null)[]>}
   *   null for a line that is not in the PDF, and for all of them when nothing was built
   */
  async function places(filePath, wanted) {
    const at = placesOf(filePath);
    const version = mtimeOrNull(at.pdf);
    const synctex = tools('synctex', searchPath());
    if (version === null || !synctex) return wanted.map(() => null);
    if (located.get(at.pdf)?.version !== version) located.set(at.pdf, { version, known: new Map(), spans: null }); // built anew: every line may have moved
    const found = located.get(at.pdf);
    const { known } = found;
    found.spans ??= commentSpans(home, filePath);
    // A line inside a comment that was built is recorded under the last line of that comment (see commentSpans).
    const recorded = (file, line) => found.spans.get(file)?.find((span) => line >= span.first && line <= span.last)?.last ?? line;
    // Named relative to the folder TeX ran in: that is how the names were recorded.
    const keysOf = ({ file, line, to = line }) => [...new Set(Array.from({ length: to - line + 1 }, (_, i) => `${recorded(file, line + i)}:0:${path.relative(at.rootDir, file)}`))];
    const missing = [...new Set(wanted.flatMap(keysOf))].filter((key) => !known.has(key));
    let next = 0;
    const worker = async () => {
      while (next < missing.length) {
        const key = missing[next++];
        const { stdout, timedOut } = await run(synctex, ['view', '-i', key, '-o', at.pdf], { cwd: at.rootDir, env: process.env, timeoutMs: LOOKUP_TIMEOUT_MS });
        if (!timedOut) known.set(key, parseViewLines(stdout)); // cut short is not an answer: the line is asked again next time
      }
    };
    await Promise.all(Array.from({ length: Math.min(LOOKUPS_AT_ONCE, missing.length) }, worker));
    return wanted.map((item) => {
      const lines = typesetLines(keysOf(item).flatMap((key) => known.get(key) ?? [])); // two source lines may share a typeset line
      if (lines.length === 0) return null;
      if (item.to === undefined) return lines[0];
      lines.sort((a, b) => a.page - b.page || a.y - b.y); // synctex lists the lines of a paragraph in no order
      return { ...lines[0], lines };
    });
  }

  /** Where one source line (1-based) is in the PDF, or null when unknown. */
  const toPdf = async (filePath, line) => (await places(filePath, [{ file: filePath, line }]))[0];

  /**
   * Which source line a place in the PDF comes from, or null when it is not a file of the paper:
   * one the paper names, or any file under its folder that TeX did not write itself.
   * A file of the TeX installation is not one, and synctex does answer with those.
   * @returns {Promise<{file: string, line: number} | null>}
   */
  async function toSource(filePath, page, x, y) {
    const places = placesOf(filePath);
    const output = await lookup(places, ['edit', '-o', `${page}:${x}:${y}:${places.pdf}`]);
    const found = output === null ? null : parseEdit(output);
    if (!found || !fs.existsSync(found.file)) return null;
    // TeX recorded the folder with links resolved; answer in the spelling the editor uses.
    const relative = path.relative(fs.realpathSync(places.rootDir), fs.realpathSync(found.file));
    const file = path.join(places.rootDir, relative);
    const generated = fs.realpathSync(found.file).startsWith(fs.realpathSync(places.folder) + path.sep);
    const ofThePaper = places.project.files.has(file) || !relative.startsWith('..');
    return generated || !ofThePaper ? null : { file, line: found.line };
  }

  return { build, pdfFile, toPdf, places, toSource };
}
