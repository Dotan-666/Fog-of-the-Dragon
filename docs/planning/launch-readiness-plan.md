# Fog of the Dragon: launch readiness and monetization (Phase A: audit and plan)

Status: **plan for the owner's approval. Nothing in this document has been implemented or applied.** Written 2026-12-11.
Source of truth for numbers: [pricing-economics.md](pricing-economics.md) (revision 2). Prices and allowances below are copied from it and from the owner's launch brief. They match, and none of them change here.

Labels: **LIVE** = running in production. **CODE** = in the repository, not necessarily deployed. **MISSING** = doesn't exist.

---

## 1. Current implementation status

### 1.1 Plans and payments

| Item | Status | Detail |
|---|---|---|
| Plan record | LIVE | `public.account_plans` (one row per user). The ids are historical: `warlord` = Free, `dungeon-master` = **Adventurer**, `fogger-of-the-dragons` = **Dungeon Master**. A check constraint allows only these three. **No `guildmaster` id is allowed yet.** |
| Plan resolution | LIVE | `private.user_plan(uid)`: the plan applies while `active`, and also while `canceled` / `past_due` until `current_period_end`. Every server limit reads it. Good base. |
| Payment provider | CODE, **off** | Lemon Squeezy: `payments-checkout`, `payments-webhook`, `_shared/lemonsqueezy.ts`, `JS/fog-payments.js`. HMAC verification, a service-role-only writer (`apply_provider_plan`) and out-of-order protection (`provider_updated_at`) are all correct. `FOG_PAYMENTS` is unset, so real payments are off. **Lemon Squeezy closes 2027-03-31.** |
| Demo checkout | LIVE | `app_flags.demo_payments`: every plan can be "bought" for free through a simulated card (`20261128120000_demo_plans_for_all.sql`). It must be switched off at launch. |
| Prices on the site | LIVE, **out of date** | `index.html` and `Pages/Dashboard/upgrade.html` show **$3.99 / $5.99** and One-Shot $3.99. There is no Guildmaster. The approved prices ($6.99 / $14.99 / $29.99) appear nowhere in the UI. |
| Webhook replay protection | Partial | Subscriptions: an older event can't overwrite a newer one. Book purchases are idempotent per order. **There is no event-id ledger**, so a replayed signed event is re-applied (harmless today, but not guaranteed once refunds and adjustments exist). |
| One-Shot pass | CODE, **broken** | Checkout sells it, but the webhook ignores it, so **the buyer would pay and get nothing**. |
| Campaign book ($9.99 digital) | LIVE (via demo) | Per-campaign purchase, works with the webhook. |
| Customer self-service | Partial | Only Lemon Squeezy's `portal_url` is stored. |

### 1.2 Allowances: promised vs enforced on the server

| Allowance | Approved (Free / Adv / DM / Guild) | Enforced today | Gap |
|---|---|---|---|
| Foggie text credits | 100 / 1,500 / 2,500 / 6,000 **per month** | `foggy-assistant`: **daily** credits (40 / 60, demo 10 / 20), charged by real token cost. **Free has no Foggie at all.** One row per credit in `foggy_usage` | Daily, not monthly. Check-then-call-then-insert, so **concurrent requests can overspend**. Free gets 0 instead of 100 |
| Character Guide AI | uses text credits | Signed-in only, **no quota** (6 per minute, per server instance) | **Unlimited free Gemini calls** |
| Foggie generate | uses text credits | 20 / 60 requests a day, counted per request | Not cost-based, not monthly |
| Generated images | 0 / 10 / 20 / 40 per month | `foggy-image`: 10 / 40 **per day** | Up to ~1,200 a month on DM |
| Listening (server, Foggie music cues) | 0 / 0 / 1,200 / 2,400 credits (≈1.8 h / ≈3.6 h) | `foggy-listen`: 1,500 chunks a day (≈3.3 h a day), DM plan only | No monthly pool |
| Meeting voice | 5 / 30 / 50 / 100 participant-hours | LIVE (`20261211120000_meeting_metering.sql`), metered from LiveKit's participant list every minute | **Billed to the campaign owner**, not to each person (see decision D1). **Video is not a subset of voice** (see §6.1) |
| Meeting video | 0 / 0 / 15 / 30 | LIVE, same file | Same |
| Storage | 200 MB / 1 GB / 3 GB / 6 GB | Per-file caps only (Logbook 3 MB, content 2 MB). **No total quota** | MISSING |
| Logbook pictures | every plan, within storage | Pictures need the owner's plan to be Adventurer or DM (`campaign_has_memories`) | Free can't upload at all. Embedded video links are also paid-only today |
| Characters | **conflict, see D4** | `private.character_limit`: Free 3, paid unlimited | Pricing doc: 6 / 30 / 100 / 300. Site: Free "Unlimited" |
| Homebrew | no tier limit in either source | 2,000 entries for every plan (server) | None. Kept as it is |
| Campaigns you run | 2 / 4 / 8 / 20 (pricing doc) | **Browser only** | Bypassable |
| People per campaign | 6 / 7 / 8 / 10 | LiveKit room cap LIVE. The campaign join cap is whatever the DM typed (1–50) | Bypassable for campaigns |
| Campaigns you can join | 3 / 6 / 10 / 20 | 3 for every plan (server) | Paid plans get too few |

### 1.3 Meeting in the Fog and LiveKit (nothing here will change)

- LiveKit Cloud, **Build (free) plan**: 5,000 participant-minutes and 50 GB a month for the whole account, as a hard cap. Calls fail from then until the 1st.
- **5,000 minutes is about 83 participant-hours for the entire platform.** That is less than two Dungeon Master allowances (50 h each).
  - So once real users arrive, capacity protection will be the normal state on Build, not a rare event.
  - The priority system below handles this fairly, but it can't create capacity.
  - This is the most important business fact in this plan.
