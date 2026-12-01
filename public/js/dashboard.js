// Document library: filtering, search, sorting, grid/list layouts, live previews and file import.
(function () {
  'use strict';
  const {
    get, post, patch, del, upload, el, icon, labelled, avatar, formatDate, formatRelative, toast, confirmDialog,
    promptDialog, openMenu, copyText, mountProfileMenu, mountThemeToggle, registerCommands, TEMPLATES,
  } = window.DocFlow;

  const library = document.getElementById('library');
  const searchInput = document.getElementById('search');
  const importInput = document.getElementById('import-input');
  const newDocBtn = document.getElementById('new-doc');
  const sortBtn = document.getElementById('sort-btn');
  const SUPPORTED = ['.txt', '.md', '.markdown', '.docx'];
  const MAX_BYTES = 2 * 1024 * 1024;

  const FILTERS = { all: 'All documents', owned: 'My documents', shared: 'Shared with me' };
  const SORTS = {
    updated: { label: 'Last edited', compare: (a, b) => new Date(b.updated_at) - new Date(a.updated_at) },
    created: { label: 'Date created', compare: (a, b) => new Date(b.created_at) - new Date(a.created_at) },
    title: { label: 'Name', compare: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }) },
  };

  // Layout preferences are remembered per browser.
  const prefs = {
    read(key, allowed, fallback) {
      try {
        const v = window.localStorage.getItem(`docflow-${key}`);
        return allowed.includes(v) ? v : fallback;
      } catch {
        return fallback;
      }
    },
    write(key, value) {
      try { window.localStorage.setItem(`docflow-${key}`, value); } catch { /* not persisted */ }
    },
  };

  const state = {
    docs: null, // null until the first load finishes
    filter: Object.keys(FILTERS).includes(window.location.hash.slice(1)) ? window.location.hash.slice(1) : 'all',
    query: '',
    sort: prefs.read('sort', Object.keys(SORTS), 'updated'),
    view: prefs.read('view', ['grid', 'list'], 'grid'),
  };

  const editorUrl = (id) => `/editor?id=${encodeURIComponent(id)}`;
  const apiUrl = (id) => `/api/docs/${encodeURIComponent(id)}`;
  const openDoc = (id) => window.location.assign(editorUrl(id));

  // ---- Thumbnails: render the first lines of each document, only when scrolled into view ----
  const previews = new Map(); // "id:updated_at" -> Promise<delta>
  const queue = [];
  let inFlight = 0;

  function pump() {
    while (inFlight < 4 && queue.length) {
      const job = queue.shift();
      inFlight += 1;
      job().finally(() => { inFlight -= 1; pump(); });
    }
  }

  function loadPreview(doc) {
    const key = `${doc.id}:${doc.updated_at}`;
    if (!previews.has(key)) {
      previews.set(key, new Promise((resolve, reject) => {
        queue.push(() => get(apiUrl(doc.id)).then(
          (res) => resolve(res.document.content),
          (err) => { previews.delete(key); reject(err); }
        ));
        pump();
      }));
    }
    return previews.get(key);
  }

  /** Delta -> a few styled lines. Text only goes through textContent, so nothing can execute. */
  function renderPreview(delta, maxLines = 14) {
    const lines = [];
    let segments = [];
    for (const op of delta.ops) {
      if (lines.length >= maxLines) break;
      const parts = String(op.insert).split('\n');
      for (let i = 0; i < parts.length && lines.length < maxLines; i += 1) {
        if (parts[i]) segments.push({ text: parts[i].slice(0, 160), attrs: op.attributes || {} });
        if (i < parts.length - 1) {
          lines.push({ segments, attrs: op.attributes || {} });
          segments = [];
        }
      }
    }
    let ordinal = 0;
    return lines.map(({ segments: parts, attrs }) => {
      ordinal = attrs.list === 'ordered' ? ordinal + 1 : 0;
      const kind = attrs.header ? `pv-h${attrs.header}` : attrs.list ? `pv-li pv-${attrs.list}` : '';
      return el('div', { class: `pv-line ${kind}`, 'data-n': ordinal || null }, parts.map((s) => el('span', {
        class: ['bold', 'italic', 'underline'].filter((f) => s.attrs[f]).map((f) => `pv-${f}`).join(' '),
        text: s.text,
      })));
    });
  }

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      const page = entry.target;
      loadPreview(page.doc).then(
        (content) => {
          const lines = renderPreview(content);
          const empty = lines.every((line) => !line.textContent);
          page.replaceChildren(...(empty ? [el('div', { class: 'pv-empty', text: 'Empty document' })] : lines));
          page.classList.add('is-ready');
        },
        () => page.classList.add('is-ready')
      );
    }
  }, { rootMargin: '200px' });

  // ---- Document actions ------------------------------------------------------
  async function rename(doc) {
    const title = await promptDialog({ title: 'Rename document', label: 'Title', value: doc.title, confirmText: 'Rename' });
    if (!title || title === doc.title) return;
    try {
      await patch(apiUrl(doc.id), { title });
      toast('Renamed.', 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function remove(doc) {
    const ok = await confirmDialog({
      title: 'Delete document?',
      message: `"${doc.title}" will be permanently deleted for you and everyone it is shared with. This cannot be undone.`,
      confirmText: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await del(apiUrl(doc.id));
      toast('Document deleted.', 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function download(url) {
    const a = el('a', { href: url, download: '' });
    document.body.append(a);
    a.click();
    a.remove();
  }

  function docMenu(anchor, doc) {
    const owned = doc.role === 'owner';
    openMenu(anchor, [
      { label: 'Open', icon: 'fileText', onSelect: () => openDoc(doc.id) },
      { label: 'Open in new tab', icon: 'external', onSelect: () => window.open(editorUrl(doc.id), '_blank', 'noopener') },
      { separator: true },
      owned ? { label: 'Share', icon: 'userPlus', onSelect: () => window.location.assign(`${editorUrl(doc.id)}&share=1`) } : null,
      doc.role !== 'viewer' ? { label: 'Rename', icon: 'edit', onSelect: () => rename(doc) } : null,
      {
        label: 'Copy link',
        icon: 'link',
        onSelect: async () => { if (await copyText(`${window.location.origin}${editorUrl(doc.id)}`)) toast('Link copied.', 'success'); },
      },
      { label: 'Download Markdown', icon: 'download', onSelect: () => download(`${apiUrl(doc.id)}/export.md`) },
      owned ? { separator: true } : null,
      owned ? { label: 'Delete', icon: 'trash', danger: true, onSelect: () => remove(doc) } : null,
    ], { label: `Actions for ${doc.title}` });
  }

  // ---- Rendering -------------------------------------------------------------
  function badges(doc) {
    if (doc.role !== 'owner') {
      return [el('span', { class: `badge badge-${doc.role}` }, [
        icon(doc.role === 'editor' ? 'edit' : 'eye'),
        doc.role === 'editor' ? 'Can edit' : 'View only',
      ])];
    }
    const out = [];
    if (doc.share_count) out.push(el('span', { class: 'badge badge-shared' }, [icon('users'), `Shared with ${doc.share_count}`]));
    if (doc.link_access) {
      const mode = doc.link_access === 'editor' ? 'edit' : 'view';
      out.push(el('span', { class: 'badge badge-shared', title: `Anyone with the link can ${mode}` }, [icon('globe'), `Link · ${mode}`]));
    }
    if (!out.length) out.push(el('span', { class: 'badge' }, [icon('lock'), 'Private']));
    return out;
  }

  function card(doc, index) {
    const page = el('div', { class: 'thumb-page' });
    page.doc = doc;
    observer.observe(page);
    const owner = doc.role === 'owner' ? null : doc.owner_name;
    return el('li', { class: 'doc-card', style: `--i:${Math.min(index, 12)}` }, [
      el('a', { class: 'doc-link', href: editorUrl(doc.id) }, [
        el('span', { class: 'doc-thumb', 'aria-hidden': 'true' }, [page]),
        el('span', { class: 'doc-icon', 'aria-hidden': 'true' }, [icon('fileText')]),
        el('span', { class: 'doc-info' }, [
          el('span', { class: 'doc-title', text: doc.title, title: doc.title }),
          el('span', { class: 'doc-meta', title: formatDate(doc.updated_at) }, [
            owner ? avatar(owner, 'avatar-sm') : null,
            el('span', { text: `${owner ? `${owner} · ` : ''}Edited ${formatRelative(doc.updated_at)}` }),
          ]),
        ]),
      ]),
      el('div', { class: 'doc-foot' }, [
        el('div', { class: 'doc-badges' }, badges(doc)),
        el('button', {
          type: 'button',
          class: 'icon-btn doc-more',
          'aria-label': `More actions for ${doc.title}`,
          'aria-haspopup': 'menu',
          'aria-expanded': 'false',
          onclick: (e) => docMenu(e.currentTarget, doc),
        }, [icon('more')]),
      ]),
    ]);
  }

  function emptyState(iconName, title, message, action) {
    return el('div', { class: 'empty-state' }, [
      el('span', { class: 'empty-art' }, [icon(iconName)]),
      el('h2', { text: title }),
      el('p', { class: 'muted', text: message }),
      action || null,
    ]);
  }

  function section(key, docs, showHeading) {
    const empty = key === 'owned'
      ? emptyState('fileText', 'No documents yet', 'Create one, start from a template or import a file.',
        el('button', { type: 'button', class: 'btn btn-primary', onclick: () => createDocument() }, labelled('plus', 'New document')))
      : emptyState('users', 'Nothing shared yet', 'Nothing has been shared with you yet.');
    return el('section', { class: 'doc-section' }, [
      showHeading ? el('h3', { text: FILTERS[key] }) : null,
      docs.length ? el('ul', { class: 'doc-grid', 'aria-label': FILTERS[key] }, docs.map(card)) : empty,
    ]);
  }

  function render() {
    document.getElementById('library-title').textContent = FILTERS[state.filter];
    sortBtn.replaceChildren(el('span', { text: SORTS[state.sort].label }), icon('chevronDown'));
    sortBtn.setAttribute('aria-label', `Sort by: ${SORTS[state.sort].label}`);
    library.dataset.view = state.view;
    document.querySelectorAll('[data-view][aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
    document.querySelectorAll('[data-filter]').forEach((b) => {
      if (b.dataset.filter === state.filter) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (!state.docs) return;

    const { owned, shared } = state.docs;
    const counts = { all: owned.length + shared.length, owned: owned.length, shared: shared.length };
    document.querySelectorAll('[data-count]').forEach((n) => { n.textContent = counts[n.dataset.count]; });

    const query = state.query.trim().toLowerCase();
    const matches = (d) => !query || `${d.title} ${d.owner_name || ''}`.toLowerCase().includes(query);
    const keys = state.filter === 'all' ? ['owned', 'shared'] : [state.filter];
    const lists = keys.map((key) => [key, state.docs[key].filter(matches).sort(SORTS[state.sort].compare)]);
    const total = lists.reduce((n, [, docs]) => n + docs.length, 0);

    observer.disconnect();
    document.querySelector('.starters').hidden = Boolean(query);
    if (query) {
      document.getElementById('library-title').textContent = `${total} result${total === 1 ? '' : 's'} for “${state.query.trim()}”`;
      library.replaceChildren(...(total
        ? lists.filter(([, docs]) => docs.length).map(([key, docs]) => section(key, docs, keys.length > 1))
        : [emptyState('search', 'No matching documents', 'Try a different title or owner name.')]));
    } else {
      library.replaceChildren(...lists.map(([key, docs]) => section(key, docs, keys.length > 1)));
    }
  }

  function renderSkeleton() {
    library.replaceChildren(el('ul', { class: 'doc-grid', 'aria-label': 'Loading documents' },
      Array.from({ length: 4 }, () => el('li', { class: 'doc-card is-skeleton' }, [
        el('div', { class: 'skeleton sk-thumb' }),
        el('div', { class: 'skeleton sk-line' }),
        el('div', { class: 'skeleton sk-line sk-short' }),
      ]))));
  }

  async function load() {
    try {
      const { owned, shared } = await get('/api/docs');
      state.docs = { owned: owned.map((d) => ({ ...d, role: 'owner' })), shared };
      library.setAttribute('aria-busy', 'false');
      const n = owned.length;
      document.getElementById('summary').textContent =
        `You own ${n} document${n === 1 ? '' : 's'} and ${shared.length} ${shared.length === 1 ? 'is' : 'are'} shared with you.`;
      render();
    } catch (err) {
      toast(err.message, 'error');
      if (!state.docs) {
        library.replaceChildren(emptyState('alert', 'Could not load your documents', err.message,
          el('button', { type: 'button', class: 'btn btn-secondary', onclick: () => { renderSkeleton(); load(); }, text: 'Try again' })));
      }
    }
  }

  // ---- Create: blank, from a template, or by importing files -----------------
  let creating = false;

  async function createDocument(template, button = newDocBtn) {
    if (creating) return;
    creating = true;
    button.classList.add('is-loading');
    try {
      const { document: doc } = await post('/api/docs', template ? { title: template.title } : {});
      if (template) {
        try {
          await patch(apiUrl(doc.id), { content: template.content, version: doc.version });
        } catch (err) {
          await del(apiUrl(doc.id)).catch(() => {}); // don't leave an empty half-made document behind
          throw err;
        }
      }
      openDoc(doc.id);
    } catch (err) {
      toast(err.message, 'error');
      button.classList.remove('is-loading');
      creating = false;
    }
  }

  function renderStarters() {
    const starters = [{ title: 'Blank document', description: 'Start from scratch', icon: 'plus', tone: 'color-0' }, ...TEMPLATES];
    document.getElementById('starters').replaceChildren(...starters.map((s) => el('button', {
      type: 'button',
      class: 'starter',
      onclick: (e) => createDocument(s.content ? s : null, e.currentTarget),
    }, [
      el('span', { class: `starter-icon ${s.tone}` }, [icon(s.icon)]),
      el('span', { class: 'starter-text' }, [el('strong', { text: s.title }), el('span', { text: s.description })]),
    ])));
  }

  /** Validates and uploads files one at a time. A single file opens straight in the editor. */
  async function importFiles(files) {
    const valid = [];
    for (const file of files) {
      const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
      if (!SUPPORTED.includes(ext)) toast(`${file.name}: unsupported file type. Use .txt, .md or .docx.`, 'error');
      else if (file.size > MAX_BYTES) toast(`${file.name} is too large. The limit is 2 MB.`, 'error');
      else valid.push(file);
    }
    let imported = 0;
    for (const file of valid) {
      toast(`Importing ${file.name}…`);
      const form = new FormData();
      form.append('file', file);
      try {
        const { document: doc } = await upload('/api/docs/import', form);
        if (files.length === 1) return openDoc(doc.id);
        imported += 1;
      } catch (err) {
        toast(`${file.name}: ${err.message}`, 'error');
      }
    }
    if (imported) {
      toast(`Imported ${imported} file${imported === 1 ? '' : 's'}.`, 'success');
      await load();
    }
  }

  newDocBtn.addEventListener('click', () => createDocument());
  importInput.addEventListener('change', () => {
    const files = [...importInput.files];
    importInput.value = '';
    if (files.length) importFiles(files);
  });

  // Drag and drop anywhere on the page.
  const overlay = document.getElementById('drop-overlay');
  let dragDepth = 0; // dragenter/leave fire for every child element, so count them
  const carriesFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    dragDepth += 1;
    overlay.hidden = false;
  });
  window.addEventListener('dragover', (e) => { if (carriesFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', (e) => {
    if (!carriesFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) overlay.hidden = true;
  });
  window.addEventListener('drop', (e) => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    overlay.hidden = true;
    if (!document.querySelector('dialog[open]')) importFiles([...e.dataTransfer.files]);
  });

  // ---- Toolbar, sidebar and keyboard -----------------------------------------
  const sidebar = document.getElementById('sidebar');
  const scrim = document.getElementById('scrim');
  const menuToggle = document.getElementById('menu-toggle');
  function setSidebar(open) {
    sidebar.classList.toggle('is-open', open);
    scrim.hidden = !open;
    menuToggle.setAttribute('aria-expanded', String(open));
  }
  menuToggle.addEventListener('click', () => setSidebar(true));
  scrim.addEventListener('click', () => setSidebar(false));

  function setFilter(filter) {
    state.filter = filter;
    window.history.replaceState(null, '', filter === 'all' ? window.location.pathname : `#${filter}`);
    setSidebar(false);
    render();
  }
  document.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => setFilter(b.dataset.filter)));
  window.addEventListener('hashchange', () => {
    const next = window.location.hash.slice(1);
    if (FILTERS[next]) { state.filter = next; render(); }
  });

  document.querySelectorAll('.view-toggle [data-view]').forEach((b) => b.addEventListener('click', () => {
    state.view = b.dataset.view;
    prefs.write('view', state.view);
    render();
  }));

  sortBtn.addEventListener('click', () => openMenu(sortBtn, Object.entries(SORTS).map(([key, s]) => ({
    label: s.label,
    icon: key === state.sort ? 'check' : null,
    onSelect: () => { state.sort = key; prefs.write('sort', key); render(); },
  })), { label: 'Sort documents' }));

  searchInput.addEventListener('input', () => { state.query = searchInput.value; render(); });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { searchInput.value = ''; state.query = ''; render(); searchInput.blur(); }
    if (e.key === 'Enter') library.querySelector('.doc-link')?.click(); // open the top result
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setSidebar(false);
    const typing = e.target.closest('input, textarea, select, dialog');
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      searchInput.focus();
    }
  });

  registerCommands(() => [
    { group: 'Create', label: 'New blank document', icon: 'plus', keywords: 'create', run: () => createDocument() },
    ...TEMPLATES.map((t) => ({
      group: 'Create', label: `New from template: ${t.title}`, icon: t.icon, keywords: t.description, run: () => createDocument(t),
    })),
    { group: 'Create', label: 'Import a file', icon: 'upload', keywords: 'upload docx markdown txt', run: () => importInput.click() },
    ...Object.entries(FILTERS).map(([key, label]) => ({
      group: 'Go to', label, icon: key === 'shared' ? 'users' : key === 'owned' ? 'user' : 'home', run: () => setFilter(key),
    })),
  ]);

  // Returning with the back button restores a frozen page: reset spinners and refresh the list.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    creating = false;
    document.querySelectorAll('.is-loading').forEach((n) => n.classList.remove('is-loading'));
    load();
  });

  renderStarters();
  renderSkeleton();
  render();
  mountThemeToggle(document.getElementById('theme-slot'));
  get('/api/auth/me').then(({ user }) => {
    const hour = new Date().getHours();
    const part = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
    document.getElementById('greeting').textContent = `Good ${part}, ${user.name.split(' ')[0]}`;
    mountProfileMenu(document.getElementById('profile'), user);
    load();
  }).catch((err) => toast(err.message, 'error'));
})();
