/**
 * Contact page. "Send Message" posts to the Edge Function contact-send, which stores the message (database function
 * submit_contact_message, see supabase/migrations/20261218120000_contact_messages.sql) and emails it to the support inbox;
 * it works without any email app. If the function is not reachable, the database function is called directly (the message
 * is then stored and shown on the admin page, without the email). The address is shown with a
 * Copy button for people who would rather write from their own mail. If sending fails (offline, server down), the text
 * stays in the form and the page says so.
 */
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('contact-form');
  const status = document.getElementById('contact-status');
  const supportEmail = 'support@fogofthedragon.com';
  const say = (text, kind) => {
    if (!status) return;
    status.textContent = text;
    status.dataset.kind = kind || '';
    status.hidden = !text;
    if (text) status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  // Copy the address (works without an email app)
  document.querySelectorAll('[data-copy-email]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const done = () => { const old = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = old; }, 1600); };
      try { await navigator.clipboard.writeText(supportEmail); done(); return; } catch (e) { /* fall through */ }
      const t = document.createElement('textarea');
      t.value = supportEmail; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); done(); } catch (e) { say('Copy this address: ' + supportEmail, 'info'); }
      t.remove();
    });
  });

  if (!form) return;
  const cfg = window.FOG_SUPABASE_CONFIG || {};
  const submitBtn = form.querySelector('button[type="submit"]');
  let sending = false;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending || !form.reportValidity()) return;
    if (!cfg.url || !cfg.publishableKey) { say('Sending is not available right now. Please email us at ' + supportEmail + '.', 'error'); return; }
    sending = true;
    if (submitBtn) submitBtn.disabled = true;
    say('Sending…', 'info');
    try {
      const payload = JSON.stringify({
        p_name: document.getElementById('contact-name').value,
        p_email: document.getElementById('contact-email').value,
        p_topic: document.getElementById('contact-subject').value,
        p_message: document.getElementById('contact-message').value,
        p_website: (document.getElementById('contact-website') || {}).value || '',
      });
      const post = (path) => fetch(cfg.url + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: cfg.publishableKey, Authorization: 'Bearer ' + cfg.publishableKey },
        body: payload,
      });
      let res = null;
      try { res = await post('/functions/v1/contact-send'); } catch (e) { res = null; }
      if (!res || !res.ok) res = await post('/rest/v1/rpc/submit_contact_message');   // the function is not there (yet): store it anyway
      const out = res.ok ? await res.json() : null;
      if (out === 'ok') {
        form.reset();
        say('Thank you, your message was sent. We will reply to the email address you gave, usually within 24–48 hours.', 'ok');
      } else {
        say(typeof out === 'string' ? out : 'Your message could not be sent. It is still in the form; please try again, or email us at ' + supportEmail + '.', 'error');
      }
    } catch (err) {
      say('Your message could not be sent (no connection?). It is still in the form; please try again, or email us at ' + supportEmail + '.', 'error');
    } finally {
      sending = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  });
});
