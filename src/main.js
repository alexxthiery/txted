// Page entry: loads the document named in ?path=, builds the editor, the
// toolbar and the side panels, and wires them together.
// Saving and disk changes live in disk.js; comments in decorations.js and commands.js.

import './styles/index.css';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { api } from './logic/api.js';
import { showError, showBanner, clearBanner } from './ui/banners.js';
import { commentExtension, commentField, setSettings } from './state/decorations.js';
import { commentCommands, commentCommand, commentOnChosen, editComment, toggleRaw, findAndReplace } from './ui/commands.js';
import { declareSyntax } from './state/edits.js';
import { sameSyntax } from './text/filesyntax.js';
import { createDiskSync } from './logic/disk.js';
import { browserIo } from './ui/browserio.js';
import { createEditor } from './ui/editor.js';
import { toolbarGroup, toolbarButton, showFileState } from './ui/toolbar.js';
import { createPanels } from './ui/panels.js';
import { createPreviewPane, LAYOUTS } from './ui/preview.js';
import { createMarkdownView } from './ui/mdview.js';
import { createTexView } from './ui/texview.js';
import { createSidebar } from './ui/sidebar.js';
import { resizablePanel } from './ui/resize.js';
import { createThemeSwitch, pickTheme } from './ui/theme.js';

// File types that have a rendered preview. Each entry builds a previewer
// (see mdview.js for the functions it must offer).
const previewers = {
  md: (container, getSyntax, context) => createMarkdownView(container, getSyntax, context),
  tex: (container, getSyntax, context) => createTexView(container, context),
};
const LAYOUT_BUTTONS = {
  source: ['Source', 'Show the source only'],
  split: ['Split', 'Source and rendered preview side by side'],
  preview: ['Preview', 'Show the rendered preview only, for reading'],
};

