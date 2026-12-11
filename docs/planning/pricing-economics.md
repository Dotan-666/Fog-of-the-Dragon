# Fog of the Dragon: pricing, subscriptions and usage economics (revision 2)

Status: **revised proposal for the owner's approval. Nothing here is implemented.** Revised 2026-12-11 after the owner's review of revision 1.
Visual summary: [pricing-proposal.html](pricing-proposal.html). Numbers: [pricing-model.csv](pricing-model.csv). All three come from one model script, so every figure matches.

Store and Marketplace revenue are excluded. Subscriptions must pay for themselves.

Labels used throughout:
- **VERIFIED**: read from production configuration, the code, or the provider's price page on 2026-12-11.
- **ESTIMATE**: derived from verified prices plus an assumption that is stated.
- **ASSUMPTION**: a usage pattern. FOD has no real usage history (3 users, about 1 hour of real calls), so no usage figure here is measured.

---

## 1. What changed from revision 1

| Topic | Revision 1 | Revision 2 | Why |
|---|---|---|---|
| Production AI model | "Unknown", modelled as gemini-2.5-flash-lite | **VERIFIED: `gemini-3.5-flash-lite`** ($0.30 in / $2.50 out per 1M tokens) | Matched the production secret's digest. Output is 6× dearer than assumed |
| Foggie limits | Separate request counts plus credits | **Every Gemini call is charged by its real cost** against a pool: text credits, listening credits, images | The pool is in dollars, so no model change or long answer can overspend it |
| Character Guide AI | Its own count | Uses text credits (≈ 5 credits per explanation) | One pool is simpler and cannot stack |
| Meeting cost basis | Flat 1.2 Mbps per video participant | **VERIFIED client settings**: video cost grows with group size (each person receives every other camera) | A group of 8 with video costs about 3× a group of 5 per person |
| Meeting allowance | One pool, video on every paid plan | **Separate voice and video participant-hours.** Video only from Dungeon Master, and only after a **video cap** ships | Video under today's settings can lose money on a single large group |
| Worst case | One heavy subscriber cost 94–95% of annual net | **Stress (100% of everything, 2× bandwidth) still leaves 11–20% profit after a 10% safety buffer** | Owner asked for a real safety margin |
| Costs counted | Fees, 2% refund reserve | Fees, **3% refunds, chargebacks, infrastructure share, free-user share, 10% buffer** | Owner asked for a complete per-tier picture |
| Prices | $6.99 / $14.99 / $29.99 | **Unchanged** | Safety came from allowances and technical caps, so the prices users see stay attractive |
| Logbook | 250 MB / 2 / 5 / 12 GB | **200 MB / 1 / 3 / 6 GB**, plus per-file, per-day and accounting rules | Storage plus viewing traffic was a large stress cost at the old sizes |

## 2. The recommendation in one page

| | **Free** | **Adventurer** | **Dungeon Master** | **Guildmaster** |
|---|---|---|---|---|
| Price | $0 | **$6.99**/mo or $69.99/yr | **$14.99**/mo or $149.99/yr | **$29.99**/mo or $299.99/yr |
| Who it is for | Trying FOD, small groups who play elsewhere | DMs who prepare with Foggie | The weekly table | Several long campaigns |
| Campaigns you run | 2 | 4 | 8 | 20 |
| People per campaign (incl. DM) | 6 | 7 | 8 | 10 |
| Campaigns you can join | 3 | 6 | 10 | 20 |
| Characters | 6 | 30 | 100 | 300 |
| **Foggie text credits / month** | 100 | 1,500 | 2,500 | 6,000 |
| ≈ chapters / short answers | ≈ 5 / ≈ 40 | ≈ 85 / ≈ 600 | ≈ 145 / ≈ 1,000 | ≈ 350 / ≈ 2,500 |
| **Foggie images / month** | 0 | 10 | 20 | 40 |
| **Foggie listening / month** | 0 | 0 | 1,200 credits (≈ 1.8 h today, ≈ 6 h after the model change in §4.3) | 2,400 credits (≈ 3.6 h today, ≈ 12 h after) |
| **Logbook text** | Unlimited | Unlimited | Unlimited | Unlimited |
| **Picture storage (all owned campaigns)** | 200 MB | 1 GB | 3 GB | 6 GB |
| **Meeting voice / month** | 5 participant-hours | 30 | 50 | 100 |
| **Meeting video / month** | 0 | 0 | 15 participant-hours | 30 |
| Daily cap (abuse guard) | Text credits and images: 10% of the monthly pool per day. Listening and Meeting: no daily cap; a 6-hour session limit instead | same | same | same |

A participant-hour is one person in a call for one hour. A 3-hour session with 5 people uses 15.

Same on every plan: Scheduler, Combat and its automation, Character Builder and Guide, campaign management, Bestiary, music, homebrew, combat drafts, Clip That and its on-device speech-to-text (no server cost), and the campaign book's browser export.

