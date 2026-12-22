/**
 * The #upgrade page since the free core (owner, 2026-12-22): Fog of the Dragon has no plans to sell. The page explains
 * what is free and what Foggie credits are; an account that still has a paid subscription from before sees it here and
 * can manage it (Paddle's portal through FogPayments.manage, or the portal link the server stored). Nothing is bought here.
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

    return function cleanup() { global.removeEventListener('fog:account', describe); };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.upgrade = init;
})(window);
