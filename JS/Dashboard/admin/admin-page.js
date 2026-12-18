/**
 * Admin page (#admin): the site owner's view of capacity, usage, cost and payments.
 *
 * Read-only apart from marking contact messages done. The figures come from one database function, admin_overview(), and the
 * contact messages from admin_contact_messages(); both answer only for users in the app_admins list; anyone else (and a database that does not have the function yet) gets "Not available" and no data.
 * Nothing here changes any data, plan or setting. Costs shown are ESTIMATES (credits x US$0.0005 + pictures x US$0.0336),
 * not an invoice; email alerts are not part of this page (a new service), alerts are shown on screen.
 */
(function (global) {
  'use strict';

  var TIER_NAMES = ['Free', 'Adventurer', 'Dungeon Master', 'Guildmaster'];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function int(n) { return Number(n || 0).toLocaleString('en-US'); }
  function hours(sec) { return (Number(sec || 0) / 3600).toFixed(1) + ' h'; }
  function usd(n) { return '$' + Number(n || 0).toFixed(2); }
  function bytes(n) {
    n = Number(n || 0);
    if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    return Math.round(n / 1024) + ' KB';
  }
  function when(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return isNaN(d) ? '—' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  /**
   * What needs attention, most urgent first. Pure: takes the admin_overview() result, returns
   * [{ level: 'bad' | 'warn' | 'info', text }].
   */
  function alertsFrom(o) {
    var out = [];
    if (!o) return out;
    var cap = o.capacity || {}, f = cap.forecast || {}, pay = o.payments || {};
    var level = Number(cap.level || 0);
    if (level >= 5) out.push({ level: 'bad', text: 'No new Meeting calls can start: the provider\'s monthly quota is nearly used. Running calls continue.' });
    else if (level >= 2) out.push({ level: 'bad', text: 'Capacity level ' + level + ' (' + (cap.name || '') + ')' + (cap.why ? ': ' + cap.why : '') + '.' });
    else if (level === 1) out.push({ level: 'warn', text: 'Capacity watch: ' + (cap.why || 'the forecast is above 4,000 minutes or 40 GB') + '.' });
    if (f.runsOutAt) out.push({ level: level >= 2 ? 'bad' : 'warn', text: 'At the current pace the ' + int(f.quotaMinutes || 5000) + '-minute quota runs out around ' + when(f.runsOutAt) + '.' });
    if (Number(f.usedMinutes || 0) >= 0.8 * Number(f.quotaMinutes || 5000) && level < 2) out.push({ level: 'warn', text: int(f.usedMinutes) + ' of ' + int(f.quotaMinutes || 5000) + ' provider minutes are used this month.' });
    if (Number(pay.stuck || 0) > 0) out.push({ level: 'bad', text: int(pay.stuck) + ' payment event' + (pay.stuck === 1 ? ' is' : 's are') + ' stuck as "received" for over 15 minutes: a webhook may be failing.' });
    if (Number(pay.failedLast7Days || 0) > 0) out.push({ level: 'warn', text: int(pay.failedLast7Days) + ' payment event' + (pay.failedLast7Days === 1 ? '' : 's') + ' failed in the last 7 days; open the list below.' });
    if (pay.demoPayments) out.push({ level: 'info', text: 'Demo payments are switched on: demo plans count as paid. Switch them off before real payments start.' });
    return out;
  }

  function table(head, rows, empty) {
    if (!rows.length) return '<p class="bl-muted">' + esc(empty) + '</p>';
    return '<div class="bl-table-wrap"><table class="bl-table"><thead><tr>' + head.map(function (h) { return '<th scope="col">' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  function pill(text, kind) { return '<span class="bl-pill ' + (kind || 'is-muted') + '">' + esc(text) + '</span>'; }
  function tile(label, value, note) { return '<div class="bl-tile"><span class="bl-tile-l">' + esc(label) + '</span><span class="bl-tile-v">' + value + '</span>' + (note ? '<span class="bl-muted">' + esc(note) + '</span>' : '') + '</div>'; }
  function bar(label, used, total, note) {
    var pct = total ? Math.max(0, Math.min(100, Math.round(used / total * 100))) : 0;
    return '<div class="bl-allow-row' + (pct >= 100 ? ' is-out' : pct >= 80 ? ' is-near' : '') + '"><span class="bl-allow-l">' + esc(label) + '</span><span class="bl-allow-v">' + int(used) + ' of ' + int(total) + '</span>' +
      '<div class="bl-allow-bar" role="meter" aria-label="' + esc(label) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div>' + (note ? '<span class="bl-allow-note">' + esc(note) + '</span>' : '') + '</div>';
  }

  function alertsCard(o, msgs) {
    var list = alertsFrom(o);
    if (msgs && Number(msgs.open) > 0) list.unshift({ level: 'warn', text: int(msgs.open) + ' new message' + (msgs.open === 1 ? '' : 's') + ' from the contact form.' });
    return '<section class="bl-card ad-alerts" aria-labelledby="ad-al"><h2 class="bl-h" id="ad-al">Needs attention</h2>' +
      (list.length ? '<ul class="ad-alert-list">' + list.map(function (a) { return '<li class="ad-alert is-' + a.level + '">' + esc(a.text) + '</li>'; }).join('') + '</ul>'
        : '<p class="bl-muted">Nothing needs attention right now.</p>') + '</section>';
  }

  function capacityCard(o) {
    var cap = o.capacity || {}, f = cap.forecast || {}, level = Number(cap.level || 0);
    var pill1 = pill('Level ' + level + ': ' + (cap.name || 'normal'), level >= 2 ? 'is-bad' : level === 1 ? 'is-warn' : 'is-ok');
    var rates = f.rates || {}, tierIds = Object.keys(rates).sort(function (a, b) { return rates[a].rank - rates[b].rank; });
    var rateRows = tierIds.map(function (id) {
      var r = rates[id];
      return [esc(TIER_NAMES[r.rank] || id), int(r.minutesPerDay) + ' min / day', (Number(r.voicePerSec || 0) * 3600).toFixed(2) + ' h voice per hour', (Number(r.videoPerSec || 0) * 3600).toFixed(2) + ' h video per hour'];
    });
    var proj = f.projected || {}, projRows = Object.keys(proj).sort().map(function (l) {
      var p = proj[l], ok = Number(p.minutes) <= Number(f.budgetMinutes || 4500) && Number(p.gb) <= Number(f.budgetGb || 45);
      return ['Level ' + esc(l), int(p.minutes) + ' min', esc(p.gb) + ' GB', ok ? pill('fits the budget', 'is-ok') : pill('over the budget', 'is-bad')];
    });
    var moves = (cap.transitions || []).map(function (t) { return [esc(when(t.at)), esc(t.from) + ' → ' + esc(t.to), esc(t.reason)]; });
    return '<section class="bl-card" aria-labelledby="ad-cap"><h2 class="bl-h" id="ad-cap">Meeting capacity ' + pill1 + '</h2>' +
      '<p class="bl-muted">The LiveKit plan allows ' + int(f.quotaMinutes || 5000) + ' participant-minutes and ' + int(f.quotaGb || 50) + ' GB a month. The site plans for ' + int(f.budgetMinutes || 4500) + ' minutes and ' + int(f.budgetGb || 45) + ' GB so there is room to spare. Gigabytes are an estimate from voice and video time.' +
      (cap.since ? ' Last change: ' + esc(when(cap.since)) + (cap.why ? ' (' + esc(cap.why) + ')' : '') + '.' : '') + '</p>' +
      '<div class="bl-allow">' + bar('Provider minutes this month', Number(f.usedMinutes || 0), Number(f.quotaMinutes || 5000), 'Measured. ' + int(f.budgetMinutes || 4500) + ' is the planning budget.') +
      bar('Gigabytes this month (estimate)', Number(f.usedGbEstimate || 0), Number(f.quotaGb || 50), 'An estimate, not a measurement.') + '</div>' +
      '<div class="bl-tiles ad-tiles">' + tile('Hours left in the month', esc(f.hoursLeft == null ? '—' : f.hoursLeft)) +
      tile('Runs out', esc(f.runsOutAt ? when(f.runsOutAt) : 'not this month'), 'at the current pace') +
      tile('Forecast level', esc(f.target == null ? '—' : f.target), 'what the next look would pick') +
      tile('Snapshots this month', int(cap.snapshotsThisMonth), 'taken every 15 minutes') + '</div>' +
      '<h3 class="ad-h3">Use per plan (last ' + esc(f.windowHours == null ? '—' : f.windowHours) + ' hours, up to 7 days)</h3>' +
      table(['Paying plan', 'Pace', 'Voice', 'Video'], rateRows, 'No call has been measured yet.') +
      '<h3 class="ad-h3">Projected month end, by capacity level</h3>' +
      table(['If the site runs at', 'Minutes', 'Gigabytes', 'Against the budget'], projRows, 'No forecast yet.') +
      '<h3 class="ad-h3">Changes of level</h3>' + table(['When', 'Level', 'Why'], moves, 'The level has never changed.') + '</section>';
  }

  function liveCard(o) {
    var live = o.live || {};
    var rows = (live.list || []).map(function (r) { return [esc(r.campaign), esc(r.plan), int(r.people), esc(when(r.openedAt))]; });
    return '<section class="bl-card" aria-labelledby="ad-live"><h2 class="bl-h" id="ad-live">Live now</h2>' +
      '<p class="bl-muted">' + int(live.rooms) + ' open room' + (live.rooms === 1 ? '' : 's') + ', ' + int(live.people) + ' ' + (live.people === 1 ? 'person' : 'people') + ' in them.</p>' +
      table(['Campaign', 'Paying plan', 'People', 'Opened'], rows, 'No call is running.') + '</section>';
  }

  function tiersCard(o) {
    var rows = (o.tiers || []).map(function (t) {
      return [esc(t.plan), int(t.people), int(t.aiPeople), int(t.textCredits), int(t.pictures), int(t.listenCredits), usd(t.estimatedUsd),
        int(t.storageOwners) + ' · ' + bytes(t.storageBytes), hours(t.voiceSeconds), hours(t.videoSeconds)];
    });
    var total = (o.tiers || []).reduce(function (n, t) { return n + Number(t.estimatedUsd || 0); }, 0);
    return '<section class="bl-card" aria-labelledby="ad-tiers"><h2 class="bl-h" id="ad-tiers">This month by plan</h2>' +
      '<p class="bl-muted">Since the 1st (UTC). Estimated Foggie cost this month: <strong>' + usd(total) + '</strong> (credits × $0.0005, pictures × $0.0336; an estimate, not Google\'s invoice). Storage: people with campaigns · their pictures. Meeting time is shown under the plan that pays for the campaign.</p>' +
      table(['Plan', 'People', 'Using Foggie', 'Credits', 'Pictures', 'Listening credits', 'Est. cost', 'Storage', 'Voice', 'Video'], rows, 'No data yet.') + '</section>';
  }

  function paymentsCard(o) {
    var p = o.payments || {}, st = p.last30Days || {};
    var tiles = ['processed', 'ignored', 'failed', 'received'].map(function (k) { return tile(k === 'received' ? 'Waiting' : k.charAt(0).toUpperCase() + k.slice(1), int(st[k] || 0), 'last 30 days'); }).join('');
    var subs = (p.subscriptions || []).map(function (s) { return [esc(s.provider), esc(s.plan), esc(s.status), int(s.n)]; });
    var ev = (p.recent || []).map(function (e) {
      var kind = e.status === 'processed' ? 'is-ok' : e.status === 'failed' ? 'is-bad' : e.status === 'received' ? 'is-warn' : 'is-muted';
      return [esc(when(e.receivedAt)), esc(e.type), pill(e.status, kind), esc(e.result || '—'), int(e.attempts)];
    });
    return '<section class="bl-card" aria-labelledby="ad-pay"><h2 class="bl-h" id="ad-pay">Payments</h2>' +
      '<p class="bl-muted">Paddle events as the server recorded them. Each event is applied once; a repeated one is recognised and ignored.</p>' +
      '<div class="bl-tiles ad-tiles">' + tiles + '</div>' +
      '<h3 class="ad-h3">Subscriptions by plan</h3>' + table(['Source', 'Plan', 'Status', 'Accounts'], subs, 'No paid plans yet.') +
      '<h3 class="ad-h3">Latest events</h3>' + table(['Received', 'Type', 'Status', 'Result', 'Tries'], ev, 'No payment event yet.') + '</section>';
  }

  var TOPICS = { bug: 'Bug report', feature: 'Feature request', account: 'Account & campaign', billing: 'Billing', general: 'General', other: 'Other' };
  function messagesCard(m) {
    if (!m) return '';
    var list = (m.messages || []).map(function (x) {
      return '<article class="ad-msg' + (x.status === 'done' ? ' is-done' : '') + '"><header><strong>' + esc(x.name) + '</strong> · <a href="mailto:' + esc(x.email) + '">' + esc(x.email) + '</a> · ' + esc(TOPICS[x.topic] || x.topic) + ' · ' + esc(when(x.createdAt)) +
        ' <button type="button" class="btn btn-secondary btn-sm" data-msg-id="' + esc(x.id) + '" data-msg-status="' + (x.status === 'done' ? 'new' : 'done') + '">' + (x.status === 'done' ? 'Reopen' : 'Mark done') + '</button></header><p>' + esc(x.message) + '</p></article>';
    }).join('');
    return '<section class="bl-card" aria-labelledby="ad-msgs"><h2 class="bl-h" id="ad-msgs">Messages from the contact form ' + pill(int(m.open) + ' new', m.open ? 'is-warn' : 'is-ok') + '</h2>' +
      (list || '<p class="bl-muted">No messages yet.</p>') + '</section>';
  }

  function draw(body, o, msgs) {
    body.innerHTML = alertsCard(o, msgs) + messagesCard(msgs) + capacityCard(o) + liveCard(o) + tiersCard(o) + paymentsCard(o) +
      '<p class="bl-muted ad-foot">As of ' + esc(when(o.asOf)) + ' · month of ' + esc(o.period) + ' (UTC). Nothing on this page changes any plan, limit or setting; the only thing you can do here is mark contact messages done. Email alerts are not included.</p>';
  }

  function unavailable(body) {
    body.innerHTML = '<section class="bl-card"><h2 class="bl-h">Not available</h2><p class="bl-muted">This page is for the site\'s administrators.</p></section>';
  }

  function init(container) {
    var body = container.querySelector('#ad-body');
    var sub = container.querySelector('#ad-sub');
    var btn = container.querySelector('#ad-refresh');
    var alive = true;

    function load() {
      var client = global.FogSupabase && global.FogSupabase.client;
      if (!client || typeof client.rpc !== 'function') { unavailable(body); return; }
      btn.disabled = true;
      body.setAttribute('aria-busy', 'true');
      var msgCall = Promise.resolve(client.rpc('admin_contact_messages')).then(function (x) { return x && !x.error ? x.data : null; }, function () { return null; });
      Promise.resolve(client.rpc('admin_overview')).then(function (r) {
        if (!alive) return;
        btn.disabled = false;
        body.removeAttribute('aria-busy');
        if (!r || r.error || !r.data) { sub.textContent = 'Not available.'; unavailable(body); return; }
        sub.textContent = 'Capacity, usage, estimated cost and payments.';
        return msgCall.then(function (msgs) { if (alive) draw(body, r.data, msgs); });
      }, function () { if (!alive) return; btn.disabled = false; body.removeAttribute('aria-busy'); unavailable(body); });
    }
    function onBody(e) {
      var b = e.target.closest && e.target.closest('[data-msg-id]');
      var client = global.FogSupabase && global.FogSupabase.client;
      if (!b || !client) return;
      b.disabled = true;
      Promise.resolve(client.rpc('admin_contact_mark', { p_id: Number(b.getAttribute('data-msg-id')), p_status: b.getAttribute('data-msg-status') })).then(load, load);
    }
    body.addEventListener('click', onBody);
    btn.addEventListener('click', load);
    load();
    return function cleanup() { alive = false; btn.removeEventListener('click', load); body.removeEventListener('click', onBody); };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.admin = init;
  global.FogAdminPage = { alertsFrom: alertsFrom };
})(typeof window !== 'undefined' ? window : globalThis);