**One-Shot pass: $4.99**, one campaign for 14 days: 15 voice participant-hours, 5 video participant-hours, 300 text credits, 5 images, 500 MB of pictures for that campaign. It must grant something; today it grants nothing (§3.2). Cost if fully used at 2×: about $1.81 against $3.96 net, leaving about 33% after a 10% buffer.

**Margins** after payment fees, 3% refunds, chargebacks, infrastructure, the free users each payer carries, and a 10% safety buffer (yearly billing, the lowest revenue per month):

| | Typical (35% of allowances) | Heavy (70%, 2× bandwidth) | Stress (100%, 2× bandwidth, 3× picture views) |
|---|---:|---:|---:|
| Adventurer | 53% | 36% | 20% |
| Dungeon Master | 58% | 32% | 11% |
| Guildmaster | 61% | 34% | 12% |

On monthly billing every figure is higher: Adventurer 51 / 36 / 23%, Dungeon Master 59 / 37 / 19%, Guildmaster 62 / 40 / 22%. At Adventurer's price the fixed $0.50 per payment makes monthly typical slightly lower.

- **Break-even:** about **12 paying DMs** (typical 11, heavy and stress 12).
- **Worst-case AI cost** is 16–22% of the price, within the owner's 30% rule.

**Conditions** (the economics hold only with these):
1. Video is sold only after the **video cap** ships (§4.2).
2. Every allowance is **enforced on the server** (§10).
3. A **new payment provider** is chosen; Lemon Squeezy closes 2027-03-31.

---

## 3. What the code actually does today (audit)

Sources: the repository on the working branch, 2026-12-11, and read-only queries of the production project (FOD): 3 users, 4 campaigns, 20 MB of database and about 6 MB of files.

### 3.1 Plan identity

| Website tier | Database `plan_id` | Product keys |
|---|---|---|
| Free | `warlord` (or no row) | — |
| Adventurer | `dungeon-master` | `plan_adventurer_monthly` / `_yearly` |
| Dungeon Master | `fogger-of-the-dragons` | `plan_dm_monthly` / `_yearly` (old `plan_fogger_*` still map here) |
| One-Shot | none | `one_shot` |

The database ids are historical and misleading: `dungeon-master` means Adventurer. They are matched by price (`private.plan_for_product`, `JS/fog-account.js` `DB_TO_SITE`). Any change must keep this mapping or migrate it explicitly (§10).

Real payments are **off** (`FOG_PAYMENTS` unset), and every plan is currently bought through the **demo checkout** for free (`20261128120000_demo_plans_for_all.sql`). Production has one demo plan.

### 3.2 Limits: what is promised vs what is enforced

The server (database functions and Edge Functions) is authoritative, because it is the only thing a user cannot bypass. The pricing page is what we promised.

| Limit | Pricing page says | Enforced where | Actually enforced | Discrepancy |
|---|---|---|---|---|
| Active campaigns you run | Free 2 · Adv 5 · DM unlimited | `campaign-store.js`, `campaigns.js`, `create-campaign.js` (browser) | **Nowhere on the server.** Campaigns are inserted directly under row rules with no count check | **Yes.** A browser bypass creates unlimited campaigns |
| People per campaign | Free 5 · Adv 10 · DM unlimited | Browser caps the "people needed" field; server `join_campaign` refuses when members ≥ `required_players` | Server cap is whatever the DM typed, 1–50 (column check) | **Yes.** The plan cap is browser-only; any plan can set 50 |
| Campaigns you can join as a player | Free: 3 | `join_campaign` (server) | 3 for **every** plan | Paid plans also get only 3 |
| Characters | Free: **"Unlimited characters"** | `private.character_limit` (server) | **Free 3**, paid unlimited | **Yes.** The page promises more than the server allows |
| Logbook (memories) | Free: **"Basic Logbook (text memories & quotes)"** | `private.campaign_has_memories` (server) | Only when the **campaign owner** is Adventurer or Dungeon Master | **Yes.** Free DMs have no Logbook memories at all |
| Logbook pictures | Adv+ | Bucket `campaign-memories`, 3 MB per file, private | Per-file cap only; **no storage quota** | No total cap anywhere |
| Campaign book (digital) | DM: "Full automated Logbook + print-ready PDF export" | `campaign_book_unlocked` | DM tier, or a paid per-campaign purchase | Consistent |
| Foggie (dashboard) | Adv "Foggy" · DM "Foggy+" | `private.foggy_access`: Adv → `foggie`, DM → `foggie_plus` | Matches, plus the owner switch `app_flags.foggy` | Free has none (consistent) |
| Foggie in a campaign, listening | DM only | `foggy_access(... campaign)` requires `fogger-of-the-dragons` and campaign owner | Matches | — |
| Foggie text limit | "Expanded" / "Full" | `foggy-assistant` | **Deployed:** 150 / 500 requests per day (demo 30 / 60). **Prepared, not deployed:** 40 / 60 cost credits per day | The deployed limits run at a loss (§4.1) |
| Foggie generations | — | `foggy-generate` | 20 / 60 per day (demo 10 / 20), counted per request, not cost | Request counts, not cost |
| Foggie images | — | `foggy-image` | 10 / 40 per day (demo 3 / 5) | Up to 1,200 images/month on DM, about **$40/month** of exposure on a $5.99 plan |
| Foggie listening | DM | `foggy-listen` | 1,500 chunks of about 8 s per day (about 3.3 h/day, demo 300) | About 100 h/month of exposure |
| Character Guide AI | Free ("Full Character Builder & Guide") | `character-guide-ai` | **Any signed-in user, no quota at all** | **Yes.** Unlimited Gemini calls for free accounts |
| Meeting in the Fog | Free "Unlimited voice", "Basic video"; Adv "Extended video quality"; DM "Full HD video" | `meeting-fog` issues LiveKit tokens; `fog-media.js` | **No time limit on any plan. Video is 540p for everyone** (`VideoPresets.h540`, adaptive stream) | **Yes.** No quality tiers exist, and "unlimited" is a real cost (§4.2) |
| One-Shot pass ($3.99) | "All Dungeon Master tier features" for one campaign | Checkout accepts `one_shot`, but `payments-webhook` **ignores** it | **Grants nothing** | **Yes.** With payments on, a buyer would pay and get nothing |
| Combat automation | DM "Full Auto combat" | Browser only (`combat.js`) | No server gate | Costs nothing to run (client side) |
| Homebrew creation | Adv "Custom Homebrew creation" | No server gate found | Available to all | Costs almost nothing (database rows) |

