/**
 * Map tools of the Adventure editor (2026-12-27): the Map asset's "Draw a map" and "Make with Foggie". Uploading a map
 * is the asset's own picture drop zone (adventure-editor.js imagesBlock). Both tools return an image File, which the
 * editor adds to the asset like any uploaded picture (private content-images bucket, resized to 1600 px).
 *
 *   FogAdventureMaps.draw()                      → Promise<File|null>   grid paper, pen, walls, eraser, undo, clear
 *   FogAdventureMaps.foggie({ title, description, remake, loadService })
 *                                                → Promise<{ file } | { error } | null>
 *     Foggie paints the map with the Edge Function foggy-image (one monthly picture of a plan, or 3.5 Gold Coins; the
 *     dialog says so before anything is spent). With remake, the map already has a picture: Foggie paints a NEW version
 *     from the description plus the change asked for (the image model gets text only; the old picture is not sent).
 *
 * Plain DOM, no dependencies; the dialogs use the shared .fod-dialog look (Styles/Dashboard/dashboard-shared.css) and
 * Styles/Dashboard/adventures.css (.adv-map-*). Escape or Cancel closes without changing anything.
 */
(function (global) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  /** A modal <dialog> with the shared look; resolves with whatever finish() is given (null on Cancel / Escape). */
  function modal(html, label, setup) {
    return new Promise(function (resolve) {
      var d = document.createElement('dialog');
      d.className = 'fod-dialog adv-map-dialog';
      d.setAttribute('aria-label', label);
      d.innerHTML = html;
      document.body.appendChild(d);
      var opener = document.activeElement;
      var done = false;
      function finish(v) {
        if (done) return;
        done = true;
        try { d.close(); } catch (e) { /* already closed */ }
        d.remove();
        if (opener && opener.focus) opener.focus();
        resolve(v);
      }
      d.addEventListener('cancel', function (e) { e.preventDefault(); finish(null); });
      d.addEventListener('click', function (e) { if (e.target.closest('[data-map-cancel]')) finish(null); });
      try { d.showModal(); } catch (e) { d.setAttribute('open', ''); }
      setup(d, finish);
    });
  }

  // ---- Draw a map ----------------------------------------------------------------------------------------------
  var W = 1200, H = 900, CELL = 40;
  function draw() {
    var html =
      '<div class="fod-dialog-body"><h2 class="fod-dialog-title">Draw a map</h2>' +
      '<div class="adv-map-bar" role="toolbar" aria-label="Drawing tools">' +
        '<div class="adv-map-seg" role="group" aria-label="Tool">' +
          '<button type="button" data-tool="pen" aria-pressed="true">Pen</button>' +
          '<button type="button" data-tool="wall" aria-pressed="false">Wall</button>' +
          '<button type="button" data-tool="erase" aria-pressed="false">Eraser</button>' +
        '</div>' +
        '<label class="adv-map-check"><input type="checkbox" data-map-grid checked> Grid</label>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-map-undo disabled>Undo</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-map-clear>Clear</button>' +
      '</div>' +
      '<div class="adv-map-paper"><canvas width="' + W + '" height="' + H + '" aria-label="Drawing area: drag to draw" role="img"></canvas></div>' +
      '<p class="adv-help">Drag to draw; walls snap to the grid and one square is 5 feet.</p></div>' +
      '<div class="fod-dialog-actions"><button type="button" class="btn btn-secondary" data-map-cancel>Cancel</button>' +
      '<button type="button" class="btn btn-primary" data-map-save>Add to the map</button></div>';
    return modal(html, 'Draw a map', function (d, finish) {
      var cv = d.querySelector('canvas');
      var ctx = cv.getContext('2d');
      var ink = document.createElement('canvas'); ink.width = W; ink.height = H; // the drawing, without the paper
      var ik = ink.getContext('2d');
      var tool = 'pen', grid = true, history = [], drawing = false, last = null, start = null, snap = null;
      function paper() {
        ctx.fillStyle = '#efe6d2';
        ctx.fillRect(0, 0, W, H);
        if (grid) {
          ctx.strokeStyle = 'rgba(80, 60, 40, 0.18)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (var x = CELL; x < W; x += CELL) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
          for (var y = CELL; y < H; y += CELL) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
          ctx.stroke();
        }
        ctx.drawImage(ink, 0, 0);
      }
      function pos(e) {
        var r = cv.getBoundingClientRect();
        return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
      }
      function snapPt(p) { return { x: Math.round(p.x / CELL) * CELL, y: Math.round(p.y / CELL) * CELL }; }
      function undoBtn() { d.querySelector('[data-map-undo]').disabled = !history.length; }
      function remember() { history.push(ik.getImageData(0, 0, W, H)); if (history.length > 30) history.shift(); undoBtn(); }
      function line(a, b, width, erase) {
        ik.save();
        ik.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
        ik.strokeStyle = '#2b1d14';
        ik.lineWidth = width;
        ik.lineCap = 'round';
        ik.beginPath(); ik.moveTo(a.x, a.y); ik.lineTo(b.x, b.y); ik.stroke();
        ik.restore();
      }
      cv.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        cv.setPointerCapture(e.pointerId);
        remember();
        drawing = true;
        last = pos(e);
        start = snapPt(last);
        snap = ik.getImageData(0, 0, W, H);
      });
      cv.addEventListener('pointermove', function (e) {
        if (!drawing) return;
        var p = pos(e);
        if (tool === 'wall') {
          // a straight wall from the start corner to the nearest corner, along the grid
          ik.putImageData(snap, 0, 0);
          var q = snapPt(p);
          if (Math.abs(q.x - start.x) > Math.abs(q.y - start.y)) q.y = start.y; else q.x = start.x;
          line(start, q, 8, false);
        } else {
          line(last, p, tool === 'erase' ? 28 : 4, tool === 'erase');
        }
        last = p;
        paper();
      });
      function up() { drawing = false; }
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', up);
      d.addEventListener('click', function (e) {
        var t = e.target.closest('[data-tool]');
        if (t) {
          tool = t.getAttribute('data-tool');
          d.querySelectorAll('[data-tool]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); });
          return;
        }
        if (e.target.closest('[data-map-undo]')) { if (history.length) { ik.putImageData(history.pop(), 0, 0); undoBtn(); paper(); } return; }
        if (e.target.closest('[data-map-clear]')) { remember(); ik.clearRect(0, 0, W, H); paper(); return; }
        if (e.target.closest('[data-map-save]')) {
          paper();
          cv.toBlob(function (blob) { finish(blob ? new File([blob], 'drawn-map.png', { type: 'image/png' }) : null); }, 'image/png');
        }
      });
      d.querySelector('[data-map-grid]').addEventListener('change', function (e) { grid = e.target.checked; paper(); });
      paper();
    });
  }

  // ---- Make with Foggie ----------------------------------------------------------------------------------------
  var MAP_KINDS = [['battle_map', 'Battle map with a grid'], ['dungeon_map', 'Dungeon map with a grid'], ['city_map', 'City or village'], ['region_map', 'Region'], ['world_map', 'World']];
  function foggie(o) {
    o = o || {};
    var desc = String(o.description || '').trim();
    var html =
      '<form class="adv-map-form" novalidate><div class="fod-dialog-body"><h2 class="fod-dialog-title">' + (o.remake ? 'Remake with Foggie' : 'Make with Foggie') + '</h2>' +
      '<label class="adv-field"><span class="adv-label">Kind of map</span><select class="form-control-dark" name="kind">' +
        MAP_KINDS.map(function (k) { return '<option value="' + k[0] + '">' + esc(k[1]) + '</option>'; }).join('') + '</select></label>' +
      '<label class="adv-field"><span class="adv-label">What is on the map</span><textarea class="form-control-dark" name="prompt" rows="4" maxlength="1200" required placeholder="e.g. A flooded crypt with three chambers, a collapsed stair and a well in the middle.">' + esc((o.title ? o.title + ': ' : '') + desc) + '</textarea></label>' +
      (o.remake ? '<label class="adv-field"><span class="adv-label">What to change</span><input type="text" class="form-control-dark" name="change" maxlength="200" placeholder="e.g. at night, add a river on the left"></label>' : '') +
      (o.remake ? '<p class="adv-help">Foggie paints a new version and the old picture stays.</p>' : '') + '<p class="adv-help">Uses one picture of your plan this month, or 3.5 Gold Coins.</p>' +
      '<p class="adv-form-error" data-map-error role="alert" hidden></p></div>' +
      '<div class="fod-dialog-actions"><button type="button" class="btn btn-secondary" data-map-cancel>Cancel</button>' +
      '<button type="submit" class="btn btn-primary" data-map-go>Make the map</button></div></form>';
    return modal(html, o.remake ? 'Remake with Foggie' : 'Make with Foggie', function (d, finish) {
      var form = d.querySelector('form');
      var err = d.querySelector('[data-map-error]');
      var go = d.querySelector('[data-map-go]');
      function fail(msg) { err.textContent = msg; err.hidden = !msg; go.disabled = false; go.textContent = 'Make the map'; }
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var kind = form.kind.value;
        var prompt = form.prompt.value.trim();
        var change = form.change ? form.change.value.trim() : '';
        if (prompt.length < 5) { fail('Describe the map in a sentence or two.'); form.prompt.focus(); return; }
        if (change) prompt = prompt + ' Change from the earlier version: ' + change + '.';
        go.disabled = true; go.textContent = 'Painting…'; err.hidden = true;
        try { if (o.loadService) await o.loadService(); } catch (x) { /* reported below */ }
        var F = global.FogFoggy;
        if (!F || !F.generateImage) { fail('Foggie isn\'t available right now.'); return; }
        var grid = kind === 'battle_map' || kind === 'dungeon_map' ? { cols: 20, rows: 20 } : null;
        var res = await F.generateImage({ kind: kind, title: String(o.title || 'Map').slice(0, 120), prompt: prompt.slice(0, 1500), scope: 'dashboard', grid: grid });
        if (!res || !res.ok) { fail((res && (res.message || res.error)) || 'Foggie couldn\'t paint the map.'); return; }
        var url = res.url || (res.image && F.imageUrls ? (await F.imageUrls([res.image.path]))[res.image.path] : null);
        if (!url) { fail('The map was made but couldn\'t be opened, so find it in Foggy → Pictures.'); return; }
        try {
          var blob = await (await fetch(url)).blob();
          finish({ file: new File([blob], 'foggie-map.' + (/png/.test(blob.type) ? 'png' : 'jpg'), { type: blob.type || 'image/png' }) });
        } catch (x) { fail('The map was made but couldn\'t be downloaded, so find it in Foggy → Pictures.'); }
      });
      form.prompt.focus();
    });
  }

  global.FogAdventureMaps = { draw: draw, foggie: foggie };
})(window);
