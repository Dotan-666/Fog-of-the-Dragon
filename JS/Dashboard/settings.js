/**
 * Settings page init (#settings). Values are stored with FogSettings (JS/fog-account.js).
 * There is no Save button: every change is stored (and applied) as soon as it is made.
 */
(function (global) {
  'use strict';

  function init(container) {
    const root = container.querySelector('.settings-page');
    const settings = global.FogSettings.get();
    const $ = (sel) => root.querySelector(sel);
    const status = $('#settings-status');

    // 1. Accordions
    root.querySelectorAll('.accordion-header').forEach((header) => {
      header.setAttribute('aria-expanded', String(header.parentElement.classList.contains('open')));
      header.addEventListener('click', () => {
        const open = header.parentElement.classList.toggle('open');
        header.setAttribute('aria-expanded', String(open));
      });
    });

    // 2. Current values + live slider labels
    const sliders = [
      ['#bg-music-slider', '#music-val', 'musicVolume'],
      ['#sfx-slider', '#sfx-val', 'sfxVolume'],
      ['#edge-fog-slider', '#edge-fog-val', 'edgeFog'],
    ];
    sliders.forEach(([input, label, key]) => {
      const el = $(input);
      el.value = settings[key];
      // Edge fog shows its effect while the slider moves (FogSettings.edgeFog), before it is saved.
      const update = () => {
        $(label).textContent = key === 'edgeFog' && Number(el.value) === 0 ? 'Off' : el.value + '%';
        if (key === 'edgeFog' && global.FogSettings.edgeFog) global.FogSettings.edgeFog(Number(el.value));
      };
      el.addEventListener('input', update);
      update();
    });
    $('#text-size-select').value = settings.textSize;
    $('#theme-select').value = settings.theme || 'dark';
    $('#music-toggle').checked = !!settings.musicOn;
    document.getElementById('3d-dice-toggle').checked = !!settings.dice3d;
    $('#autosave-select').value = settings.autosave;

    // Sound: preview music for a few seconds, test the effects at the chosen volume.
    const soundStatus = (text) => {
      status.textContent = text;
      status.hidden = !text;
    };
    $('#music-preview-btn').addEventListener('click', () => {
      if (!global.FogAudio || !global.FogAudio.supported()) {
        soundStatus('This browser can\'t play generated audio.');
        return;
      }
      global.FogAudio.preview(Number($('#bg-music-slider').value));
      soundStatus('Playing a short preview…');
      setTimeout(() => soundStatus(''), 8000);
    });
    $('#sfx-test-btn').addEventListener('click', () => {
      if (!global.FogAudio) return;
      global.FogAudio.apply(Object.assign(global.FogSettings.get(), { sfxVolume: Number($('#sfx-slider').value) }));
      global.FogAudio.sfx('success');
    });

    // 3. Auto-save: every change is stored and applied at once (sliders a moment after you stop moving them).
    let timer = null;
    let clearTimer = null;
    const values = () => ({
      textSize: $('#text-size-select').value,
      theme: $('#theme-select').value,
      musicOn: $('#music-toggle').checked,
      musicVolume: Number($('#bg-music-slider').value),
      sfxVolume: Number($('#sfx-slider').value),
      edgeFog: Number($('#edge-fog-slider').value),
      dice3d: document.getElementById('3d-dice-toggle').checked,
      autosave: $('#autosave-select').value,
    });
    const persist = () => {
      timer = null;
      const res = global.FogSettings.save(values());
      clearTimeout(clearTimer);
      if (!res.ok) { status.textContent = res.message; status.hidden = false; return; }
      status.textContent = 'Saved';
      status.hidden = false;
      clearTimer = setTimeout(() => { status.hidden = true; }, 1800);
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(persist, 300); };
    root.querySelectorAll('select, input[type="checkbox"]:not([data-perk])').forEach((el) => el.addEventListener('change', persist));
    // Supporter perks keep their own switches (JS/fod-perks.js)
    const offPerks = global.FogPerks ? global.FogPerks.bindSettings(root) : () => {};
    root.querySelectorAll('input[type="range"]').forEach((el) => el.addEventListener('input', later));

    // 4. Danger zone (typed confirmation)
    const modal = $('#delete-modal');
    const confirmInput = $('#confirm-input');
    const confirmBtn = $('#confirm-delete-btn');
    let action = null;

    function openModal(type) {
      action = type;
      confirmInput.value = '';
      confirmBtn.disabled = true;
      $('#modal-title').textContent = type === 'account' ? 'Delete Entire Account?' : 'Clear All Campaign Data?';
      $('#modal-description').innerHTML = 'Type <strong class="highlight-text">DELETE</strong> below to permanently ' + (type === 'account'
        ? 'delete your Fog of the Dragon account and profile and remove your campaigns, characters, settings and notifications from this browser.'
        : 'delete every campaign you run as Dungeon Master, active or archived, for everyone in them, keeping campaigns you joined and your characters.');
      modal.classList.add('active');
      confirmInput.focus();
    }

    function closeModal() {
      modal.classList.remove('active');
      action = null;
    }

    root.querySelectorAll('[data-danger]').forEach((btn) => {
      btn.addEventListener('click', () => openModal(btn.getAttribute('data-danger')));
    });
    $('#cancel-delete-btn').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    confirmInput.addEventListener('input', () => {
      confirmBtn.disabled = confirmInput.value.trim() !== 'DELETE';
    });
    confirmBtn.addEventListener('click', async () => {
      if (confirmInput.value.trim() !== 'DELETE') return;
      if (action === 'account') {
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Deleting…';
        const res = await global.FogAccount.deleteAccount();
        if (!res.ok) {
          confirmBtn.textContent = 'Confirm Action';
          closeModal();
          status.textContent = res.message;
          status.hidden = false;
          return;
        }
        global.location.replace('Auth/login.html?reason=deleted');
        return;
      }
      confirmBtn.disabled = true;
      const res = global.FogCampaignStore ? await global.FogCampaignStore.removeAllOwned() : { ok: false, message: 'Campaigns are unavailable.' };
      try {
        global.localStorage.removeItem(global.FogAccount.KEYS.campaigns); // data left by the old browser-only version
      } catch (e) { /* ignore */ }
      closeModal();
      if (!res.ok) {
        status.textContent = res.message;
        status.hidden = false;
        return;
      }
      global.FogNotifications.add({ kind: 'campaign', title: 'Your campaigns were deleted', message: res.count + ' campaign(s) you ran were removed.', link: '#campaigns' });
      status.textContent = res.count + ' campaign(s) you ran were deleted.';
      status.hidden = false;
    });

    function onKeydown(e) {
      if (e.key === 'Escape' && modal.classList.contains('active')) closeModal();
    }
    document.addEventListener('keydown', onKeydown);

    return function cleanup() {
      offPerks();
      document.removeEventListener('keydown', onKeydown);
      clearTimeout(clearTimer);
      if (timer) { clearTimeout(timer); persist(); } // a slider moved just before leaving is kept
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.settings = init;
})(window);
