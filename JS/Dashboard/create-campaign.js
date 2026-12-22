/**
 * Create Campaign page init — creates the campaign online through FogCampaignStore (Supabase).
 *
 * The form asks only for a name, a party size and an optional cover. Everything else starts from the defaults
 * below and is changed afterwards in the campaign's Settings, where the new campaign opens.
 * The database needs an adventure for every campaign, so an empty draft adventure named after the campaign is
 * created first (the DM's own, private; it can be switched in Settings).
 */
(function (global) {
  'use strict';

  // What the removed fields defaulted to.
  const DEFAULTS = { description: '', source: 'homebrew', startingLevel: 1 };
  // Read by the Campaign Settings page to show a one-time welcome note.
  const CREATED_KEY = 'fod_campaign_created';

  function init(container) {
    const store = global.FogCampaignStore;
    const advStore = global.FogAdventureStore;
    const form = container.querySelector('.create-campaign-form');
    const plan = store.plan();
    const rulesEdition = (global.FogEditions && global.FogEditions.DEFAULT) || '5e-2024';
    let coverDataUrl = null;
    let busy = false;

    // Message area just above the action buttons
    const message = document.createElement('p');
    message.className = 'create-campaign-message';
    message.setAttribute('role', 'alert');
    message.hidden = true;
    form.querySelector('.form-actions-footer').before(message);
    function showMessage(text) {
      message.textContent = text;
      message.hidden = !text;
      if (text) message.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    function limitText() {
      return `A free account runs ${plan.activeCampaigns} active campaign${plan.activeCampaigns === 1 ? '' : 's'} as Dungeon Master, and yours is in use. Archive it, or become a Supporter, to start another. Joining campaigns as a player is unlimited.`;
    }

    store.canActivateAnother().then((ok) => {
      if (!ok) showMessage(limitText());
    });

    // Party size follows the account plan
    const players = form.querySelector('#required-players');
    if (Number.isFinite(plan.maxPeople)) {
      players.max = String(plan.maxPeople);
      if (Number(players.value) > plan.maxPeople) players.value = String(plan.maxPeople);
    } else {
      players.removeAttribute('max');
    }
    const limitNote = form.querySelector('#required-players-limit');
    if (limitNote) {
      limitNote.textContent = Number.isFinite(plan.maxPeople)
        ? `Up to ${plan.maxPeople} people.`
        : `Your ${plan.name} plan has no party size limit.`;
    }

    // Cover image: click or drop a file; it's resized and kept as a data URL
    const fileInput = form.querySelector('#cover-image-upload');
    const dropzone = form.querySelector('.upload-dropzone');
    const title = dropzone.querySelector('.upload-title');
    fileInput.disabled = false;
    dropzone.setAttribute('role', 'button');
    dropzone.setAttribute('tabindex', '0');
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });
    dropzone.addEventListener('dragover', (e) => e.preventDefault());
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      if (e.dataTransfer.files[0]) useFile(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', () => {
      if (fileInput.files[0]) useFile(fileInput.files[0]);
    });
    function useFile(file) {
      store.compressCover(file).then((url) => {
        coverDataUrl = url;
        let preview = dropzone.querySelector('.cover-preview');
        if (!preview) {
          preview = document.createElement('img');
          preview.className = 'cover-preview';
          preview.alt = 'Cover preview';
          dropzone.prepend(preview);
        }
        preview.src = url;
        title.textContent = `Cover selected: ${file.name} (click to change)`;
        showMessage('');
      }).catch((err) => showMessage(err.message));
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      if (!form.reportValidity()) return;
      const name = form.querySelector('#campaign-name').value.trim();
      if (!name) {
        showMessage('Give your campaign a name.');
        form.querySelector('#campaign-name').focus();
        return;
      }
      if (!advStore) {
        showMessage('Adventures could not be loaded, so a campaign can\'t be created right now. Reload the page.');
        return;
      }
      const submit = form.querySelector('[type=submit]');
      busy = true;
      if (submit) submit.disabled = true;
      const done = (text) => {
        busy = false;
        if (submit) submit.disabled = false;
        showMessage(text);
      };
      showMessage('Creating the campaign…');

      // A refused campaign must not leave a draft adventure behind, so the plan limit is checked first.
      if (!(await store.canActivateAnother())) {
        // Become a Supporter, archive the running campaign (then go on), or not now.
        const v = store.limitPrompt ? await store.limitPrompt() : null;
        if (v !== 'archived') return done(limitText());
        showMessage('Creating the campaign…');
      }

      // Every campaign runs one of the DM's adventures: start it with an empty draft named after the campaign.
      const adv = await advStore.create({ title: name, levelMin: DEFAULTS.startingLevel });
      if (!adv.ok) return done(adv.message);

      const res = await store.create({
        name,
        description: DEFAULTS.description,
        source: DEFAULTS.source,
        startingLevel: DEFAULTS.startingLevel,
        requiredPlayers: players.value,
        adventureId: adv.adventure.id,
        rulesEdition,
        coverDataUrl,
      });
      if (!res.ok) {
        // Remove the draft made for this campaign so it doesn't linger in Adventures.
        const cleanup = typeof advStore.remove === 'function' ? await advStore.remove(adv.adventure.id) : { ok: false };
        return done(res.message + (cleanup.ok ? '' : ` An empty draft adventure "${adv.adventure.title}" was left in Adventures; you can delete it there.`));
      }

      // Open the new campaign's Overview; its welcome note reads this key once.
      try { global.sessionStorage.setItem(CREATED_KEY, res.campaign.id); } catch (err) { /* private mode: no welcome note */ }
      global.location.href = 'campaign.html?c=' + encodeURIComponent(res.campaign.id) + '#overview'; // the Overview leads with the invite link
    });

    return null;
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.createCampaign = init;
})(window);
