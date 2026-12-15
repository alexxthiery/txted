// LaTeX previewer: shows the PDF that the server builds from the saved files,
// lists the build's errors, and moves between source lines and places in the
// PDF (the server asks SyncTeX). Drawing the pages is pdfpages.js.
// It offers the previewer functions listed in mdview.js, with two differences
// that preview.js knows about:
//   followsDisk     the PDF shows the files on disk, not the text being typed;
//                   changedOnDisk() says they changed, update() then rebuilds
//   positionAt      answers later (a promise), and may name another file of the
//                   project: {file, line, column}

import { api } from '../logic/api.js';
import { el } from './dom.js';
import { lineMap } from '../text/textdiff.js';
import { createPdfPages } from './pdfpages.js';
import { noteIndexAt } from './pdfnotes.js';
import { createPaperNotes } from './papernotes.js';

const REVEAL_DELAY_MS = 120; // a held arrow key passes over many lines: each would be a lookup
const BADGE_DELAY_MS = 300; // a build faster than this shows no "Building"
const PROGRESS_EVERY_MS = 250;
const DONE_SHOWN_MS = 4000;

/**
 * @param {HTMLElement} container  the scrollable preview pane
 * @param {object} context
 * @param {string} context.path  the open document
 * @param {() => {saved: import('@codemirror/state').Text, current: import('@codemirror/state').Text}} context.getDocs
 *   the text on disk and the text in the editor, to correct line numbers while there are unsaved edits
 * @param {(file: string, line: number, options?: {edit: boolean}) => void} context.jump
 *   go to a 0-based line of a file of the project; with `edit`, open the comment found there for editing
 * @param {() => {index: number, line: number, lastLine: number, text: string, body: string}[]} context.getComments
 *   the comments of the open file as they are in the editor (lines 0-based: where the text starts, where the comment ends)
 */
