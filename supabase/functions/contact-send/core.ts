/**
 * contact-send, the pure parts (no network): what the email to the support inbox looks like.
 * Header injection is impossible by construction: every value that goes into the subject or Reply-To is a single line, and the
 * email is sent as JSON to the provider's API, never as raw headers.
 */
export const TOPIC_LABELS: Record<string, string> = {
  bug: 'Bug report', feature: 'Feature request', account: 'Account & campaign', billing: 'Billing', general: 'General', other: 'Other',
};

export function oneLine(value: unknown, max: number): string {
  return String(value ?? '').replace(/[\r\n\u2028\u2029\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export interface ContactInput { name: string; email: string; topic: string; message: string }
export interface MailConfig { from: string; to: string }

export function buildEmail(m: ContactInput, cfg: MailConfig) {
  const topic = TOPIC_LABELS[String(m.topic || '').toLowerCase()] || TOPIC_LABELS.other;
  const name = oneLine(m.name, 100);
  const email = oneLine(m.email, 200).toLowerCase();
  const message = String(m.message ?? '').replace(/\r\n/g, '\n').trim().slice(0, 4000);
  return {
    from: cfg.from,
    to: [cfg.to],
    reply_to: email,
    subject: `[${topic}] ${name}`.slice(0, 150),
    text: `${message}\n\n--\n${name} <${email}>\nTopic: ${topic}\nSent from the contact form at fogofthedragon.com. Reply to this email to answer ${name}.\n`,
  };
}

export function cleanConfig(from: string | undefined, to: string | undefined): MailConfig {
  // "Name <a@b.co>" or "a@b.co"; anything else falls back to the default
  const ok = (s: string | undefined, d: string) => { const v = oneLine(s, 200); return /^([^<>@]+ <[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/.test(v) ? v : d; };
  return { from: ok(from, 'Fog of the Dragon <support@fogofthedragon.com>'), to: ok(to, 'support@fogofthedragon.com') };
}
