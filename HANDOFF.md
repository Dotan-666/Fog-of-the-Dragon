# Fog of the Dragon: handoff (2026-12-26, main = 3d82e1b)

## 1. Gate-by-gate pass proof

Every gate was signed off by its auditor agent against the code, the unit tests and the test harness (fake data). The
Stage 7 re-audit re-ran every earlier gate's checks. All of it was then verified on the live site, signed in to the
owner's account, read-only (section 3 lists the same checks for you to repeat).

Shared evidence at 3d82e1b:

- `node --test tests/*.test.mjs`: 363 tests, 355 pass, 7 skipped, 1 fail. The failing test ("pictures: an entry
  keeps only its own homebrew image path…") predates this work; it covers the Homebrew editor, which is switched off.
- `node tools/copy-purge.mjs`: exit 0, "0 violation(s) in 0 file(s); 199 allowed with copy-ok".
- `git diff ff9d92d 3d82e1b -- supabase/` is empty, so no Edge Function or migration changed after Gate 3.

| Gate | Commits | Auditor | Proof |
|---|---|---|---|
| 1. Combat | 0d08d2b | Combat-Auditor: PASS | No replayed turns, second-failure rules, one Continue. The Stage 7 re-audit passed all 57 combat tests (`tests/combat*.test.mjs`). |
| 2. Combat follow-up | e9abd94 | Combat-Auditor: PASS | Phone tap area for the Adventure link. Re-audited in Stage 7 (see Gate 7). |
| 3. Gold Coins and billing | ff9d92d, plus migrations 20261225130000 and 20261225140000 | Billing-Auditor: PASS, re-run in Stage 7 | `TASK_GRACE {10 calls, 300 units, 1 task a month, 6 h}` in `_shared/usage.ts:45` equals `private.task_grace_limits()` in 20261225140000. Rounding is up at every step (`ai-cost.ts:26`, `usage.ts:69,86`). `coinPacks` stays off and `FOD_HOMEBREW_EDITOR = false` (`routes-config.js:58`). No page reads Mimic Hunt data. `coin-grace.test.mjs` and `billing-tiers.test.mjs` pass. |
| 4. Adventures | 854c194, 0053652 | Flow-UX-Auditor: PASS, re-run in Stage 7 | The way back from the editor names the campaign ("← Back to The Ashen Crown", 40px). No dead buttons. Reader contents entries are 40px. |
| 5. Scheduler and Home | 66ba9bf | Flow-UX-Auditor: PASS, re-run in Stage 7 | The list updates at once, with no duplicate times. The session card date matches the scheduler (`whenLabel`), and scheduler-booked sessions read "Session N". |
| 6. Copy purge | 91ce425 | Copy-Purge-Auditor: PASS (round 5), re-run in Stage 7 | Every message, card and footnote is one plain sentence at body size (0.95rem); the type tokens are in `Styles/fod-tokens.css`. The enforcement script exits 0 with per-file counts. Text in the protected files `auth.js`, `fog-payments.js` and `supabase-client.js` changed with the owner's "Yes, text only"; their behaviour is unchanged. |
| 7. Handoffs and regression | 0d7aeee, 8338f92, 90e3d0d, 25b615d, 253f474, 0dac895, 9659bf4, bdbfaf2, d0da0c3, 2081a4c, 3d82e1b | All four: PASS with no P0 or P1 (Combat after 4 rounds, Flow-UX after 2) | See the Gate 7 detail below. |
| 8. Handoff | this file | — | — |

Gate 7 detail:

- **Combat:** exactly one primary button in every DM and player state (`dmLead()` in `combat.js`). Run turn leads after a Full Auto Stop that played nothing, and plays the turn without the "already took this turn" question. Stop reports read "…, so the rest of the turn is yours."
- **Tap size and layout:** no control under 40px at 375, and no horizontal overflow at 320 (Contact), 375 or 1400.
- **Toasts and messages:** toasts step aside from visible controls (`fod-ui.js`). Phone campaign messages are one line, let taps through, and leave on the first scroll or tap.
- **Live, signed in (2026-12-26):** Dashboard (Home, Campaigns, Characters, Adventures, Bestiary, Music, Upgrade, Billing, Profile, Settings) and "The Big Dragon" (Overview, Meetings, Combat, Logbook and its tabs, Settings, Members, Bestiary, Content), at 375 and 1400. At most one primary per view, no overflow, no two-sentence copy and no console errors on any of them, plus nothing under 40px at 375. The public pages pass the same checks.

Known minor items, all P2 and none blocking:

- At 1400 the bell, campaign switcher and gear stay 36px and the Gold Coins pill 30px, at the design size.
- Dashboard Home writes dates as "Sat, Dec 26"; the Campaign writes "Sat 26 Dec".
- A Full Auto Stop during the countdown writes a log line, not a report.

## 2. Margin matrix and Paddle/config blockers

Assumptions:

- Paddle charges 5% + US$0.50 per transaction.
- 1 Gold Coin = 20 units = US$0.01 of AI.
- Worst case means every allowance used every month, plus US$0.03 of overrun slack and US$0.15 of mid-task grace. A yearly plan gets 12 months of allowance for 10 months of price.
- The owner's rule: worst-case AI must be at most 30% of net.

| Tier | Cadence | Price | Net | AI worst case | Storage | Net margin | AI % of net |
|---|---|---|---|---|---|---|---|
| Starter | monthly | $5.99 | $5.19 | $1.28 | $0.03 | $3.88 | 24.7% |
| Starter | yearly | $59.90 | $56.40 | $15.36 | $0.31 | $40.73 | 27.2% |
| Print & Prep | monthly | $19.99 | $18.49 | $2.73 | $0.07 | $15.69 | 14.8% |
| Print & Prep | yearly | $199.90 | $189.40 | $32.76 | $0.87 | $155.77 | 17.3% |
| DM Pro | monthly | $24.99 | $23.24 | $5.78 | $0.15 | $17.31 | 24.9% |
| DM Pro | yearly | $249.90 | $236.90 | $69.36 | $1.75 | $165.79 | **29.3%** (tightest; it breaks 30% below $243.89 a year) |

| Coin pack (behind `coinPacks`, off) | Coins | Price | Net | AI if fully used | AI % of net |
|---|---|---|---|---|---|
| Pouch of Coins | 120 | $4.99 | $4.24 | $1.20 | 28.3% |
| Adventurer's Chest | 260 | $9.99 | $8.99 | $2.60 | 28.9% |
| Dragon's Hoard | 550 | $19.99 | $18.49 | $5.50 | 29.7% |
| Dwarf's Vault | 5,300 | $189.99 | $179.99 | $53.00 | 29.4% |

Supporter (Ember, Flame, Dragonfire; one-time, monthly or yearly) is cosmetics only. It has no AI cost; the only cost
is Paddle's fee. A paid Supporter does not lift the one-campaign limit. Grace is a per-account cost (at most US$0.15 a
month, free accounts included), so it is not added to the packs.
The full matrix is in `docs/planning/pricing-matrix-2026-12-24.md`.