export function createTexView(container, { path, getDocs, jump, getComments }) {
  container.classList.add('pdf');
  const pdf = createPdfPages(container);
  const badge = el('span', { className: 'pdf-badge', hidden: true });
  const status = el('div', { className: 'pdf-status', hidden: true });
  const waiting = el('div', { className: 'pdf-waiting' }); // fills the pane while there is no PDF yet
  // The comments of the paper, beside the pages (papernotes.js).
  const notes = createPaperNotes({
    container, pdf, path, getComments,
    toSavedLine: (line) => lines().toOld(line),
    onOther: (file, line) => jump(file, line, { edit: true }),
  });
  // A build file that an earlier run left broken keeps a paper failing, save after save: the way out.
  const rebuild = el('button', {
    className: 'pdf-rebuild',
    textContent: 'Rebuild',
    title: 'Build the PDF again from nothing, from the saved files.\nFor errors that stay although the source is right.',
    onmousedown: (event) => event.preventDefault(), // the cursor stays in the source
    onclick: () => { fresh = true; build(); },
  });
  container.replaceChildren(el('div', { className: 'pdf-tools' }, badge, pdf.backControl, rebuild, notes.toggle, pdf.zoomControl), status, waiting, pdf.pages);

  let version = null; // which build of the PDF is on screen
  let stale = true; // the files changed since the last build was asked for
  let fresh = false; // the next build is to start from nothing (the Rebuild button)
  let building = false;
  let wanted = null; // {line, scroll}: the source line to mark, once possible
  let revealTimer = null;
  let badgeTimer = null;
  let progressTimer = null;


  // Lines: the PDF and the errors of a build know a saved text, the editor may hold later edits.
  // toOld leads from the text in the editor to `from`, toNew back.
  let mapped = null;
  function linesFrom(from) {
    const { current } = getDocs();
    if (mapped?.from !== from || mapped?.current !== current) {
      const same = { toNew: (line) => line, toOld: (line) => line };
      mapped = { from, current, map: from.eq(current) ? same : lineMap(from.toString(), current.toString()) };
    }
    return mapped.map;
  }
  // The PDF on screen was built from the text saved when its build was asked for. That is not always the
  // saved text of now: between a save and the new PDF, and while a build fails, it is an older one.
  let built = null;
  function lines() {
    return linesFrom(built ?? getDocs().saved);
  }

  function showBadge(text, className = '') {
    clearTimeout(badgeTimer);
    badge.textContent = text;
    badge.className = `pdf-badge ${className}`.trim();
    badge.hidden = !text;
  }

  /** Errors of the build, each one a button that goes to its line. Returns how many there are. */
  function showResult({ root, errors, problem, pdf: built }) {
    const folder = root.slice(0, root.lastIndexOf('/') + 1);
    const rows = errors.map((error) => el('button', {
      className: 'pdf-error',
      title: 'Go to this line',
      onclick: () => jump(error.file, error.file === path ? linesFrom(getDocs().saved).toNew(error.line - 1) : error.line - 1), // an error is in the file on disk, built or not
    },
    el('span', { className: 'pdf-error-place', textContent: `${error.file.startsWith(folder) ? error.file.slice(folder.length) : error.file}:${error.line}` }),
    el('span', { textContent: error.message }),
    el('code', { textContent: error.context })));
    const heading = errors.length ? `${errors.length} ${errors.length === 1 ? 'error' : 'errors'} in the LaTeX source` : '';
    const note = problem ?? (built === null && !errors.length ? 'The build produced no PDF.' : '');
    status.replaceChildren(...(heading ? [el('strong', { textContent: heading })] : []), ...rows, ...(note ? [el('pre', { textContent: note })] : []));
    status.hidden = !heading && !note;
    return errors.length;
  }

  /** Why a build ran, in a few words: the PDF follows the files on disk, whoever changes them. */
  function whyBuilt(changed) {
    if (changed.length === 0) return '';
    const name = changed[0].slice(changed[0].lastIndexOf('/') + 1);
    return changed.length === 1 ? `: ${name} changed` : `: ${name} and ${changed.length - 1} more changed`;
  }

  /** Show the PDF `newVersion`, which was built from the saved text `from`. */
  async function load(newVersion, from) {
    const response = await fetch(`/api/latex/pdf?${new URLSearchParams({ path, v: newVersion })}`);
    if (!response.ok) throw new Error((await response.json()).error);
    await pdf.show(await response.arrayBuffer());
    version = newVersion;
    // A save that added or removed lines gave the comments other line numbers: their notes are carried over, not dropped.
    const moved = built && !built.eq(from) ? lineMap(built.toString(), from.toString()).toNew : null;
    built = from;
    notes.pdfChanged(moved);
  }

  async function build() {
    if (building) { stale = true; return; }
    building = true;
    stale = false;
    // A long paper takes seconds, the first build several passes: show that it is under way, and for how long.
    const began = Date.now();
    progressTimer = setInterval(() => {
      const elapsed = Date.now() - began;
      if (elapsed < BADGE_DELAY_MS) return;
      const seconds = elapsed >= 1000 ? `, ${Math.floor(elapsed / 1000)} s` : '';
      if (pdf.hasDocument()) showBadge(`Building${seconds}`);
      else waiting.textContent = `Building the PDF${seconds}\nThe first build of a document is the longest.`;
    }, PROGRESS_EVERY_MS);
    try {
      const from = getDocs().saved; // what is on disk now: a save during the build asks for another one
      const clean = fresh;
      fresh = false;
      const result = await api('POST', '/api/latex/build', clean ? { path, fresh: 1 } : { path });
      clearInterval(progressTimer);
      const failed = showResult(result);
      if (result.pdf !== null && result.pdf !== version) {
        const first = !pdf.hasDocument();
        await load(result.pdf, from);
        // The mark moves to the line's new place. The pane only scrolls for the first PDF:
        // after a rebuild the reader is where they chose to be.
        if (wanted) revealNow(first);
        showBadge(failed ? '' : `Built in ${(result.ms / 1000).toFixed(1)} s${whyBuilt(result.changed)}`, 'done');
        badge.title = result.changed.length ? `Changed on disk:\n${result.changed.join('\n')}` : '';
        badgeTimer = setTimeout(() => showBadge(''), DONE_SHOWN_MS);
      } else {
        showBadge('');
      }
    } catch (error) {
      // No main document found, server not reachable, PDF unreadable: say it where the PDF would be.
      showBadge('');
      status.replaceChildren(el('pre', { textContent: error.message }));
      status.hidden = false;
    } finally {
      clearInterval(progressTimer);
      waiting.textContent = '';
      building = false;
      if (stale) build();
    }
  }

  // Another file of the project may have been saved in another tab, or by an agent.
  window.addEventListener('focus', () => { if (container.offsetParent !== null) build(); });

  async function positionAt(event) {
    const point = pdf.pointAt(event);
    if (!point) return null;
    let source;
    try {
      ({ source } = await api('GET', '/api/latex/to-source', { path, page: point.page, x: point.x.toFixed(2), y: point.y.toFixed(2) }));
    } catch {
      return null; // the build's own message says what is wrong
    }
    if (!source) return null;
    if (source.file !== path) return { file: source.file, line: source.line - 1, column: 0 };
    return { line: lines().toNew(source.line - 1), column: 0 };
  }

  async function revealNow(scroll = true) {
    const request = wanted;
    if (!pdf.hasDocument() || !request) return;
    let place;
    try {
      ({ place } = await api('GET', '/api/latex/to-pdf', { path, line: lines().toOld(request.line) + 1 }));
    } catch {
      return;
    }
    if (request !== wanted || !place) return; // the cursor moved on, or the line is not in the PDF
    pdf.markPlace(place, scroll ? request.scroll : null);
  }

  function reveal(line, scroll = 'center') {
    wanted = { line, scroll };
    // A move after a pause is shown at once. While the cursor keeps moving, only the line it stops on is looked up.
    const moving = revealTimer !== null;
    clearTimeout(revealTimer);
    revealTimer = setTimeout(() => { revealTimer = null; if (moving) revealNow(); }, REVEAL_DELAY_MS);
    if (!moving) revealNow();
  }

  return {
    followsDisk: true,
    changedOnDisk() { stale = true; },
    update() { if (stale) build(); },
    positionAt,
    commentAt: noteIndexAt,
    /** A comment of the open file was added, changed or removed. */
    commentsChanged: notes.commentsChanged,
    reveal,
    topLine: () => null,
    scrollToLine: (line) => reveal(line, 'start'),
  };
}
