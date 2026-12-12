/**
 * Supabase Edge Function: meeting-fog — join tokens for Meeting in the Fog (LiveKit), minted only after the database has
 * checked the caller (public.meeting_join_grant, called WITH the caller's session: active member or DM, active campaign,
 * open room, the campaign owner's Meeting time, the provider's free monthly quota). Media never passes through here.
 *
 * Secrets (server only — never in the frontend, never in Git):
 *   LIVEKIT_URL          wss://<your-project>.livekit.cloud   (or your own LiveKit server)
 *   LIVEKIT_API_KEY      the API key
 *   LIVEKIT_API_SECRET   the API secret
 *   MEETING_METER_SECRET a long random string (24+ characters), also stored in the database Vault as
 *                        'meeting_meter_secret' so the every-minute job can call the meter (migration 20261211120000)
 *   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 * Deploy: supabase functions deploy meeting-fog --no-verify-jwt
 *   (this function checks every caller itself: a signed-in user's token, or the meter secret for the scheduled job)
 *
 * Actions:  { action: 'status' }              → { configured }
 *           { action: 'join', roomId }        → { token, url, expiresAt, room, allowance }   (token valid 15 minutes;
 *                                                the camera is in the token only while the owner has video time)
 *           { action: 'close', roomId }       → DM only: closes the room in the database, then ends it on LiveKit
 *           { action: 'meter', roomId }       → a participant: meter this room now (at most every 20 s) → time left
 *           { action: 'meter' } + header x-meter-secret → the scheduled job: meter every open room
 * Metering reads who LiveKit says is connected (never the browser's word). Voice is billed to the campaign owner (every
 * second, video included); video to each person's own plan. It takes the camera away from someone whose own video time
 * is used up, ends the call 10 minutes after the campaign's voice time is used up, removes someone alone for 15 minutes
 * and ends rooms empty for 30 minutes (public.meeting_meter_apply decides; this applies it). Capacity priority only
 * refuses NEW joins (public.meeting_join_grant); it never ends a running call. No LiveKit setting is changed.
 * Tokens and secrets are never logged. Recording is never enabled (no egress is ever started; tokens can't record).
 */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { AccessToken, RoomServiceClient, TrackSource } from 'npm:livekit-server-sdk@2.19.2';
import { MAX_BODY_BYTES, TOKEN_TTL_SECONDS, validateRequest, providerConfig, apiHost, tokenGrant, tokenIdentity, presence, roleOf, sameSecret, meterView, blockedIdentities, type Grant, type LkParticipant } from './core.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

const ROOM_EMPTY_TIMEOUT_S = 300;  // LiveKit ends an empty room after 5 minutes
const ROOM_DEPARTURE_TIMEOUT_S = 20;

function admin(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
}

