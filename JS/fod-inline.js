/**
 * Inline editing (2026-12-28): a name or a short text edited where it is shown, without opening a form.
 *
 *   FodInline.bind(el, { label, max, multiline, placeholder, save(text) → Promise<{ ok, message? }> })
 *
 * The element becomes a text box you click into (or Tab to): Enter saves (Shift+Enter is a new line when multiline),
 * Escape puts the text back, leaving the box saves when the text changed. While it saves the box is read-only; a
 * refusal puts the old text back and says why in a small line under it. Plain text only: pasted formatting is dropped.
 */
(function (global) {
  'use strict';

  function textOf(el) { return String(el.innerText || el.textContent || '').replace(/\u00a0/g, ' ').replace(/\r/g, ''); }

  function bind(el, o) {
    if (!el || el.__fodInline) return;
    o = o || {};
    el.__fodInline = true;
    var original = textOf(el).trim();
    var saving = false;
    try { el.contentEditable = 'plaintext-only'; } catch (e) { el.contentEditable = 'true'; }
    if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
    el.classList.add('fod-inline');
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-label', o.label || 'Edit');
    if (o.multiline) el.setAttribute('aria-multiline', 'true');
    el.setAttribute('spellcheck', 'true');
    if (o.placeholder) el.setAttribute('data-placeholder', o.placeholder);
    el.title = (o.label || 'Edit') + ': click to edit, Enter to save';

    var note = document.createElement('span');
    note.className = 'fod-inline-note';
    note.setAttribute('role', 'status');
    note.hidden = true;
    el.insertAdjacentElement('afterend', note);
    function say(msg, bad) {
      note.textContent = msg || '';
      note.hidden = !msg;
      note.classList.toggle('is-error', !!bad);
      if (msg && !bad) setTimeout(function () { if (note.textContent === msg) note.hidden = true; }, 2200);
    }

    async function commit() {
      if (saving) return;
      var next = textOf(el).replace(o.multiline ? /[ \t]+\n/g : /\s+/g, o.multiline ? '\n' : ' ').trim();
      if (o.max && next.length > o.max) next = next.slice(0, o.max);
      if (next === original) { el.textContent = original; return; }
      if (!next && !o.allowEmpty) { el.textContent = original; say('It can\'t be empty.', true); return; }
      saving = true;
      el.setAttribute('aria-busy', 'true');
      el.contentEditable = 'false';
      var res;
      try { res = await o.save(next); } catch (e) { res = { ok: false, message: 'It couldn\'t be saved.' }; }
      saving = false;
      el.removeAttribute('aria-busy');
      try { el.contentEditable = 'plaintext-only'; } catch (e2) { el.contentEditable = 'true'; }
      if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
      if (res && res.ok) { original = next; el.textContent = next; say('Saved'); }
      else { el.textContent = original; say((res && res.message) || 'It couldn\'t be saved.', true); }
    }

    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !(o.multiline && e.shiftKey)) { e.preventDefault(); el.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); el.textContent = original; el.blur(); }
    });
    el.addEventListener('paste', function (e) {
      if (!e.clipboardData) return;
      e.preventDefault();
      var t = e.clipboardData.getData('text/plain');
      if (!o.multiline) t = t.replace(/\s+/g, ' ');
      document.execCommand('insertText', false, t);
    });
    el.addEventListener('input', function () {
      if (o.max && textOf(el).length > o.max) say('Up to ' + o.max + ' characters.', true); else if (note.classList.contains('is-error')) say('');
    });
    el.addEventListener('blur', commit);
  }

  global.FodInline = { bind: bind };
})(window);
