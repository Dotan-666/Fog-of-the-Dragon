/**
 * Creature perches (owner, 2026-12-06): cut-out D&D creatures that sit on, lean against or hang beside parts of a page,
 * for example a goblin smoking beside the Create Campaign form or a dragon resting on top of the adventure cards.
 * Loaded by both shells (Pages/dashboard.html and Pages/campaign.html). Pictures: Assets/Pictures/creatures/ (family F
 * in tools/art-manifest.json).
 *
 * Decoration only: every figure is aria-hidden, has an empty alt and lets clicks through. A figure is placed only when
 * it touches no text or control; otherwise (a narrow screen, a full header) it stays hidden. Working surfaces such as
 * Combat, the Map and Music get none.
 */
(function (global) {
  'use strict';

  var script = document.currentScript;
  var BASE = script && script.src ? new URL('../Assets/Pictures/creatures/', script.src).href : '../Assets/Pictures/creatures/';

  // Width / height of each picture.
  var RATIO = {
    'bat-hanging': 0.529, 'giant-rat-scroll': 1.501, 'goblin-reading': 1.092, 'goblin-smoking': 0.566,
    'green-dragon-perched': 0.935, 'imp-hovering': 0.785, 'kobold-lantern': 0.756, 'mimic-chest': 1.199,
    'ooze-dripping': 1.279, 'owlbear-cub': 0.822, 'red-dragon-resting': 1.707, 'skeleton-sitting': 0.508,
    'spider-hanging': 0.451, 'troll-leaning': 0.564,
  };

  /*
   * Where each creature goes, by route ("d:" Dashboard, "c:" Campaign). A route has slots; a slot is one placement or a
   * list of alternatives (the first that fits is used).
   *   sel    the element the creature is placed against (the first visible match)
   *   at     top:   sits on the element's top edge (sink: how much of the creature overlaps it, 0-1)
   *          right: stands beside the element's right edge, feet level with its bottom (left: the same on the left)
   *          hang:  hangs down from the element's top edge, inside it (spider, bat)
   *          floor: stands inside the element, feet on its bottom edge (in its empty part)
   *          gap:   sits on top of a grid, over the gap between its first two items (sel is the grid)
   *   x      where along the element's width (0-1), for top and hang
   *   h      height in pixels at full size
   *   flip   mirrored
   */
  var PLACES = {
    'd:campaigns': [
      { img: 'green-dragon-perched', sel: '#active-campaigns-grid > .campaign-card', at: 'top', x: 0.82, h: 96, sink: 0.08 },
    ],
    'd:create-campaign': [
      [
        { img: 'goblin-smoking', sel: '.create-campaign-main .form-card', at: 'right', h: 250 },
        { img: 'goblin-smoking', sel: '.create-campaign-main .form-card', at: 'top', x: 0.9, h: 120, sink: 0.04 },
      ],
    ],
    'd:characters': [
      [
        { img: 'owlbear-cub', sel: '.characters-page .characters-grid, .characters-page #characters-grid', at: 'top', x: 0.9, h: 110, sink: 0.06 },
        { img: 'owlbear-cub', sel: '#characters-srd-note', at: 'top', x: 0.9, h: 110, sink: 0.06 },
      ],
    ],
    'd:adventures': [
      [
        { img: 'red-dragon-resting', sel: '.adventures-page .adv-grid', at: 'gap', h: 84, sink: 0.1 },
        { img: 'red-dragon-resting', sel: '#adv-empty', at: 'top', x: 0.2, h: 84, sink: 0.1 },
      ],
    ],
    'd:grimoire': [
      [
        { img: 'imp-hovering', sel: '#hb-empty', at: 'left', h: 170, lift: 0.45 },
        { img: 'ooze-dripping', sel: '.homebrew-page .hb-grid', at: 'top', x: 0.88, h: 90, sink: 0.45 },
      ],
    ],
    'd:bestiary-spells': [
      { img: 'spider-hanging', sel: '.compendium-page > .page-header', at: 'hang', x: 0.94, h: 140 },
    ],
    'd:marketplace': [
      { img: 'mimic-chest', sel: '.marketplace-page .mk-tabs', at: 'top', x: 0.72, h: 96, sink: 0.08 },
    ],
    'd:profile': [
      [
        { img: 'kobold-lantern', sel: '.profile-main', at: 'right', h: 210 },
        { img: 'kobold-lantern', sel: '.profile-main > :nth-child(2)', at: 'top', x: 0.92, h: 110, sink: 0.05 },
      ],
    ],
    'd:settings': [
      { img: 'giant-rat-scroll', sel: '.settings-main .settings-stack', at: 'right', h: 104 },
    ],
    'd:upgrade': [
      { img: 'red-dragon-resting', sel: '.pricing-card.featured-card', at: 'top', x: 0.5, h: 80, sink: 0.12 },
    ],
    'c:overview': [
      [
        { img: 'troll-leaning', sel: '#ov-body > .cw-banner', at: 'floor', x: 0.9, h: 190 },
        { img: 'troll-leaning', sel: '#ov-session', at: 'top', x: 0.8, h: 120, sink: 0.05 },
      ],
    ],
    'c:meetings': [
      { img: 'skeleton-sitting', sel: '.cw-meetings > .cw-page-head + *', at: 'top', x: 0.72, h: 128, sink: 0.2 },
    ],
    'c:members': [
      { img: 'giant-rat-scroll', sel: '.cw-page > .cw-page-head + *', at: 'top', x: 0.9, h: 72, sink: 0.06 },
    ],
    'c:settings': [
      { img: 'giant-rat-scroll', sel: '.cw-page > .cw-page-head + *', at: 'top', x: 0.9, h: 72, sink: 0.06 },
    ],
    'c:characters': [
      { img: 'owlbear-cub', sel: '.cw-characters > .cw-page-head + *', at: 'top', x: 0.9, h: 100, sink: 0.06 },
    ],
    'c:content': [
      { img: 'kobold-lantern', sel: '.cw-content > .cw-page-head + *', at: 'top', x: 0.9, h: 104, sink: 0.05, flip: true },
    ],
    'c:logbook': [
      { img: 'goblin-reading', sel: '.cw-memories > .cw-tabs', at: 'top', x: 0.75, h: 88, sink: 0.06 },
    ],
    'c:feed': [
      { img: 'imp-hovering', sel: '.cw-feed > .cw-page-head + *', at: 'top', x: 0.9, h: 96, sink: -0.04 },
    ],
    'c:bestiary': [
      { img: 'spider-hanging', sel: '.cw-bestiary > .cw-page-head', at: 'hang', x: 0.95, h: 120 },
    ],
  };

  // What a creature may not cover.
  var SOLID = 'h1,h2,h3,h4,h5,p,a,button,input,select,textarea,label,img:not(.fod-perch-img),video,canvas,svg,.btn,.cw-pill,li';

  var TEXT = /^(H[1-5]|P|LI|LABEL)$/;

  function routeKey() {
    var hash = (global.location.hash || '').replace(/^#/, '').split('?')[0];
    if (document.body && document.body.classList.contains('campaign-body')) return 'c:' + (hash.split('/')[0] || 'overview');
    var parts = hash.split('/');
    if (parts[0] === 'campaigns' && parts[1]) return 'd:campaign-view';
    return 'd:' + (parts[0] || 'campaigns');
  }

  function mainArea() { return document.getElementById('campaign-content') || document.getElementById('page-content'); }

  function visible(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && global.getComputedStyle(el).visibility !== 'hidden';
  }

  function firstVisible(root, sel) {
    var list;
    try { list = root.querySelectorAll(sel); } catch (e) { return null; }
    for (var i = 0; i < list.length; i++) if (visible(list[i])) return list[i];
    return null;
  }

  function overlaps(a, b) { return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; }

  /** The box (viewport coordinates) a placement asks for, or null. */
  function boxFor(p, target, scale) {
    var t = target.getBoundingClientRect();
    var h = Math.round(p.h * scale), w = Math.round(h * (RATIO[p.img] || 1)), gap = 10;
    var left, top;
    if (p.at === 'right' || p.at === 'left') {
      left = p.at === 'right' ? t.right + gap : t.left - gap - w;
      top = t.bottom - h - (p.lift ? Math.round((t.height - h) * p.lift) : 0);
    } else if (p.at === 'floor') {
      if (t.height < h + 12) return null;
      left = t.left + t.width * p.x - w / 2;
      top = t.bottom - h - 6;
    } else if (p.at === 'hang') {
      left = t.left + t.width * p.x - w / 2;
      top = t.top;
    } else if (p.at === 'gap') {
      var kids = Array.prototype.filter.call(target.children, visible);
      if (kids.length < 2) return null;
      var a = kids[0].getBoundingClientRect(), b = kids[1].getBoundingClientRect();
      if (Math.abs(a.top - b.top) > 4) return null; // the grid is one column: no gap to sit over
      left = (a.right + b.left) / 2 - w / 2;
      top = Math.min(a.top, b.top) - h * (1 - (p.sink || 0));
    } else {
      left = t.left + t.width * p.x - w / 2;
      top = t.top - h * (1 - (p.sink || 0));
    }
    return { left: left, top: top, right: left + w, bottom: top + h, width: w, height: h };
  }

  /** True when the box stays inside the content area and covers no text or control (except inside its own target). */
  function fits(box, target, area, p) {
    var a = area.getBoundingClientRect();
    var docW = document.documentElement.clientWidth;
    var minLeft = (p.at === 'right' || p.at === 'left') ? a.left - 8 : a.left;
    var maxRight = (p.at === 'right' || p.at === 'left') ? docW - 8 : a.right;
    if (box.left < minLeft || box.right > maxRight) { lastBlock = 'outside the content area'; return false; }
    // Shrink the box a little: the corners of a cut-out are transparent.
    var core = { left: box.left + box.width * 0.12, right: box.right - box.width * 0.12, top: box.top + box.height * 0.08, bottom: box.bottom - box.height * 0.04 };
    var solids = area.querySelectorAll(SOLID);
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      // A creature may sit on its target's pictures (a card's cover), never on its words or controls.
      if (target.contains(s) && (s.tagName === 'IMG' || s.tagName === 'CANVAS' || s.tagName === 'VIDEO')) continue;
      if (s.contains(target)) continue;
      if (s.closest('.fod-perch, .modal-backdrop, [hidden]')) continue;
      var r = s.getBoundingClientRect();
      if (!r.width || !r.height || !overlaps(core, r)) continue;
      // A large picture (a cover, a banner) is a background a creature may stand in front of.
      if (s.tagName === 'IMG' && r.width > 240 && r.height > 160) continue;
      // Text blocks: only their lines count, not the empty end of a wide paragraph.
      if (TEXT.test(s.tagName)) {
        if (!textHits(s, core)) continue;
      }
      lastBlock = s;
      return false;
    }
    return true;
  }

  /** True when any line of text inside el overlaps the box (each text node measured on its own). */
  function textHits(el, box) {
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange(), node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue.trim()) continue;
      range.selectNodeContents(node);
      var lines = range.getClientRects();
      for (var j = 0; j < lines.length; j++) if (lines[j].width && overlaps(box, lines[j])) return true;
    }
    return false;
  }

  /** Converts a viewport box to coordinates inside the figure's containing block. */
  function place(fig, box) {
    var parent = fig.offsetParent;
    var x, y;
    if (!parent || ((parent === document.body || parent === document.documentElement) && global.getComputedStyle(parent).position === 'static')) {
      x = box.left + global.scrollX; y = box.top + global.scrollY;
    } else {
      var pr = parent.getBoundingClientRect();
      x = box.left - pr.left - parent.clientLeft + parent.scrollLeft;
      y = box.top - pr.top - parent.clientTop + parent.scrollTop;
    }
    fig.style.left = Math.round(x) + 'px';
    fig.style.top = Math.round(y) + 'px';
    fig.style.width = box.width + 'px';
    fig.style.height = box.height + 'px';
  }

  var figures = {};
  var lastBlock = null, why = {};
  var busy = false;

  function figure(id, p, area) {
    var fig = figures[id];
    if (!fig || !fig.isConnected || fig.parentNode !== area) {
      if (fig && fig.parentNode) fig.parentNode.removeChild(fig);
      fig = document.createElement('div');
      fig.className = 'fod-perch';
      fig.setAttribute('aria-hidden', 'true');
      fig.innerHTML = '<img class="fod-perch-img" alt="" decoding="async">';
      area.appendChild(fig);
      figures[id] = fig;
    }
    var img = fig.firstChild;
    var src = BASE + p.img + '.webp';
    if (img.getAttribute('src') !== src) {
      fig.classList.remove('is-in');
      img.onload = function () { if (fig.dataset.shown === '1') fig.classList.add('is-in'); };
      img.onerror = function () { fig.style.display = 'none'; };
      img.setAttribute('src', src);
    }
    fig.dataset.creature = p.img;
    fig.classList.toggle('is-flip', !!p.flip);
    return fig;
  }

  function hide(fig) { fig.dataset.shown = '0'; fig.classList.remove('is-in'); fig.style.visibility = 'hidden'; }

  function show(fig) {
    fig.dataset.shown = '1';
    fig.style.visibility = '';
    var img = fig.firstChild;
    if (img.complete && img.naturalWidth) global.requestAnimationFrame(function () { fig.classList.add('is-in'); });
  }

  function layout() {
    var area = mainArea();
    if (!area) return;
    busy = true;
    var key = routeKey();
    var slots = PLACES[key] || [];
    var vw = document.documentElement.clientWidth;
    var scale = Math.max(0.7, Math.min(1, vw / 1440));
    var keep = {};
    slots.forEach(function (slot, i) {
      var options = Array.isArray(slot) ? slot : [slot];
      var id = key + ':' + i;
      keep[id] = true;
      var chosen = null, box = null, target = null;
      for (var k = 0; k < options.length && !chosen; k++) {
        var p = options[k];
        if (vw < 720 && (p.at === 'right' || p.at === 'left')) continue; // no side figures on phones
        target = firstVisible(area, p.sel);
        if (!target) { why[p.img + ' ' + p.sel] = 'no target'; continue; }
        box = boxFor(p, target, scale);
        lastBlock = box ? null : 'no room';
        if (box && fits(box, target, area, p)) chosen = p;
        else why[p.img + ' ' + p.sel] = lastBlock;
      }
      var fig = figures[id];
      if (!chosen) { if (fig) hide(fig); return; }
      fig = figure(id, chosen, area);
      place(fig, box);
      show(fig);
    });
    Object.keys(figures).forEach(function (id) {
      if (!keep[id]) { var f = figures[id]; if (f.parentNode) f.parentNode.removeChild(f); delete figures[id]; }
    });
    // Let the observer see our own changes before listening again.
    global.setTimeout(function () { busy = false; }, 0);
  }

  var timer = null;
  function schedule(delay) {
    global.clearTimeout(timer);
    timer = global.setTimeout(layout, delay == null ? 180 : delay);
  }

  function onlyOurs(records) {
    for (var i = 0; i < records.length; i++) {
      var t = records[i].target;
      if (!(t.closest && t.closest('.fod-perch')) && !(t.classList && t.classList.contains('fod-perch'))) {
        var nodes = Array.prototype.slice.call(records[i].addedNodes).concat(Array.prototype.slice.call(records[i].removedNodes));
        var ours = nodes.length > 0 && nodes.every(function (n) { return n.classList && n.classList.contains('fod-perch'); });
        if (!ours) return false;
      }
    }
    return true;
  }

  function start() {
    if (global.matchMedia && global.matchMedia('print').matches) return;
    var area = mainArea();
    if (!area) return;
    var observer = new MutationObserver(function (records) {
      if (busy || onlyOurs(records)) return;
      schedule();
    });
    observer.observe(area, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open'] });
    area.addEventListener('load', function () { schedule(); }, true); // pictures that change the layout as they load
    global.addEventListener('resize', function () { schedule(120); });
    global.addEventListener('hashchange', function () { schedule(300); });
    schedule(400);
  }

  global.FodPerch = { refresh: function () { schedule(0); }, places: PLACES, why: why }; // why: what kept a creature hidden (for checking)

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(window);
