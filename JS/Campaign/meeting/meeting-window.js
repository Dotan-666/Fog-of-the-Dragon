/**
 * Meeting in the Fog — moving and resizing the call window (desktop and tablet; on a phone the call fills the screen).
 *
 *   var w = FogMeetingWindow.attach(panel, { moveHandle, resizeHandle, dragArea })
 *   w.enabled()          false on a phone-sized screen or in the pop-out tab (nothing to move there)
 *   w.setSize(name)      'small' | 'medium' | 'large' | 'full' (quick sizes; keep the current top-left corner)
 *   w.reset()            back to the default place and size (bottom right, medium)
 *   w.size()             the current quick size, or 'custom' after a free resize
 *   w.apply()            re-place the window inside the viewport (after it is shown or the browser is resized)
 *   w.destroy()
 *
 * The title bar drags the window (mouse, pen and touch: pointer events); the Move handle moves it with the arrow keys and
 * the resize corner resizes it with the mouse, touch or the arrow keys (Shift for bigger steps). The window always stays
 * inside the viewport and never gets smaller than MIN_W × MIN_H, where the controls still fit. Place and size are
 * remembered in this browser (localStorage), not per campaign.
 */
(function (global) {
  'use strict';

  var KEY = 'fog_mf_window';
  var MIN_W = 460, MIN_H = 360;
  var STEP = 20, BIG_STEP = 80;
  var PHONE = '(max-width: 720px)';
  var SIZES = {
    small: function () { return { w: 520, h: 400 }; },
    medium: function () { return { w: 980, h: 680 }; },
    large: function (vw, vh) { return { w: Math.min(1400, vw - 32), h: Math.min(940, vh - 32) }; },
  };

  function load() { try { var v = JSON.parse(global.localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? v : null; } catch (e) { return null; } }
  function save(v) { try { if (v) global.localStorage.setItem(KEY, JSON.stringify(v)); else global.localStorage.removeItem(KEY); } catch (e) { /* preference only */ } }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function attach(panel, opts) {
    opts = opts || {};
    var disabled = !!opts.disabled;
    var mq = global.matchMedia ? global.matchMedia(PHONE) : null;
    // { size: 'small'|'medium'|'large'|'full'|'custom', x, y, w, h } — null = the stylesheet's default place and size
    var st = load();
    var drag = null;

    function enabled() { return !disabled && !(mq && mq.matches); }
    function vp() { return { w: global.innerWidth, h: global.innerHeight }; }

    function clear() {
      ['left', 'top', 'right', 'bottom', 'width', 'height'].forEach(function (p) { panel.style[p] = ''; });
      panel.classList.remove('is-full', 'is-placed');
    }

    /** Fits a box into the viewport: never smaller than the minimum (unless the viewport itself is), never outside. */
    function fit(b) {
      var v = vp();
      var w = clamp(Math.round(b.w), Math.min(MIN_W, v.w - 16), v.w - 16);
      var h = clamp(Math.round(b.h), Math.min(MIN_H, v.h - 16), v.h - 16);
      return { w: w, h: h, x: clamp(Math.round(b.x), 0, v.w - w), y: clamp(Math.round(b.y), 0, v.h - h) };
    }

    function current() {
      var r = panel.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    }

    function place(b) {
      panel.classList.add('is-placed');
      panel.classList.remove('is-full');
      panel.style.right = 'auto'; panel.style.bottom = 'auto';
      panel.style.left = b.x + 'px'; panel.style.top = b.y + 'px';
      panel.style.width = b.w + 'px'; panel.style.height = b.h + 'px';
    }

    function apply() {
      clear();
      if (!enabled() || !st) return;
      if (st.size === 'full') { panel.classList.add('is-full'); return; }
      if (typeof st.x !== 'number') return;
      place(fit(st));
    }

    function commit(b, size) {
      st = Object.assign(fit(b), { size: size || 'custom' });
      place(st);
      save(st);
      if (opts.onChange) opts.onChange(st.size);
    }

    function setSize(name) {
      if (!enabled()) return;
      if (name === 'full') {
        var keep = st && typeof st.x === 'number' ? st : null;
        st = Object.assign({}, keep || {}, { size: 'full' });
        save(st);
        clear();
        panel.classList.add('is-full');
        if (opts.onChange) opts.onChange('full');
        return;
      }
      if (!SIZES[name]) return;
      var v = vp();
      var s = SIZES[name](v.w, v.h);
      var from = panel.classList.contains('is-full') && st && typeof st.x === 'number' ? st : current();
      // keep the bottom-right corner where it is for the default place (it is anchored there), the top-left otherwise
      var anchoredRight = !st || typeof st.x !== 'number';
      var b = anchoredRight ? { x: from.x + from.w - s.w, y: from.y + from.h - s.h, w: s.w, h: s.h } : { x: from.x, y: from.y, w: s.w, h: s.h };
      commit(b, name);
    }

    function reset() {
      st = null;
      save(null);
      clear();
      if (opts.onChange) opts.onChange('medium');
    }

    function size() { return st ? st.size : 'medium'; }

    function move(dx, dy) {
      if (!enabled() || panel.classList.contains('is-full')) return;
      var c = current();
      commit({ x: c.x + dx, y: c.y + dy, w: c.w, h: c.h }, st ? st.size : 'medium');
    }
    function grow(dw, dh) {
      if (!enabled() || panel.classList.contains('is-full')) return;
      var c = current();
      var v = vp();
      commit({ x: c.x, y: c.y, w: Math.min(c.w + dw, v.w - c.x), h: Math.min(c.h + dh, v.h - c.y) }, 'custom');
    }

    // ---- pointer: drag by the title bar, resize by the corner --------------------------------------------------------
    function onDown(e, kind) {
      if (!enabled() || e.button > 0 || panel.classList.contains('is-full')) return;
      if (kind === 'move' && e.target.closest('button:not(.mf-move), input, select, a, label')) return;
      e.preventDefault();
      var c = current();
      drag = { kind: kind, id: e.pointerId, sx: e.clientX, sy: e.clientY, c: c, el: e.currentTarget, moved: false };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* old browser */ }
      panel.classList.add(kind === 'move' ? 'is-dragging' : 'is-resizing');
    }
    function onMove(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      drag.moved = true;
      var c = drag.c, v = vp();
      if (drag.kind === 'move') place(fit({ x: c.x + dx, y: c.y + dy, w: c.w, h: c.h }));
      else place(fit({ x: c.x, y: c.y, w: Math.min(c.w + dx, v.w - c.x), h: Math.min(c.h + dy, v.h - c.y) }));
    }
    function onUp(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag;
      drag = null;
      panel.classList.remove('is-dragging', 'is-resizing');
      try { d.el.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
      if (d.moved) commit(current(), d.kind === 'move' ? (st ? st.size : 'medium') : 'custom');
    }
    function onKey(e, kind) {
      var k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!k || !enabled()) return;
      e.preventDefault();
      var s = e.shiftKey ? BIG_STEP : STEP;
      if (kind === 'move') move(k[0] * s, k[1] * s);
      else grow(k[0] * s, k[1] * s);
    }

    var cleanups = [];
    function on(el, ev, fn) { if (!el) return; el.addEventListener(ev, fn); cleanups.push(function () { el.removeEventListener(ev, fn); }); }
    [['move', opts.dragArea], ['resize', opts.resizeHandle]].forEach(function (pair) {
      var el = pair[1];
      on(el, 'pointerdown', function (e) { onDown(e, pair[0]); });
      on(el, 'pointermove', onMove);
      on(el, 'pointerup', onUp);
      on(el, 'pointercancel', onUp);
    });
    on(opts.moveHandle, 'keydown', function (e) { onKey(e, 'move'); });
    on(opts.resizeHandle, 'keydown', function (e) { onKey(e, 'resize'); });
    var onResize = function () { if (!panel.hidden) apply(); };
    on(global, 'resize', onResize);
    if (mq) {
      var onMq = function () { apply(); if (opts.onChange) opts.onChange(size()); };
      if (mq.addEventListener) { mq.addEventListener('change', onMq); cleanups.push(function () { mq.removeEventListener('change', onMq); }); }
    }

    return {
      enabled: enabled, setSize: setSize, reset: reset, size: size, apply: apply, move: move, grow: grow,
      destroy: function () { cleanups.forEach(function (f) { f(); }); cleanups = []; },
    };
  }

  global.FogMeetingWindow = { attach: attach, MIN_W: MIN_W, MIN_H: MIN_H, KEY: KEY };
})(typeof window !== 'undefined' ? window : globalThis);