### 3.3 Verified configuration (new in revision 2)

| Item | Value | How it was verified |
|---|---|---|
| `GEMINI_MODEL` | **`gemini-3.5-flash-lite`** | The production secret's SHA-256 digest matched this name. The value itself was never read or printed |
| `FOGGY_IMAGE_MODEL` | Not set, so the code default **Nano Banana 2.1** applies | Production secret list |
| `FOGGY_AUDIO_MODEL` | Not set, so listening uses `GEMINI_MODEL` (3.5 Flash-Lite) | Production secret list and `foggy-listen/index.ts` |
| Character Guide AI | `GEMINI_MODEL`, at most 1,400 output tokens, **no thinking setting sent** | `character-guide-ai/core.ts` |
| Other Foggie calls | Ask for `thinkingBudget: 0`; **if the model refuses that setting, the retry drops it** | `_shared/gemini.ts`. Whether 3.5 Flash-Lite accepts it is **not verified**. Credits charge real tokens either way, so the pools stay safe |
| LiveKit client | `livekit-client` 2.23.0. Room: `adaptiveStream`, `dynacast`. Camera **h540: 960×540, 800 kbps, 25 fps**, simulcast layers h180 (160 kbps) and h360 (450 kbps). Audio preset **"music", 48 kbps** with DTX (silence suppression) and RED (redundant packets) | `fog-media.js` plus the library's own preset values |
| Remote videos per person | **No cap.** Everyone receives every camera | `fog-media.js` (`autoSubscribe: true`, a grid of all participants) |
| Recording | Never (no egress, tokens cannot record) | `meeting-fog/index.ts` |
| Meeting time recorded | Only first join and last seen per participant. **Real minutes are not measured** | Production query: 9 rooms, 11 participant rows, about 1 h of real calls, one room open for 145 h |
| Logbook upload | 3 MB per file; JPEG, PNG and WebP only (**no video files**); only the DM uploads; files are stored under the campaign's folder | Production `storage.buckets` and storage policies |
| Ownership transfer | **Does not exist** | No function or policy found |

**Cannot be verified from here (the owner should check):**
1. **The LiveKit Cloud plan and region.** If the account is still on the free Build plan, calls stop after 5,000 participant-minutes a month. `LIVEKIT_URL` exists only as a digest, so even whether it is LiveKit Cloud or self-hosted is unconfirmed. Check: LiveKit Cloud dashboard → Billing and Project settings.
2. **The real bitrate.** LiveKit Cloud's analytics show downstream GB per session. One real 5-person video session would replace the bandwidth assumption with a measurement.
3. **Whether 3.5 Flash-Lite "thinks"** despite the request. Check: one logged Gemini response's `usageMetadata.thoughtsTokenCount`.

---

## 4. Operating costs

### 4.1 Gemini (VERIFIED prices, aistudio.google.com/docs/pricing, read 2026-12-11)

| Model | Input / 1M tokens | Output / 1M tokens | Used by |
|---|---:|---:|---|
| **gemini-3.5-flash-lite** (production) | $0.30 (text, image, video, audio) | $2.50 (incl. thinking) | all text Foggie, listening, Character Guide AI |
| gemini-2.5-flash-lite | $0.10 (audio $0.30) | $0.40 | code default, not used in production |
| gemini-3.1-flash-lite | $0.25 (audio $0.50) | $1.50 | — |
| Nano Banana 2.1 | — | **$0.0336 per 1K image** | Foggie images |

**What a request costs on 3.5 Flash-Lite** (ESTIMATE: the token counts are assumptions; 1 credit = $0.0005):