**Before any money can move** (owner only; nothing here is faked):

1. **Paddle catalog**, sandbox first, then live. Create these prices:
   - Starter $5.99/$59.90, Print & Prep $19.99/$199.90, DM Pro $24.99/$249.90 (monthly and yearly).
   - Supporter one-time $14.99 / $29.99 / $59.99, monthly $2.99 / $5.99 / $11.99, yearly $29.90 / $59.90 / $119.90.
   - The four coin packs at $4.99 / $9.99 / $19.99 / $189.99, with product text saying 120 / 260 / 550 / 5,300 Gold Coins.
2. **`PADDLE_PRICES` secret** (used by `payments-checkout` and `payments-webhook`):
   - Add the 15 new `pri_…` ids and keep every existing key; Adventurer $6.99, Dungeon Master $14.99 and Guildmaster $29.99 subscribers keep their prices.
   - Check that `PADDLE_API_KEY`, `PADDLE_ENV` and `PADDLE_WEBHOOK_SECRET` are set.
3. **Database:**
   - Run `supabase migration list` and apply what is missing with `supabase db push`.
   - `20261225120000_tiers_supporter_cosmetics.sql` still has a "WRITTEN, NOT APPLIED" header. `20261225130000_task_grace.sql` is applied on production, and its "NOT APPLIED" header is out of date. Check 20261225140000 too.
   - Until 20261225120000 is applied, a tier or Supporter checkout fails safely and nothing is charged.