- What we can read today, without touching the LiveKit configuration:
  - **Participant minutes: measured.** The meter asks LiveKit every minute who is connected (`RoomService.listParticipants`).
  - **Active rooms and participants: measured** (the same call).
  - **Bandwidth: not measured.** It is estimated at 2× the planned bitrates: 0.135 GB per voice participant-hour, 0.72 GB per video participant-hour.
  - LiveKit webhooks would give exact join and leave times, but they need a setting in the LiveKit project, so they are **not used** (rule: no LiveKit changes).
  - Whether the Cloud usage or analytics API is readable on the Build plan with our existing key is **not verified**. I won't depend on it. If the owner confirms it in the LiveKit dashboard, it can be added later as a read-only cross-check.
- Existing guard (LIVE):
  - New joins stop for everyone at 90% (4,500 min or 45 GB estimated).
  - **Running calls are ended at 98%** (`hardStop`). This conflicts with "never interrupt an active meeting" (see decision D6).

### 1.4 Clip That and listening

There are two separate features, and the brief's table treats them as one:

1. **Clip That** (`clip-that.js`, `speech-capture.js`) is free and runs on the device.
   - When the "Listen" switch is on, the browser's speech recognition keeps a rolling transcript of the last 60 seconds in memory. Clip That saves the last 30 seconds of it.
   - The switch is remembered, and it **turns itself back on when a call connects**. That is continuous listening, which the brief forbids.
   - It costs FOD nothing on the server.
2. **Foggie listening** (`foggy-voice.js`, Edge Function `foggy-listen`) is paid (DM plan only today).
   - It sends audio chunks to Gemini to pick music cues.
   - It starts only on "Start listening", and a red bar stays on screen with Stop.
   - The paid listening allowance (≈1.8 h / ≈3.6 h) in the pricing doc belongs to **this** feature.

See decision D3.

### 1.5 Admin

- There is no admin role.
- There are two hand-filled lists: `dev_test_owners` (test plan switching) and `marketplace_moderators`.
- No admin page exists for usage, costs or capacity.

### 1.6 Tests (baseline, run 2026-12-11)

`node --test tests/payments.test.mjs tests/meeting-fog.test.mjs tests/billing-mock.test.mjs`: **29 passed, 0 failed.**

---

## 2. Paddle and "Support Us": verified policy

**Paddle's help centre page "What am I not allowed to sell on Paddle?"** (last updated 13 April 2026) lists as prohibited, verbatim:

> "Where there is **no bona fide software or service** sold, including but not limited to donations, crowdfunding, community access, advertising, and sponsorship"

The page also says Paddle "reserves the right to exercise judgment". It has no exception for pay-what-you-want or supporter tiers. One public developer report says a Paddle application was refused as "Other/Donations" because the site had a "Your amount" donation tier and Ko-fi/PayPal buttons.

**Conclusion:** Paddle can technically charge custom amounts (non-catalog prices on a transaction), but **a voluntary contribution that delivers nothing is prohibited by its policy.** I will not build Support Us on Paddle, and I will not disguise it as a purchase.

