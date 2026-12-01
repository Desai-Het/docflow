// Reusable UI building blocks: DOM helper, avatars, toasts, dialogs, menus and the profile menu.
(function () {
  'use strict';
  const DocFlow = window.DocFlow;
  const { icon } = DocFlow;

  /** Creates an element with text content only (never innerHTML with user data). */
  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of [].concat(children)) if (c) node.append(c);
    return node;
  }

  // ---- Dates -----------------------------------------------------------------
  function formatDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  /** "just now", "5 minutes ago", "yesterday"; older dates fall back to the calendar date. */
  function formatRelative(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const seconds = Math.round((d.getTime() - Date.now()) / 1000);
    const abs = Math.abs(seconds);
    if (abs < 45) return 'just now';
    if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
    if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour');
    if (abs < 7 * 86400) return relative.format(Math.round(seconds / 86400), 'day');
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' });
  }

  // ---- Avatars ---------------------------------------------------------------
  function initials(name = '') {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
  }
  /**
   * Colour shared by a person's avatar and remote cursor. Hashed from the name, which every
   * screen has (history entries carry no user id), so one person looks the same everywhere.
   */
  function colorIndex(name) {
    return [...String(name)].reduce((hash, ch) => (hash * 7 + ch.charCodeAt(0)) >>> 0, 0) % 6;
  }
  function avatar(name, extra = '') {
    return el('span', { class: `avatar color-${colorIndex(name)} ${extra}`.trim(), 'aria-hidden': 'true', text: initials(name) });
  }

  /** Button or link content: an icon followed by a text label. */
  function labelled(iconName, text) {
    return [icon(iconName), el('span', { class: 'label', text })];
  }

  // ---- Toasts ----------------------------------------------------------------
  const TOAST_ICONS = { info: 'info', success: 'checkCircle', error: 'alert' };

  function toast(message, kind = 'info') {
    // An open modal <dialog> sits in the browser's top layer, so toasts must live inside it to be visible.
    const dialogs = document.querySelectorAll('dialog[open]');
    const parent = dialogs[dialogs.length - 1] || document.body;
    let host = parent.querySelector(':scope > .toasts');
    if (!host) {
      host = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
      parent.append(host);
    }
    const t = el('div', { class: `toast toast-${kind}` }, [
      icon(TOAST_ICONS[kind] || 'info'),
      el('span', { text: message }),
    ]);
    host.append(t);
    setTimeout(() => {
      t.classList.add('is-leaving');
      setTimeout(() => t.remove(), 220);
    }, 4000);
  }

  // ---- Dialogs ---------------------------------------------------------------
  /** Shared plumbing for throwaway <dialog> popups. Resolves with whatever `finish` is given. */
  function openPopup({ className, labelledBy, build, cancelValue }) {
    return new Promise((resolve) => {
      const returnFocus = document.activeElement;
      const dialog = el('dialog', { class: `dialog ${className}`, 'aria-labelledby': labelledBy });
      const finish = (value) => {
        dialog.close();
        dialog.remove();
        if (returnFocus && returnFocus.isConnected) returnFocus.focus();
        resolve(value);
      };
      const focusTarget = build(dialog, finish);
      dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish(cancelValue); }); // Esc key
      dialog.addEventListener('mousedown', (e) => { if (e.target === dialog) finish(cancelValue); }); // backdrop
      document.body.append(dialog);
      dialog.showModal();
      focusTarget.focus();
      if (focusTarget.select) focusTarget.select();
    });
  }

  /** Accessible confirmation popup. Resolves true/false. */
  function confirmDialog({ title, message, confirmText = 'Confirm', cancelText = 'Cancel', danger = false }) {
    return openPopup({
      className: 'dialog-confirm',
      labelledBy: 'confirm-title',
      cancelValue: false,
      build(dialog, finish) {
        const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary', text: cancelText, onclick: () => finish(false) });
        const okBtn = el('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, text: confirmText, onclick: () => finish(true) });
        dialog.append(el('div', { class: 'dialog-body' }, [
          el('span', { class: `dialog-badge ${danger ? 'is-danger' : ''}` }, [icon(danger ? 'trash' : 'info')]),
          el('h2', { id: 'confirm-title', text: title }),
          el('p', { class: 'muted', text: message }),
          el('div', { class: 'dialog-actions' }, [cancelBtn, okBtn]),
        ]));
        return cancelBtn;
      },
    });
  }

  /** Single text field popup. Resolves the trimmed value, or null if cancelled. */
  function promptDialog({ title, label, value = '', confirmText = 'Save', maxlength = 120 }) {
    return openPopup({
      className: 'dialog-confirm',
      labelledBy: 'prompt-title',
      cancelValue: null,
      build(dialog, finish) {
        const input = el('input', { class: 'input', type: 'text', maxlength, value, required: true, autocomplete: 'off' });
        const error = el('p', { class: 'form-error', role: 'alert' });
        const form = el('form', {
          class: 'dialog-body',
          novalidate: true,
          onsubmit: (e) => {
            e.preventDefault();
            const next = input.value.trim();
            if (next) finish(next);
            else error.textContent = `${label} cannot be empty.`;
          },
        }, [
          el('h2', { id: 'prompt-title', text: title }),
          el('label', { class: 'field' }, [el('span', { class: 'field-label', text: label }), input]),
          error,
          el('div', { class: 'dialog-actions' }, [
            el('button', { type: 'button', class: 'btn btn-secondary', text: 'Cancel', onclick: () => finish(null) }),
            el('button', { type: 'submit', class: 'btn btn-primary', text: confirmText }),
          ]),
        ]);
        dialog.append(form);
        return input;
      },
    });
  }

  // ---- Dropdown menu ---------------------------------------------------------
  let activeMenu = null;

  function closeMenu({ restoreFocus = false } = {}) {
    if (!activeMenu) return;
    const { node, anchor, teardown } = activeMenu;
    activeMenu = null;
    teardown();
    node.remove();
    anchor.setAttribute('aria-expanded', 'false');
    if (restoreFocus) anchor.focus();
  }

  /**
   * Opens a keyboard-navigable menu under `anchor`. Calling it again with the same anchor closes it.
   * items: { label, icon, onSelect, danger, hint } or { separator: true }
   */
  function openMenu(anchor, items, { label = 'Menu' } = {}) {
    const wasOpen = activeMenu && activeMenu.anchor === anchor;
    closeMenu();
    if (wasOpen) return;

    const node = el('div', { class: 'menu', role: 'menu', 'aria-label': label });
    for (const item of items.filter(Boolean)) {
      if (item.separator) {
        node.append(el('div', { class: 'menu-separator', role: 'separator' }));
        continue;
      }
      node.append(el('button', {
        type: 'button',
        role: 'menuitem',
        tabindex: '-1',
        class: `menu-item ${item.danger ? 'is-danger' : ''}`,
        onclick: () => { closeMenu({ restoreFocus: true }); item.onSelect(); },
      }, [
        item.icon ? icon(item.icon) : null,
        el('span', { class: 'menu-label', text: item.label }),
        item.hint ? el('span', { class: 'menu-hint', text: item.hint }) : null,
      ]));
    }
    // Position with `fixed` coordinates so cards with hidden overflow can't clip the menu.
    document.body.append(node);
    const position = () => {
      const a = anchor.getBoundingClientRect();
      const { offsetWidth: w, offsetHeight: h } = node;
      const below = a.bottom + 6;
      node.style.left = `${Math.max(8, Math.min(a.right - w, window.innerWidth - w - 8))}px`;
      node.style.top = `${below + h > window.innerHeight - 8 ? Math.max(8, a.top - h - 6) : below}px`;
    };
    position();

    const buttons = [...node.querySelectorAll('.menu-item')];
    const onKey = (e) => {
      const i = buttons.indexOf(document.activeElement);
      const move = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: buttons.length - 1 }[e.key];
      if (move !== undefined) {
        e.preventDefault();
        buttons[(move + buttons.length) % buttons.length].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu({ restoreFocus: true });
      } else if (e.key === 'Tab') closeMenu();
    };
    const onOutside = (e) => { if (!node.contains(e.target) && !anchor.contains(e.target)) closeMenu(); };
    // Follow the anchor while the page moves; close if it has been removed.
    const onViewportChange = () => (anchor.isConnected ? position() : closeMenu());
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, { passive: true });
    activeMenu = {
      node,
      anchor,
      teardown() {
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('pointerdown', onOutside, true);
        window.removeEventListener('resize', onViewportChange);
        window.removeEventListener('scroll', onViewportChange);
      },
    };
    anchor.setAttribute('aria-expanded', 'true');
    buttons[0]?.focus({ preventScroll: true });
  }

  // ---- Clipboard -------------------------------------------------------------
  /** Returns true if the text reached the clipboard; otherwise shows it for manual copying. */
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      window.prompt('Copy this link:', text);
      return false;
    }
  }

  // ---- Session, theme and profile --------------------------------------------
  async function signOut() {
    const ok = await confirmDialog({
      title: 'Sign out?',
      message: 'You will need to sign in again to access your documents.',
      confirmText: 'Sign out',
    });
    if (!ok) return;
    await DocFlow.post('/api/auth/logout').catch(() => {});
    window.location.replace('/');
  }

  /** Icon button that flips between light and dark. */
  function mountThemeToggle(container) {
    const button = el('button', { type: 'button', class: 'icon-btn', onclick: () => window.DocFlowTheme.toggle() });
    const render = () => {
      const dark = window.DocFlowTheme.resolved() === 'dark';
      const label = dark ? 'Switch to light theme' : 'Switch to dark theme';
      button.replaceChildren(icon(dark ? 'sun' : 'moon'));
      button.setAttribute('aria-label', label);
      button.title = label;
    };
    document.addEventListener('themechange', render);
    render();
    container.replaceChildren(button);
  }

  function themeSwitcher() {
    const options = [['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['system', 'Auto', 'monitor']];
    const group = el('div', { class: 'segmented', role: 'group', 'aria-label': 'Theme' },
      options.map(([value, text, iconName]) => el('button', {
        type: 'button',
        'data-theme-choice': value,
        onclick: () => window.DocFlowTheme.set(value),
      }, labelled(iconName, text))));
    const render = () => group.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.themeChoice === window.DocFlowTheme.get()));
    });
    document.addEventListener('themechange', render);
    render();
    return group;
  }

  /** Avatar in the top bar; opens a panel with the user's details, theme choice and sign-out. */
  function mountProfileMenu(container, user) {
    const panel = el('div', { class: 'profile-panel', role: 'dialog', 'aria-label': 'Your profile', hidden: true }, [
      el('div', { class: 'profile-head' }, [
        avatar(user.name, 'avatar-lg'),
        el('div', { class: 'profile-text' }, [
          el('div', { class: 'profile-name', text: user.name }),
          el('div', { class: 'muted small profile-email', text: user.email }),
        ]),
      ]),
      themeSwitcher(),
      el('button', { type: 'button', class: 'btn btn-secondary btn-block', onclick: signOut }, labelled('logout', 'Sign out')),
    ]);
    const button = el('button', {
      type: 'button',
      class: `avatar avatar-btn color-${colorIndex(user.name)}`,
      title: `${user.name} (${user.email})`,
      'aria-label': 'Open profile',
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      text: initials(user.name),
    });
    const toggle = (open) => {
      panel.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
    };
    button.addEventListener('click', () => toggle(panel.hidden));
    document.addEventListener('pointerdown', (e) => { if (!container.contains(e.target)) toggle(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggle(false); });
    container.replaceChildren(el('div', { class: 'profile-wrap' }, [button, panel]));
  }

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  const modKey = isMac ? '⌘' : 'Ctrl';
  document.querySelectorAll('[data-mod]').forEach((n) => { n.textContent = modKey; });
  DocFlow.hydrateIcons();

  Object.assign(DocFlow, {
    el,
    labelled,
    formatDate,
    formatRelative,
    initials,
    colorIndex,
    avatar,
    toast,
    confirmDialog,
    promptDialog,
    openMenu,
    closeMenu,
    copyText,
    signOut,
    mountThemeToggle,
    mountProfileMenu,
    modKey,
  });
})();