4. **Deploy** `payments-checkout` and `payments-webhook` (the shared `_shared/paddle.ts` changed). Subscribe the webhook to the events listed in the pricing doc, section 6.5.
5. **Site switches:**
   - Set `FOG_PAYMENTS`, the Paddle client token, and `FOG_PLANS` / `FOG_SUPPORTER` as wanted (written by `tools/write-supabase-config.mjs`).
   - Keep `FOG_COIN_PACKS` off and `FOD_HOMEBREW_EDITOR = false` until you decide otherwise.
6. **Waiting for the owner's yes** (database or behaviour changes, none applied):
   - Remove `mimicClaimed` from `my_entitlements`, and retire `claim_mimic_reward` for good. No page reads either.
   - Notification times shown in UTC: the fallback in `20261206120000_schedule_one_time_ask.sql` needs a migration.
   - Remove the stale comments at `_shared/paddle.ts:26` and `JS/fog-payments.js:27`.

## 3. Exact live-account verification steps

Use fogofthedragon.com in a normal browser window, signed in as the campaign's Dungeon Master. Check at 375px wide
(phone, or DevTools device mode) and on a desktop window. Steps marked "sandbox" need blockers 1–5 done with
`PADDLE_ENV=sandbox`.

1. **Combat (Gates 1, 2, 7):**
   1. Open the campaign, then Combat, and start a fight with one monster.
   2. On the monster's turn, exactly one red button shows (Run turn).
   3. Choose Full Auto, then press Stop during the countdown. Run turn is still the one red button, and it plays the turn without asking "already took this turn".
   4. Run a turn and press Stop after its first attack. The report ends "…, so the rest of the turn is yours." and only Continue is red.
   5. In Manual mode, type the dice. Only "Apply and end turn" is red, and once the turn is done only Next turn is red.
   6. At 375 the Normal / Advantage / Disadvantage row fits on screen, and the d20 and damage boxes are full height.
2. **Gold Coins (Gate 3):**
   1. Billing shows the monthly allowance line: "Monthly allowances reset on …, and players in your campaigns use your picture storage."
   2. Upgrade shows Starter $5.99, Print & Prep $19.99 and DM Pro $24.99. The header's Gold Coins link is labelled "Gold Coins: packs coming soon".
   3. There is no Mimic Hunt anywhere.
   4. Your balance in the header matches Billing.
3. **Mid-task grace (Gate 3):**
   1. With your coins nearly spent, ask Foggie to write an adventure.
   2. The task finishes once (at most 10 calls, 300 units); afterwards a new task is refused with one plain sentence.
   3. A second such task in the same month is refused.
4. **Adventures (Gate 4):**
   1. Open Adventures. Only the first card's Edit is red.
   2. Open an adventure from a campaign's Content. The editor's way back reads "← Back to <campaign>" and returns there.
   3. In the reader, every contents entry is easy to tap at 375.
5. **Scheduler and Home (Gate 5):**
   1. On the campaign Overview, answer a proposed time. The card updates at once, with no duplicate times.
   2. The session card reads "Session N · Scheduled <Day D Mon, time>".
   3. Home shows "Resume Campaign" as its one red button.
6. **Copy (Gate 6):**
   1. Open every page above, plus Profile, Settings, Contact and Login.
   2. Every message, card, banner and footnote is one plain sentence at normal reading size, with no brackets, "Note:" or reassurances.
   3. Small text appears only in labels, badges and the legal footer.
7. **Tap targets, toasts and messages (Gate 7):**
   1. At 375 every button and link on those pages is at least about a fingertip tall (40px), and nothing scrolls sideways.
   2. End a session from the Overview. The toast does not cover the gear or the answer buttons.
   3. Trigger any campaign message while scrolled down: it is one line, you can tap through it, and it leaves when you scroll or tap.
8. **Sandbox payments (after blockers 1–5):**
   1. Buy Starter monthly.
   2. Switch to DM Pro yearly: Paddle prorates it, and the page asks you to confirm first.
   3. Cancel in the customer portal.
   4. Buy Ember one-time and Flame monthly. Check the badge and the Settings cosmetics, and that the one-campaign limit stays.
   5. Refund one purchase and check that its coins or perks are removed.
   6. Only then switch `PADDLE_ENV` to live.
