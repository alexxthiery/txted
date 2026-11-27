// The small box in which a comment is typed or edited.
// Plain DOM, no CodeMirror: the caller says where to show it and what to do
// with the result.

let closeCurrent = null;

/**
 * Show the popup. Only one is open at a time.
 * @param {object} options
 * @param {{left: number, top: number, bottom: number}} options.anchor  screen position of the commented text
 * @param {{tag: string, color: string}[]} options.categories
 * @param {string|null} options.tag    preselected category; null leaves the comment untagged
 * @param {string} options.body        initial comment text
 * @param {(tag: string|null, body: string) => string|null} options.onSubmit
 *        applies the comment; returns a problem to display, or null when done
 * @param {() => void} [options.onRemove]  present when editing an existing comment
 * @param {() => void} options.onClose     called once, however the popup closes
 */
export function openPopup({ anchor, categories, tag, body, onSubmit, onRemove, onClose }) {
  closeCurrent?.();
  let selected = tag;

  const popup = document.createElement('div');
  popup.className = 'popup';

  const chips = document.createElement('div');
  chips.className = 'popup-categories';
  const chipButtons = categories.map((category) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.textContent = category.tag;
    chip.style.setProperty('--cmt', category.color);
    chip.addEventListener('click', () => { select(category.tag); input.focus(); });
    return chip;
  });
  chips.append(...chipButtons);

  const input = document.createElement('textarea');
  input.rows = 2;
  input.placeholder = 'Comment';
  input.value = body;

  const problem = document.createElement('div');
  problem.className = 'popup-problem';

  const footer = document.createElement('div');
  footer.className = 'popup-footer';
  const hint = document.createElement('span');
  hint.textContent = 'Enter save · Tab category · Esc cancel';
  footer.append(hint);
  if (onRemove) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove comment';
    remove.addEventListener('click', () => { onRemove(); close(); });
    footer.append(remove);
  }

  function select(newTag) {
    selected = newTag;
    chipButtons.forEach((chip, i) => chip.classList.toggle('active', categories[i].tag === selected));
  }

  function cycle(step) {
    const index = categories.findIndex((category) => category.tag === selected);
    const next = index === -1 ? 0 : (index + step + categories.length) % categories.length;
    select(categories[next].tag);
  }

  function submit() {
    const message = onSubmit(selected, input.value);
    if (message) problem.textContent = message;
    else close();
  }

  function close() {
    if (closeCurrent !== close) return;
    closeCurrent = null;
    document.removeEventListener('mousedown', onOutsideClick, true);
    popup.remove();
    onClose();
  }

  function onOutsideClick(event) {
    if (!popup.contains(event.target)) close();
  }

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); submit(); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'Tab') { event.preventDefault(); cycle(event.shiftKey ? -1 : 1); }
  });

  popup.append(chips, input, problem, footer);
  document.body.append(popup);
  select(selected);

  // Below the text when there is room, above it otherwise; never off screen.
  const { width, height } = popup.getBoundingClientRect();
  const below = anchor.bottom + 6;
  const top = below + height > window.innerHeight ? Math.max(8, anchor.top - height - 6) : below;
  popup.style.top = `${top}px`;
  popup.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))}px`;

  closeCurrent = close;
  document.addEventListener('mousedown', onOutsideClick, true);
  input.focus();
  input.select();
}
