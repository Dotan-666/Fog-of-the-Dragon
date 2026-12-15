/**
 * Upgrade page init — pricing tabs and fade-in sections inside the dashboard.
 * Same behaviour as switchPricingTab() and the fade-in observer in landing.js, scoped to the fragment.
 */
(function (global) {
  'use strict';

  function init(container) {
    const cleanupTimers = [];
    const monthlyView = container.querySelector('#monthlyView');
    const yearlyView = container.querySelector('#yearlyView');
    const monthlyBtn = container.querySelector('#tabMonthlyBtn');
    const yearlyBtn = container.querySelector('#tabYearlyBtn');

    function switchTab(category) {
      if (!monthlyView || !yearlyView || !monthlyBtn || !yearlyBtn) return;
      const yearly = category === 'yearly';
      yearlyView.classList.toggle('active', yearly);
      monthlyView.classList.toggle('active', !yearly);
      yearlyBtn.classList.toggle('active', yearly);
      monthlyBtn.classList.toggle('active', !yearly);
    }

    // The fragment's inline onclick handlers call a landing-page global that the dashboard doesn't load.
    [[monthlyBtn, 'monthly'], [yearlyBtn, 'yearly']].forEach(([btn, category]) => {
      if (!btn) return;
      btn.removeAttribute('onclick');
      btn.addEventListener('click', () => switchTab(category));
    });

    // The optional "support us" line appears only when the site is configured with a contribution page (JS/support.js).
    if (global.FogSupport) global.FogSupport.reveal(container);

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) entry.target.classList.add('visible');
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
    container.querySelectorAll('.fade-in').forEach((el) => observer.observe(el));

    // Each plan's painted emblem (JS/fod-plates.js) at the top of its card: decorative, so alt="". Without the plates,
    // or if a picture fails to load, the card simply has no emblem.
    if (global.FodPlates && typeof global.FodPlates.planEmblem === 'function') {
      container.querySelectorAll('.pricing-card-header').forEach((head) => {
        const name = head.querySelector('.plan-name');
        const src = name && global.FodPlates.planEmblem(name.textContent);
        if (!src || head.querySelector('.plan-emblem')) return;
        const img = document.createElement('img');
        img.className = 'plan-emblem';
        img.src = src;
        img.alt = '';
        img.width = 72;
        img.height = 72;
        img.decoding = 'async';
        img.addEventListener('error', () => img.remove(), { once: true });
        head.prepend(img);
      });
    }

    // Plan buttons. With payments switched on (FOG_PAYMENTS) a paid plan opens Paddle's checkout (or changes the
    // existing subscription); the plan is activated only when Paddle's signed webhook reaches the server, never by this button.
    const status = document.createElement('p');
    status.className = 'upgrade-status';
    status.setAttribute('role', 'status');
    status.hidden = true;
    container.querySelector('.pricing-tabs').after(status);
    const account = global.FogAccount;
    const payments = global.FogPayments && global.FogPayments.enabled();
    const say = (text) => { status.textContent = text; status.hidden = false; status.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
    const planIds = { Free: 'free', Adventurer: 'adventurer', 'Dungeon Master': 'dungeon-master', Guildmaster: 'guildmaster' };
    const productFor = { adventurer: 'adventurer', 'dungeon-master': 'dm', guildmaster: 'guild' };

    function describe() {
      const current = account.getPlan();
      const info = account.getPlanInfo && account.getPlanInfo();
      container.querySelectorAll('.card-btn').forEach((btn) => {
        let card = btn.parentElement;
        while (card && !card.querySelector('.plan-name')) card = card.parentElement;
        const planName = card ? card.querySelector('.plan-name').textContent.trim() : '';
        const planId = planIds[planName];
        const yearly = !!btn.closest('#yearlyView');
        btn.dataset.planId = planId || '';
        btn.dataset.period = yearly ? 'yearly' : 'monthly';
        if (!btn.dataset.label) btn.dataset.label = btn.textContent;
        if (planId === current.id) {
          const manageable = planId !== 'free' && (payments || (info && info.portalUrl));
          btn.textContent = manageable ? 'Manage Subscription' : 'Your Current Plan';
          btn.setAttribute('aria-disabled', manageable ? 'false' : 'true');
        } else {
          btn.textContent = btn.dataset.label;
          btn.removeAttribute('aria-disabled');
        }
      });
    }
    describe();
    global.addEventListener('fog:account', describe);

    container.querySelectorAll('.card-btn').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        const current = account.getPlan();
        const info = account.getPlanInfo && account.getPlanInfo();
        const planId = btn.dataset.planId;
        const planName = Object.keys(planIds).find((k) => planIds[k] === planId) || 'This plan';
        if (planId === current.id) {
          if (planId !== 'free' && payments) { const m = await global.FogPayments.manage(); if (!m.ok) say(m.message); }
          else if (planId !== 'free' && info && info.portalUrl) global.open(info.portalUrl, '_blank', 'noopener');
          else say(`You're already on the ${current.name} plan.`);
          return;
        }
        if (productFor[planId] && !payments) {
          // Demo checkout: anyone may "buy" a plan with simulated payments while demo payments are on (the server checks this too).
          const d = await global.FogPayments.demo();
          if (d.demoPayments) {
            const product = 'plan_' + productFor[planId] + '_' + btn.dataset.period;
            const prices = { plan_adventurer_monthly: 699, plan_adventurer_yearly: 6999, plan_dm_monthly: 1499, plan_dm_yearly: 14999, plan_guild_monthly: 2999, plan_guild_yearly: 29999 };
            global.FogPayments.buyWithDemoCheckout({ type: 'plan', ref: product, title: planName + (btn.dataset.period === 'yearly' ? ' (yearly)' : ' (monthly)'), unitCents: prices[product], kindLabel: 'Plan (demo payment)' });
            return;
          }
          // Say exactly what is missing for a demo purchase.
          if (d.notSetUp) { say(`${planName} can't be bought with demo payments yet: the demo checkout isn't set up on the server. Run supabase/migrations/20261117120000_marketplace.sql in the SQL Editor.`); return; }
          say(`${planName} can't be bought right now: payments aren't set up yet. You're on the ${current.name} plan in the meantime.`);
          return;
        }
        if (!productFor[planId] || !payments) {
          say(productFor[planId]
            ? `${planName} can't be purchased yet because payments aren't set up. You're on the ${current.name} plan (${current.priceLabel}) in the meantime.`
            : 'The Free plan needs no checkout.');
          return;
        }
        btn.setAttribute('aria-busy', 'true');
        say(`Opening the secure checkout for ${planName}…`);
        const res = await global.FogPayments.buy('plan_' + productFor[planId] + '_' + btn.dataset.period);
        btn.removeAttribute('aria-busy');
        if (!res.ok) say(res.message);
        else if (res.changed) {
          // An existing subscription was changed (prorated by Paddle). The new plan shows once the webhook confirms it.
          say(`Changing your plan to ${planName}… It takes effect as soon as Paddle confirms it.`);
          let tries = 0;
          const t = global.setInterval(async () => {
            tries += 1;
            const plan = await account.refreshPlan();
            if (plan.id === planId) { global.clearInterval(t); say(`You're on the ${plan.name} plan now.`); }
            else if (tries >= 20) { global.clearInterval(t); say('The change hasn\'t been confirmed yet. Reload this page in a minute.'); }
          }, 3000);
          cleanupTimers.push(() => global.clearInterval(t));
        }
      });
    });

    // Back from the checkout: the plan appears once the provider's webhook has arrived (a few seconds). Poll, don't assume.
    if (/[?&]checkout=success/.test(global.location.search)) {
      say('Thank you! Confirming your payment with the provider…');
      let tries = 0;
      const timer = global.setInterval(async () => {
        tries += 1;
        const plan = await account.refreshPlan();
        if (plan.id !== 'free') { global.clearInterval(timer); say(`Your ${plan.name} plan is active. Enjoy!`); }
        else if (tries >= 20) { global.clearInterval(timer); say('The payment hasn\'t been confirmed yet. It can take a minute: reload this page shortly. If your plan still doesn\'t appear, contact support with your receipt.'); }
      }, 3000);
      cleanupTimers.push(() => global.clearInterval(timer));
    }

    return function cleanup() {
      observer.disconnect();
      global.removeEventListener('fog:account', describe);
      cleanupTimers.forEach((fn) => fn());
    };
  }

  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.upgrade = init;
})(window);