**Compliant alternatives (owner's choice, decision D2):**

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **A. Separate contribution platform** (Ko-fi, Buy Me a Coffee, GitHub Sponsors, Open Collective) | The "Support Us" section links out. Any amount, and monthly or one-time chosen on their page | These platforms are built for this. Custom amounts and opt-in monthly support are standard. Nothing touches entitlements | A new external service (needs approval). **Paddle may reject the application if donation links are on the site.** Paddle should be asked in writing first, or the links added only after Paddle approves the account |
| **B. Ask Paddle in writing** whether a "Supporter" contribution attached to the FOD software is acceptable | Paddle support or the account manager | Single provider if approved | The brief forbids granting allowances, so the "product" is nearly empty, which is exactly the prohibited case. Likely refused |
| **C. Postpone** Support Us until after Paddle approval | Launch subscriptions first | No risk to the Paddle application | Support Us comes later |

**Recommendation: C, then A.**
- Get Paddle approved with a clean pricing page.
- Then email Paddle to confirm that a link to an external contribution page is acceptable.
- Then add the Support Us section with option A.

The section text will:
- state clearly that this is a contribution to a business, not a charity, and isn't tax-deductible;
- state that it grants no plan or allowance;
- make monthly support an explicit, separate choice.

---

## 3a. Owner decisions (2026-12-11)

| # | Decision |
|---|---|
| D1 | **Voice comes from the campaign owner's pool; video comes from each person's own plan.** A person's video time also counts against the campaign's voice pool |
| D2 | Support Us: wait for Paddle's approval, then link to an external contribution platform (needs that platform approved) |
| D3 | Clip That records only after it is pressed (no rolling buffer, no auto-start) |
| D4 | Characters 6 / 30 / 100 / 300 |
| D5 | Campaigns run, party size and campaigns joined are enforced on the server |
| D6 | Running calls are not ended at 98% of the provider quota; they get a warning instead |
| D7 | One-Shot pass taken off sale |
| D8 | Every monthly pool resets on the 1st (UTC) |
| D9 | Past due: access for 7 days after the paid period |
| D10 | **Campaign book (digital) is a Paddle product: one purchase per campaign gives the whole group access, sound while reading, sharing, and editing forever.** The price depends on the campaign owner's plan. **Approved prices (owner, 2026-12-11):** Free $24.99, Adventurer $19.99, Dungeon Master $14.99, Guildmaster included. With Guildmaster, the books of campaigns finished (archived) during the subscription stay unlocked forever; other books stay unlocked while subscribed. One Paddle product with three prices. The per-person $9.99 copies are retired, and printed stays off |

Implemented on branch `launch-readiness` (not applied, not deployed):
- Stage 1: `20261212120000_entitlements.sql`.
- Stage 2: the five AI Edge Functions use the monthly pools (`_shared/usage.ts`, `_shared/ai-cost.ts`).
- Stage 3: `20261212130000_server_limits.sql`.
- Stage 4: `20261212140000_logbook_storage.sql` (Logbook pictures count toward storage; full Logbook on every plan).
- Stage 5: `20261212150000_paddle_payments.sql`, `_shared/paddle.ts`, `payments-checkout`, `payments-webhook`, new `payments-portal`, `JS/fog-payments.js`; the campaign-wide book in the Logbook. Sandbox only: nothing is connected. **Sound while reading and sharing (D10) are not built yet**, so the site doesn't promise them.
- Stage 6: `20261212160000_meeting_payers_capacity.sql`, `meeting-fog` (index.ts, core.ts), the meeting client (`fog-media.js`, `meeting-session.js`, `meeting-ui.js`). Voice from the campaign owner, video from each person's own plan; the capacity ladder (§7.6). No LiveKit change.
- 2026-12-16: Edge Functions deployed to production (foggy-assistant, foggy-generate, foggy-image, foggy-listen, meeting-fog, character-guide-ai, payments-checkout, payments-portal, payments-webhook; each keeps its JWT setting, the Paddle webhook is public and answers 503 until its secrets exist). Contact address: `support@fogofthedragon.com` (site footers, Contact page, mailto). Domains: `FogOfTheDragon.com` (the main one) and `FogOfDragon.com`. Supabase Auth redirect allow-list now holds both domains (with and without `www`) next to the GitHub Pages address; `site_url` is still the GitHub Pages address and moves to `https://fogofthedragon.com/` once the site is served there. Not done (needs the owner): DNS and hosting for the domains; making the second domain redirect to the first; Google sign-in's authorised origins and redirect URIs in Google Cloud; a custom sender address for Supabase Auth emails (needs an SMTP provider).
- 2026-12-16: scheduler follow-ups, `20261216120000_schedule_majority_followup.sql` (written and tested, NOT applied): when every offered time of an automatic plan fails, the scheduler asks about the next best times a majority can make (at most `greatest(1, (party - 1) / 2)` people blocked), one person and one time at a time, up to 2 more rounds, before telling the DM "no time".
- 2026-12-18 (pre-launch round, everything but Paddle): scheduler migration `20261216120000` APPLIED to production (49 of 49 migrations match). Marketplace and Store show a "coming soon" panel ("Clearing the fog from the path…") until `FOG_MARKETPLACE=true` in `.env`; the shop code is untouched and returns with the switch. Settings has no Save button: every change saves itself. Bright Mode no longer changes anything in the sidebar (Dark Mode token values restored on the sidebar in `Styles/dashboard.css`; `tests/ui/browser/settings-autosave.mjs` compares the two, at most 3/255 apart, text and art identical). `sitemap.xml` and `robots.txt` added; canonical, description and share tags on the public pages (canonical = `https://fogofthedragon.com/`). The legal pages showed "[INSERT CONTACT EMAIL]": now `support@fogofthedragon.com`. Still the owner's: the mailbox `contact@` must exist (DNS MX), refund policy text (Terms §6, a hidden comment), data retention after account deletion (Privacy §7, a hidden comment), DNS/hosting for the domains, Paddle.
- 2026-12-18 (legal audit): Terms and Privacy rewritten from what the code really does (both the public pages and the in-app copies, generated from one source) and dated December 18, 2026. Found and fixed while checking: Clip That claimed nothing is sent anywhere, but Chrome/Edge speech recognition sends audio to the browser maker (note corrected); account deletion removed database rows but not uploaded files (the browser now removes the avatar, covers, content/Foggie/marketplace files and Logbook pictures of owned campaigns, best effort); the landing FAQ named plans that no longer exist (Pro/Plus, Campaign Pass, 1 free campaign). Discord (https://discord.gg/8gJwdv6S7) and YouTube links added (Contact page card, footers). Owner decisions still open: minimum age (13 is written; sign-up does not check it), refund wording, governing law/operator identity (not written), backup retention. Domains: fogofthedragon.com and fogofdragon.com are on Cloudflare (DNS + email routing); the site is on GitHub Pages; cut-over steps are in the chat reply of 2026-12-18.
- 2026-12-19: contact form. mailto: links do nothing without an email app, so the Contact page now posts to the Edge Function contact-send, which stores the message (submit_contact_message, migration 20261218120000, applied) and emails it to support@ with the visitor as Reply-To through Resend (needs the RESEND_API_KEY secret and the domain verified in Resend; without them messages are stored and shown on the admin page). Search: titles/descriptions, noindex on the app and sign-in pages, structured data on the home page, sitemap without the sign-in page.
- Stage 9 (Support Us, built on 2026-12-15 at the owner's request, ahead of the Paddle approval): `Pages/support.html` and `JS/support.js`. It is an external link only (option A of §2): the address comes from `FOG_SUPPORT_URL` (and an optional `FOG_SUPPORT_PLATFORM` name) in `.env`, written to the browser config by `tools/write-supabase-config.mjs`; only a plain `https://` address is used. **While the setting is empty nothing shows**: no footer link anywhere and the page says it is not open yet. When set, "Support Us" appears in the footers (landing, About, public home, Library, Dashboard and Campaign). The page says plainly: voluntary, a contribution to a business and not a charity, not tax-deductible, changes no plan or allowance, once or monthly chosen on the other platform's page, no card details here. It has no price and no plan name. Terms (§6) and Privacy (§5) mention it. **Set the address only after Paddle has approved the account and confirmed an external contribution link is acceptable (§2).**
- Stage 8: `20261212170000_admin_dashboard.sql`, the Admin page (§7.5). Also in this round: the Guildmaster plan picture (one image, US$0.039; Gemini total US$18.97) and the Terms and Privacy pages now name Paddle (merchant of record) instead of Lemon Squeezy; the refund policy line is still a placeholder for the owner.
- Stage 7: site UI. Pricing on the landing page and the Dashboard upgrade page (four plans, approved prices and allowances, One-Shot removed, footnote on participant-hours); Guildmaster known to `FogAccount` and Combat; Billing "Your allowances" (reads `my_entitlements`, `my_storage` and the new `my_meeting_time`, added to the stage 6 migration) plus "Manage subscription"; Foggie available on every plan (pictures from Adventurer, listening from Dungeon Master); the meeting card shows the time left and the busy-period hint before Join; Clip That per D3 (the press turns the microphone on for 30 seconds, then off; no Listen button, no rolling buffer); character limit texts 6 / 30 / 100 / 300.

## 3. Decisions the owner must make before implementation

| # | Decision | Options | My recommendation |
|---|---|---|---|
| **D1** | **Who pays for Meeting time in a campaign call?** The brief says each person's own account. The approved pricing doc and the LIVE code say the campaign owner | **Per person:** a Free player has 5 voice hours and **0 video** of their own. So in a Dungeon Master's video call, Free players couldn't receive cameras, and a weekly 3-hour game uses up a Free player's month in two sessions. **Campaign owner (today):** the DM's plan covers the table; players pay nothing | **Campaign owner** for calls inside a campaign: it matches "players join without buying" and "the DM pays for campaign-level capabilities". Then the priority ladder uses the **campaign owner's** tier. If you choose per person, the ledger already stores each user's seconds, so the switch is a function change, not a data migration |
| **D2** | **Support Us** | A / B / C above | C, then A |
| **D3** | **"No continuous listening"**: what should Clip That do? | (a) Pressing Clip That starts the microphone and captures **the next** ~30 s, then stops. No rolling buffer, no auto-start. It can't capture what was said before the press. (b) Keep the rolling buffer, but only after an explicit press each session (no auto-restart on call connect). (c) Leave it as it is | **(a)**: it is the only option that satisfies "only when the user presses Clip That". Typed clips keep working. Foggie listening (the paid pool) stays as it is: explicit start, visible Stop |
| **D4** | **Character limits**: pricing doc 6 / 30 / 100 / 300 vs code Free 3 / paid unlimited vs site "Unlimited" for Free | Adopt the doc, or keep the code | **Adopt the doc (6 / 30 / 100 / 300).** Free goes from 3 to 6, and existing characters above a limit are never deleted. Homebrew stays at 2,000 for all plans (both sources agree) |
| **D5** | **Campaign count, party size and joinable campaigns** (in the approved doc, not repeated in the brief) | Enforce on the server as approved, or leave them browser-only | Enforce as approved: 2 / 4 / 8 / 20 run, 6 / 7 / 8 / 10 people, 3 / 6 / 10 / 20 joined. Existing campaigns over a limit keep working; only new ones are refused |
| **D6** | **Running calls at real (not predicted) 98% of the LiveKit quota** | Keep ending them (LIVE), or let them run | Let them run, with a clear in-call warning at 95% actual usage. At 100%, LiveKit cuts every call on the platform itself, so this only moves the cut by a few minutes; your rule takes precedence |
| **D7** | **One-Shot pass** ($3.99 on the site, grants nothing, not in the approved price list) | Remove from sale, or rebuild it at $4.99 (pricing doc) | **Remove from sale at launch.** Revisit later |
| **D8** | **Reset date for monthly pools** | Calendar month UTC (like Meeting and LiveKit today), or each subscriber's billing date | **Calendar month UTC for every pool**: one date for users, and it lines up with the LiveKit quota the capacity system protects |
| **D9** | **Failed payment grace** | Keep access while Paddle retries (`past_due`) until the period end (LIVE rule), or add a grace period | Keep the current rule, plus **7 days** after the period end while Paddle is still retrying |
| **D10** | **Campaign book ($9.99 digital, existing purchase)** | Keep it as a paid product on Paddle, or retire it | Keep it. The free browser export of the Logbook stays free, so text export isn't restricted |

---

## 4. Database changes (proposed, not applied)

All migrations are **additive**: no table or column is dropped and no existing row changes meaning.

Production's migration history is missing 9 older files. **Never `db push`.** Each file is applied on its own with the owner's go-ahead in that message, then recorded with `migration repair` (the existing procedure).

| File (proposed) | Contents |
|---|---|
| `…_entitlements.sql` | **One source of truth for plans:** `private.plan_limits(plan)` returns every allowance from §2 of the pricing doc. Add `'guildmaster'` to the `account_plans.plan_id` check. `public.my_entitlements()` (limits, used, left, reset date) for the UI. **Usage counters:** `public.usage_counters (account_id, period, pool, used)`, primary key on all four, plus `public.usage_events (id, idempotency_key unique, account_id, campaign_id, pool, amount, created_at)`. **Atomic reservation:** `private.usage_reserve(account, pool, amount, key)` runs one `update … set used = used + amount where used + amount <= limit returning …`, so concurrent requests can't overspend; the daily caps from the pricing doc §6 are checked in the same statement. `private.usage_settle(key, actual)` returns the difference after the real token count is known. `public.app_admins (user_id)`, filled by hand only |
| `…_server_limits.sql` | Triggers or functions for campaigns you run (count of active campaigns), party size (capped by the owner's plan in `join_campaign` and the campaign's player count), joinable campaigns, and characters (D4). Existing data over a limit is kept; only new rows are refused |
| `…_logbook_storage.sql` | `private.storage_used(owner)` = the sum of `storage.objects.metadata->>'size'` across the owner's campaign files (Logbook pictures, covers, content images; archived campaigns count; avatars and Marketplace don't). Storage insert policies gain `private.storage_has_room(owner, max_file_size)`. Storage writes the size after the policy check, so the check **reserves the bucket's per-file maximum** (3 MB). That bounds any overshoot to one file per parallel upload. Pictures and **video links** (YouTube etc.) are opened to every plan: `memory_is_text_only` → `memory_within_plan`. 200 uploads per campaign per day. Verify that deleting a campaign deletes its files |
| `…_paddle.sql` | `public.payment_events (event_id primary key, event_type, occurred_at, processed_at, result)`: the webhook inserts first and skips duplicates. `apply_provider_plan` gains a provider argument and `guildmaster`, keeps the `provider_updated_at` ordering, and records `billing_interval`. `apply_provider_revocation` handles full refunds and chargebacks: the plan ends now. `account_plans.paddle_subscription_id` / `paddle_customer_id` columns |
| `…_meeting_capacity.sql` | Video counts against voice too (§6.1). Pool by D1. `public.capacity_snapshots` (every 15 min). `public.capacity_state` (one row: level, reason, since). `public.capacity_transitions` (audit log). `private.capacity_evaluate()`. `meeting_join_grant` checks the priority level. Admin read functions. One pg_cron job (pg_cron already runs) |

Existing data:
- `foggy_usage` stays as history.
- `meeting_usage` stays, with the same columns.
- Current demo plans stay valid until the owner switches `demo_payments` off.

---

## 5. Paddle integration

### 5.1 Design

The existing provider split is kept: pure provider code in `_shared/`, the database decides.

- **`_shared/paddle.ts`** replaces `lemonsqueezy.ts`, which is removed once Paddle is live.
  - `verifySignature(raw, header, secret)` reads `Paddle-Signature: ts=…;h1=…`, computes HMAC-SHA256 of `ts + ":" + rawBody`, compares in constant time against any `h1` (secret rotation), and rejects timestamps older than 5 minutes.
  - `interpretEvent(event)` turns a webhook into a database action.
  - The price-to-product mapping comes from the `PADDLE_PRICES` secret.
- **`payments-checkout`**:
  - The server creates a Paddle **transaction** for the chosen catalog price, with `custom_data.user_id` (and the campaign id for the book), and returns its id.
  - The browser opens it with Paddle.js (`Paddle.Checkout.open({ transactionId })`).
  - The price and the user id are fixed on the server, so the browser can't change what is bought or for whom.
  - Upgrades and downgrades of an existing subscription go through the Paddle API with proration (`PATCH /subscriptions/{id}`), not a second subscription.
- **`payments-portal`** (new): creates a Paddle customer-portal session for "Manage subscription" (cancel, payment method, invoices).
- **`payments-webhook`**:
  1. Verify the signature.
  2. Insert the `notification_id` / `event_id` into `payment_events`. On conflict, reply 200 "duplicate".
  3. Apply the event.
  4. Reply 5xx only for a retryable failure.

| Paddle event | Effect |
|---|---|
| `subscription.created` / `activated` / `updated` / `resumed` | Plan from the price id; status `active`, or `past_due` when Paddle reports it; `current_period_end` = `current_billing_period.ends_at`; scheduled cancellation keeps access to the period end |
| `subscription.past_due` | `past_due`: access continues while Paddle retries, plus D9 grace |
| `subscription.paused` / `canceled` | Access until the paid period ends, then Free |
| `transaction.completed` | Campaign book, and the first payment for a subscription (log only) |
| `adjustment.created` / `updated` (refund approved, full) | Subscription: ends now. Book: locked again. Partial refunds: logged, no change |
| Chargeback adjustment | Ends now, flagged for the admin |

**Entitlements can't be self-granted:**
- Only the service role can write `account_plans`.
- `user_plan()` is the only reader.
- No browser state is trusted.
- The demo checkout must be switched off for launch.

### 5.2 What the owner creates in Paddle (no ids are invented here)

| Product | Prices to create | `PADDLE_PRICES` key |
|---|---|---|
| FOD Adventurer | $6.99 / month, $69.99 / year | `plan_adventurer_monthly`, `plan_adventurer_yearly` |
| FOD Dungeon Master | $14.99 / month, $149.99 / year | `plan_dm_monthly`, `plan_dm_yearly` |
| FOD Guildmaster | $29.99 / month, $299.99 / year | `plan_guild_monthly`, `plan_guild_yearly` |
| Campaign book (digital, whole group) | $24.99 / $19.99 / $14.99 one-time by the campaign owner's plan (Free / Adventurer / DM); Guildmaster included | `book_free_owner`, `book_adventurer_owner`, `book_dm_owner` |

Tax category: standard digital goods or SaaS. First in **sandbox** (free), then live.

Paddle also requires, before approving the account:
- the domain verified;
- a default payment link;
- a visible pricing page;
- Terms, Privacy and a **refund policy** page. `Pages/Terms&Privacy/` exists; check that it has a refund section matching Paddle's terms.

### 5.2a As built (stage 5)

- **Whose purchase it is.** The server records every checkout it opens (`payment_checkouts`) with a random reference that travels in Paddle's `custom_data` as `fod_ref`. The webhook grants a plan or book only for a subscription it already knows, or for a matching reference or first transaction. A checkout opened in a browser with made-up custom data grants nothing.
- **Replays.** The signature timestamp must be within 5 minutes (Paddle's samples use 5 seconds; 5 minutes allows for clock drift). Each `event_id` is claimed once in `payment_events`: a repeat answers 200 "duplicate"; an event already being handled answers 503 so Paddle retries.
- **Order.** An older event never overwrites a newer one (`updated_at`). The end of an old subscription doesn't touch the one that replaced it.
- **Plan changes** for someone who already pays go to `PATCH /subscriptions/{id}` (`prorated_immediately`); there is never a second subscription.
- **Cancel / pause.** Access continues to the end of the period while a cancellation is only scheduled; it ends when Paddle reports `canceled` or `paused`.
- **Refunds and chargebacks.** An approved full refund or a chargeback revokes the plan (now) or the book. A revoked subscription is never re-activated by a later event. Partial refunds are only recorded. Chargebacks are flagged in the function logs and in `payment_events.result` for the admin dashboard (stage 8).
- **The book.** `payments-checkout` picks the price key from the campaign owner's plan (`campaign_feature_access.book_price_key`). A Guildmaster campaign that is archived gets a zero-price entitlement (provider `plan`), so its book stays unlocked after the subscription ends. A plan from the demo checkout doesn't count for book pricing once demo payments are off.
- **Manage subscription.** `payments-portal` creates a fresh customer-portal session. If `PADDLE_PORTAL_URL` is set, the webhook also saves that link on the account, so the existing "Manage subscription" buttons work unchanged.
- **Paddle.js** loads from `https://cdn.paddle.com/paddle/v2/paddle.js` only when a checkout opens. That URL comes from memory, because Paddle's page about it returned 404 during this work. **Check it in the sandbox first.**

### 5.2b Sandbox runbook (needs the owner; nothing here has been run)

1. Create a Paddle **sandbox** account. Create the products and prices in §5.2, and a notification destination with the events listed in `payments-webhook/index.ts`.
2. Apply `20261212120000` → `20261212150000` to a **non-production** Supabase project, one file at a time.
3. `supabase secrets set PADDLE_API_KEY=… PADDLE_WEBHOOK_SECRET=… PADDLE_ENV=sandbox PADDLE_PRICES='{…}'` (and optionally `PADDLE_PORTAL_URL`).
4. Deploy `payments-checkout`, `payments-portal`, and `payments-webhook --no-verify-jwt`.
5. In `.env`: `FOG_PAYMENTS=true` and `PADDLE_CLIENT_TOKEN=test_…`. Then run `node tools/write-supabase-config.mjs`.
6. Run the sandbox rows of the launch checklist (§12) with Paddle's test cards, and use Paddle's "replay" to resend an event.

### 5.3 Environment variables (Supabase secrets, never in Git or the browser)

| Name | Where | Value |
|---|---|---|
| `PADDLE_API_KEY` | Edge Functions | Paddle → Developer tools → Authentication (server key) |
| `PADDLE_WEBHOOK_SECRET` | Edge Functions | Paddle → Notifications → the destination's secret key |
| `PADDLE_ENV` | Edge Functions | `sandbox` or `production` |
| `PADDLE_PRICES` | Edge Functions | JSON: the keys above → `pri_…` ids |
| `PADDLE_PORTAL_URL` | Edge Functions (optional) | your Paddle customer portal link (https) |
| `PADDLE_CLIENT_TOKEN` | Browser config (`tools/write-supabase-config.mjs`) | the **client-side** token (public by design) |
| `FOG_PAYMENTS=true` | Browser config | switches the real checkout on |

Webhook destination: `https://<project>.supabase.co/functions/v1/payments-webhook`, deployed with `--no-verify-jwt`. The signature is the authentication.

---

## 6. Allowance enforcement

### 6.1 Rules

- Every AI Edge Function follows the same steps: reserve an estimate (the cost of the maximum output) → call Gemini → settle the real cost from `usageMetadata` → refund the difference. A failed call costs 1 credit, as today.
  - This covers `foggy-assistant`, `foggy-generate`, `foggy-image` (1 image), `foggy-listen` (listening pool) and **`character-guide-ai` (adds the text-credit check)**.
- **No model or provider changes.**
- **Free gets its 100 text credits.** This only means turning on the dashboard Foggie for Free in `foggy_access`.
- Meeting: **video counts against voice too.** A metered second while receiving a camera adds to both `voice_seconds` and `video_seconds`.
  - Today it adds to one or the other.
  - Video stops when either pool is empty.
  - Existing rows this month are recounted by the new functions; no data rewrite.
- The payer for each pool follows D1 and §8 of the pricing doc:
  - Personal Foggie, characters and homebrew are paid by the person.
  - Campaign storage and shared campaign tools are paid by the campaign owner.
- **Downgrade:** nothing is deleted. Usage above the new limit stays; new usage is refused with "used / allowed, resets on …".

### 6.2 User-facing

| Where | What |
|---|---|
| Account → "Your allowances" (Dashboard `billing.html`) | One quiet row per pool: used / left / resets on. Upgrade link only on a row above 80% |
| Foggie | Credits left (already partly there; switched to monthly) |
| Meeting | Already shows time left. Adds the capacity message (§7.4) |
| Logbook upload | A thin storage bar near the upload button; above 80%: "x MB of y used · More storage" |
| Pricing (`index.html`, `upgrade.html`) | Approved prices, a Guildmaster column, exact allowances. Remove "Unlimited", "Full HD", "Extended video quality". Say that higher tiers get **priority** under high demand, not guaranteed availability |

No popups, and no prompts on pages that aren't near a limit.

---

## 7. Meeting capacity monitoring and priority

It only reads what the meter already measures. **Zero LiveKit changes.**

### 7.1 Data, every 15 minutes (pg_cron)

`capacity_snapshots` records:
- minutes used this month (measured);
- estimated GB (labelled as an estimate);
- open rooms and connected participants (measured by the meter);
- used minutes per tier (from the payer's plan).

### 7.2 Forecast (simple and explainable)

- `budget = 90% of the quota` (the safety buffer): 4,500 min / 45 GB.
- **Rate per tier** = that tier's usage over the last 7 days ÷ elapsed time.
  - If the month is younger than 3 days, use max(month so far, the previous month's last 7 days).
  - A 7-day window absorbs a single long session (no reaction to spikes).
- `projected(tiers allowed) = used + Σ rate(tier) × time left in the month × 1.15` (a further 15% margin).
- The **level** is the smallest one that keeps `projected ≤ budget` for both minutes and GB. **Only as much as necessary.**

| Level | New meetings and new joins refused for |
|---|---|
| 0 Normal | nobody (the system has no effect) |
| 1 Watch | nobody; the admin is alerted at a projected 80% |
| 2 | Free |
| 3 | Free, Adventurer |
| 4 | Free, Adventurer, Dungeon Master |
| 5 Exhausted (actual ≥ 95% of the quota) | everyone; Guildmaster last, and only because the provider stops anyway |

### 7.3 Stability

- **Escalate** only after 2 consecutive evaluations agree (30 min).
- **De-escalate** only after the safe forecast holds for 6 hours, one level at a time.
- So a small wobble never makes it switch back and forth.
- Every change is written to `capacity_transitions`: from, to, reason, the numbers used, and time.
- On the 1st of the month everything resets to Normal.

### 7.4 Enforcement and messages

- `meeting_join_grant` (server) checks the level against the tier that pays (D1). The browser can't skip it: the LiveKit token is minted only after this check.
- **Never applied to calls already running.** Someone **reconnecting** to a room they were in within the last 10 minutes is let back in.
- Message: "Meeting in the Fog is in high demand right now. During busy periods, calls are opened by plan priority, and this campaign's plan (Free) is paused for new calls. It opens again when demand drops or on the 1st. Higher plans get higher priority, but they aren't guaranteed." It is followed by a single "See plans" link.

### 7.5 Admin dashboard

A new Dashboard route visible only to users in `app_admins` (server-checked; the RPCs refuse anyone else). It shows:
- usage vs quota;
- the forecast per tier, with the projected end-of-month date when the quota would run out;
- days left;
- the current level, and why;
- the transitions log;
- live rooms and participants;
- Foggie, image and listening consumption per tier, with **estimated cost** (credits × $0.0005, images × $0.0336);
- storage per tier.

Alerts appear in the dashboard. **Email alerts would need an email service, which is a new service, so they are not included.** In-app notifications to admins are not built either (they would need a new notification path); the page shows its alerts on screen.

**As built (stage 8):** `20261212170000_admin_dashboard.sql` adds one read-only function, `admin_overview()` (admins only; everyone else gets "Not available"; it adds no table and no write path), and `private.capacity_level_name`. The Dashboard route `#admin` (`Pages/Dashboard/admin.html`, `JS/Dashboard/admin/admin-page.js`, `Styles/Dashboard/admin.css`; the cards reuse `billing.css`) shows: what needs attention, capacity (level and why, provider minutes and estimated GB against the quota and the 4,500 / 45 budget, the forecast per paying plan and per level, the log of changes), rooms and people live now, a table per plan (people, Foggie credits, pictures, listening, estimated cost, storage, Meeting voice and video), and Paddle events (counts, subscriptions per plan, latest events, failed and stuck ones). The account-menu link (`admin-link.js`) appears only when `am_i_admin()` is true. Admins are added by hand in the SQL editor, and only there; no email or user id is written in the repository. The owner runs: `insert into public.app_admins (user_id) select id from auth.users where lower(email) = lower('<the owner's email>') on conflict do nothing;` and checks with `select user_id from public.app_admins;` that exactly one row exists.

### 7.6 As built (stage 6)

**Who pays (D1)**
- Voice: the campaign owner's pool. Every second in a call counts, video included (`meeting_pool.voiceUsed = voice + video`).
- Video: each person's own plan (`private.meeting_video`), across all their campaigns. A Free or Adventurer player in a Dungeon Master's campaign has no camera and receives no cameras; their time is billed as voice.
- When someone's own video runs out (in this campaign or another), the meter takes only their camera away (`blockVideo`), once; the others keep theirs.

**Capacity** (`capacity_snapshots`, `capacity_state`, `capacity_transitions`; RLS on, no policies, service role only)
- `private.capacity_evaluate(now)` runs every 15 minutes (pg_cron job `fod-capacity`): snapshot, forecast, level.
- Rates per paying tier come from snapshot deltas over the last 7 days (at least 15 minutes). Early in a month that window still holds the previous month's last days.
- The first snapshot ever is a baseline (deltas 0), so deploying mid-month does not count the month so far as a 15-minute rate.
- Projections for levels 0, 2, 3 and 4 use × 1.15 against the 4,500 min / 45 GB budget. The target is the lowest level that fits. Watch (1) above a projected 4,000 min / 40 GB.
- Measured floors apply even without pg_cron: 90% used → level 4; 95% used → level 5 (on the next evaluation, and at once for joins via `capacity_level_now`).
- Escalation needs 2 evaluations in a row (level 5: one). De-escalation needs 6 safe hours, one level at a time. A new month resets to 0. Every change is logged with its reason and numbers.
- `meeting_join_grant` checks the paying tier (`billing_plan` of the owner). Reconnects (joined, or left in the last 10 minutes) are let in. Running calls are never ended; at 95% they get a warning (`providerWarning`).
- Join refusals reach the browser as code `capacity`. The Dungeon Master sees "See the plans"; players don't (the owner's plan decides).
- `meeting_allowance.providerBusy` is shown on the meeting card before Join (stage 7).
- The old hard stop at 98% (4,900 min) is replaced by level 5 at 95%.

**Tests:** tests/db (3 meeting tests, incl. the ladder with crafted months), `tests/meeting-fog.test.mjs`, `tests/ui/browser/meeting-allowance.mjs`.

---

## 8. Security risks found (fixed by this plan)

1. Character Guide AI: unlimited Gemini for any account.
2. Foggie quotas: a race lets parallel requests overspend.
3. Campaign count and party size: browser-only.
4. One-Shot: takes money and grants nothing (removed, D7).
5. Webhooks: no event-id replay ledger.
6. No storage total, so storage costs are unbounded.
7. Rate limiters in Edge Functions are per instance (in memory). They stay as a first line, but the database counters become the real limit.
8. The demo checkout must be off before real payments, or anyone gets any plan for free.

---

## 9. Files expected to change

| Area | Files | Owner (CLAUDE.md §5) |
|---|---|---|
| Migrations | 5 new files in `supabase/migrations/` | **Owner approval** |
| Payments | `supabase/functions/_shared/paddle.ts` (new), `payments-checkout`, `payments-webhook`, `payments-portal` (new), `JS/fog-payments.js` | **Owner approval** (payment behaviour) |
| AI quotas | `foggy-assistant`, `foggy-generate`, `foggy-image`, `foggy-listen`, `character-guide-ai` (`index.ts` and `core.ts`) | **Owner approval** (`supabase/**`) |
| Meeting | `supabase/functions/meeting-fog/` (message codes only; no LiveKit settings), `JS/Campaign/meeting/meeting-ui.js` | Owner approval; combat-music-specialist / campaign-specialist |
| Clip That (D3) | `JS/Campaign/clip-that.js`, `JS/Campaign/meeting/speech-capture.js` | campaign-specialist |
| Logbook bar | `JS/Campaign/logbook-editor.js`, `Styles/Dashboard/campaign-view.css` | campaign-specialist |
| Allowances, billing, admin | `Pages/Dashboard/billing.html`, `JS/Dashboard/billing/billing-page.js`, new `Pages/Dashboard/admin-capacity.html` + `JS/Dashboard/admin/capacity.js`, `JS/Dashboard/routes-config.js`, `Styles/Dashboard/billing.css` | dashboard-specialist |
| Pricing | `index.html` (Manager), `Pages/Dashboard/upgrade.html` | Manager / dashboard-specialist |
| Mock | `JS/Dashboard/billing/mock-lemonsqueezy.js` kept for the demo until launch, then retired | **Owner approval** |
| Tests | `tests/payments.test.mjs` (Paddle signature, events, replay), new `tests/capacity.test.mjs` (forecast, hysteresis), `tests/meeting-fog.test.mjs` | Manager |

`Styles/theme.css`, LiveKit configuration and AI models: **not touched.**

---

## 10. Dependencies and recurring costs

- **New dependencies:**
  - Paddle.js, loaded from `cdn.paddle.com` on the pricing and billing pages only.
  - Nothing else: no npm packages in the browser. Edge Functions use `fetch` to Paddle's API.
- **New recurring costs: none.**
  - Paddle charges per transaction (5% + $0.50), with no monthly fee.
  - pg_cron and pg_net already run.
  - Support Us option A would add a contribution platform's per-payment fee, and only with approval.
- **LiveKit: unchanged** (Build plan, same keys, same configuration).

---

## 11. Implementation order (after approval)

Each stage is tested before the next.

1. **Entitlements and counters** (migration 1, plus unit and SQL tests with concurrent reservations).
2. **AI quota enforcement**, monthly pools (five Edge Functions).
3. **Server limits** (migration 2: campaigns, party, joins, characters).
4. **Logbook storage** (migration 3 plus the storage bar).
5. **Paddle** in sandbox (migration 4, checkout, webhook, portal; test every event with Paddle's webhook simulator).
6. **Meeting**: video counts against voice, the D1 payer, and capacity monitoring with the ladder (migration 5).
7. **UI**: pricing, allowances, upgrade links, capacity message, Clip That (D3).
8. **Admin dashboard.**
9. **Support Us**, after Paddle approval (D2).

Testing limits to state now:
- Payment tests run in **Paddle sandbox** only. This needs the owner's sandbox account.
- SQL tests need a local Supabase (Docker). If that isn't available, I'll say so, and production is never used for tests.

## 12. Launch checklist (to be ticked only when actually tested)

- [ ] Free, Adventurer, Dungeon Master, Guildmaster accounts: limits match the table
- [ ] DM pays, Free players join; no player is charged
- [ ] Sandbox: subscribe monthly and yearly, renew, upgrade, downgrade, cancel, failed payment, refund, chargeback
- [ ] Webhook replayed twice: applied once (automated: `payment_event_claim` in tests/db; still to do against the Paddle sandbox)
- [ ] Campaign book: bought once at the owner's plan price, every member reads it; refund locks it; Guildmaster campaign archived → kept after downgrade (automated in tests/db and the book browser test; still to do in the sandbox)
- [ ] Paddle.js script URL confirmed in the sandbox
- [ ] Storage full: upload refused, nothing deleted
- [ ] Foggie credits exhausted; 20 parallel requests don't overspend
- [ ] Listening exhausted
- [ ] Capacity: watch → Free restricted → Adventurer → DM; Guildmaster still joins; a running call continues; restored after 6 h of safe forecast; every transition logged (automated in tests/db with crafted usage; still to do on the real project once the migration is applied)
- [ ] Per-person video: a Free player in a DM campaign has no camera and sees none; the DM's video running out removes only the DM's camera (automated in tests/db and the meeting browser test; still to do with real LiveKit)
- [ ] `demo_payments` off, `FOG_PAYMENTS` on, live Paddle secrets set, test mode off
- [ ] Pricing page shows the approved prices only (landing and Dashboard upgrade checked locally in stage 7, incl. dashboard-regression; still to do on the deployed site)
- [ ] Support Us (only if D2 is approved): one-time, monthly opt-in, cancel

## 13. Sources

- Paddle, "What am I not allowed to sell on Paddle?": https://www.paddle.com/help/start/intro-to-paddle/what-am-i-not-allowed-to-sell-on-paddle (read 2026-12-11; page dated 13 April 2026). Paddle's `/legal/acceptable-use-policy` URL returned 404.
- Paddle webhook signatures: https://developer.paddle.com/webhooks/about/signature-verification
- Paddle non-catalog prices: https://developer.paddle.com/build/transactions/bill-create-custom-items-prices-products
- Developer report of a donation-related refusal (not official): https://github.com/benni1984/hivepulse/issues/533