async function start() {
  const filePath = new URLSearchParams(location.search).get('path');
  if (!filePath) throw new Error('No file given. Open files from a terminal with: txted <file>');

  const [configResponse, loaded] = await Promise.all([
    api('GET', '/api/config'),
    api('GET', '/api/file', { path: filePath }),
  ]);
  let config = configResponse.config; // replaced when the settings panel saves

  /** Comment syntax of this machine for this file's type, that of the file's paper and what that paper defines, and comment color, from the current config. */
  const commentSettings = () => ({ syntax: config.syntax[loaded.type], color: config.color, type: loaded.type, paper: loaded.paperSyntax, defined: loaded.paperCommands });
  /** The syntax this file is read and written with: its own when it says so (see text/filesyntax.js). */
  const fileSyntax = () => view.state.field(commentField).syntax;
  /** A syntax line that cannot be read stops comments from being written: say so until it is corrected. */
  function showSyntaxProblem(problem) {
    if (problem) showBanner('syntax-line', 'warning', `${problem} Until it is corrected or removed, comments cannot be added to this file.`);
    else clearBanner('syntax-line');
  }
  /** Settings that are pure styling reach the stylesheet as variables. */
  function showAppearance() {
    const { style } = document.documentElement;
    style.setProperty('--cmt', config.color);
    style.setProperty('--source-width', `${config.lineWidth.source}ch`);
    style.setProperty('--preview-width', `${config.lineWidth.preview}ch`);
  }
  showAppearance();

  const fileGroup = toolbarGroup();
  const commentGroup = toolbarGroup();
  const layoutGroup = toolbarGroup('segmented'); // stays empty for file types without a preview
  const panelGroup = toolbarGroup();
  toolbarButton(fileGroup, 'Save', 'Write the text to this file (Mod-s)', () => disk.save());
  toolbarButton(fileGroup, 'Save as', 'Write the text to another file and continue there (Mod-Shift-s)', () => disk.saveAs());
  toolbarButton(commentGroup, 'Find', 'Find and replace in the source (Mod-f)', () => {
    if (document.body.dataset.layout === 'preview') preview.setLayout('split'); // the bar is part of the source pane
    findAndReplace(view);
  });
  toolbarButton(commentGroup, 'Comment', `Comment on the selection (${config.keys.comment})`, () => commentInPreview() || commentCommand(view));
  const rawButton = toolbarButton(commentGroup, 'Markup', `Show comments exactly as written in the file (${config.keys.toggleRaw})`, () => toggleRaw(view));

  let preview = null; // set below, once the editor exists
  let ready = false; // true once every part below exists

  /** Comment on the text selected in the preview; false when none is, and the comment is for the source. */
  function commentInPreview() {
    const chosen = preview?.selected();
    if (chosen) commentOnChosen(view, chosen);
    return Boolean(chosen);
  }
  const { view, setTheme } = createEditor({
    parent: document.getElementById('editor'),
    doc: loaded.content,
    type: loaded.type,
    theme: pickTheme(localStorage.getItem('txted.theme'), window.matchMedia('(prefers-color-scheme: dark)').matches),
    bindings: [
      { key: 'Mod-s', preventDefault: true, run: () => { disk.save(); return true; } },
      { key: 'Mod-Shift-s', preventDefault: true, run: () => { disk.saveAs(); return true; } },
    ],
    extensions: [
      commentExtension(commentSettings()),
      commentCommands(config.keys, commentInPreview),
      EditorView.updateListener.of((update) => {
        if (!ready) return; // a draft is being restored while the page is still being put together
        if (update.docChanged) {
          showState();
          disk.documentChanged();
          preview?.documentChanged();
          sidebar.documentChanged();
        } else if (update.selectionSet) {
          preview?.cursorMoved();
          sidebar.cursorMoved();
        }
        const before = update.startState.field(commentField);
        const after = update.state.field(commentField);
        rawButton.classList.toggle('active', after.raw);
        if (after.comments !== before.comments || after.settings !== before.settings) {
          panels.refresh('comments');
          panels.refresh('settings');
          preview?.commentsChanged();
        }
        if (after.problem !== before.problem) showSyntaxProblem(after.problem);
      }),
    ],
  });

  let diskVersion = loaded.mtimeMs;
  const disk = createDiskSync({
    view,
    loaded,
    io: browserIo,
    onChange() {
      showState();
      panels.refresh('history');
      if (file.baseMtimeMs !== diskVersion) { // saved or reloaded, not merely a draft kept
        diskVersion = file.baseMtimeMs;
        preview?.fileChanged();
      }
    },
  });
  const { file } = disk;
  const showState = () => showFileState({ path: file.path, dirty: disk.isDirty(), isNew: file.baseMtimeMs === null });

  /**
   * Put the cursor on a line (0-based) of this file, or open another file of the project there.
   * With `edit`, the comment that starts on that line is opened for editing.
   */
  async function goTo(target, line, { edit = false } = {}) {
    if (target !== file.path) {
      // As in the file tree: unsaved text is kept as a draft and restored on return.
      if (!(await disk.leave()) && !window.confirm('Your unsaved changes could not be kept as a draft. Open the other file anyway?')) return;
      return location.assign(`/?${new URLSearchParams({ path: target, line: String(line + 1), ...(edit ? { edit: '1' } : {}) })}`);
    }
    const anchor = view.state.doc.line(Math.min(line + 1, view.state.doc.lines)).from;
    view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) });
    view.focus();
    const comment = edit && view.state.field(commentField).comments.find((entry) => view.state.doc.lineAt(entry.textFrom).number - 1 === line);
    if (comment) editComment(view, comment);
  }

  // Rendered preview, for the file types that have one.
  if (previewers[loaded.type]) {
    const container = document.getElementById('preview');
    const layoutButtons = Object.fromEntries(LAYOUTS.map((layout) =>
      [layout, toolbarButton(layoutGroup, ...LAYOUT_BUTTONS[layout], () => preview.setLayout(layout))]));
    preview = createPreviewPane({
      view,
      container,
      divider: document.getElementById('divider'),
      previewer: previewers[loaded.type](container, fileSyntax, {
        path: file.path,
        getDocs: () => ({ saved: file.savedDoc, current: view.state.doc }),
        jump: goTo,
        getComments: () => view.state.field(commentField).comments.map((comment, index) => (
          { index, line: view.state.doc.lineAt(comment.textFrom).number - 1, lastLine: view.state.doc.lineAt(comment.to).number - 1, text: comment.text, body: comment.body })),
      }),
      onOtherFile: goTo,
      onComment(index, anchor) {
        const comment = view.state.field(commentField).comments[index];
        if (comment) editComment(view, comment, anchor);
      },
      onChosen: commentInPreview,
      onLayout(layout) {
        for (const [name, button] of Object.entries(layoutButtons)) button.classList.toggle('active', name === layout);
      },
    });
  }

  // Text selected in the preview is not in the editor, which then does not hear the keys: the comment key is
  // passed on to it from here (commentCommands binds it for this case).
  document.addEventListener('keydown', (event) => {
    if (!view.hasFocus && runScopeHandlers(view, event, 'preview')) event.preventDefault();
  });

  const panels = createPanels({
    view,
    file,
    type: loaded.type,
    goTo,
    getConfig: () => config,
    getDefaults: () => configResponse.defaults,
    setConfig(saved) {
      // The comments of this file were written with the old delimiters: the file says so before they change.
      const keep = sameSyntax(config.syntax[loaded.type], saved.syntax[loaded.type]) ? null : declareSyntax(view.state);
      if (keep) {
        view.dispatch(keep.spec);
        showBanner('syntax-kept', 'info', 'This file keeps the way its comments are written: a line that says so was added at its top. The new delimiters are for files without comments; Settings can rewrite this one.',
          [{ label: 'Dismiss', run: () => clearBanner('syntax-kept') }]);
      }
      config = saved;
      showAppearance();
      view.requestMeasure(); // the line width may have changed
      view.dispatch({ effects: setSettings.of(commentSettings()) });
      preview?.invalidate();
    },
    replaceText: disk.replaceText,
  });
  function togglePanel(panel) {
    panels.toggle(panel);
    localStorage.setItem('txted.panel', panels.current() ?? '');
    for (const [other, button] of panelButtons) button.classList.toggle('active', panels.current() === other);
  }
  const panelButtons = [
    ['comments', 'Comments', 'List the comments of this file, or of the whole paper for LaTeX'],
    ['history', 'History', 'Earlier versions of this file'],
    ['settings', 'Settings', 'Comment syntax, color and line width'],
  ].map(([panel, label, title]) => [panel, toolbarButton(panelGroup, label, title, () => togglePanel(panel))]);
  // The panel that was open stays open when another file is opened in this tab.
  if (panelButtons.some(([panel]) => panel === localStorage.getItem('txted.panel'))) togglePanel(localStorage.getItem('txted.panel'));

  // Left sidebar: file tree and outline.
  const sidebarGroup = document.getElementById('toolbar-left');
  const sidebarButtons = {};
  const sidebar = createSidebar({
    view,
    file,
    type: loaded.type,
    getSyntax: fileSyntax,
    leave: disk.leave,
    goTo,
    onToggle(shown) {
      for (const [name, button] of Object.entries(sidebarButtons)) button.classList.toggle('active', name === shown);
    },
  });
  sidebarButtons.files = toolbarButton(sidebarGroup, 'Files', 'Files of this folder; unsaved work is kept when you switch', () => sidebar.toggle('files'));
  sidebarButtons.outline = toolbarButton(sidebarGroup, 'Outline', 'Headings of this document, or of the whole paper for LaTeX', () => sidebar.toggle('outline'));
  sidebarButtons[localStorage.getItem('txted.sidebar')]?.classList.add('active');

  // Every edge between two areas can be dragged; the widths are kept in this browser.
  const workspace = document.getElementById('workspace');
  const onResize = () => view.requestMeasure();
  resizablePanel({ handle: document.getElementById('sidebar-resizer'), area: workspace, side: 'left', variable: '--sidebar-width', key: 'txted.sidebar.width', initial: 250, limits: { min: 160, max: 600 }, onResize });
  resizablePanel({ handle: document.getElementById('panel-resizer'), area: workspace, side: 'right', variable: '--panel-width', key: 'txted.panel.width', initial: 330, limits: { min: 240, max: 700 }, onResize });

  createThemeSwitch(document.getElementById('theme-switch'), setTheme);

  ready = true;
  showState();
  showSyntaxProblem(view.state.field(commentField).problem);
  disk.watch();
  view.focus();
  // Opened at a line (a jump from the PDF of another file of the project).
  const arrival = new URLSearchParams(location.search);
  if (Number(arrival.get('line')) >= 1) goTo(file.path, Number(arrival.get('line')) - 1, { edit: arrival.get('edit') === '1' });

  // For debugging from the browser console.
  window.txted = {
    view, file, preview, save: disk.save, reload: disk.reload,
    config: () => config,
    comments: () => view.state.field(commentField).comments,
  };
}

window.addEventListener('error', (event) => showError(`Unexpected error: ${event.message}`));
window.addEventListener('unhandledrejection', (event) => showError(`Unexpected error: ${event.reason?.message ?? event.reason}`));

start().catch((error) => showError(error.message));
