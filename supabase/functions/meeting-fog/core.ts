/**
 * Meeting in the Fog — the pure parts of the Edge Function (no network, no database): request checks, the media
 * provider's configuration, the exact permissions put into a join token, and how the meter reads who is connected.
 */

export const MAX_BODY_BYTES = 1_000;
export const TOKEN_TTL_SECONDS = 15 * 60; // short-lived; the app asks for a new one to reconnect
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Action = 'status' | 'join' | 'close' | 'meter';
/** video: whether this person's own plan still has video time (no camera permission in the token otherwise). */
export interface Grant { roomId: string; campaignId: string; providerRoom: string; provider: string; title: string; role: 'dm' | 'player'; name: string; userId: string; video?: boolean; partyCap?: number }

/** meter: with a roomId a participant asks for their room to be metered; without one only the scheduled job may ask. */
export function validateRequest(body: unknown): { ok: true; action: Action; roomId: string | null } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Expected a JSON object.' };
  const b = body as Record<string, unknown>;
  if (b.action !== 'status' && b.action !== 'join' && b.action !== 'close' && b.action !== 'meter') return { ok: false, error: 'Unknown action.' };
  if (b.action === 'status') return { ok: true, action: 'status', roomId: null };
  if (b.action === 'meter' && (b.roomId === undefined || b.roomId === null)) return { ok: true, action: 'meter', roomId: null };
  const id = String(b.roomId || '');
  if (!UUID.test(id)) return { ok: false, error: 'Invalid room id.' };
  return { ok: true, action: b.action, roomId: id };
}

/** The media provider's settings from the server secrets; null when anything is missing (the app then says "not set up"). */
export function providerConfig(env: Record<string, string | undefined>): { url: string; apiKey: string; apiSecret: string } | null {
  const url = (env.LIVEKIT_URL || '').trim();
  const apiKey = (env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = (env.LIVEKIT_API_SECRET || '').trim();
  if (!/^wss:\/\/[a-z0-9.-]+(:\d+)?(\/.*)?$/i.test(url) || !apiKey || !apiSecret) return null;
  return { url, apiKey, apiSecret };
}

/** The HTTPS address of the same LiveKit server (for the server API: closing rooms). */
export function apiHost(wsUrl: string): string {
  return wsUrl.replace(/^wss:/i, 'https:').replace(/\/+$/, '');
}

/**
 * What a join token allows. Everyone may publish their camera and microphone and receive the others; only the DM may
 * send data messages (music and soundboard commands). Never: recording, room administration, screen share, hidden mode.
 */
export function tokenGrant(g: Grant) {
  return {
    roomJoin: true,
    room: g.providerRoom,
    canPublish: true,
    canSubscribe: true,
    canPublishData: g.role === 'dm',
    canPublishSources: g.video === false ? ['microphone'] : ['camera', 'microphone'],
    canUpdateOwnMetadata: false,
    hidden: false,
    recorder: false,
    roomAdmin: false,
    roomRecord: false,
  };
}

export function tokenIdentity(g: Grant) {
  return { identity: g.userId, name: g.name.slice(0, 60), ttl: TOKEN_TTL_SECONDS, metadata: JSON.stringify({ role: g.role, campaignId: g.campaignId }) };
}

// ---------------------------------------------------------------------------------------------------------------
// Metering: what LiveKit reports as connected → who is billed, and whether as voice or video
// ---------------------------------------------------------------------------------------------------------------
/** LiveKit protocol values (TrackSource.CAMERA = 1; ParticipantInfo.State.DISCONNECTED = 3). */
const CAMERA = 1;
const DISCONNECTED = 3;
export const METER_SECRET_MIN = 24;

export interface LkTrack { source?: number | string; muted?: boolean; type?: number | string }
export interface LkParticipant { identity?: string; state?: number | string; tracks?: LkTrack[]; metadata?: string }

/** Connected people only (identities are user ids; anything else, such as an agent, is never billed). A person counts
 *  as video while at least one OTHER person has a camera on: that is what they receive. */
export function presence(list: LkParticipant[]): { userId: string; video: boolean }[] {
  const people = (Array.isArray(list) ? list : []).filter((p) => p && UUID.test(String(p.identity || '')) && Number(p.state) !== DISCONNECTED && p.state !== 'DISCONNECTED');
  const cam = (p: LkParticipant) => (p.tracks || []).some((t) => (Number(t.source) === CAMERA || t.source === 'CAMERA') && !t.muted);
  const seen = new Set<string>();
  const out: { userId: string; video: boolean }[] = [];
  for (const p of people) {
    const id = String(p.identity).toLowerCase();
    if (seen.has(id)) continue; // one identity, one connection: a second tab replaces the first
    seen.add(id);
    out.push({ userId: id, video: people.some((o) => String(o.identity).toLowerCase() !== id && cam(o)) });
  }
  return out;
}

/** The role written into the token's metadata ('dm' | 'player'). */
export function roleOf(p: LkParticipant): 'dm' | 'player' {
  try { return JSON.parse(p.metadata || '{}').role === 'dm' ? 'dm' : 'player'; } catch { return 'player'; }
}

/** Constant-time comparison for the scheduled job's secret. */
export function sameSecret(given: string, secret: string): boolean {
  if (!secret || secret.length < METER_SECRET_MIN || given.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < secret.length; i++) diff |= given.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}

/** The people whose own video time just ran out (public.meeting_meter_apply's blockVideo): only their camera is taken away. */
export function blockedIdentities(a: Record<string, unknown> | null): string[] {
  const list = a && Array.isArray(a.blockVideo) ? (a.blockVideo as unknown[]) : [];
  return list.map((x) => String(x).toLowerCase()).filter((x) => UUID.test(x));
}

/**
 * What a participant's browser is told after a meter (no other campaign's data, no internals). Voice: the campaign's
 * time (paid by its owner). Video: this person's own time (userId picks them from the meter's people list; a join
 * passes their own video fields in the pool).
 */
export function meterView(a: Record<string, unknown> | null, userId?: string) {
  const pool = (a && (a.pool as Record<string, unknown>)) || {};
  const n = (x: unknown) => (typeof x === 'number' ? x : Number(x) || 0);
  const people = a && Array.isArray(a.people) ? (a.people as Record<string, unknown>[]) : null;
  const me = people && userId ? people.find((p) => String(p.userId).toLowerCase() === userId.toLowerCase()) : null;
  const videoLeft = me ? n(me.videoLeft) : n(pool.videoLeft);
  const video = me ? me.video === true : !(a && a.videoBlocked) && videoLeft > 0;
  return {
    voiceLeftMinutes: Math.floor(n(pool.voiceLeft) / 60), videoLeftMinutes: Math.floor(videoLeft / 60),
    videoAllowedMinutes: Math.floor(n(pool.videoAllowed) / 60),
    video, graceUntil: (a && (a.graceUntil as string)) || null,
    ended: !!(a && Array.isArray(a.actions) && (a.actions.includes('end') || a.actions.includes('closed_empty') || a.actions.includes('not_open'))),
    resetsOn: (pool.resetsOn as string) || null,
    providerWarning: !!(a && (a.providerWarning || pool.providerWarning)),
  };
}
