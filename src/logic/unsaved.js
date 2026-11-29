// Keeping unsaved text safe: it is stored on the server as a draft shortly
// after each edit, offered back when the document is opened again, and moved
// to history when the user throws it away. The document itself is only ever
// written by an explicit save (disk.js).
//
// Page logic with injected I/O (`io`, see disk.js); tested through disk.test.js.

const DRAFT_DELAY_MS = 800; // a pause in typing, not every keystroke
const KEEPALIVE_MAX_BYTES = 60_000; // browsers refuse a request that must outlive the page above 64 kB

/**
 * @param {object} options
 * @param {{state: object, dispatch: Function}} options.view
 * @param {object} options.file       the disk facts of disk.js: path, baseMtimeMs, savedDoc
 * @param {object} options.io         api, banners, later
 * @param {(text: string) => void} options.replaceText
 * @param {() => void} options.onChange  called when the saved / unsaved state changed
 */
export function createDraftKeeper({ view, file, io, replaceText, onChange }) {
  let storedDoc = null; // the editor text the server holds as a draft, when onServer
  let onServer = false;
  let undecided = false; // an older draft is waiting for the user's choice (see offer)
  let cancelTimer = null;

  const query = (extra = {}) => ({ path: file.path, ...extra });
  const isDirty = () => !view.state.doc.eq(file.savedDoc);

  /** True when closing or leaving the page now would lose nothing. */
  const safe = () => !isDirty() || (onServer && storedDoc === view.state.doc);

  /** Throw the draft away for good. The server moves its text to history first. */
  async function discard() {
    if (onServer) await io.api('DELETE', '/api/draft', query({ discard: 1 }));
    onServer = false;
    undecided = false;
  }

  /**
   * Bring the draft on the server in line with the editor: store, replace or remove it.
   * `leaving`: the page is being closed, reloaded or hidden; the request must not die with it.
   */
  async function flush({ leaving = false } = {}) {
    cancelTimer?.();
    cancelTimer = null;
    const doc = view.state.doc;
    try {
      if (!doc.eq(file.savedDoc)) {
        if (onServer && storedDoc === doc) return;
        if (undecided) { // the user typed on without choosing: the older draft must not be overwritten
          await discard();
          io.showBanner('draft', 'info', 'The earlier unsaved changes were moved to History.', [{ label: 'Dismiss', run: () => io.clearBanner('draft') }]);
        }
        const content = doc.toString();
        // Safari drops an ordinary request when the page goes away; one that is too large to outlive it would be refused instead.
        const keepalive = leaving && new TextEncoder().encode(content).length <= KEEPALIVE_MAX_BYTES;
        await io.api('PUT', '/api/draft', query(), { content, baseMtimeMs: file.baseMtimeMs }, { keepalive });
        storedDoc = doc;
        onServer = true;
      } else if (onServer && !undecided) {
        await io.api('DELETE', '/api/draft', query()); // nothing is unsaved any more
        onServer = false;
      }
      io.clearBanner('draft-failed');
    } catch (error) {
      io.showBanner('draft-failed', 'error', `Unsaved changes could not be kept as a draft: ${error.message}`);
    }
  }

  /** The document changed: store a draft after a short pause. */
  function documentChanged() {
    cancelTimer?.();
    cancelTimer = io.later(flush, DRAFT_DELAY_MS);
  }

  /** The document was saved (the server removed the draft) or replaced by the disk version. */
  function settled() {
    onServer = false;
    undecided = false;
    io.clearBanner('draft');
  }

  /** Remove the draft without keeping it: its text has just been written elsewhere (save as). */
  async function drop() {
    if (onServer) await io.api('DELETE', '/api/draft', query());
    onServer = false;
  }

  /** On opening: put a draft left by an earlier session back, or ask when the file has moved on. */
  function offer(draft, disk) {
    if (!draft) return;
    onServer = true;
    const when = new Date(draft.savedAt).toLocaleString();
    const use = () => {
      replaceText(draft.content);
      storedDoc = view.state.doc;
      undecided = false;
    };
    const done = () => { io.clearBanner('draft'); onChange(); };

    if (draft.content === disk.content) {
      cancelTimer = io.later(flush, 0); // nothing unsaved in it: remove it quietly
    } else if (draft.baseMtimeMs === disk.mtimeMs) {
      use();
      io.showBanner('draft', 'info', `Unsaved changes from ${when} were restored.`, [
        { label: 'Discard them', run: async () => { replaceText(file.savedDoc.toString()); await discard(); done(); } },
        { label: 'Dismiss', run: () => io.clearBanner('draft') },
      ]);
    } else {
      undecided = true;
      io.showBanner('draft', 'warning', `You have unsaved changes from ${when}, but the file has changed on disk since.`, [
        { label: 'Use my unsaved version', run: () => { use(); done(); } },
        { label: 'Keep the disk version', run: async () => { await discard(); done(); } },
      ]);
    }
  }

  return { safe, flush, discard, documentChanged, settled, drop, offer };
}