/** Meters one room: asks LiveKit who is connected, records it, then applies what the database decided. */
async function meterRoom(db: SupabaseClient, rs: RoomServiceClient, roomId: string, providerRoom: string) {
  let people: LkParticipant[] = [];
  try { people = (await rs.listParticipants(providerRoom)) as unknown as LkParticipant[]; }
  catch { people = []; } // the provider room doesn't exist yet (nobody connected) or has ended
  const { data, error } = await db.rpc('meeting_meter_apply', { p_room: roomId, p_present: presence(people) });
  if (error) { console.error('meeting-fog: meter failed', error.code || ''); return null; }
  const a = (data || {}) as { actions?: string[]; removeUser?: string | null };
  const acts = a.actions || [];
  if (acts.includes('block_video')) {
    const who = new Set(blockedIdentities(data as Record<string, unknown>));
    for (const p of people as (LkParticipant & { identity: string; tracks?: { sid?: string; source?: number | string }[] })[]) {
      if (!who.has(String(p.identity).toLowerCase())) continue;
      try {
        await rs.updateParticipant(providerRoom, p.identity, undefined, { canPublish: true, canSubscribe: true, canPublishData: roleOf(p) === 'dm', canPublishSources: [TrackSource.MICROPHONE] });
        for (const t of p.tracks || []) if ((Number(t.source) === TrackSource.CAMERA || t.source === 'CAMERA') && t.sid) await rs.mutePublishedTrack(providerRoom, p.identity, t.sid, true);
      } catch { /* they may have just left */ }
    }
  }
  if (acts.includes('remove_alone') && a.removeUser) { try { await rs.removeParticipant(providerRoom, a.removeUser); } catch { /* already gone */ } }
  if (acts.includes('end') || acts.includes('closed_empty')) { try { await rs.deleteRoom(providerRoom); } catch { /* already gone */ } }
  return data as Record<string, unknown>;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return reply(413, { error: 'Request too large.', code: 'too_large' });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return reply(400, { error: 'Invalid JSON.', code: 'bad_request' }); }
  const v = validateRequest(body);
  if (!v.ok) return reply(400, { error: v.error, code: 'bad_request' });
  const cfg = providerConfig(Deno.env.toObject());

  // The scheduled job (pg_cron → pg_net): meters every open room. No user session; the shared secret instead.
  const meterSecret = req.headers.get('x-meter-secret');
  if (meterSecret !== null) {
    if (v.action !== 'meter' || v.roomId !== null || !sameSecret(meterSecret, Deno.env.get('MEETING_METER_SECRET') || '')) return reply(401, { error: 'Not allowed.' });
    if (!cfg) return reply(503, { error: 'Not configured.', code: 'not_configured' });
    const db = admin();
    const rs = new RoomServiceClient(apiHost(cfg.url), cfg.apiKey, cfg.apiSecret);
    const { data: rooms, error } = await db.rpc('meeting_meter_rooms');
    if (error) return reply(500, { error: 'Could not list rooms.' });
    let metered = 0;
    const started = Date.now();
    for (const r of (rooms || []) as { room_id: string; provider_room: string }[]) {
      if (Date.now() - started > 15_000) break; // the next minute continues (oldest meter first)
      if (await meterRoom(db, rs, r.room_id, r.provider_room)) metered++;
    }
    return reply(200, { ok: true, metered });
  }

  const auth = req.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'Sign in first.', code: 'auth' });
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: u, error: ue } = await supabase.auth.getUser(token);
  if (ue || !u?.user) return reply(401, { error: 'Sign in first.', code: 'auth' });

  if (v.action === 'status') return reply(200, { configured: !!cfg });
  if (!cfg) return reply(503, { error: 'Video meetings aren’t set up on the server yet.', code: 'not_configured' });
  if (v.action === 'meter' && v.roomId === null) return reply(401, { error: 'Not allowed.' });

  if (v.action === 'meter') {
    // Row Level Security answers "is this caller in that campaign?": no row, no meter.
    const room = await supabase.from('meeting_rooms').select('id, provider_room, status').eq('id', v.roomId).maybeSingle();
    if (!room.data) return reply(404, { error: 'Room not found.', code: 'not_found' });
    if (room.data.status !== 'open') return reply(200, meterView({ actions: ['not_open'] }));
    const out = await meterRoom(admin(), new RoomServiceClient(apiHost(cfg.url), cfg.apiKey, cfg.apiSecret), room.data.id, room.data.provider_room);
    return out ? reply(200, meterView(out, u.user.id)) : reply(500, { error: 'Could not check the Meeting time.', code: 'error' });
  }

  if (v.action === 'close') {
    const c = await supabase.rpc('close_meeting_room', { p_room: v.roomId });
    if (c.error) return reply(c.error.code === '42501' ? 403 : 400, { error: c.error.message, code: 'refused' });
    const room = await supabase.from('meeting_rooms').select('provider_room').eq('id', v.roomId).maybeSingle();
    if (room.data?.provider_room) {
      try { await new RoomServiceClient(apiHost(cfg.url), cfg.apiKey, cfg.apiSecret).deleteRoom(room.data.provider_room); }
      catch { /* the room may not exist on LiveKit (nobody connected): closed in the database is what matters */ }
    }
    return reply(200, { closed: true });
  }

  // join: the database decides (membership, archived campaign, open room, Meeting time, free quota) and records the
  // participant once.
  const g = await supabase.rpc('meeting_join_grant', { p_room: v.roomId });
  if (g.error) {
    const m = g.error.message || '';
    if (/used up/.test(m)) return reply(403, { error: m, code: 'allowance' });
    if (/high demand|this month's limit|capacity/.test(m)) return reply(503, { error: m, code: 'capacity' });
    const msg = /archived/.test(m) ? 'This campaign is archived.' : /isn't open/.test(m) ? 'The room isn’t open.' : 'Room not found.';
    return reply(g.error.code === '42501' ? 404 : 409, { error: msg, code: g.error.code === '42501' ? 'not_found' : 'not_open' });
  }
  const grant = g.data as Grant & { allowance?: Record<string, unknown> };
  // The provider room with its limits (idempotent: an existing room is returned as it is).
  try {
    await new RoomServiceClient(apiHost(cfg.url), cfg.apiKey, cfg.apiSecret).createRoom({
      name: grant.providerRoom, emptyTimeout: ROOM_EMPTY_TIMEOUT_S, departureTimeout: ROOM_DEPARTURE_TIMEOUT_S, maxParticipants: grant.partyCap || 6,
    });
  } catch { /* the token still works: LiveKit creates the room on first join with its defaults */ }
  try {
    const at = new AccessToken(cfg.apiKey, cfg.apiSecret, tokenIdentity(grant));
    const vg = tokenGrant(grant);
    at.addGrant({ ...vg, canPublishSources: vg.canPublishSources.map((x) => (x === 'camera' ? TrackSource.CAMERA : TrackSource.MICROPHONE)) });
    const jwt = await at.toJwt();
    return reply(200, {
      token: jwt, url: cfg.url, expiresAt: new Date(Date.now() + TOKEN_TTL_SECONDS * 1000).toISOString(),
      room: { id: grant.roomId, campaignId: grant.campaignId, title: grant.title, role: grant.role, provider: grant.provider },
      allowance: meterView({ pool: grant.allowance, videoBlocked: grant.video === false }),
    });
  } catch (e) {
    console.error('meeting-fog: token error', e instanceof Error ? e.name : 'error');
    return reply(500, { error: 'Could not prepare the call. Try again.', code: 'error' });
  }
});
