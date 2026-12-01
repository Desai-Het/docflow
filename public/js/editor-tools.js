// Writing tools layered on top of Quill: undo/redo, word count, document outline,
// focus mode, the "/" insert menu and Markdown-style heading shortcuts.
// None of this talks to the server; saving is handled by editor.js.
(function () {
  'use strict';
  const { el, icon, modKey } = window.DocFlow;

  const WORDS_PER_MINUTE = 220;
  const WIDE = window.matchMedia('(min-width: 1180px)');

  const BLOCKS = [
    { label: 'Text', hint: 'Plain paragraph', icon: 'text', keywords: 'paragraph normal', formats: { header: false, list: false } },
    { label: 'Heading 1', hint: 'Large section title', icon: 'h1', keywords: 'h1 title', formats: { header: 1, list: false } },
    { label: 'Heading 2', hint: 'Medium section title', icon: 'h2', keywords: 'h2 subtitle', formats: { header: 2, list: false } },
    { label: 'Heading 3', hint: 'Small section title', icon: 'h3', keywords: 'h3', formats: { header: 3, list: false } },
    { label: 'Bulleted list', hint: 'Unordered items', icon: 'list', keywords: 'bullet ul', formats: { header: false, list: 'bullet' } },
    { label: 'Numbered list', hint: 'Ordered steps', icon: 'listOrdered', keywords: 'ordered ol', formats: { header: false, list: 'ordered' } },
  ];

  function setupEditorTools(quill) {
    const body = document.body;
    const chrome = document.getElementById('editor-chrome');

    // Sticky offsets depend on the header height, which changes with banners and screen size.
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--chrome-h', `${chrome.offsetHeight}px`);
    }).observe(chrome);

    // ---- Toolbar ---------------------------------------------------------------
    document.querySelectorAll('#toolbar button').forEach((button) => {
      const label = button.getAttribute('aria-label');
      const keys = button.dataset.shortcut;
      button.title = keys ? `${label} (${modKey}+${keys})` : label;
    });
    // Quill builds the style picker from empty spans (the text is drawn by CSS), so name them.
    const picker = document.querySelector('#toolbar .ql-picker.ql-header');
    picker.removeAttribute('aria-label');
    picker.querySelector('.ql-picker-label').setAttribute('aria-label', 'Text style');
    picker.querySelectorAll('.ql-picker-item').forEach((item) => {
      item.setAttribute('aria-label', item.dataset.value ? `Heading ${item.dataset.value}` : 'Normal text');
    });
    quill.root.setAttribute('role', 'textbox');
    quill.root.setAttribute('aria-multiline', 'true');
    quill.root.setAttribute('aria-label', 'Document content');
    document.getElementById('undo-btn').addEventListener('click', () => quill.history.undo());
    document.getElementById('redo-btn').addEventListener('click', () => quill.history.redo());

    // ---- Word count ------------------------------------------------------------
    const statsEl = document.getElementById('stats');
    const countWords = (text) => (text.match(/[^\s]+/g) || []).length;
    const plural = (n) => `${n.toLocaleString()} word${n === 1 ? '' : 's'}`;

    function renderStats() {
      const total = countWords(quill.getText());
      const range = quill.hasFocus() ? quill.getSelection() : null;
      if (range && range.length) {
        statsEl.textContent = `${countWords(quill.getText(range.index, range.length)).toLocaleString()} of ${plural(total)}`;
        statsEl.title = 'Words selected';
        return;
      }
      const minutes = Math.ceil(total / WORDS_PER_MINUTE);
      statsEl.textContent = total ? `${plural(total)} · ${minutes} min read` : plural(0);
      statsEl.title = `${Math.max(0, quill.getLength() - 1).toLocaleString()} characters`;
    }

    // ---- Outline ---------------------------------------------------------------
    const outline = document.getElementById('outline');
    const outlineList = document.getElementById('outline-list');
    const outlineToggle = document.getElementById('outline-toggle');
    let headings = [];

    function renderOutline() {
      headings = quill.getLines()
        .map((line) => ({ line, level: line.formats().header, text: line.domNode.textContent.trim() }))
        .filter((h) => h.level && h.text);
      if (!headings.length) {
        outlineList.replaceChildren(el('li', { class: 'outline-empty', text: 'Headings you add will appear here.' }));
        return;
      }
      outlineList.replaceChildren(...headings.map((h) => el('li', {}, [
        el('button', {
          type: 'button',
          class: `outline-item level-${h.level}`,
          text: h.text,
          title: h.text,
          onclick: () => {
            const top = h.line.domNode.getBoundingClientRect().top + window.scrollY - chrome.offsetHeight - 24;
            window.scrollTo({ top, behavior: 'smooth' });
            if (!WIDE.matches) setOutline(false);
          },
        }),
      ])));
      highlightHeading();
    }

    function highlightHeading() {
      if (!headings.length) return;
      const limit = chrome.offsetHeight + 80;
      let current = 0;
      headings.forEach((h, i) => { if (h.line.domNode.getBoundingClientRect().top <= limit) current = i; });
      outlineList.querySelectorAll('.outline-item').forEach((node, i) => node.classList.toggle('is-current', i === current));
    }
    window.addEventListener('scroll', highlightHeading, { passive: true });

    // Wide screens: the outline sits beside the page and is open unless hidden.
    // Narrow screens: it is a drawer that starts closed.
    function setOutline(open) {
      if (WIDE.matches) body.classList.toggle('outline-hidden', !open);
      else outline.classList.toggle('is-open', open);
      outlineToggle.setAttribute('aria-expanded', String(open));
    }
    const outlineOpen = () => (WIDE.matches ? !body.classList.contains('outline-hidden') : outline.classList.contains('is-open'));
    const toggleOutline = () => setOutline(!outlineOpen());
    outlineToggle.addEventListener('click', toggleOutline);
    outlineToggle.setAttribute('aria-expanded', String(outlineOpen()));
    WIDE.addEventListener('change', () => { outline.classList.remove('is-open'); outlineToggle.setAttribute('aria-expanded', String(outlineOpen())); });
    document.addEventListener('pointerdown', (e) => {
      if (!WIDE.matches && !outline.contains(e.target) && !outlineToggle.contains(e.target)) outline.classList.remove('is-open');
    });

    // ---- Focus mode and shortcuts help -----------------------------------------
    const focusBtn = document.getElementById('focus-btn');
    function setFocusMode(on) {
      body.classList.toggle('focus-mode', on);
      focusBtn.setAttribute('aria-pressed', String(on));
      const label = on ? 'Exit focus mode (Esc)' : 'Focus mode';
      focusBtn.title = label;
      focusBtn.setAttribute('aria-label', label);
      focusBtn.replaceChildren(icon(on ? 'minimize' : 'maximize'));
    }
    const toggleFocusMode = () => setFocusMode(!body.classList.contains('focus-mode'));
    focusBtn.addEventListener('click', toggleFocusMode);

    const shortcuts = document.getElementById('shortcuts-dialog');
    const showShortcuts = () => { if (!document.querySelector('dialog[open]')) shortcuts.showModal(); };
    document.getElementById('shortcuts-btn').addEventListener('click', showShortcuts);

    document.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); toggleFocusMode(); }
      else if (mod && e.key === '/') { e.preventDefault(); showShortcuts(); }
      else if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) {
        outline.classList.remove('is-open');
        setFocusMode(false);
      }
    });

    // ---- "/" insert menu -------------------------------------------------------
    const menu = el('div', { class: 'slash-menu', id: 'slash-menu', role: 'listbox', 'aria-label': 'Insert block', hidden: true });
    quill.container.append(menu);
    menu.addEventListener('mousedown', (e) => e.preventDefault()); // keep the editor focused
    let slash = null; // { start, query, items, active } while the menu is open

    function closeSlash() {
      slash = null;
      menu.hidden = true;
      quill.root.removeAttribute('aria-activedescendant');
    }

    function applyBlock(block) {
      if (!slash) return;
      const { start, query } = slash;
      closeSlash();
      quill.history.cutoff(); // one undo step brings the typed command back
      quill.deleteText(start, query.length + 1, 'user');
      quill.formatLine(start, 1, block.formats, 'user');
      quill.setSelection(start, 0, 'user');
    }

    function highlightSlash() {
      menu.querySelectorAll('[role=option]').forEach((node, i) => {
        node.setAttribute('aria-selected', String(i === slash.active));
        if (i === slash.active) {
          quill.root.setAttribute('aria-activedescendant', node.id);
          node.scrollIntoView({ block: 'nearest' });
        }
      });
    }

    function renderSlash() {
      menu.replaceChildren(
        el('div', { class: 'slash-title', role: 'presentation', text: 'Turn into' }),
        ...slash.items.map((block, i) => el('div', {
          class: 'slash-item',
          id: `slash-option-${i}`,
          role: 'option',
          onclick: () => applyBlock(block),
          onmousemove: () => { if (slash && slash.active !== i) { slash.active = i; highlightSlash(); } },
        }, [
          el('span', { class: 'slash-icon' }, [icon(block.icon)]),
          el('span', { class: 'slash-text' }, [el('strong', { text: block.label }), el('span', { text: block.hint })]),
        ]))
      );
      menu.hidden = false;
      // Below the "/", or above it when there isn't room.
      const at = quill.getBounds(slash.start, 1);
      const host = quill.container.getBoundingClientRect();
      const fitsBelow = host.top + at.bottom + menu.offsetHeight + 12 < window.innerHeight;
      menu.style.left = `${Math.max(8, Math.min(at.left, host.width - menu.offsetWidth - 8))}px`;
      menu.style.top = `${fitsBelow ? at.bottom + 6 : at.top - menu.offsetHeight - 6}px`;
      highlightSlash();
    }

    function updateSlash() {
      if (!slash) return;
      const range = quill.getSelection();
      if (!range || range.length || range.index <= slash.start || quill.getText(slash.start, 1) !== '/') return closeSlash();
      const query = quill.getText(slash.start + 1, range.index - slash.start - 1);
      if (query.length > 20 || query.includes('\n')) return closeSlash();
      const q = query.toLowerCase();
      const items = BLOCKS.filter((b) => `${b.label} ${b.keywords}`.toLowerCase().includes(q));
      if (!items.length) return closeSlash();
      const active = query === slash.query ? Math.min(slash.active, items.length - 1) : 0;
      slash = { start: slash.start, query, items, active };
      renderSlash();
    }

    quill.on('text-change', (delta, old, source) => {
      if (source !== 'user') return closeSlash();
      if (!slash) {
        // Open only for a freshly typed "/" at the start of a line or after a space.
        const ops = delta.ops;
        const last = ops[ops.length - 1];
        if (!last || last.insert !== '/' || ops.length > 2) return;
        const start = ops.length === 2 ? ops[0].retain : 0;
        if (typeof start !== 'number') return;
        if (start > 0 && !/\s/.test(quill.getText(start - 1, 1))) return;
        slash = { start, query: '', items: BLOCKS, active: 0 };
      }
      setTimeout(updateSlash, 0); // wait for Quill to move the caret
    });
    quill.on('selection-change', () => { if (slash) setTimeout(updateSlash, 0); });

    // Capture phase: handle navigation keys before Quill's own keyboard module sees them.
    quill.container.addEventListener('keydown', (e) => {
      if (!slash || menu.hidden || e.isComposing) return;
      const { items } = slash;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        slash.active = (slash.active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        highlightSlash();
      } else if (e.key === 'Enter' || e.key === 'Tab') applyBlock(items[slash.active]);
      else if (e.key === 'Escape') closeSlash();
      else return;
      e.preventDefault();
      e.stopPropagation();
    }, true);

    // ---- "# " becomes a heading ("- " and "1. " are already handled by Quill) ---
    quill.keyboard.addBinding({ key: ' ' }, { collapsed: true, prefix: /^#{1,3}$/ }, (range, context) => {
      if (context.format.header || context.format.list) return true;
      const level = context.prefix.length;
      const start = range.index - level;
      quill.history.cutoff();
      quill.deleteText(start, level, 'user');
      quill.formatLine(start, 1, 'header', level, 'user');
      quill.setSelection(start, 0, 'silent');
      return false;
    });

    // ---- Keep derived views up to date -----------------------------------------
    // `editor-change` also fires for silent updates, e.g. when a collaborator's save is loaded.
    let frame = 0;
    quill.on('editor-change', (type) => {
      if (type === 'selection-change') return renderStats();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { renderStats(); renderOutline(); });
    });
    renderStats();
    renderOutline();

    return { toggleOutline, toggleFocusMode, showShortcuts };
  }

  window.DocFlow.setupEditorTools = setupEditorTools;
})();
