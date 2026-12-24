/**
 * The #upgrade page since the free core (owner, 2026-12-22): Fog of the Dragon has no plans to sell. The page explains
 * what is free, sells optional one-time Gold Coin packs (Pouch, Chest, Hoard, Vault), links to the external Support Us page, and lets an account
 * that still has a paid subscription from before manage it (Paddle's portal through FogPayments.manage, or the portal
 * link the server stored).
 *
 * Coin packs: the Buy buttons show only while payments are switched on (FogPayments.enabled()). The server decides
 * the price (Paddle) and how many coins a pack adds (private.credit_pack_credits); coins are added only by Paddle's
 * signed webhook, never by this page. A pack the owner hasn't created yet answers "not on sale yet" from the server.
 */
(function (global) {
  'use strict';

  function init(container) {
    const account = global.FogAccount;
    const box = container.querySelector('#fc-free-sub');
    const text = container.querySelector('#fc-free-sub-text');
    const btn = container.querySelector('#fc-free-manage');
    const status = container.querySelector('#fc-free-status');
    const say = (t) => { status.textContent = t; status.hidden = !t; };

    function describe() {
      const plan = account && account.getPlan ? account.getPlan() : null;
      const paid = plan && plan.id && plan.id !== 'free';
      box.hidden = !paid;
      if (paid) text.textContent = `You still have the ${plan.name} subscription from before the free core. It keeps its larger Foggie allowance and picture storage until you cancel it.`;
    }
    describe();
    global.addEventListener('fog:account', describe);

    // ---- Gold Coin packs ----
    const packButtons = Array.from(container.querySelectorAll('[data-pack]'));
    const packNote = container.querySelector('#fc-pack-note');
    const packStatus = container.querySelector('#fc-pack-status');
    const balance = container.querySelector('#fc-pack-balance');
    const sayPack = (t) => { packStatus.textContent = t; packStatus.hidden = !t; };
    const onSale = !!(global.FogPayments && global.FogPayments.coinPacksEnabled && global.FogPayments.coinPacksEnabled());
    packButtons.forEach((b) => { b.hidden = !onSale; });
    packNote.textContent = onSale ? 'One-time packs. Final price with tax is shown at checkout.' : 'Packs: coming soon.';
    function showBalance() {
      const ex = account && account.getExtras ? account.getExtras() : { coins: 0 };
      const n = Number(ex.coins) || 0;
      // The same number as the header pill (both read FogAccount.getExtras().coins), zero included.
      const signedIn = !!(account && account.isSignedIn && account.isSignedIn());
      balance.hidden = !signedIn;
      if (signedIn) balance.innerHTML = `<span class="fod-coin" aria-hidden="true"></span> You have <strong>${account.formatCoins(n)} Gold Coin${n === 1 ? '' : 's'}</strong>`;
    }
    showBalance();
    // The header's "+" (JS/fod-coin-pill.js) lands here on the packs.
    try {
      if (global.sessionStorage.getItem('fod_coin_packs') === '1') {
        global.sessionStorage.removeItem('fod_coin_packs');
        const packsEl = container.querySelector('#fc-packs');
        if (packsEl) global.requestAnimationFrame(() => packsEl.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      }
    } catch (e) { /* storage blocked */ }
    global.addEventListener('fog:account', showBalance);
    // Back from Paddle (?checkout=success): the webhook may take a few seconds; read the balance again.
    if (/[?&]checkout=success\b/.test(global.location.search) && account && account.refreshPlan) {
      sayPack('Thank you! Your Gold Coins appear here as soon as Paddle confirms the payment.');
      global.setTimeout(() => { account.refreshPlan(); }, 4000);
    }
    const onPack = async (e) => {
      const b = e.target.closest('[data-pack]');
      if (!b || !onSale) return;
      packButtons.forEach((x) => { x.disabled = true; });
      sayPack('Opening the secure checkout…');
      const r = await global.FogPayments.buy(b.getAttribute('data-pack'), null, global.location.href);
      packButtons.forEach((x) => { x.disabled = false; });
      sayPack(r.ok ? '' : r.message);
    };
    container.addEventListener('click', onPack);

    // ---- Support Us (external page; JS/support.js) ----
    const supportOpen = !!(global.FogSupport && global.FogSupport.reveal(container));
    container.querySelector('#fc-support-closed').hidden = supportOpen;

    btn.addEventListener('click', async () => {
      const info = account.getPlanInfo && account.getPlanInfo();
      if (global.FogPayments && global.FogPayments.enabled()) {
        say('Opening your subscription…');
        const m = await global.FogPayments.manage();
        say(m.ok ? '' : m.message);
      } else if (info && info.portalUrl) {
        global.open(info.portalUrl, '_blank', 'noopener');
      } else {
        say('Your subscription can\'t be managed from here right now. Write to support@fogofthedragon.com and we\'ll help.');
      }
    });

    return function cleanup() {
      global.removeEventListener('fog:account', describe);
      global.removeEventListener('fog:account', showBalance);
      container.removeEventListener('click', onPack);
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.upgrade = init;
})(window);