| Request | Tokens in / out | Credits |
|---|---|---:|
| Short answer | 1,500 / 300 | ≈ 2.4 |
| Character Guide explanation | 2,500 / 700 (max 1,400) | ≈ 5 (max 8.5) |
| One adventure chapter | 4,000 / 3,000 | ≈ 17 |
| Chapter rewrite | 7,000 / 6,000 | ≈ 34 |
| One hour of listening (450 chunks of 8 s) | 1,200 / 150 per chunk | ≈ 660 (worst ≈ 2,630 at 1,024 out per chunk) |
| One hour of listening on 2.5 Flash-Lite | same | ≈ 200 |

**Design:** every Gemini call is charged by its real token cost (Gemini returns the counts) against one of three pools: text credits, listening credits and images.
- **Worst-case AI cost is therefore exactly the pool's value.** It can't be exceeded by long answers, thinking tokens or a model change.
- Users see "≈ N chapters" in the interface, not raw credits only.

### 4.2 Meeting in the Fog: the decisive cost

**Prices (VERIFIED, livekit.com/pricing, read 2026-12-11):**
- Build: $0, hard cap of 5,000 minutes.
- Ship: $50/month, includes 150,000 minutes and 250 GB; then $0.0005 per participant-minute and $0.12 per GB downstream.
- Scale: $500/month.

LiveKit bills the time each person is connected plus the data each person receives.

**What each person receives (ESTIMATE):**

| Stream | Assumption | Why |
|---|---|---|
| Voice | **0.15 Mbps** | About 1.5 people talking at once × about 100 kbps (48 kbps Opus, plus RED redundancy, plus packet overhead). DTX makes the silent people almost free |
| Each remote camera today | **0.6 Mbps** | Between the h360 (450 kbps) and h540 (800 kbps) layers that adaptive stream picks for a grid tile. High-density screens pick the top layer |
| Capped video (proposed) | **One speaker ≤ 360p (0.45) + at most 3 thumbnails at 180p (0.16 each)** | LiveKit's own layer bitrates. The ceiling no longer depends on group size |

**Cost per participant-hour (ESTIMATE):**

| | Estimated bandwidth | 2× bandwidth |
|---|---:|---:|
| Voice | **$0.038** | **$0.046** |
| Video today, group of 5, all cameras on | $0.168 | $0.305 |
| Video today, group of 8 | $0.265 | **$0.500** |
| **Video capped** (any group size) | **$0.071** | **$0.147** (also the ceiling) |

The minutes alone cost $0.030 per participant-hour, so voice is almost all minute cost. It is stable whatever the bitrate.

**What real groups would need per month (ESTIMATE, 4.33 weeks):**

| Group | Participant-hours | Voice (1× / 2×) | Video today (1× / 2×) | Video capped (1× / 2×) |
|---|---:|---:|---:|---:|
| One weekly 3 h session, 5 people | 65 | $2.47 / $3.00 | $10.89 / $19.84 | $5.74 / $9.52 |
| Two weekly campaigns, 3 h, 5 people | 130 | $4.95 / $6.00 | $21.78 / $39.67 | $11.47 / $19.05 |
| Weekly 4 h, 8 people | 139 | $5.28 / $6.40 | $36.70 / $69.25 | $12.24 / $20.32 |
| Three weekly campaigns, 4 h, 6 people | 312 | $11.88 / $14.40 | $62.38 / $115.41 | $27.53 / $45.72 |

**Conclusions:**
1. Unlimited video at today's settings can't be sold at any of these prices. One weekly 8-person video group can cost $37–69 a month.
2. Voice is cheap and predictable, so it can be generous.
3. Video must be **capped technically** before it is sold, then allowed **separately and in smaller amounts**.
4. A heavy DM running several weekly groups through FOD needs more Meeting time than any plan can include. They need either **top-up packs** (§4.2.2) or Discord for some sessions. That is honest and still cheap for them.

#### 4.2.1 Technical cost reductions (recommended, in order of value)

| # | Change | Effect | Effort |
|---|---|---|---|
| 1 | **Video cap:** publish at most 360p in calls of 3+ people; show the active speaker large and up to 3 other cameras as thumbnails (180p); others show their avatar until they speak. Use LiveKit's `setVideoQuality` / `setVideoDimensions` on subscriptions | Video cost per person no longer grows with group size: **$0.147 ceiling vs $0.50** for 8 people at 2× | Medium, client only (`fog-media.js`, `meeting-ui.js`) |
| 2 | **Idle disconnect:** leave the call after 10 min alone or 20 min of no audio and no input, with a "Still here?" prompt; close rooms nobody has joined for 30 min | Stops forgotten tabs being billed by the minute (production already has a room open for 145 h) | Small |
| 3 | **Voice preset "speech" (24 kbps)** instead of "music" (48 kbps). Music is played on each device from data messages, not over the voice track, so quality is unaffected | Voice data about halves. Small saving, because minutes dominate | Trivial |
| 4 | **Video off by default**, one click to turn on; "audio only" mode when the connection is poor (already supported by adaptive stream) | Fewer video participant-hours in practice | Small |
| 5 | **Server-side metering with LiveKit webhooks** (`participant_joined` / `participant_left`, camera track published / unpublished) | Allowances count real minutes, separately for voice and video | Medium (Edge Function and table) |
| 6 | **Session length guard:** a room ends after 6 h unless the DM extends it | Bounds runaway sessions | Small |
| 7 | **Evaluate self-hosting** the open-source LiveKit server on bandwidth-inclusive hosting | Could remove per-minute and per-GB fees for heavy groups. **Not costed:** no verified hosting quote, plus real operations work | Large; revisit at about 500 paying DMs |

