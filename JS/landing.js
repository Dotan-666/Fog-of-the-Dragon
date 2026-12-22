/* ==========================================================================
   FOG OF THE DRAGON - Interactive Logic (landing.js) - landing page
   File: JD/landing.js
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  // Mobile Navigation Menu Toggle
  const mobileToggle = document.getElementById('mobileToggle');
  const navLinks = document.getElementById('navLinks');

  if (mobileToggle && navLinks) {
    mobileToggle.addEventListener('click', () => {
      const expanded = mobileToggle.getAttribute('aria-expanded') === 'true';
      mobileToggle.setAttribute('aria-expanded', !expanded);
      navLinks.classList.toggle('active');
    });
  }

  // FAQ Accordion Interactivity
  const faqItems = document.querySelectorAll('.faq-item');
  faqItems.forEach(item => {
    const trigger = item.querySelector('.faq-trigger');
    trigger.addEventListener('click', () => {
      const isOpen = item.classList.contains('open');

      // Close all items
      faqItems.forEach(i => {
        i.classList.remove('open');
        const btn = i.querySelector('.faq-trigger');
        if (btn) btn.setAttribute('aria-expanded', 'false');
      });

      // Toggle current item if it wasn't open
      if (!isOpen) {
        item.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
      }
    });
  });

  // Scroll Intersection Observer for smooth Fade-in Animations
  const observerOptions = {
    threshold: 0.1,
    rootMargin: '0px 0px -40px 0px'
  };

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
      }
    });
  }, observerOptions);

  document.querySelectorAll('.fade-in').forEach(el => observer.observe(el));

  initToolTabs();
  initHeroTracker();
  initSchedulePreview();
  initBestiary();

  // Visitors with a stored Supabase session get a direct way back to the dashboard instead of "Log In".
  // (The dashboard itself verifies the session; this only picks the link.)
  const loginLink = document.querySelector('.nav-actions a[href="Pages/Auth/login.html"]');
  let hasSession = false;
  try {
    hasSession = Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k));
  } catch (e) { /* storage unavailable */ }
  if (loginLink && hasSession) {
    loginLink.textContent = 'Dashboard';
    loginLink.setAttribute('href', 'Pages/dashboard.html#campaigns');
  }
  if (hasSession) initResume();
});

// ---------------------------------------------------------------------------
// Resume: "Resume Campaign: <name> — Next Session <day, time>" for a signed-in visitor. This page loads no database
// code, so it reads what the Dashboard last saw (localStorage 'fod_resume', written by FogCampaignStore.rememberResume),
// only for the account that is signed in here, and only while that session is still ahead (or started < 4 hours ago).
// ---------------------------------------------------------------------------
function initResume() {
  const box = document.getElementById('fc-resume');
  if (!box) return;
  let r = null;
  let uid = null;
  try {
    r = JSON.parse(localStorage.getItem('fod_resume') || 'null');
    const k = Object.keys(localStorage).find((key) => /^sb-.+-auth-token$/.test(key));
    const tok = k ? JSON.parse(localStorage.getItem(k) || 'null') : null;
    uid = tok && tok.user && tok.user.id;
  } catch (e) { return; }
  if (!r || r.v !== 1 || !r.campaignId || !r.startsAt || (uid && r.uid !== uid)) return;
  const t = new Date(r.startsAt).getTime();
  if (!Number.isFinite(t) || t < Date.now() - 4 * 3600 * 1000) return;
  const when = new Date(t).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const text = document.createElement('span');
  text.className = 'fc-resume-text';
  const label = document.createElement('span');
  label.textContent = 'Resume Campaign: ';
  const name = document.createElement('span');
  name.className = 'fc-resume-name';
  name.textContent = String(r.campaignName || 'your campaign');
  const sub = document.createElement('span');
  sub.className = 'fc-resume-when';
  sub.textContent = (t <= Date.now() ? 'Session started ' : 'Next Session ') + when;
  text.append(label, name, sub);
  const go = document.createElement('a');
  go.className = 'btn btn-primary btn-sm';
  go.href = 'Pages/campaign.html?c=' + encodeURIComponent(r.campaignId) + '#overview';
  go.textContent = 'Open campaign';
  box.replaceChildren(text, go);
  box.hidden = false;
}

// ---------------------------------------------------------------------------
// The four tools: an accessible tab list (arrow keys move between tabs)
// ---------------------------------------------------------------------------
function initToolTabs() {
  const tabs = Array.from(document.querySelectorAll('.fc-tabs [role="tab"]'));
  if (!tabs.length) return;
  const select = (tab, focus) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    });
    if (focus) tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab, false));
    tab.addEventListener('keydown', (e) => {
      let next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = tabs[(i + 1) % tabs.length];
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = tabs[(i - 1 + tabs.length) % tabs.length];
      else if (e.key === 'Home') next = tabs[0];
      else if (e.key === 'End') next = tabs[tabs.length - 1];
      if (next) { e.preventDefault(); select(next, true); }
    });
  });
}

// ---------------------------------------------------------------------------
// Hero preview: "Next turn" moves the highlight down the order, then starts the next round
// ---------------------------------------------------------------------------
function initHeroTracker() {
  const list = document.getElementById('fc-hero-init');
  const btn = document.getElementById('fc-next-turn');
  const round = document.getElementById('fc-round');
  if (!list || !btn) return;
  btn.addEventListener('click', () => {
    const rows = Array.from(list.children);
    const i = rows.findIndex((r) => r.classList.contains('is-turn'));
    rows.forEach((r) => r.classList.remove('is-turn'));
    const next = (i + 1) % rows.length;
    rows[next].classList.add('is-turn');
    if (next === 0 && round) round.textContent = String(Number(round.textContent || '1') + 1);
  });
}

