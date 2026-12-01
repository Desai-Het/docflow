// Command palette (Ctrl/Cmd+K): fuzzy search over page actions and your documents.
// Follows the ARIA combobox pattern: focus stays in the input, arrows move the active option.
(function () {
  'use strict';
  const DocFlow = window.DocFlow;
  const { el, icon, get, formatRelative } = DocFlow;

  const providers = [];
  /** Pages register a function returning [{ label, icon, group, hint, keywords, run }]. */
  const registerCommands = (provider) => providers.push(provider);

  // Available on every page; listed after documents and page actions.
  const globalCommands = () => [
    { group: 'Appearance', label: 'Use light theme', icon: 'sun', keywords: 'theme mode', run: () => window.DocFlowTheme.set('light') },
    { group: 'Appearance', label: 'Use dark theme', icon: 'moon', keywords: 'theme mode night', run: () => window.DocFlowTheme.set('dark') },
    { group: 'Appearance', label: 'Match system theme', icon: 'monitor', keywords: 'theme mode auto', run: () => window.DocFlowTheme.set('system') },
    { group: 'Account', label: 'Sign out', icon: 'logout', keywords: 'log out', run: () => DocFlow.signOut() },
  ];

  /**
   * Scores how well `query` matches `text`: a direct substring beats a scattered
   * subsequence match, and earlier matches beat later ones. Returns -1 for no match.
   */
  function score(query, text) {
    const q = query.toLowerCase();
    const t = text.toLowerCase();
    if (!q) return 0;
    const at = t.indexOf(q);
    if (at !== -1) return 1000 - at;
    let from = 0;
    let gaps = 0;
    for (const ch of q.replace(/\s+/g, '')) {
      const next = t.indexOf(ch, from);
      if (next === -1) return -1;
      gaps += next - from;
      from = next + 1;
    }
    // Reject matches so scattered that they would look random.
    return gaps > q.length * 3 ? -1 : 500 - gaps;
  }

  let dialog = null;

  function openPalette() {
    if (dialog) return;
    if (document.querySelector('dialog[open]')) return; // never stack on top of another popup
    DocFlow.closeMenu();
    const returnFocus = document.activeElement;

    const input = el('input', {
      class: 'palette-input',
      type: 'text',
      placeholder: 'Search documents or type a command…',
      role: 'combobox',
      'aria-expanded': 'true',
      'aria-controls': 'palette-list',
      'aria-autocomplete': 'list',
      'aria-label': 'Command palette',
      autocomplete: 'off',
      spellcheck: 'false',
    });
    const list = el('div', { class: 'palette-list', id: 'palette-list', role: 'listbox' });
    dialog = el('dialog', { class: 'dialog palette' }, [
      el('div', { class: 'palette-search' }, [icon('search'), input, el('kbd', { text: 'Esc' })]),
      list,
      el('div', { class: 'palette-foot' }, [
        el('span', {}, [el('kbd', { text: '↑' }), el('kbd', { text: '↓' }), ' to move']),
        el('span', {}, [el('kbd', { text: '↵' }), ' to select']),
      ]),
    ]);

    let documents = [];
    let results = [];
    let active = 0;

    const close = () => {
      if (!dialog) return;
      dialog.close();
      dialog.remove();
      dialog = null;
      if (returnFocus && returnFocus.isConnected) returnFocus.focus();
    };

    const choose = (command) => {
      if (!command) return;
      close();
      command.run();
    };

    function highlight() {
      list.querySelectorAll('[role=option]').forEach((node, i) => {
        node.setAttribute('aria-selected', String(i === active));
        if (i === active) {
          node.scrollIntoView({ block: 'nearest' });
          input.setAttribute('aria-activedescendant', node.id);
        }
      });
    }

    function render() {
      const query = input.value.trim();
      const all = [...documents, ...providers.flatMap((p) => p()), ...globalCommands()];
      let matches = all
        .map((c) => ({ c, s: Math.max(score(query, c.label), score(query, c.keywords || '') - 100) }))
        .filter((m) => m.s >= 0);
      if (query) matches.sort((a, b) => b.s - a.s);

      // Keep groups together, ordered by their best match.
      const groups = new Map();
      for (const { c } of matches) {
        if (!groups.has(c.group)) groups.set(c.group, []);
        groups.get(c.group).push(c);
      }
      results = [];
      const nodes = [];
      for (const [name, commands] of groups) {
        nodes.push(el('div', { class: 'palette-group', role: 'presentation', text: name }));
        for (const command of name === 'Documents' && !query ? commands.slice(0, 5) : commands) {
          const i = results.push(command) - 1;
          nodes.push(el('div', {
            class: 'palette-item',
            id: `palette-option-${i}`,
            role: 'option',
            onclick: () => choose(command),
            onmousemove: () => { if (active !== i) { active = i; highlight(); } },
          }, [
            icon(command.icon || 'arrowRight'),
            el('span', { class: 'palette-label', text: command.label }),
            command.hint ? el('span', { class: 'palette-hint', text: command.hint }) : null,
          ]));
        }
      }
      if (!nodes.length) nodes.push(el('div', { class: 'palette-empty', text: `No results for “${query}”` }));
      list.replaceChildren(...nodes);
      active = 0;
      input.removeAttribute('aria-activedescendant');
      highlight();
    }

    input.addEventListener('input', render);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!results.length) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
        highlight();
      } else if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        choose(results[active]);
      }
    });
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    dialog.addEventListener('mousedown', (e) => { if (e.target === dialog) close(); });

    document.body.append(dialog);
    dialog.showModal();
    render();
    input.focus();

    const openedDialog = dialog;
    get('/api/docs')
      .then(({ owned, shared }) => {
        if (dialog !== openedDialog) return;
        documents = [...owned, ...shared]
          .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
          .map((d) => ({
            group: 'Documents',
            label: d.title,
            icon: 'fileText',
            keywords: d.owner_name || '',
            hint: formatRelative(d.updated_at),
            run: () => window.location.assign(`/editor?id=${encodeURIComponent(d.id)}`),
          }));
        render();
      })
      .catch(() => {}); // actions still work if the document list can't be fetched
  }

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
    }
  });
  document.querySelectorAll('[data-open-palette]').forEach((b) => b.addEventListener('click', openPalette));

  Object.assign(DocFlow, { registerCommands, openPalette });
})();
