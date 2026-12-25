/**
 * Fog of the Dragon — shared dialogs and toasts for both shells (DESIGN_SYSTEM.md 8.8, 8.9, 8.12).
 * Replaces the browser's native confirm() and alert(), which the Design System does not allow.
 *
 * FodUI.confirm({ title, message, confirmLabel, cancelLabel, danger }) → Promise<boolean>
 *     danger: the confirm button is the destructive style and Cancel has the focus.
 * FodUI.alert({ title, message, okLabel }) or FodUI.alert('text') → Promise<void>
 * FodUI.choose({ title, message, choices: [{ value, label, primary, href }], cancelLabel }) → Promise<value | null>
 *     A few named ways forward (for example the campaign limit: Supporter / archive / not now). A choice with href is a
 *     link; it resolves its value too.
 * FodUI.toast(text, { kind: 'success' | 'info' | 'error', actionLabel, onAction, href, duration }) → { close() }
 *     success and info close after 5 seconds (paused on hover and focus); errors and toasts with an action stay
 *     until closed (an action toast with an explicit duration, such as Undo, closes after it).
 * Styles: Styles/Dashboard/dashboard-shared.css (".fod-dialog", ".fod-toast").
 */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function openDialog(html, label, onClose) {
    var opener = document.activeElement;
    var el = document.createElement('dialog');
    el.className = 'fod-dialog';
    el.setAttribute('aria-label', label || 'Dialog');
    el.innerHTML = html;
    document.body.appendChild(el);
    var closed = false;
    var openedAt = Date.now();
    function close(value) {
      if (closed) return;
      closed = true;
      try { el.close(); } catch (e) { /* already closed */ }
      el.remove();
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
      onClose(value);
    }
    el.addEventListener('cancel', function (e) { e.preventDefault(); close(false); });
    el.addEventListener('click', function (e) {
      // the second click of the double-click that opened it can land on the backdrop or, on a phone, on a button
      // drawn where the opener was: nothing in a dialog answers for its first 350 ms
      if (Date.now() - openedAt < 350) return;
      if (e.target === el) close(false); // the backdrop
      else if (e.target.closest('[data-fod-cancel]')) close(false);
      else if (e.target.closest('[data-fod-ok]')) close(true);
      else if (e.target.closest('[data-fod-value]')) close(e.target.closest('[data-fod-value]').getAttribute('data-fod-value'));
    });
    if (typeof el.showModal === 'function') el.showModal(); else el.setAttribute('open', '');
    return el;
  }

  function confirm(o) {
    o = typeof o === 'string' ? { message: o } : (o || {});
    return new Promise(function (resolve) {
      var el = openDialog(
        '<div class="fod-dialog-body">' +
          '<h2 class="fod-dialog-title">' + esc(o.title || 'Are you sure?') + '</h2>' +
          (o.message ? '<p class="fod-dialog-text">' + esc(o.message) + '</p>' : '') +
        '</div>' +
        '<div class="fod-dialog-actions">' +
          '<button type="button" class="btn btn-secondary" data-fod-cancel>' + esc(o.cancelLabel || 'Cancel') + '</button>' +
          '<button type="button" class="btn ' + (o.danger ? 'btn-danger btn-solid' : 'btn-primary') + '" data-fod-ok>' + esc(o.confirmLabel || 'Confirm') + '</button>' +
        '</div>', o.title, function (v) { resolve(v === true); });
      el.querySelector(o.danger ? '[data-fod-cancel]' : '[data-fod-ok]').focus();
    });
  }

  function alert(o) {
    o = typeof o === 'string' ? { message: o } : (o || {});
    return new Promise(function (resolve) {
      var el = openDialog(
        '<div class="fod-dialog-body">' +
          (o.title ? '<h2 class="fod-dialog-title">' + esc(o.title) + '</h2>' : '') +
          '<p class="fod-dialog-text">' + esc(o.message || '') + '</p>' +
        '</div>' +
        '<div class="fod-dialog-actions"><button type="button" class="btn btn-primary" data-fod-ok>' + esc(o.okLabel || 'OK') + '</button></div>',
        o.title || 'Message', function () { resolve(); });
      el.querySelector('[data-fod-ok]').focus();
    });
  }

  function choose(o) {
    o = o || {};
    // the primary choice goes last: rightmost on wide screens, on top on phones (the actions stack in reverse there)
    var choices = (Array.isArray(o.choices) ? o.choices : []).slice().sort(function (x, y) { return (x.primary ? 1 : 0) - (y.primary ? 1 : 0); });
    return new Promise(function (resolve) {
      var el = openDialog(
        '<div class="fod-dialog-body">' +
          '<h2 class="fod-dialog-title">' + esc(o.title || 'Choose') + '</h2>' +
          (o.message ? '<p class="fod-dialog-text">' + esc(o.message) + '</p>' : '') +
        '</div>' +
        '<div class="fod-dialog-actions fod-dialog-choices">' +
          '<button type="button" class="btn btn-secondary" data-fod-cancel>' + esc(o.cancelLabel || 'Not now') + '</button>' +
          choices.map(function (c) {
            var cls = 'btn ' + (c.primary ? 'btn-primary' : 'btn-secondary');
            return c.href
              ? '<a class="' + cls + '" href="' + esc(c.href) + '" data-fod-value="' + esc(c.value) + '"' + (/^https?:/.test(c.href) ? ' target="_blank" rel="noopener"' : '') + '>' + esc(c.label) + '</a>'
              : '<button type="button" class="' + cls + '" data-fod-value="' + esc(c.value) + '">' + esc(c.label) + '</button>';
          }).join('') +
        '</div>', o.title, function (v) { resolve(v === false || v === true ? null : v); });
      var first = el.querySelector('.btn-primary') || el.querySelector('[data-fod-cancel]');
      if (first) first.focus();
    });
  }

  var stack = null;
  function toastStack() {
    if (!stack || !document.body.contains(stack)) {
      stack = document.createElement('div');
      stack.className = 'fod-toasts';
      document.body.appendChild(stack);
    }
    return stack;
  }

  var ICONS = {
    success: '<path d="M20 6 9 17l-5-5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    error: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  };

  function toast(text, opts) {
    opts = opts || {};
    var kind = ICONS[opts.kind] ? opts.kind : 'success';
    var el = document.createElement('div');
    el.className = 'fod-toast is-' + kind + (opts.tone && /^[a-z]+$/.test(opts.tone) ? ' tone-' + opts.tone : '');
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    var action = '';
    if (opts.actionLabel && opts.href) action = '<a class="fod-toast-action" href="' + esc(opts.href) + '">' + esc(opts.actionLabel) + '</a>';
    else if (opts.actionLabel) action = '<button type="button" class="fod-toast-action">' + esc(opts.actionLabel) + '</button>';
    el.innerHTML = '<svg class="fod-toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[kind] + '</svg>' +
      '<span class="fod-toast-text">' + esc(text) + '</span>' + action +
      '<button type="button" class="fod-toast-close" aria-label="Close">×</button>';
    var box = toastStack();
    box.appendChild(el);
    while (box.children.length > 3) box.firstElementChild.remove();
    var timer = null;
    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      el.classList.add('is-leaving');
      setTimeout(function () { el.remove(); }, 160);
    }
    var duration = opts.duration != null ? opts.duration : ((kind === 'error' || opts.actionLabel) ? 0 : 5000);
    function arm() { if (duration > 0) timer = setTimeout(close, duration); }
    el.addEventListener('mouseenter', function () { clearTimeout(timer); });
    el.addEventListener('mouseleave', arm);
    el.addEventListener('focusin', function () { clearTimeout(timer); });
    el.querySelector('.fod-toast-close').addEventListener('click', close);
    var act = el.querySelector('.fod-toast-action');
    if (act) act.addEventListener('click', function () { if (opts.onAction) opts.onAction(); close(); });
    arm();
    return { close: close, el: el };
  }

  global.FodUI = { confirm: confirm, alert: alert, choose: choose, toast: toast };
})(window);