**What counts as video:** a participant-hour counts as video while that person receives at least one camera. Voice-only time counts as voice. Each person's time is counted once.

#### 4.2.2 Optional top-ups (proposal, not required for the model)

| Pack | Price | Cost at 2× | Net after fees | Margin |
|---|---:|---:|---:|---:|
| 100 voice participant-hours | $5.99 | $4.62 | $4.87 | 4%. **Not recommended** |
| 50 voice participant-hours + 15 video | $5.99 | $4.51 | $4.87 | 6%. **Not recommended** |
| **25 video participant-hours (capped)** | **$5.99** | $3.67 | $4.87 | **20%** |
| 60 voice participant-hours | $3.99 | $2.77 | $3.06 | 7% |

Net is after fees and 3% refunds. Voice is almost all LiveKit minute cost, so voice packs barely pay; a video pack works. Treat them as a later convenience, not a profit source.

### 4.3 Recommended configuration change (needs approval; production configuration)

- **Set `FOGGY_AUDIO_MODEL=gemini-2.5-flash-lite`** and lower listening's `maxOutputTokens` from 1,024 to 256.
  - One hour of listening drops from about 660 credits (worst 2,630) to about 200.
  - The listening pools above then give about 3× the hours at the same cost.
  - Quality of transcription notes on 2.5 Flash-Lite must be checked first.
- **Keep `GEMINI_MODEL=gemini-3.5-flash-lite`** for text if its quality is wanted. Credits make it safe; it only means fewer chapters per credit. Switching text to 2.5 Flash-Lite would give about 4–6× more Foggie per plan at the same cost.

**This is the owner's choice:** quality vs quantity.

### 4.4 Logbook storage and traffic

| Item | Value | Label |
|---|---|---|
| Storage | $0.021 per GB-month | VERIFIED (Supabase Pro overage) |
| Download traffic | $0.09 per GB | VERIFIED |
| How often the whole archive is viewed per month | typical 0.5×, heavy 1.5×, stress 3× | ASSUMPTION |
| Cost per stored GB per month | typical $0.066, heavy $0.156, stress $0.291 | ESTIMATE |
| Typical picture after compression | ≈ 0.3 MB (1,400 px edge) | ESTIMATE |
| Long campaign: 2 years × 4 sessions × 15 pictures | ≈ 0.4 GB | ESTIMATE |
| Text memories, quotes, recaps, links | ≈ 1–2 KB each; 10,000 entries ≈ 15 MB | ESTIMATE. Fits easily in Supabase Pro's included 8 GB disk |

**Conclusion:** unlimited text is justified. Pictures need a total quota per account because traffic, not storage, is the cost.

### 4.5 Payments, refunds, chargebacks

| Item | Value | Label |
|---|---|---|
| Merchant of record fee | 5% + $0.50, +0.5% subscription, +1.5% international | VERIFIED (Lemon Squeezy fees page). Lemon Squeezy **closes 2027-03-31**; a similar fee is assumed for its replacement |
| International share | 70% → effective **6.55% + $0.50** per payment | ASSUMPTION |
| Refunds | **3% of revenue** | ASSUMPTION |
| Chargebacks | 0.3% of payments × $15 ≈ **$0.05 per payment** | ASSUMPTION |
| Yearly billing | One payment a year, so $0.55 spread over 12 months | |

### 4.6 Fixed costs and the free users

| Item | Monthly | Label |
|---|---:|---|
| Supabase Pro | $25 (+ compute $5 / $50 / $100 at 500 / 1,000 / 5,000 paying DMs) | VERIFIED prices |
| Point-in-time recovery | $100 from 500 paying DMs | VERIFIED price |
| LiveKit Ship | $50 ($500 Scale at 5,000) | VERIFIED price |
| Domain, email, monitoring | $30 ($100 from 1,000) | ASSUMPTION |
| **Per paying DM** (at 500) | **$0.42** | ESTIMATE ($210 / 500) |
| Free users carried by each paying DM | **$0.31** | ASSUMPTION: 10 free DMs per paying DM, 35% active, typical use of Free ($0.09 each) |
| Free DM at 100% of Free allowances | $0.34 (AI $0.05, pictures $0.06, voice $0.23) | ESTIMATE |

---

## 5. How the allowances were set

