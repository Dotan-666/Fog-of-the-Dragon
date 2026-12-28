/**
 * A player's first visit to a campaign (2026-12-28): a short, optional set of Yes / No questions, about a minute.
 *
 *   FogPlayerWelcome.maybeShow(ctx)   Overview calls it for players; it shows once per campaign and browser
 *
 * Shown only when the player has never set their usual times here and hasn't answered or dismissed it before.
 * - "When do you usually have time?" Yes / No per common slot: the Yes ones become the player's usual times
 *   (D().saveScheduleTimes, the same as Schedule → Your usual times), so the scheduler can plan around them.
 * - Three more questions (new to D&D, lots of combat, a note for the DM) are optional. The dialog says where they go:
 *   when any is answered, they are posted in the campaign Feed as the player's own message (D().sendMessage).
 * "Not now" closes it for good; everything can be changed later on Schedule.
 */
(function (global) {
  'use strict';

  var D = function () { return global.FogCampaignData; };
  var UI = function () { return global.FogCampaignUI; };
  var KEY = 'fod_welcome_';

  // The same slots as the Schedule presets (scheduler-ui.js PRESETS)
  var WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'], WEEKEND = ['sat', 'sun'];
  var SLOTS = [
    { id: 'weeknights', label: 'Weeknight evenings', days: WEEKDAYS, blocks: ['evening'] },
    { id: 'friday', label: 'Friday night', days: ['fri'], blocks: ['evening', 'night'] },
    { id: 'weekend-day', label: 'Weekend afternoons', days: WEEKEND, blocks: ['afternoon'] },
    { id: 'weekend-eve', label: 'Weekend evenings', days: WEEKEND, blocks: ['evening'] },
  ];
  var MORE = [
    { id: 'new', label: 'Are you new to D&D?', yes: 'I\'m new to D&D.', no: 'I\'ve played D&D before.' },
    { id: 'combat', label: 'Do you enjoy sessions with lots of combat?', yes: 'I enjoy sessions with lots of combat.', no: 'I prefer sessions with less combat.' },
  ];

  function done(cid) { try { return global.localStorage.getItem(KEY + cid) === '1'; } catch (e) { return true; } }
  function markDone(cid) { try { global.localStorage.setItem(KEY + cid, '1'); } catch (e) { /* storage blocked */ } }

  function yesNo(name, label) {
    var esc = UI().esc;
    return '<fieldset class="cw-welcome-q"><legend>' + esc(label) + '</legend><div class="cw-welcome-yn">' +
      '<label class="cw-welcome-opt"><input type="radio" name="' + esc(name) + '" value="yes"><span>Yes</span></label>' +
      '<label class="cw-welcome-opt"><input type="radio" name="' + esc(name) + '" value="no"><span>No</span></label></div></fieldset>';
  }

  async function maybeShow(ctx) {
    if (!ctx || ctx.isDm || !ctx.campaign || ctx.campaign.status === 'archived' || done(ctx.id)) return;
    if (!D() || !D().getScheduleTimes || !D().saveScheduleTimes || !UI() || !UI().dialog) return;
    var t = await D().getScheduleTimes(ctx.id);
    if (!t.ok || t.notSetUp) return;            // can't tell: ask another time
    if (t.times && t.times.isSet) { markDone(ctx.id); return; } // already set their times: nothing to ask
    var esc = UI().esc;
    var title = 'Welcome to ' + ctx.campaign.name;
    var d = UI().dialog('<form class="cw-dialog-body cw-welcome" novalidate><h2 class="cw-dialog-title">' + esc(title) + '</h2>' +
      '<p class="cw-muted">A few Yes or No questions help your DM plan, and you can skip any of them.</p>' +
      '<h3 class="cw-welcome-h">When do you usually have time?</h3>' + SLOTS.map(function (s) { return yesNo('t-' + s.id, s.label); }).join('') +
      '<h3 class="cw-welcome-h">About you</h3>' + MORE.map(function (q) { return yesNo('q-' + q.id, q.label); }).join('') +
      '<label class="cw-field"><span>Anything the DM should know?</span><textarea class="form-control" name="note" rows="2" maxlength="500"></textarea></label>' +
      '<p class="cw-muted cw-welcome-where">Your Yes times become your usual times on Schedule, and the answers about you go into the campaign Feed.</p>' +
      '<p class="cw-welcome-err" role="alert" hidden></p>' +
      '<div class="cw-dialog-actions"><button type="button" class="btn btn-secondary btn-sm" data-welcome="later">Not now</button>' +
      '<button type="submit" class="btn btn-primary btn-sm">Save</button></div></form>', { label: title, onClose: function () { markDone(ctx.id); } });
    var f = d.el.querySelector('form');
    d.el.querySelector('[data-welcome="later"]').addEventListener('click', function () { d.close(); });
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var val = function (n) { var x = f.querySelector('input[name="' + n + '"]:checked'); return x ? x.value : ''; };
      var weekly = {};
      SLOTS.forEach(function (s) {
        if (val('t-' + s.id) !== 'yes') return;
        s.days.forEach(function (day) { weekly[day] = weekly[day] || {}; s.blocks.forEach(function (b) { weekly[day][b] = 'free'; }); });
      });
      var lines = MORE.map(function (q) { var v = val('q-' + q.id); return v === 'yes' ? q.yes : v === 'no' ? q.no : ''; }).filter(Boolean);
      var note = String(f.note.value || '').trim();
      if (note) lines.push(note);
      var btn = f.querySelector('button[type="submit"]');
      btn.disabled = true;
      var err = '';
      if (Object.keys(weekly).length) {
        var zone = null;
        try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e2) { zone = null; }
        var r = await D().saveScheduleTimes(ctx.id, { weekly: weekly, busy: [], timeZone: zone });
        if (!r.ok) err = r.message;
      }
      if (!err && lines.length && D().sendMessage) {
        var m = await D().sendMessage(ctx.id, 'About me: ' + lines.join(' '));
        if (!m.ok) err = m.message;
      }
      btn.disabled = false;
      if (err) { var p = f.querySelector('.cw-welcome-err'); p.textContent = err; p.hidden = false; return; }
      d.close();
      var said = Object.keys(weekly).length || lines.length ? 'Thanks, your DM can plan with your answers now.' : 'You can set your usual times on Schedule at any time.';
      if (global.FodUI && global.FodUI.toast) global.FodUI.toast(said, { kind: 'success' }); else UI().notice(said);
    });
  }

  global.FogPlayerWelcome = { maybeShow: maybeShow, SLOTS: SLOTS };
})(window);
