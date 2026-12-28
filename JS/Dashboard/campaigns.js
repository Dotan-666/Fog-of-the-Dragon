/**
 * Campaigns page init (runs each time the router loads campaigns.html).
 * Campaigns you run and campaigns you joined, and the archive, come from FogCampaignStore (Supabase). No quota since the
 * free core (2026-12-22).
 */
(function (global) {
  'use strict';

  const ICONS = {
    layers: '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>',
    dots: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="5" r="1"></circle><circle cx="12" cy="12" r="1"></circle><circle cx="12" cy="19" r="1"></circle></svg>',
    edit: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>',
    archive: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><line x1="10" y1="12" x2="14" y2="12"></line></svg>',
    trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>',
    party: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M17 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path><path d="M21 21v-2a4 4 0 0 0-3-3.85"></path><path d="M11 7a4 4 0 1 0-8 0 4 4 0 0 0 8 0z"></path><path d="M3 21v-2a4 4 0 0 1 5-3.87"></path></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>',
    archiveRow: '<svg class="icon text-muted" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><line x1="10" y1="12" x2="14" y2="12"></line></svg>',
  };

  function esc(s) {
    return global.FogAccount.escapeHtml(s);
  }

  /** Address of a campaign's own workspace (Pages/campaign.html). The campaign id is in the address, so it survives a refresh. */
  function campaignUrl(id, section) {
    return 'campaign.html?c=' + encodeURIComponent(id) + '#' + section;
  }

  function dmName() {
    const acc = global.FogAccount.getAccount();
    return (acc && (acc.profile.displayName || acc.profile.email)) || 'You';
  }

  function formatDate(iso) {
    return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: '2-digit' });
  }

  function artwork(c) {
    if (global.FogCampaignStore.isSafeCoverUrl(c.coverUrl)) {
      return `<img src="${c.coverUrl}" alt="" class="campaign-artwork-img">`;
    }
    // No cover of its own: the campaign's painted plate (the same scene as its Overview hero), or its initial if plates aren't loaded.
    if (global.FodPlates) return `<img src="${esc(global.FodPlates.campaignCover(c.id))}" alt="" class="campaign-artwork-img" loading="lazy">`;
    const initial = (String(c.name || '').trim().replace(/^(the|a|an)\s+/i, '').charAt(0) || '?').toUpperCase();
    return `<div class="campaign-artwork-fallback" style="display: flex;" aria-hidden="true"><span class="fallback-title">${esc(initial)}</span></div>`;
  }

  function phaseLabel(c) {
    return c.phase === 'started' ? 'In progress' : 'Gathering party';
  }

  function renderCard(c) {
    const id = esc(c.id);
    const isDm = c.role === 'dm';
    return `
      <article class="campaign-card" data-id="${id}">
        <div class="campaign-artwork-wrap">
          ${artwork(c)}
          <span class="campaign-status-badge">${isDm ? 'DM' : 'Player'} · ${phaseLabel(c)}</span>
          ${isDm ? `<div class="campaign-card-menu">
            <button class="btn-card-menu-trigger" aria-label="Options for ${esc(c.name)}">${ICONS.dots}</button>
            <div class="card-dropdown-menu">
              <button class="dropdown-item" data-action="settings" data-id="${id}">${ICONS.edit}<span>Campaign Settings</span></button>
              <button class="dropdown-item" data-action="archive" data-id="${id}">${ICONS.archive}<span>Archive</span></button>
              <div class="dropdown-divider"></div>
              <button class="dropdown-item item-danger" data-action="delete" data-id="${id}">${ICONS.trash}<span>Delete</span></button>
            </div>
          </div>` : ''}
        </div>
        <div class="campaign-card-body">
          <h3 class="campaign-card-title">${esc(c.name)}</h3>
          <div class="campaign-card-meta">
            <div class="meta-row">${ICONS.party}<span>${c.memberCount} / ${c.requiredPlayers} people joined, DM included · ${c.playersWithCharacters || 0} character${c.playersWithCharacters === 1 ? "" : "s"} ready</span></div>
            <div class="meta-row">${ICONS.calendar}<span>Starting level <span class="meta-highlight">${c.startingLevel}</span></span></div>
          </div>
          <div class="campaign-card-footer">
            <button class="btn btn-primary btn-block" data-action="open" data-id="${id}">Open Campaign</button>
          </div>
        </div>
      </article>`;
  }

  function renderArchivedRow(c) {
    return `
      <article class="archived-row" data-id="${esc(c.id)}">
        <div class="archived-info">
          ${ICONS.archiveRow}
          <div>
            <h4 class="archived-title">${esc(c.name)}</h4>
            <div class="archived-meta-inline">
              <span>${c.role === 'dm' ? 'DM: ' + esc(dmName()) : 'Player'}</span>
              <span>•</span>
              <span>${c.requiredPlayers} ${c.requiredPlayers === 1 ? 'Person' : 'People'}</span>
              <span>•</span>
              <span>Archived ${esc(formatDate(c.archivedAt))}</span>
            </div>
          </div>
        </div>
        <div class="archived-actions">
          <button class="btn btn-ghost-dark btn-sm" data-action="open" data-id="${esc(c.id)}">View Archive</button>
        </div>
      </article>`;
  }

  const SORTS = {
    recent: (a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
    name: (a, b) => a.name.localeCompare(b.name),
    players: (a, b) => b.requiredPlayers - a.requiredPlayers || a.name.localeCompare(b.name),
  };

  function init(container, params) {
    const store = global.FogCampaignStore;
    // params.start: kept for old links; #start now opens Home (home.js), which has its own Resume Campaign.
    let deciding = !!(params && params.start);
    if (deciding) global.history.replaceState(null, '', '#campaigns');
    const router = global.FogDashboardRouter;
    const grid = container.querySelector('#active-campaigns-grid');
    const activeSection = container.querySelector('#active-campaigns-section');
    const empty = container.querySelector('#campaigns-empty-state');
    const archivedSection = container.querySelector('#archived-campaigns-section');
    const archivedList = container.querySelector('#archived-campaigns-list');
    const sort = container.querySelector('#campaign-sort-select');
    const pageMessage = container.querySelector('#campaigns-page-message');
    const quota = container.querySelector('#campaigns-dm-quota');
    const resume = container.querySelector('#campaigns-resume');
    const modal = container.querySelector('#join-campaign-modal');
    const codeInput = container.querySelector('#campaign-code-input');
    const joinStatus = container.querySelector('#join-campaign-status');

    function showMessage(text) {
      pageMessage.textContent = text;
      pageMessage.hidden = !text;
    }
    // An invite link (…dashboard.html#join/FOD-1234-AB) or a code typed in any case → the code (2026-12-28)
    function codeOf(text) {
      const raw = String(text || '');
      let s = raw;
      try { s = decodeURIComponent(raw); } catch (e) { s = raw; }
      const m = /FOD-\d{4}-[A-Z]{2}/i.exec(s);
      return m ? m[0].toUpperCase() : raw.trim();
    }
    // A pasted link shows as its code at once, so the box reads what will be sent
    codeInput.addEventListener('paste', () => setTimeout(() => {
      const c = codeOf(codeInput.value);
      if (c !== codeInput.value && /^FOD-\d{4}-[A-Z]{2}$/.test(c)) codeInput.value = c;
    }, 0));

    let campaigns = [];
    let alive = true;

    /** Active campaigns you joined as a player (the database allows at most PLAYER_CAMPAIGN_LIMIT). */
    function playerCount() {
      return campaigns.filter((c) => c.role === 'player' && c.status === 'active').length;
    }

    async function load() {
      const res = await store.list();
      if (!alive) return;
      if (!res.ok) {
        showMessage(res.message);
        campaigns = [];
      } else {
        campaigns = res.campaigns;
      }
      if (deciding && res.ok) {
        deciding = false;
        const active = campaigns.filter((c) => c.status === 'active');
        // Most people play one campaign: open it. With none, the next step is making one (one field).
        if (active.length === 1) { global.location.replace(campaignUrl(active[0].id, 'overview')); return; }
        if (!campaigns.length) { router.navigateTo('#create-campaign'); return; }
      }
      render();
      drawResume();
    }

    /** "Resume Campaign: <name> — Next Session <day, time>" from the scheduler's next meeting in your campaigns. */
    async function drawResume() {
      if (!resume || !store.nextSession) return;
      const next = await store.nextSession(campaigns);
      if (!alive) return;
      if (store.rememberResume) store.rememberResume(next);
      resume.hidden = !next;
      if (!next) { resume.innerHTML = ''; return; }
      const when = new Date(next.startsAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const started = new Date(next.startsAt).getTime() <= Date.now();
      resume.innerHTML = `<p class="cr-text"><span class="cr-label">Resume Campaign:</span> <span class="cr-name">${esc(next.campaignName)}</span>` +
        `<span class="cr-when">${started ? 'Session started' : 'Next Session'} ${esc(when)}${next.title ? ' · ' + esc(next.title) : ''}</span></p>` +
        `<a class="btn btn-primary btn-sm" href="${esc(campaignUrl(next.campaignId, 'overview'))}">Open campaign</a>`;
    }

    function render() {
      const active = campaigns.filter((c) => c.status === 'active').sort(SORTS[sort.value] || SORTS.recent);
      const archived = campaigns.filter((c) => c.status === 'archived').sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
      grid.innerHTML = active.map(renderCard).join('');
      activeSection.hidden = active.length === 0;
      empty.hidden = active.length > 0;
      archivedList.innerHTML = archived.map(renderArchivedRow).join('');
      archivedSection.hidden = archived.length === 0;
      drawQuota();
      oneLead();
    }
    /** One primary at a time: the first campaign's Open (or the empty page's Create); the header's Create and the other
     *  cards' Open stay secondary. */
    function oneLead() {
      const header = container.querySelector('#btn-create-campaign-header');
      grid.querySelectorAll('[data-action="open"].btn').forEach((b, i) => { b.classList.toggle('btn-primary', i === 0); b.classList.toggle('btn-secondary', i > 0); });
      if (header) { header.classList.remove('btn-primary'); header.classList.add('btn-secondary'); }
    }

    /** "1 / 1 Active DM Campaign": only for accounts with the free limit (Supporters and older subscriptions have none). */
    function dmActive() { return campaigns.filter((c) => c.role === 'dm' && c.status === 'active').length; }
    function drawQuota() {
      if (!quota) return;
      const limit = store.plan().activeCampaigns;
      quota.hidden = !Number.isFinite(limit);
      if (quota.hidden) return;
      const n = dmActive();
      quota.textContent = `${n} / ${limit} Active DM Campaign${limit === 1 ? '' : 's'}`;
      quota.classList.toggle('is-full', n >= limit);
      quota.title = n >= limit ? 'A free account runs one active campaign as Dungeon Master, and joining as a player is unlimited.' : '';
    }
    global.addEventListener('fog:account', drawQuota);

    async function startCreate() {
      if (dmActive() >= store.plan().activeCampaigns) {
        // See plans, archive the running campaign, or not now (FogCampaignStore.limitPrompt).
        const v = store.limitPrompt ? await store.limitPrompt() : null;
        if (!alive) return;
        if (v !== 'archived') { if (!store.limitPrompt) showMessage(store.limitMessage ? store.limitMessage('Archive one to make room, or choose a plan.') : ''); return; }
      }
      router.navigateTo('#create-campaign');
    }

    // Card, menu and archive buttons. One delegated listener on the fragment root (replaced on every visit,
    // unlike #page-content) survives re-renders without piling up.
    const root = container.querySelector('.campaigns-page-container');
    root.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.getAttribute('data-id');
      const campaign = campaigns.find((c) => c.id === id);
      if (!campaign) return;
      const action = btn.getAttribute('data-action');
      if (action === 'open') {
        // Opens the campaign's own workspace on its Overview (settings live inside the workspace).
        global.location.href = campaignUrl(id, 'overview');
      } else if (action === 'settings') {
        global.location.href = campaignUrl(id, 'settings');
      } else if (action === 'archive') {
        // Archiving is reversible, so it is not confirmed: the toast offers Undo for 8 seconds (DESIGN_SYSTEM.md 8.9).
        const res = await store.archive(id);
        if (!res.ok) { showMessage(res.message); return; }
        load();
        if (global.FodUI) {
          global.FodUI.toast(`"${campaign.name}" moved to the archive.`, {
            actionLabel: 'Undo',
            duration: 8000,
            onAction: async () => {
              const back = await store.restore(id);
              if (!back.ok) global.FodUI.toast(back.message, { kind: 'error' });
              if (alive) load();
            },
          });
        } else {
          showMessage(`"${campaign.name}" moved to the archive with its info and settings.`);
        }
      } else if (action === 'delete') {
        const sure = global.FodUI
          ? await global.FodUI.confirm({
            title: `Delete "${campaign.name}"?`,
            message: 'It is deleted for everyone in it and can’t be undone, so archive it instead to keep its details.',
            confirmLabel: 'Delete campaign',
            danger: true,
          })
          : global.confirm(`Permanently delete "${campaign.name}" for everyone in it?`);
        if (!sure) return;
        const res = await store.remove(id);
        showMessage(res.ok ? `"${campaign.name}" was deleted.` : res.message);
        load();
      }
    });

    sort.addEventListener('change', render);
    container.querySelector('#btn-create-campaign-header').addEventListener('click', startCreate);
    container.querySelector('#btn-empty-create').addEventListener('click', startCreate);

    // Join modal: joins with the DM's invite code, then opens the campaign to choose a character.
    function openModal() {
      joinStatus.hidden = true;
      if (playerCount() >= store.PLAYER_CAMPAIGN_LIMIT) {
        joinStatus.textContent = `You are already a player in ${store.PLAYER_CAMPAIGN_LIMIT} active campaigns, the most allowed, so leave one before joining another.`;
        joinStatus.hidden = false;
      }
      modal.classList.remove('hidden');
      modal.setAttribute('aria-hidden', 'false');
      setTimeout(() => codeInput.focus(), 100);
    }

    function closeModal() {
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
      codeInput.value = '';
    }

    // An invite link (#join/<code>, or one remembered before signing up) opens the join step with the code filled in:
    // one tap on "Join" and the player is in.
    (function inviteFromLink() {
      let code = (/^#join\/([A-Za-z0-9_-]{3,40})$/.exec(global.location.hash || '') || [])[1] || '';
      try {
        if (!code) code = global.localStorage.getItem('fod_pending_join') || '';
        global.localStorage.removeItem('fod_pending_join');
      } catch (e) { /* storage blocked */ }
      if (!code) {
        // #join without a code (from the first-campaign form): the join step, empty.
        if (global.location.hash === '#join') { deciding = false; global.history.replaceState(null, '', '#campaigns'); openModal(); }
        return;
      }
      deciding = false; // an invite waits: stay here and join, don't jump to another campaign
      if (/^#join\//.test(global.location.hash)) global.history.replaceState(null, '', '#campaigns');
      openModal();
      codeInput.value = code;
      const title = container.querySelector('#join-modal-title');
      if (title) title.textContent = 'You were invited to a campaign';
      const sub = container.querySelector('#join-campaign-modal .modal-subtitle');
      if (sub) sub.textContent = 'Your Dungeon Master sent you this invite: choose Join to enter the party.';
      const submit = container.querySelector('#join-campaign-form [type=submit]');
      setTimeout(() => (submit || codeInput).focus(), 120);
    })();

    container.querySelector('#btn-join-campaign-header').addEventListener('click', openModal);
    container.querySelector('#btn-empty-join').addEventListener('click', openModal);
    container.querySelector('#modal-close-btn').addEventListener('click', closeModal);
    container.querySelector('#modal-cancel-btn').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    const joinForm = container.querySelector('#join-campaign-form');
    joinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submit = joinForm.querySelector('[type=submit]');
      if (submit) submit.disabled = true;
      joinStatus.textContent = 'Joining…';
      joinStatus.hidden = false;
      const res = await store.join(codeOf(codeInput.value));
      if (submit) submit.disabled = false;
      if (!alive) return;
      if (!res.ok) {
        joinStatus.textContent = res.message;
        return;
      }
      closeModal();
      // A new player lands on the campaign hub (next session, last recap, party); choosing a character can wait.
      global.location.href = campaignUrl(res.id, 'overview');
    });

    function onKeydown(e) {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal();
    }
    document.addEventListener('keydown', onKeydown);

    render();
    load();
    return function cleanup() {
      alive = false;
      document.removeEventListener('keydown', onKeydown);
      global.removeEventListener('fog:account', drawQuota);
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.campaigns = init;
})(window);