The method:
1. Fix the costs every payer carries: fees, refunds, chargebacks, infrastructure, free users and the 10% buffer.
2. Size each tier's pools so a subscriber at 100% of everything, at 2× bandwidth, still leaves at least 10% profit on yearly billing.
3. Check that 70% use leaves at least 30%.
4. Keep voice generous and video smaller, because voice costs about a third of capped video.

| Target (yearly billing, after 10% buffer) | Adventurer | Dungeon Master | Guildmaster |
|---|---:|---:|---:|
| Typical ≥ 50% | 53% ✓ | 58% ✓ | 61% ✓ |
| Heavy ≥ 30% | 36% ✓ | 32% ✓ | 34% ✓ |
| Stress ≥ 10% | 20% ✓ | 11% ✓ | 12% ✓ |
| Worst AI ≤ 30% of price | 19% ✓ | 20% ✓ | 22% ✓ |

**Per-tier detail, yearly billing, stress (every allowance used, 2× bandwidth):**

| $ per month | Adventurer | Dungeon Master | Guildmaster |
|---|---:|---:|---:|
| Price (yearly ÷ 12) | 5.83 | 12.50 | 25.00 |
| Payment fees and chargebacks | 0.43 | 0.86 | 1.68 |
| Refunds (3%) | 0.17 | 0.37 | 0.75 |
| Infrastructure share | 0.42 | 0.42 | 0.42 |
| Free users carried | 0.31 | 0.31 | 0.31 |
| Safety buffer (10%) | 0.58 | 1.25 | 2.50 |
| Foggie (text + images + listening) | 1.09 | 2.52 | 5.54 |
| Logbook pictures | 0.29 | 0.87 | 1.75 |
| Meeting voice | 1.39 | 2.31 | 4.62 |
| Meeting video | — | 2.20 | 4.40 |
| **Profit** | **1.15 (20%)** | **1.37 (11%)** | **3.03 (12%)** |

**Why Adventurer has no video:** 10 capped video participant-hours would cost up to $1.47. That takes its stress margin to about −5%, or forces the price up. Adventurer is the preparation plan (Foggie, pictures, voice); video starts at Dungeon Master.

**Why the cap is a precondition:** with today's video settings, Dungeon Master's 15 video participant-hours used by an 8-person party at 2× would cost $7.50 instead of $2.20. The tier would lose about 31%.

**Why the prices stay:**
- $14.99 for a whole weekly table is about $2–3 per person.
- Raising Dungeon Master to $16.99 would buy only about 9 more video participant-hours. That isn't worth a higher sticker price.
- Revisit after real bandwidth measurements: if real video is near the 1× estimate, Dungeon Master video can double without a price change.

---

## 6. Foggie quotas (exact)

| Pool (monthly) | Free | Adventurer | Dungeon Master | Guildmaster |
|---|---:|---:|---:|---:|
| Text credits (all text Foggie, incl. Character Guide AI, Logbook recaps, adventures, characters) | 100 | 1,500 | 2,500 | 6,000 |
| Images | 0 | 10 | 20 | 40 |
| Listening credits | 0 | 0 | 1,200 | 2,400 |
| Daily cap (text, images) | 10 credits | 150 credits, 1 image | 250 credits, 2 images | 600 credits, 4 images |
| Listening | — | — | no daily cap (a session can use it all) | same |
| Worst-case cost | $0.05 | $1.09 | $2.52 | $5.54 |

- Pools reset monthly on the billing date; unused credits don't roll over.
- The daily cap stops a stolen or scripted account from emptying a month in an hour. Free's 10 credits a day is enough for 2 Guide explanations.
- Listening has no daily cap, because a 3-hour session would need more than 10% at once. It is bounded by its monthly pool and the 6-hour session limit.

## 7. Logbook safeguards (exact)

| Rule | Value | Status today |
|---|---|---|
| Text memories, quotes, recaps, YouTube and other links, session notes | **Unlimited on every plan** (fair use: 20,000 entries per campaign) | Today the Logbook is paid-only (`campaign_has_memories`). Proposal: open it to Free |
| Basic export (campaign book, print to PDF) | Every plan, runs in the browser | Browser-side today |
| Largest single upload | **3 MB** per picture (pictures are compressed to 1,400 px first); campaign images 2 MB; avatar 0.5 MB; cover 1 MB | VERIFIED bucket limits; keep |
| Allowed files | JPEG, PNG, WebP. **No video or audio files.** Videos are links (YouTube etc.) and cost FOD nothing | VERIFIED; keep |
| Total storage per account | **200 MB / 1 GB / 3 GB / 6 GB** | **Not enforced today**: no total quota exists |
| What counts | Every file in every campaign the account **owns** (Logbook pictures, map images, campaign covers, content images), including archived campaigns | New |
| Upload rate | 200 pictures per campaign per day | New (abuse guard) |
| Video storage and bandwidth | None: video files can't be uploaded. If ever added, it needs its own paid quota | VERIFIED |
| AI-assisted Logbook (recaps, summaries, Foggie book text) | From the **campaign owner's text credits** | New |
| Over the quota | Nothing is deleted. Existing pictures stay visible; new uploads are refused with "used / allowed". On downgrade the same applies until under the new quota | New |
| Deleting a campaign | Must delete its files too, so storage is freed and not orphaned | **Not verified**; check and fix in implementation |

