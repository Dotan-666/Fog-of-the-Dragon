/**
 * Supabase Edge Function: contact-send. The Contact page posts { p_name, p_email, p_topic, p_message, p_website } here.
 *   1. The message is stored through the database function submit_contact_message (the same checks and limits as ever:
 *      fields, honeypot, 3 per address a day, 30 an hour). Whatever it answers other than 'ok' is passed back.
 *   2. If it stored the message and a RESEND_API_KEY secret exists, the message is emailed to the support inbox with the
 *      sender's address as Reply-To. A failed email never loses the message (it is in the database and the admin page).
 * Answers a JSON string: 'ok' or a short reason shown to the visitor. The recipient is fixed (CONTACT_TO), never taken from the request.
 *
 * Secrets (supabase secrets set ...):  RESEND_API_KEY (from resend.com, "Sending access"),  CONTACT_FROM (default
 *   "Fog of the Dragon <support@fogofthedragon.com>", the domain must be verified in Resend),  CONTACT_TO (default support@fogofthedragon.com).
 * Deploy: supabase functions deploy contact-send --no-verify-jwt   (visitors are not signed in)
 */
import { buildEmail, cleanConfig } from './core.ts';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (request.method !== 'POST') return reply(405, 'Method not allowed');
  let input: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 20000) return reply(413, 'That message is too long.');
    input = JSON.parse(raw);
  } catch (_e) { return reply(400, 'Bad request.'); }
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const m = { name: str(input.p_name), email: str(input.p_email), topic: str(input.p_topic), message: str(input.p_message) };
  const website = str(input.p_website);

  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anon) return reply(500, 'Sending is not available right now.');
  const stored = await fetch(`${url}/rest/v1/rpc/submit_contact_message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anon, Authorization: `Bearer ${anon}` },
    body: JSON.stringify({ p_name: m.name, p_email: m.email, p_topic: m.topic, p_message: m.message, p_website: website }),
  });
  if (!stored.ok) return reply(502, 'Your message could not be sent. Please try again later.');
  const answer = await stored.json();
  if (answer !== 'ok') return reply(200, typeof answer === 'string' ? answer : 'Your message could not be sent.');
  if (website.trim() !== '') return reply(200, 'ok'); // a bot: told ok, nothing stored, nothing emailed

  const key = (Deno.env.get('RESEND_API_KEY') || '').trim();
  if (key) {
    try {
      const mail = buildEmail(m, cleanConfig(Deno.env.get('CONTACT_FROM'), Deno.env.get('CONTACT_TO')));
      const sent = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(mail),
      });
      if (!sent.ok) console.error('contact-send: the email provider answered', sent.status); // no message content in the log
    } catch (_e) {
      console.error('contact-send: the email could not be sent');
    }
  }
  return reply(200, 'ok');
});