// ---------------------------------------------------------------------------
// Next session preview: the Yes / No answer changes the head count
// ---------------------------------------------------------------------------
function initSchedulePreview() {
  const group = document.querySelector('.fc-yesno');
  const going = document.getElementById('fc-going');
  if (!group || !going) return;
  const buttons = Array.from(group.querySelectorAll('button'));
  buttons.forEach((b, i) => b.addEventListener('click', () => {
    buttons.forEach((x) => {
      const on = x === b;
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
      x.classList.toggle('btn-primary', on);
      x.classList.toggle('btn-secondary', !on);
    });
    going.textContent = (i === 0 ? 4 : 3) + ' of 5 players are coming';
  }));
}

// ---------------------------------------------------------------------------
// Bestiary preview: four featured monsters; typing searches all 330 (the SRD file loads on first search)
// and "Add" rolls initiative and puts the monster in order in "Your encounter".
// ---------------------------------------------------------------------------
function initBestiary() {
  const list = document.getElementById('fc-beasts');
  const input = document.getElementById('fc-beast-q');
  const status = document.getElementById('fc-beast-status');
  const enc = document.getElementById('fc-enc');
  const empty = document.getElementById('fc-enc-empty');
  const count = document.getElementById('fc-enc-count');
  if (!list || !input || !enc) return;

  const featured = list.innerHTML;
  const MAX_IN_FIGHT = 8;
  let monsters = null;
  let loading = null;
  let timer = 0;

  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const signed = (n) => (n >= 0 ? '+' : '') + n;

  function load() {
    if (!loading) {
      loading = fetch('Assets/Data/srd-5.2.1-monsters.json')
        .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .then((d) => {
          monsters = (d.monsters || []).map((m) => ({
            id: m.id, name: m.name,
            meta: m.size + ' ' + m.type + ' · CR ' + m.cr,
            ac: parseInt(m.ac, 10) || 10,
            hp: Number(m.hpAverage) || parseInt(m.hp, 10) || 1,
            init: parseInt(String(m.initiative || '0').replace('−', '-'), 10) || 0,
          }));
          return monsters;
        })
        .catch(() => { loading = null; status.textContent = 'The bestiary could not load. Check your connection and try again.'; return null; });
    }
    return loading;
  }

  function card(m) {
    return '<li data-id="' + esc(m.id) + '" data-name="' + esc(m.name) + '" data-meta="' + esc(m.meta) + '" data-ac="' + m.ac + '" data-hp="' + m.hp + '" data-init="' + m.init + '">' +
      '<img src="Assets/Images/monsters/' + esc(m.id) + '.webp" alt="" width="88" height="88" loading="lazy" onerror="this.style.visibility=\'hidden\'">' +
      '<div><h3>' + esc(m.name) + '</h3><p>' + esc(m.meta) + '</p><p class="fc-stats"><span>AC ' + m.ac + '</span><span>HP ' + m.hp + '</span><span>Init ' + signed(m.init) + '</span></p></div>' +
      '<button type="button" class="btn btn-sm btn-secondary">Add</button></li>';
  }

  async function search() {
    const q = input.value.trim().toLowerCase();
    if (!q) { list.innerHTML = featured; status.textContent = ''; return; }
    if (!monsters) status.textContent = 'Opening the bestiary…';
    const all = await load();
    if (!all || input.value.trim().toLowerCase() !== q) return;
    const starts = all.filter((m) => m.name.toLowerCase().startsWith(q));
    const contains = all.filter((m) => !m.name.toLowerCase().startsWith(q) && m.name.toLowerCase().includes(q));
    const hits = starts.concat(contains);
    list.innerHTML = hits.slice(0, 4).map(card).join('');
    status.textContent = hits.length
      ? (hits.length > 4 ? 'Showing 4 of ' + hits.length + ' matches.' : hits.length + (hits.length === 1 ? ' match.' : ' matches.'))
      : 'No monster called “' + input.value.trim() + '”.';
  }

  input.addEventListener('focus', load, { once: true });
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 120); });

  function refreshCount() {
    const n = enc.children.length;
    count.textContent = n + (n === 1 ? ' monster' : ' monsters');
    empty.hidden = n > 0;
  }

  list.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    const li = btn && btn.closest('li');
    if (!li) return;
    if (enc.children.length >= MAX_IN_FIGHT) { status.textContent = 'That is a big fight! Remove a monster to add another.'; return; }
    const mod = Number(li.dataset.init) || 0;
    const roll = 1 + Math.floor(Math.random() * 20) + mod;
    const same = Array.from(enc.children).filter((r) => r.dataset.base === li.dataset.name).length;
    const name = li.dataset.name + (same ? ' ' + (same + 1) : '');
    const row = document.createElement('li');
    row.dataset.init = String(roll);
    row.dataset.base = li.dataset.name;
    row.innerHTML = '<b>' + roll + '</b><span class="fc-who">' + esc(name) + '<em>AC ' + esc(li.dataset.ac) + '</em></span>' +
      '<span class="fc-hp" style="--hp:100%"><i></i><small>' + esc(li.dataset.hp) + ' / ' + esc(li.dataset.hp) + '</small></span>' +
      '<button type="button" class="fc-remove" aria-label="Remove ' + esc(name) + '">×</button>';
    const after = Array.from(enc.children).find((r) => Number(r.dataset.init) < roll);
    enc.insertBefore(row, after || null);
    row.classList.add('is-new');
    status.textContent = name + ' rolled ' + roll + ' for initiative (d20 ' + signed(mod) + ').';
    refreshCount();
  });

  enc.addEventListener('click', (e) => {
    const btn = e.target.closest('.fc-remove');
    if (!btn) return;
    btn.closest('li').remove();
    refreshCount();
  });
}