### Accounting rules that block bypasses

1. **Storage belongs to the campaign owner,** whoever uploads. Only the DM can upload Logbook pictures today (VERIFIED). If players are allowed later, their uploads still count on the owner. A player's own subscription never adds storage to someone else's campaign.
2. **No ownership transfer exists today.** If added, a transfer is accepted only if the new owner has room for the campaign's files and a free campaign slot. Usage already spent this month stays on the previous owner. So moving a campaign between accounts can't reset or multiply quotas.
3. **Multiple free accounts:** Free allowances are small (200 MB, 100 credits, 5 voice participant-hours), so farming accounts gains little.
   - Guards: verified email for Free uploads and Meeting.
   - Guard: Supabase Auth CAPTCHA on sign-up.
   - Guard: at most one open Meeting room per campaign, and a campaign's Meeting draws only from its owner.
4. **Party size** is enforced on the server from the owner's plan, so free players can't be added beyond it.
5. **Archived campaigns** still count toward storage, not toward active campaigns, so archiving can't hide files.

---

## 8. Personal vs campaign entitlements

| Resource | Whose allowance pays | Notes |
|---|---|---|
| Campaigns you run, characters, campaigns you can join | **Personal** (your plan) | |
| Party size of a campaign | **Campaign owner's** plan | A subscribed player can't enlarge someone else's campaign |
| Meeting voice and video in a campaign | **Campaign owner's** pools; every participant's time counts there | Players' own plans are never touched |
| Logbook and campaign pictures | **Campaign owner's** storage | |
| Foggie inside a campaign's shared tools (session recap, Logbook summary, campaign adventure, listening during a session) | **Campaign owner's** pools | Only the DM can start these today |
| Foggie a person uses for themselves (Character Guide AI, creating their character with Foggie, their own homebrew, dashboard Foggie) | **That person's** pools, even when the character is for someone else's campaign | |
| One-Shot pass | Raises that **one campaign's** limits for 14 days | Bought by the campaign owner |

**No double charging:** each request or minute is recorded once in a usage ledger with `pool`, `account_id` (who pays) and `campaign_id`. Who pays is decided by the rule above, never by who happens to have more allowance left.

**Examples:**
1. **Free DM, 4 free friends.**
   - They get the campaign, characters, combat, scheduling, the text Logbook and 200 MB of pictures.
   - Meeting: 5 voice participant-hours a month, about one hour for 5 people, enough to try it; they play over Discord or in person.
   - Foggie: 100 credits for the DM, about 20 Guide explanations. Each friend also has their own 100.
2. **Paying DM (Dungeon Master), 5 free players.**
   - The campaign has 50 voice and 15 video participant-hours, 3 GB of pictures and the DM's 2,500 credits for shared tools.
   - A weekly 2-hour voice session for 6 people uses about 52 participant-hours, so roughly a month of voice sessions. Video covers one or two sessions.
   - Players pay nothing.
3. **Free player in that paid campaign.**
   - They join the DM's calls and Logbook (counted on the DM).
   - When they build their character with Foggie, the cost (≈ 20–40 credits) comes from their own 100 credits, not the DM's.
4. **Subscribed player (Guildmaster) in another DM's free campaign.**
   - They have 300 characters, 20 joinable campaigns and 6,000 credits for their own use.
   - The free DM's campaign still has 6 people max, 5 voice participant-hours and 200 MB. The player's plan does not raise them, and the player isn't charged for the DM's campaign.
5. **Heavy DM (Guildmaster), three long campaigns.**
   - 100 voice and 30 video participant-hours: for example one weekly 3-hour voice group of 5 (65) plus two video sessions, or 6 GB of pictures across campaigns.
   - 6,000 credits ≈ 350 chapters; 40 images; listening for sessions.
   - When a pool runs out, the DM sees which one and when it resets. Optionally they buy a top-up (§4.2.2).

---

## 9. Financial scenarios (monthly, ESTIMATE)

Population assumptions:
- Tier mix: 55% Adventurer, 37% Dungeon Master, 8% Guildmaster.
- 30% pay yearly.
- 10 free DMs per paying DM, 35% of them active.
- Included provider quotas (LiveKit Ship, Supabase Pro) absorb the first usage.

**Patterns:**
- *Typical:* everyone at 35%.
- *Heavy:* **everyone** at 70% at 2× bandwidth, the harshest case.
- *Stress:* 30% of payers at 100% at 2×, the rest typical, and free users heavy.

