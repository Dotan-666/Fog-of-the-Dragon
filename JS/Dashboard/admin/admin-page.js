/**
 * Admin page (#admin): the site owner's view of usage, cost and payments. (Meeting in the Fog capacity left with the
 * call itself on 2026-12-22.)
 *
 * Read-only apart from marking contact messages done. The figures come from one database function, admin_overview(), and the
 * contact messages from admin_contact_messages(); both answer only for users in the app_admins list; anyone else (and a database that does not have the function yet) gets "Not available" and no data.
 * Nothing here changes any data, plan or setting. Costs shown are ESTIMATES (credits x US$0.0005 + pictures x US$0.0336),
 * not an invoice; email alerts are not part of this page (a new service), alerts are shown on screen.
 */
(function (global) {
  'use strict';

  var TIER_NAMES = ['Free', 'Starter', 'Print & Prep', 'DM Pro']; // ranks 0–3 (renamed 2026-12-24; plan ids unchanged)

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function int(n) { return Number(n || 0).toLocaleString('en-US'); }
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
    var pay = o.payments || {};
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

  function alertsCard(o, msgs) {
    var list = alertsFrom(o);
    if (msgs && Number(msgs.open) > 0) list.unshift({ level: 'warn', text: int(msgs.open) + ' new message' + (msgs.open === 1 ? '' : 's') + ' from the contact form.' });
    return '<section class="bl-card ad-alerts" aria-labelledby="ad-al"><h2 class="bl-h" id="ad-al">Needs attention</h2>' +
      (list.length ? '<ul class="ad-alert-list">' + list.map(function (a) { return '<li class="ad-alert is-' + a.level + '">' + esc(a.text) + '</li>'; }).join('') + '</ul>'
        : '<p class="bl-muted">Nothing needs attention right now.</p>') + '</section>';
  }

  function tiersCard(o) {
    var rows = (o.tiers || []).map(function (t) {
      return [esc(t.plan), int(t.people), int(t.aiPeople), int(t.textCredits), int(t.pictures), int(t.listenCredits), usd(t.estimatedUsd),
        int(t.storageOwners) + ' · ' + bytes(t.storageBytes)];
    });
    var total = (o.tiers || []).reduce(function (n, t) { return n + Number(t.estimatedUsd || 0); }, 0);
    return '<section class="bl-card" aria-labelledby="ad-tiers"><h2 class="bl-h" id="ad-tiers">This month by plan</h2>' +
      '<p class="bl-muted">Since the 1st (UTC). Estimated Foggie cost this month: <strong>' + usd(total) + '</strong> (credits × $0.0005, pictures × $0.0336; an estimate, not Google\'s invoice). Storage: people with campaigns · their pictures.</p>' +
      table(['Plan', 'People', 'Using Foggie', 'Credits', 'Pictures', 'Listening credits', 'Est. cost', 'Storage'], rows, 'No data yet.') + '</section>';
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
    body.innerHTML = alertsCard(o, msgs) + messagesCard(msgs) + tiersCard(o) + paymentsCard(o) +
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