| Scenario | Revenue | Net after fees and refunds | Typical profit | Heavy profit | Stress profit | Gross margin (typical / heavy) |
|---|---:|---:|---:|---:|---:|---:|
| Early launch (25 paying) | $280 | $243 | $134 | $126 | $129 | 85% / 83% |
| 100 paying DMs | $1,120 | $973 | $809 | $520 | $630 | 82% / 56% |
| 500 paying DMs | $5,601 | $4,867 | $3,843 | $2,399 | $2,946 | 72% / 47% |
| 1,000 paying DMs | $11,203 | $9,734 | $7,652 | $4,763 | $5,858 | 71% / 45% |
| 5,000 paying DMs | $56,014 | $48,671 | $39,395 | $24,950 | $30,428 | 72% / 46% |

- **Break-even: 11 paying DMs typical, 12 under heavy or stress.**
- Profit is before salaries, tax and support. The 10% buffer is reserved per tier but not subtracted in these population totals.

**Sensitivity:**
- If real video bandwidth matches the 1× estimate, a heavy Dungeon Master costs about $0.80 a month less than modelled.
- If video ships **without** the cap, Dungeon Master loses money under stress (−31% with an 8-person party).
- If listening moves to 2.5 Flash-Lite (§4.3), the listening pools give 3× the hours at the same cost.

---

## 10. What must change technically (after approval, not now)

| Area | Change |
|---|---|
| Plan definitions | One server-side source of truth (a `plan_limits` table or function) read by database functions, Edge Functions and the browser. Add `guildmaster`; keep the old ids' mapping (`warlord` / `dungeon-master` / `fogger-of-the-dragons`) |
| Campaigns, party size, characters, joins | Enforce on the server (today campaigns and party size are browser-only, characters Free 3, joins 3 for all) |
| Foggie | Monthly pools (text credits, listening credits, images) charged by real token cost, with an atomic reserve-then-settle step and a 10% daily cap, in `foggy-assistant`, `foggy-generate`, `foggy-image`, `foggy-listen`, `character-guide-ai`. A usage ledger with `pool`, payer and `campaign_id` |
| Character Guide AI | Sign-in plus text credits (today unlimited and free) |
| Listening model | `FOGGY_AUDIO_MODEL=gemini-2.5-flash-lite`, `maxOutputTokens` 256 (production configuration; owner approval) |
| Meeting | Video cap, idle disconnect, speech preset, video off by default, 6 h session guard (`fog-media.js`, `meeting-ui.js`). LiveKit webhooks → a minutes table split voice / video. `meeting-fog` refuses tokens when the owner's pool is empty; short token lifetime so a running call is re-checked, with a 10-minute grace so a session isn't cut mid-sentence |
| Logbook | Per-owner storage quota in the upload policy or an upload RPC (sum of the owner's campaign files); upload rate guard; delete files with the campaign; open the text Logbook to Free |
| One-Shot | `payments-webhook` records a 14-day campaign entitlement that the limit functions read |
| Payments | A new merchant of record before launch (Lemon Squeezy closes 2027-03-31) |
| Pages | Upgrade and landing pages: exact numbers from this proposal; remove "Unlimited", "Full HD", "Extended video quality"; say "video adapts to the connection" and promise no resolution |
| Usage display | "Your allowances" on the Account page and in Foggie and Meeting: used, left, resets on |
| Measurement | Before setting final numbers: one real 5-person video session read in LiveKit analytics, and 60 days of ledger data |

## 11. Risks

1. **Bandwidth is still an estimate.** The model uses 2× in heavy and stress cases, and the video cap bounds the worst case. Measure in the first weeks.
2. **The LiveKit plan isn't verified.** If it's Build (free), calls fail after 5,000 minutes a month.
3. **Payment provider ends 2027-03-31.**
4. **Gemini prices can change.** Pools are cost-based, so margins hold; users would get fewer chapters per credit.
5. **Today's code doesn't enforce most of this** (campaign count, party size, Character Guide AI, Meeting time, storage totals).
6. **Free-user ratio.** If there are 30 free DMs per payer instead of 10, each payer carries $0.93 instead of $0.31. Dungeon Master's stress margin falls to about 6%; still positive.
7. **No real usage data.** Revisit after 60 days.

## 12. Sources (all read 2026-12-11)

- Gemini API pricing: https://aistudio.google.com/docs/pricing (redirect from https://ai.google.dev/gemini-api/docs/pricing). 3.5 Flash-Lite, 2.5 Flash-Lite, 3.1 Flash-Lite and Nano Banana 2.1 figures verbatim from the page.
- LiveKit Cloud: https://livekit.com/pricing, https://docs.livekit.io/home/cloud/billing/. Video and audio presets: `livekit-client@2.23.0` from cdn.jsdelivr.net (the exact file FOD loads).
- Supabase: https://supabase.com/pricing and the billing / usage docs.
- Lemon Squeezy: https://www.lemonsqueezy.com/pricing and https://docs.lemonsqueezy.com/help/getting-started/fees.
- Production (read-only): secret names and digests (no values read); `storage.buckets`; Meeting room and participant rows; counts and sizes.
- Code: branch `design-system-and-flows`, including uncommitted work.
