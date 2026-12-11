# Fog of the Dragon: User Flows (step by step)

> **Status: APPROVED v3.1, implementation started 2026-12-04.** What is built is marked in section 14 (Implementation
> list) and in journey E1 (entry). Steps still marked 💡 elsewhere are not built yet. Visual version, the primary way to review it: [USER_FLOWS_VISUAL.html](USER_FLOWS_VISUAL.html). Companion:
> [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) (approved 2026-12-03; approving it did not approve these flows).

v3.1 adds four journeys (preparing an adventure, the DM's Map, the Campaign Feed, Monsters & Spells), a loading / empty / error /
permission states section, and two Combat corrections. v3 replaced the v2 sitemap-level document. Every journey is now written as the exact sequence of screens, user actions and
automatic system behavior, read from the code. v2 contained four statements that the code does not support; they are
corrected here:

| v2 said | The code does |
|---|---|
| The character wizard has a "guided and quick" mode | There is one guided wizard (`JS/Dashboard/characters/character-wizard.js`). No Quick mode exists |
| Notifications are per browser only | The **database** creates them (`private.notify_campaign` / `notify_user`). Each one is copied once into the bell of the first browser that fetches it and is then marked read on the server (`JS/campaign-notifications.js`), so a second device does not show it |
| After joining, the player chooses a character | Join opens the campaign **Overview** (`JS/Dashboard/campaigns.js`). The player must find Characters from there |
| Archive asks for confirmation | Archive from the campaign card is **immediate**, with no confirmation and no Undo. Delete uses the browser's native `confirm()` |

The last two rows describe the code before 2026-12-04; journeys C2 and C3 note what changed.

---

## Contents

1. [How to read this document](#1-how-to-read-this-document)
2. [Scope, principles and roles](#2-scope-principles-and-roles)
3. [Journey index](#3-journey-index)
4. [Start: arrive, sign in, plans](#4-start-arrive-sign-in-plans)
5. [Campaign Management](#5-campaign-management)
6. [Character Guide](#6-character-guide)
7. [Scheduler](#7-scheduler)
8. [Play: prepare, run, Combat](#8-play-prepare-run-combat)
9. [Logbook and Meeting in the Fog](#9-logbook-and-meeting-in-the-fog)
10. [Foggie](#10-foggie)
11. [Supporting: Marketplace, Store, Music, signals](#11-supporting-marketplace-store-music-signals)
12. [Loading, empty, error and permission states](#12-loading-empty-error-and-permission-states)
13. [Cross-journey problems](#13-cross-journey-problems)
14. [Implementation list](#14-implementation-list)
15. [Decisions that need approval](#15-decisions-that-need-approval)
16. [Not verified](#16-not-verified)

---

## 1. How to read this document

Each journey has:

- **Goal, roles, entry points.**
- **Today**: a numbered step table read from the code. *Who* is **DM**, **Player**, **Anyone** or **⚙ System** (automatic
  behavior, no user action). *Result → next* says what happens and where the user goes.
- **Details**: required inputs, what happens if a step is skipped, mistakes and errors, permission and unavailable states,
  and how the user returns.
- **Problems**, numbered per journey (for example **A-2**), with a severity.
- **Proposed**: the simplified flow, then what it takes to build it.

**Status of every step**

| Mark | Meaning |
|---|---|
| ✅ | **Working**: implemented and the code path is complete |
| 🟡 | **Incomplete**: works, but part of the job is missing or it loses context |
| ❌ | **Broken**: the code cannot do what the screen promises |
| ⚪ | **Placeholder / mock**: simulated or switched off on purpose (says so, or should) |
| 💡 | **Recommended**: not implemented; proposed in this document |

"Working" means verified in code, plus the test harnesses where they exist. Live services (Supabase project, Realtime,
LiveKit, Gemini, payments, the background scheduler) were not run; see [section 16](#16-not-verified).

---

## 2. Scope, principles and roles

**Pillars** (owner decision, 2026-12-03): Scheduler · Combat · Logbook / Meeting in the Fog · Foggie · Character Guide ·
Campaign Management. **Supporting:** Store (simple), Marketplace (free only), Bestiary and Spells (they serve Combat and the
Character Guide), Music (inside campaigns), Adventures and Homebrew (libraries the pillars use). **Removed or deferred:**
Become a Creator, DM Academy, the community/creator Marketplace, social profile features. Nothing in this document adds scope.

**Principles used to judge every flow**

1. **Reduce complexity**: fewer screens, fields and decisions.
2. **Progressive disclosure**: ask only what is needed now; configure later.
3. **Preserve context**: never lose the campaign, the combat or the call by moving.
4. **Predictable Back**: the back link returns to where the user came from, in either shell.
5. **Automatic when safe**: the app does what it can infer; the user confirms anything irreversible.
6. **Feedback**: every action says what happened and what is next.
7. **Completeness is not complexity**: complete coverage, shown one step at a time.

**Roles**: **Dungeon Master (DM)**, the campaign owner. **Player**, an active member. **Anyone**, a signed-in account
outside a campaign context. Plans: Free (`warlord`), Adventurer (`dungeon-master`), Dungeon Master plan
(`fogger-of-the-dragons`).

**Shells**: Dashboard `Pages/dashboard.html#route`; Campaign workspace `Pages/campaign.html?c=<id>#section`. The URL carries
back links (`?from=&label=`, `JS/fog-nav.js`), and only **within one shell**. That limit causes several problems below.

---

## 3. Journey index

| ID | Journey | Roles | Example in the brief |
|---|---|---|---|
| [E1](#e1-arrive-sign-in-sign-out) | Arrive, sign in, sign out | Anyone | — |
| [E2](#e2-plans-and-upgrade) | Plans and upgrade | Anyone | — |
| [A](#a-create-a-campaign) | Create a campaign | DM | **A** |
| [C2](#c2-invite-join-and-start-the-campaign) | Invite, join and start the campaign | DM, Player | — |
| [C3](#c3-manage-archive-delete-leave) | Manage, archive, delete, leave | DM, Player | — |
| [E](#e-create-a-character-for-a-campaign-and-use-it-in-combat) | Create a character for a campaign and use it in Combat | Player (DM can build for a player) | **E** |
| [G2](#g2-level-up-during-a-campaign) | Level up during a campaign | Player | — |
| [D](#d-schedule-a-session) | Schedule a session | DM, Player | **D** |
| [S2](#s2-change-cancel-or-complete-a-meeting) | Change, cancel or complete a meeting | DM, Player | **D** |
| [P0](#p0-prepare-an-adventure) | Prepare an adventure (write it, add encounters, link it) | DM | **C** |
| [P1](#p1-prepare-a-session) | Prepare a session | DM | — |
| [C](#c-run-an-adventure-session) | Run an adventure session | DM (players watch) | **C** |
| [P3](#p3-combat-dungeon-master) | Combat: Dungeon Master | DM | — |
| [B](#b-combat-player) | Combat: player (Map and back, ending the turn) | Player | **B** |
| [P5](#p5-build-an-encounter) | Build an encounter | DM | — |
| [M](#m-the-shared-map) | The shared map (DM shares, players watch and move) | DM, Player | **B** |
| [L1](#l1-meeting-in-the-fog-the-table-call) | Meeting in the Fog (the table call) | DM, Player | — |
| [L2](#l2-clip-that-and-the-logbook) | Clip That and the Logbook | DM, Player | — |
| [F](#f-foggie-on-the-dashboard) | Foggie on the Dashboard | Anyone with the plan | **F** |
| [F2](#f2-foggie-inside-a-campaign) | Foggie inside a campaign | DM | **F** |
| [X1](#x1-free-marketplace-and-store) | Free Marketplace and Store | Anyone | — |
| [X2](#x2-music-in-the-campaign) | Music in the campaign | DM | — |
| [X3](#x3-live-signals-and-notifications) | Live signals and notifications | Everyone | — |
| [X4](#x4-campaign-feed) | Campaign Feed | DM, Player | — |
| [X5](#x5-monsters-and-spells) | Monsters & Spells / Bestiary | DM, Player | — |

---

## 4. Start: arrive, sign in, plans

### E1. Arrive, sign in, sign out

**Goal:** reach my campaigns. **Entry:** the site root, a shared campaign link, a bookmark.

**Now** (built 2026-12-04: inline script in `index.html`, `Pages/home.html` + `JS/fod-public.js`, `Pages/library.html` +
`JS/library.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | First-time visitor | `index.html` | Opens the site | The intro landing page shows. ⚙ The visit is remembered in `localStorage` (`fod_visited`), so it lasts across browser sessions | ✅ |
| 2 | ⚙ System | `index.html` | A stored sign-in is found (Supabase token; a "don't remember me" sign-in counts only in the tab session that made it) | → `Pages/dashboard.html#campaigns` before the page draws | ✅ |
| 3 | ⚙ System | `index.html` | No sign-in, but the browser has visited before | → `Pages/home.html`, the public home page | ✅ |
| 4 | Anyone | `index.html?intro` or a link with an anchor (`#pricing`) | Opens it | The intro page shows, with no redirect | ✅ |
| 5 | Visitor | Home | Sees the Dashboard header without a sidebar: Library, For Dungeon Masters, For players, About, **Create account** and **Log in** | The page explains the pillars and links to the free library and the free Originals. It shows no community activity | ✅ |
| 6 | Visitor | Home | A protected action (Start a campaign, Build a character, an Original) | → `Auth/login.html?next=<the destination>`; after signing in the user lands on that Dashboard page | ✅ |
| 7 | Visitor | Library (`Pages/library.html#monsters`, `#spells`, `#glossary`) | Searches monsters, spells (SRD 5.2.1) and the rules glossary, signed out | The same browser the Dashboard uses, without homebrew. The section is in the address, so Back and shared links work | ✅ |
| 8 | Signed-in user | Home | Opens it from the account menu ("Fog of the Dragon home") or the footer logo | Log in reads **Open Dashboard**; Create account is hidden; the calls to action go straight to the Dashboard | ✅ |
| 9 | Anyone | Log in | Email + password, or Google; "Remember me" | Success → `?next=` (checked against an allow-list pattern) or `dashboard.html#campaigns` | ✅ |
| 10 | ⚙ System | Dashboard or campaign | Opened without a session | → Log in with `next` = the current page. The Dashboard still checks the session itself; the redirect in step 2 only saves a click | ✅ |
| 11 | ⚙ System | Any signed-in page | Session ends (`SIGNED_OUT`) | → Log in with `reason=expired` and `next` | ✅ |
| 12 | Anyone | Account menu (Dashboard, campaign workspace, Profile) | Log out | → the public home page (`home.html`) | ✅ |

**Details**
- *Security:* the redirect reads only whether a token is stored; it grants nothing. Every private page and every query still
  goes through the session check and RLS, which were not changed.
- *Stale token:* a stored but expired token sends the visitor to the Dashboard, which then sends them to Log in with `next`
  (one extra hop; E1-2 below).
- *Return:* `next` brings the user back to the page they asked for, in both shells.
- *Permission:* the campaign workspace refuses non-members (workspace message), whatever the link.

**Problems**
- ~~**E1-1 (High)**~~ Built, with one change from the proposal: returning signed-out visitors get a **public home page with
  the Dashboard's header**, not a public copy of the Dashboard. A public Dashboard would have needed every private section to
  work without data; the home page plus the public library gives the same entry without touching the Dashboard's guard.
- **E1-2 (Low)** Still open: "signed in" is decided from a stored token without checking it (index redirect, home page and the
  old landing page's nav label, which also does not apply the "don't remember me" rule).
- Log out goes to the public home page (built 2026-12-05). There is no "You're signed out" line on it.

### E2. Plans and upgrade

**Goal:** understand what my plan includes and change it. **Entry:** Dashboard → Upgrade; lock panels in Foggie, Combat
modes and Logbook extras.

**Today**

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | Anyone | Dashboard → Upgrade (`#upgrade`) | Opens the plans | Monthly / yearly tabs with the three plans (`JS/Dashboard/upgrade.js`) | ✅ |
| 2 | Anyone | Upgrade | Chooses a plan | Checkout (`JS/Dashboard/billing/billing-page.js`). Payment is **simulated** while the owner's `demo_payments` switch is on (`mock-lemonsqueezy.js`) | ⚪ |
| 3 | DM | Campaign → Logbook / Foggy / Combat mode | Hits a plan lock | The lock names the plan and links to "See the plans", which opens `dashboard.html#upgrade` **in the same tab**: the user leaves the campaign, a running combat and a call | 🟡 |
| 4 | Player | Any campaign lock | — | Locks follow the **DM's** plan; players are told so (Foggy: "Campaign Foggy is for the Dungeon Master of this campaign") | ✅ |

**Problems**
- **E2-1 (Medium)** A plan link inside the campaign leaves it, including during a session.
- **E2-2 (Medium)** Internal plan ids and display names differ (`warlord` = Free, `dungeon-master` = Adventurer,
  `fogger-of-the-dragons` = Dungeon Master), and the top plan has the same name as the role, so "Dungeon Master" means two
  things. Interface text also mixes "Foggy" and "Foggie".

**Proposed:** plan links from the workspace open in a new tab and say so (💡). Use one naming table in all interface text
(decision **U-2**).

---

## 5. Campaign Management

> **Navigation, built 2026-12-04 (DESIGN_SYSTEM_VISUAL.html):**
> - **Campaign sidebar** (2026-12-04, owner: "the fewest tabs", then "maximum of 3 groups"): Campaign (Overview, Schedule, Party,
>   Feed) · Play (Combat, Map (DM), Bestiary) · Story (Logbook, Adventure (DM)). Encounters left the sidebar: the DM reaches the
>   Encounter Builder from Combat setup (step 2, Monsters). Members, Music, Timeline and Foggy had already left;
>   their old links open Settings → Members, Overview, Logbook → History and Overview.
> - **Campaign bar:** shows "Session N live", "Combat · round N" and "Join call · N inside" when they happen. Campaign settings is
>   an icon button.
> - **Dashboard sidebar** (2026-12-04, four groups): Play (Campaigns, Characters) · Create (Adventures, Homebrew, Music) ·
>   Reference (Monsters & Spells) · Account (Profile, Settings, Upgrade; restored at the owner's request). Store and Marketplace
>   left the sidebar and open from the header icons; Billing opens from the account menu. Foggy left the sidebar (journey F).

### A. Create a campaign

> **Built 2026-12-04:** Create Campaign now asks for four things (name, adventure, party size to start, rules edition) and folds the rest under "More settings"; the stale plan list is gone. After creating, the Overview banner shows the invite code with a Copy button while seats are open. Still as "Today": the adventure is required (A-D1), and there is no checklist or dialog.

> **Built 2026-12-06:** Create Campaign asks only for the name, party size and an optional cover; the rest starts with defaults (an empty draft adventure named after the campaign, starting level 1, private, 2024 rules, homebrew) and the DM lands in **Campaign Settings**, where a one-time note links to the invite code and every other field can be changed.

**Goal:** a DM gets a campaign workspace and invites friends. **Entry:** Dashboard → Campaigns → Create campaign.

**Today** (`Pages/Dashboard/create-campaign.html`, `JS/Dashboard/create-campaign.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Campaigns | Create campaign | Opens the Create Campaign page. If the plan's campaign quota is full, the quota panel explains it | ✅ |
| 2 | ⚙ System | Create Campaign | Quota full | The message shows on load, **but the whole form still shows** | 🟡 |
| 3 | DM | Create Campaign | Fills **one long form**: Name\*, Description, **Adventure\*** (select, or "+ New adventure" that creates an empty draft), Game system (5e), Rules edition (2024; 2014 "coming soon" unless available), Content source (homebrew / existing, with Marketplace links), Starting level (1–20), "How many players are required to start the campaign?" (counts the DM; max = the plan's people limit), Privacy (private), Cover image | Inline validation per field | 🟡 |
| 4 | DM | Create Campaign | Create | ⚙ The campaign is saved (the database requires an adventure: migration `20261110120000_campaign_requires_adventure.sql`) | ✅ |
| 5 | ⚙ System | — | Route `#campaigns/<id>` is external | → `campaign.html?c=<id>#overview` | ✅ |
| 6 | DM | Overview | Sees the setup banner: adventure chosen, people joined X / Y, characters ready, with Members and Characters buttons | The invite code is **not** here; it is on Members | 🟡 |

**Details**
- *Required:* name and adventure. Everything else has a default except the player count, which the DM must think about.
- *Skipped:* the adventure cannot be skipped. A DM without one must create an empty draft inline, which still counts as a
  forced choice.
- *Mistakes:* the "players required" number includes the DM, so "4 players" means 3 friends. Content-source links to the
  Marketplace leave the page; whether the form keeps its inputs was not verified.
- *Permission:* campaign quota per plan; players can't create campaigns from a campaign.
- *Return:* Back from Create Campaign returns to Campaigns (Dashboard router).

**Problems**
- **A-1 (High)** Ten decisions before the workspace exists. Most can be made later in Campaign Settings, which already edits
  all of them.
- **A-2 (High)** The adventure is required at creation, so a DM who just wants to gather the party must first invent an
  adventure. This rule is enforced in the database, not only in the form.
- **A-3 (Medium)** One number means two things, party size and the start condition, and it counts the DM.
- **A-4 (Medium)** After creating, the next step (invite) sits on another page (Members).
- **A-5 (Low)** When the quota is full, the form still shows.

**Proposed** (progressive)
1. DM: Campaigns → **New campaign** → a small dialog: **Name** and **Max players** (party size without the DM; default 4,
   capped by the plan). 💡
2. ⚙ Defaults: private, the account's rules edition (else 2024), level 1, the generic cover, and no adventure yet. 💡
3. → Overview with a **Set up your campaign** checklist. 💡 The checklist has four items:
   1. **Invite players**, with the code and a Copy button right there. 💡
   2. **Choose the adventure**: pick one, create one, or get a free Original. 💡
   3. **Rules and starting level**, which have defaults and can be changed. 💡
   4. **Description and cover**, optional. 💡
4. Each item opens the matching part of Campaign Settings as a panel, and Save returns to the checklist. 💡
5. **Start the campaign** appears on Overview when the readiness rules pass; it stays on Members too. 💡
6. Quota full: the dialog shows only the reason and the two ways out (archive a campaign, see plans). 💡

*Build:* `create-campaign.js` / `.html` (dashboard-specialist); Overview checklist and Settings panels (campaign-specialist);
making `adventure_id` optional at creation needs a database change and owner approval (decision **A-D1**). The readiness rule
"an adventure is chosen" stays, so a campaign still cannot **start** without an adventure.

### C2. Invite, join and start the campaign

> **Built 2026-12-04:** Joining with a code now opens the campaign's **Characters** page, not Overview. The DM can copy the invite code from Overview.

**Goal:** the party gathers and the DM starts the campaign. **Entry:** DM: Members. Player: Dashboard → Campaigns → Join.

**Today**

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Campaign → Members | Copies the invite code; may Replace it (confirm) | The code goes to the clipboard. There is no e-mail or link invite; the DM pastes it in a chat outside FOD | 🟡 |
| 2 | Player | Dashboard → Campaigns | Join campaign → modal → enters the code | Errors inline: unknown code, campaign full, the player's campaign limit (`PLAYER_CAMPAIGN_LIMIT`) | ✅ |
| 3 | ⚙ System | — | Join succeeds | → `campaign.html?c=<id>#overview`. A code comment says "to choose a character", but it opens Overview | 🟡 |
| 4 | Player | Overview | Reads the setup banner, then goes to Characters | Chooses a character (journey E) | ✅ |
| 5 | ⚙ System | — | Player joined | **No notification to the DM**: the code contains no join notification | 🟡 |
| 6 | DM | Members | Watches readiness: adventure chosen; people ≥ required (counts the DM); every player has a valid character | When all pass, Overview says "Start the campaign from Members" | ✅ |
| 7 | DM | Members | **Start Campaign** | The party locks (recruiting → in progress) | ✅ |
| 8 | DM | Members | Before start: remove a player (confirm), withdraw an invitation. After start: a correction with a reason | Membership updated | ✅ |
| 9 | Player | Campaign Settings | Leave the campaign (until it starts) | Back to Dashboard | ✅ |

**Problems**
- **C2-1 (Medium)** Join lands on Overview, not on choosing a character, the one thing a new player must do.
- **C2-2 (Medium)** Code-only invites: copy, switch apps, paste, and the player then types it.
- **C2-3 (Medium)** The DM learns about joins and finished characters only by visiting the campaign.
- **C2-4 (Low)** The Start button sits on Members only.

**Proposed**
1. DM copies an **invite link** (`campaign.html?join=<code>`); the code still works. 💡 (decision **U-3**)
2. Player opens the link → sign in if needed, returning to the link → joined → **Characters: Choose your character**. 💡
3. ⚙ The DM gets a notification: "Mira joined"; then "Mira's character is ready". 💡
4. ⚙ When readiness passes: Overview shows **Start the campaign** and the DM gets a notification. 💡

### C3. Manage, archive, delete, leave

> **Built 2026-12-04:** Archive from the campaign card is immediate with an **Undo** notice (8 seconds). Delete asks once in an in-app dialog that suggests archiving instead.

**Today**

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Campaign → Settings (bar button, hidden route) | Edits name, description, cover, people needed, the adventure, rules edition, content source, plan features. There is no visibility setting: every campaign is private and players join with the invite code (owner, 2026-12-06) | Saved through `FogCampaignStore`; the database enforces permissions | ✅ |
| 2 | DM | Dashboard card menu | **Archive** | Immediate; no confirmation, no Undo | 🟡 |
| 3 | DM | Dashboard card menu / Settings | **Delete** | Native browser `confirm()` | 🟡 |
| 4 | Anyone | Archived campaign | Opens it | Read-only banner; DM: restore in Settings | ✅ |
| 5 | Player | Settings | Reads campaign information; Leave (before start) | — | ✅ |

**Problems:** **C3-1 (Medium)** Archive and Delete behave inconsistently: one has no confirmation, the other a native dialog.

**Proposed:** Archive → done at once with an **Undo** toast. Delete → the app's confirm dialog naming what is lost. 💡

---

## 6. Character Guide

### E. Create a character for a campaign and use it in Combat

> **Built 2026-12-04:** A wizard opened from a campaign shows **Back to <campaign>** instead of Exit, and it returns to that campaign's Characters page. Discard and edition-change questions use the in-app dialog.

**Goal:** a player joins with a valid character, understands it, and uses it at the table. **Entry:** Campaign →
Characters → my seat. The DM can also build for a player or build a replacement.

**Today**

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | Player | Campaign → Characters | My seat: **choose one of my characters** (select) or **Build a new character** | — | ✅ |
| 2 | Player | Seat | Chooses an existing character | ⚙ Checked: the rules edition must match (else refused with a message); validation errors block readiness | ✅ |
| 3 | ⚙ System | — | Build a new character | Creates a draft carrying `meta.campaignLink` at the campaign's starting level → opens **Dashboard** `#characters/new/<id>`, leaving the campaign shell (and ending a call, journey L1) | 🟡 |
| 4 | Player | Wizard | Steps: level · class · background · species · abilities · proficiencies · feats · equipment · [spells] · [features] · details · review · guide | Edition locked for campaign drafts; Guided Tips toggle; per-step validation; the draft autosaves | ✅ |
| 5 | Player | Wizard | **Exit creator** | → Dashboard `#characters`, **not** back to the campaign. The draft is kept | 🟡 |
| 6 | Player | Wizard → Save | Saves | ⚙ The character is set on the seat → `campaign.html?c=<id>#characters` | ✅ |
| 7 | ⚙ System | — | Seat save fails | Message: the character is saved in Characters, choose it from the seat | ✅ |
| 8 | Player | Wizard last step / sheet tab | **Character Guide**: Who, Abilities, How to play, Combos, Strengths, Progression, tagged Ready now / Different choice / Future / Situational | Deterministic, from the rules engine; optional AI rewording (`guide-ai.js`) | ✅ |
| 9 | ⚙ System | Browser | Stores the character | **Only in this browser's `localStorage`** (`character-store.js`: "Nothing here talks to a server"). The campaign keeps a snapshot of the seat | 🟡 |
| 10 | Player | Combat, my turn | "On your turn" checklist | Action, bonus action, movement (with my speed), reaction; nothing else from my character | 🟡 |
| 11 | Player | Combat | "Character sheet" link | → campaign `#characters/<userId>` details dialog: inside the workspace but **away from Combat** | 🟡 |
| 12 | Player | Campaign → Characters | "Open character sheet" | → Dashboard sheet in the same tab (leaves the campaign) | 🟡 |
| 13 | Player | Combat | Wants the Character Guide | Not reachable from Combat or the campaign; only in the wizard and on the Dashboard sheet | 🟡 |

**Details**
- *Required:* each wizard step validates before Next; the seat refuses characters with errors or of the wrong edition.
- *Skipped:* a player without a character blocks the campaign's start (readiness).
- *Mistakes:* closing the browser mid-wizard is safe (autosave). Clearing browser data or using another device loses the
  character library; the seat snapshot survives.
- *DM path:* "Build for a player" / "Build a replacement" use the same wizard and the same return.

**Problems**
- **E-1 (High)** Building a character leaves the campaign, and Exit doesn't return to it.
- **E-2 (High)** Characters exist only in one browser: another device, or cleared site data, and the player's library is gone.
- **E-3 (High)** During Combat the player can't see the Character Guide, the part that explains what *this* character can do.
  The turn checklist knows only the character's speed.
- **E-4 (Medium)** Thirteen wizard steps for a new player, with no faster path.
- **E-5 (Medium)** Character sheet and Guide links leave the campaign during a session.

**Proposed**
1. Player: Characters → **Build a new character** → the wizard opens with a return to the campaign: Save, Exit and Cancel all
   come back to Campaign → Characters. 💡
2. ⚙ Save sets the seat and shows "Ready for <campaign>". ✅ (exists)
3. In Combat, a **My character** drawer on the same page: HP, AC, speed, attacks, spell slots, and the Guide's "How to play /
   On your turn" section built from the character. Opening it never leaves Combat. 💡
4. Campaign → Characters → **View** opens the sheet and Guide read-only inside the workspace. 💡
5. Account storage for characters, so they follow the player across devices. 💡 (database change, decision **E-D1**)
6. Optional "Suggested build" in the wizard: class picked → sensible defaults for abilities, skills and equipment, editable
   afterwards. 💡 (decision **E-D2**, simplification, not new scope)

### G2. Level up during a campaign

**Today**

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | Player | Campaign → Characters | Reads "When you level up on your character sheet, record it here" | Link → **Dashboard** `#characters/<id>/levelup` (leaves the campaign) | 🟡 |
| 2 | Player | Level-up wizard | Chooses the new level's options; Cancel available | Save → the Dashboard sheet | ✅ |
| 3 | Player | — | Must return to the campaign by hand | — | 🟡 |
| 4 | Player | Campaign → Characters | **Record** the level (one level at a time; edition must match) | Seat updated | ✅ |

**Problem:** **G2-1 (Medium)** Two manual steps across two shells to do one thing.

**Proposed:** Level up from Campaign → Characters → the wizard returns to the campaign → ⚙ when the saved level is exactly one
higher, the seat records it automatically and confirms "Recorded level 5". Other cases still ask. 💡

---

## 7. Scheduler

### D. Schedule a session

> **Built 2026-12-04: automatic scheduler without polls** (owner: "sends notifications to every person individually … without
> endless polls"; no Gemini). Migration `20261204120000_schedule_usual_times.sql` (additive; the owner applies it).
> - **Your usual times**: each person marks a weekly grid once (morning, afternoon, evening, night: Usually free / Sometimes / No)
>   plus busy dates, in their own time zone. Only the scheduler sees it: nobody else, not even the DM.
> - **Scheduling settings** (DM, in **Campaign Settings → Scheduling**; **on by default** since 2026-12-05, migration
>   `20261205120000`): every 1, 2 or 4 weeks, session length, plan ahead, notice, where. The default is every 2 weeks, 4 hours,
>   3 weeks ahead, 3 days' notice, Meeting in the Fog. A DM's explicit Off is kept. Players see a read-only summary; the Schedule
>   page shows the state in words and links the DM to the settings.
> - **Plan the next session as soon as one is booked** (DM switch, off by default; migration `20261205150000`): the next
>   plan starts once the session after the booked one is inside the plan-ahead window, at most one session beyond the next.
>   Never two plans at once.
> - **The background step** finds the next time that fits everyone, proposes it and tells **each person individually**
>   ("… fits your usual times. Confirm or say you can't"). "I can't make it" marks that day busy and the next time is proposed by
>   itself. When nothing fits, only the people blocking the best 2–3 times are asked, each on their own, with one-tap answers.
>   Since 2026-12-06 (migration `20261206120000`) each question is about **one time** ("Could you make it?": Yes, I can / No, I can't); a "no" brings the next best time about an hour later, a "yes" or the last "no" ends it.
> - **Feed hints**: phrase matching in the browser ("away 20–27 Dec", "can't make Friday") offers the author alone a one-tap
>   "Mark those days busy?"; nothing changes by itself.
> - The DM's own requests ("Find a time") work as before.

**Goal:** the party agrees on a date, and everyone knows when, where and how. **Entry:** Campaign → Meetings (tabs:
Upcoming · History · Availability polls); Overview "Next meeting" card (DM empty state: "Schedule a meeting"); notifications.

**Today: two paths** (`JS/Campaign/pages/meetings.js`, `scheduler-ui.js`, `schedule-model.js`, migrations
`20261113120000_campaign_refinements.sql`, `20261117120100_scheduler_background.sql`)

*Path 1: the DM already knows the date*

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Meetings | **Schedule a meeting**: title, starts, ends, Where (In person / Meeting in the Fog / Not decided), location, description | The meeting is created in Upcoming | ✅ |
| 2 | ⚙ System | — | — | **No notification** to the party (no notify call for directly scheduled meetings in the code) | 🟡 |
| 3 | Player | Meetings / Overview | RSVP Yes / Maybe / No | Saved; the DM sees the answers | ✅ |

*Path 2: ask the party (availability poll)*

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Meetings → Availability polls | Chooses **Quick poll** (title, dates, days, time-of-day blocks, format; proposes automatically) or **Full request** (dates, presets, ranges, length, format, deadline, notes, an "auto-propose" checkbox) | Save as draft, or Send | ✅ |
| 2 | ⚙ System | Database | Sent | Every member gets "Availability needed: <title>", linking to Meetings | ✅ |
| 3 | Player | Notification → Meetings | Answers each slot (available / preferred / maybe / unavailable, or all at once); offers to host (address shared only if chosen); suggests times | Unanswered slots show a warning before saving | ✅ |
| 4 | ⚙ System | Background (every 10 min) | Reminders before the deadline; expiry with no answers → DM notified "No answers" | Runs by pg_cron or the `scheduler-tick` Edge Function (whether either is enabled was not verified) | 🟡 |
| 5 | ⚙ System | Database | Everyone answered | DM notified "Everyone answered: see which times work" | ✅ |
| 6 | DM | Poll | Sees ranked suggestions → **Propose** one (in person needs a host who agreed) | ⚙ Everyone notified "Please confirm" | ✅ |
| 7 | ⚙ System | — | Auto-propose is on | The best option is proposed without the DM | ✅ |
| 8 | Player | Poll | **Confirm**, or **I can't make it** | Decline → the proposal is withdrawn; DM notified "A time was declined" → propose another or start a new round | ✅ |
| 9 | ⚙ System | Database | Everyone confirmed | The **meeting is created** with RSVP Yes for all; everyone notified "Meeting confirmed" | ✅ |
| 10 | ⚙ System | Background | The proposed time passes unconfirmed | "Not confirmed in time": no meeting; DM notified | ✅ |
| 11 | Anyone | Overview / Meetings → Upcoming | Sees the next meeting: time, place, format | A Meeting in the Fog meeting says "the DM opens the room at meeting time; join from the Campaign Feed" | 🟡 |

**Details**
- *States:* draft · waiting · consensus · awaiting confirmation · confirmed · cancelled · expired.
- *Hosting:* a private address is shared only with the party, and only if the host chooses.
- *Conflicts:* the poll ranks slots by the party's answers. No check against a player's meetings in other campaigns was found.
- *Permissions:* only the DM creates polls and meetings; players answer, confirm and RSVP.

**Problems**
- **D-1 (High)** Three ways to start (direct meeting, Quick poll, Full request) on one tab set, with different follow-up:
  direct meetings notify nobody.
- **D-2 (High)** For an online meeting, "join" lives in the Campaign Feed, not on the meeting.
- **D-3 (Medium)** The section is called "Meetings" while the call is "Meeting in the Fog"; players confuse a date with a call.
- **D-4 (Medium)** Reminders, expiry and the "not confirmed in time" path depend on a background job whose activation was not
  verified.

**Proposed**
1. DM: Schedule → **Find a date** (one button) → the Quick poll form; "More options" reveals the Full request fields. 💡
2. A small link, **I already know the date**, opens the direct form. 💡
3. ⚙ A directly scheduled meeting notifies the party (like a confirmed poll). 💡
4. ⚙ The rest stays as today: answers, ranking, proposal, confirm, automatic meeting creation. ✅
5. At meeting time, an online meeting's card shows **Join the call** (Overview, Schedule, and the campaign bar). 💡
6. Rename the section **Schedule** (decision **U-1**).

### S2. Change, cancel or complete a meeting

**Today**

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Upcoming | **Edit** time, place or format | Saved; **no notification** found | 🟡 |
| 2 | DM | Upcoming | **Reschedule** | Opens the meeting form to set a new time (also for a cancelled meeting); no notification found | 🟡 |
| 3 | DM | Upcoming | **Cancel** (confirm) | Kept as "cancelled" in the list; no notification found | 🟡 |
| 4 | DM | Upcoming / History | **Delete** (confirm); completed meetings can't be deleted | Removed | ✅ |
| 5 | DM | Upcoming | **Mark as completed**, with a summary; or Write / Edit summary later | Moves to History | ✅ |
| 6 | DM | Poll | Cancel the scheduling request | ⚙ Everyone notified "Scheduling cancelled" | ✅ |
| 7 | Player | Meeting | Changes RSVP | Saved | ✅ |

**Problems**
- **S2-1 (High)** A changed or cancelled date reaches nobody.
- **S2-2 (Medium)** "Mark as completed" (Meetings) and "End session" (Overview) are two separate end-of-night actions, each
  with its own summary.

**Proposed:** ⚙ Edit and Cancel notify the party (💡). ⚙ **End session** marks today's meeting completed and puts its summary
into the session's recap draft (💡). "Mark as completed" stays for meetings without a session.

---

## 8. Play: prepare, run, Combat

### P0. Prepare an adventure

**Goal:** the DM writes the adventure the campaign runs, with its encounters ready to start in one click. **Entry:** Dashboard →
Adventures; Campaign → Adventures (empty state); Campaign Settings → adventure.

**Today** (`JS/Dashboard/adventures/*.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Dashboard → Adventures (`#adventures`) | Library with search, filters, sorting; New adventure, or a free Original from the Marketplace | → the editor | ✅ |
| 2 | DM | Editor (`#adventures/<id>`) | Details, chapters and sections; each section keeps **player-facing text** apart from **private DM notes** | ⚙ Autosaves about a second after typing stops (Ctrl/Cmd+S or "Save now" at once); "Saved" appears only after the database confirms; a local backup in this browser is offered back after a failed save or a closed tab | ✅ |
| 3 | DM | Editor → Assets | Maps, portraits, handouts, NPCs (Foggie saves land here too, journey F) | Used by the reader, the Map and encounters | ✅ |
| 4 | DM | Editor → Encounters | Add, edit, reorder, duplicate, remove. Monsters are **references** to Monsters & Spells (search, never copied); one map asset; one music track | The same component runs in the campaign, where each encounter gets "Start encounter" | ✅ |
| 5 | DM | Reader (`#adventures/<id>/read`) | Read as a book; **DM view** (notes in sealed boxes) or **Player view** (player text and handouts only, for a second screen); print / PDF | — | ✅ |
| 6 | DM | Campaign Settings | Choose the adventure the campaign runs (required at creation today, journey A) | Campaign → Adventures shows it | ✅ |
| 7 | DM | Campaign → Adventures, no adventure | Empty state: **Choose an adventure** (→ Settings) or **Open Adventures** (→ Dashboard, same tab) | — | ✅ |
| 8 | DM | Campaign → Adventures | "Open in the Reader" and the editor links | Open the **Dashboard** in the same tab: leaves the campaign (and a call) | 🟡 |
| 9 | ⚙ System | Prepare (journey P1) | Checks the encounters' monsters exist in Monsters & Spells and lists what is missing | So "Start encounter" doesn't surprise the DM at the table | ✅ |

**Problems**
- **P0-1 (Medium)** Fixing a typo or a stat during the session means leaving the campaign for the Dashboard editor (X-1).
- **P0-2 (Low)** The adventure's section text can only be written in the Dashboard; the campaign's Editing Mode runs progress,
  sharing and encounters. That split is reasonable, but the campaign page doesn't say where to edit text.

**Proposed:** during a session or call, the editor and reader links open in a new tab and say so (💡, decision **U-10**). The
campaign's Editing Mode shows "Edit the text in Adventures ↗" (💡). The rest stays as is: autosave, local backup, references
instead of copies, and DM / Player views already work well.

### P1. Prepare a session

> **Built 2026-12-04:** The broken `#sessionPrep` page was removed; old links open Foggy → Prepare (`#foggy/prepare`).

**Goal:** the DM walks into the session knowing what is ready and what is missing. **Entry points today: three.**

**Today**

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Overview → session card | **Prepare with Foggy+** | → `#foggy/prepare` | ✅ |
| 2 | DM | Foggy → "Prepare the next session" | Same page | → `#foggy/prepare` | ✅ |
| 3 | ⚙ System | `#foggy/prepare` (`JS/Campaign/session-prep.js`) | Builds an inventory of what really exists: adventure position, next sections, their encounters and monsters (checked in Monsters & Spells), maps, music, the party, handouts; lists what is missing | No AI needed | ✅ |
| 4 | DM | Prepare | Optional **Ask Foggy+** | ⚙ The server may only point at items from the inventory; adds a summary and suggestions (Foggie+ plan) | ✅ |
| 5 | DM | Prepare | Ticks items → **Open in tabs** | Each page opens in its own browser tab; blocked tabs are listed as links | ✅ |
| 6 | DM | Sidebar → **Session Prep** (`#prep`, `pages/session-prep-page.js`) | Generate | Calls `FogFoggyService`, **which doesn't exist** (the service is `FogFoggy`). It always shows a fallback: party names and generic "Session Tips" presented as Foggy's prep | ❌ |

**Problems**
- **P1-1 (High)** The sidebar's Session Prep is broken, and it duplicates the working Prepare page. It also builds an AI prompt
  in the browser, unlike every other Foggy feature.
- **P1-2 (Medium)** "Open in tabs" scatters the session across browser tabs, each its own copy of the workspace.

**Proposed**
1. DM: sidebar **Prepare** → the existing `#foggy/prepare` page (the only prep page). 💡
2. Retire `#prep`; the route redirects to `#foggy/prepare` so old links work. 💡
3. Each item has **Open** (same tab, with "← Back to Prepare") and, optionally, "Open in a new tab". 💡

### C. Run an adventure session

**Goal:** the DM runs the night, from opening the adventure through an encounter, Combat and back, to the Logbook.
**Entry:** Overview → session card.

**Today**

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Overview → session card | **Start session N** | ⚙ Creates the active session (one per campaign) → opens Adventures at the saved position, with "← Back to the Overview" | ✅ |
| 2 | DM | Adventures (`pages/content.js`) | **Reading Mode** (the Dashboard reader, mounted inside the workspace) or **Editing Mode** | The reader remembers its page in this browser | ✅ |
| 3 | DM | Editing Mode | Set the current section; mark a section done | Campaign progress updated. Reading a section does **not** move progress | 🟡 |
| 4 | DM | Editing Mode | **Share with players** (a section or handout) | Players see it in their Adventures view (reveals only) | ✅ |
| 5 | DM | Encounter section | **Start combat** | → step 6 | ✅ |
| 6 | ⚙ System | `encounter-launcher.js` | Asks before replacing a running encounter; adds the party (players with characters) and the encounter's monsters from the compendium (missing ones are listed); saves the source section; sets campaign progress and the session position to the section; publishes the map with tokens; tells everyone ('combat' event) | → Combat, with "← Back to the adventure" | ✅ |
| 7 | ⚙ System | — | Music | Only **offered**, not started | 🟡 |
| 8 | DM | Combat | Runs the fight (journey P3) → **End combat** (confirm) | ⚙ Writes a battle **draft** to the Logbook, plus the session result and DM notes; notices say so | ✅ |
| 9 | DM | Combat | **Back to the adventure** | → the source section | ✅ |
| 10 | DM | Overview → session card | **End session** (confirm) | ⚙ `FogClipThat.draftRecap` gathers the session's battles, clips and moments into a recap **draft** → notice pointing to Logbook → Sessions | ✅ |
| 11 | DM | Logbook | Reviews drafts, edits, publishes (journey L2) | Players see what is published | ✅ |

**Details**
- *Players during the session:* they see shared reveals, the shown map, Combat when it runs, and the call if one is open.
- *Mistakes:* starting a second encounter asks before replacing the first. End combat and End session both confirm.
- *Return:* every jump in this chain has a back link (`FogCampaignReturn`). That is the best-connected journey in the product.

**Problems**
- **C-1 (Medium)** End session exists only on the Overview session card. Nothing elsewhere shows that a session is running.
- **C-2 (Medium)** Campaign progress moves only by hand in Editing Mode, while the DM reads in Reading Mode.
- **C-3 (Low)** The encounter's music is offered, not played.

**Proposed**
1. ⚙ While a session runs, the campaign bar shows **Session 4 · 1:12 · Adventure · Combat · End session** on every page. 💡
2. ⚙ In Reading Mode, opening a new section asks once, "Mark *The Old Mill* as the current section?" (yes / always / no). 💡
3. ⚙ If the encounter has music, Start combat plays it; the DM can turn this off. 💡
4. End session → recap draft (✅) → "Review 3 drafts" opens the Logbook's review list. 💡

### P3. Combat: Dungeon Master

> **Built 2026-12-04:** On the attacker's own turn the attack table offers **Apply and end turn** as the main button, with Apply only next to it (also in manual entry).

**Today** (`JS/Campaign/pages/combat.js`, `combat-model.js`, `combat-session.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Combat, no encounter | Setup: add the party and creatures (Bestiary, Encounters, Add creature); type initiatives | Needs ≥ 2 creatures | ✅ |
| 2 | DM | Setup | **Start** | ⚙ Monsters without initiative roll it; for characters without one the DM is asked "Roll initiative for the characters?" (players usually roll their own and tell the DM) | ✅ |
| 3 | DM | Bar | Round and turn; Undo (U), Next (N), Previous (P); More: pause, add creature, music, **Open the map**, mode, End combat | — | ✅ |
| 4 | DM | Turn card | Action → target → **Roll & apply**; **End X's turn** or **Apply and end turn** | ⚙ At each new turn monsters roll recharges | ✅ |
| 5 | ⚙ System | Foggy Assist (Adventurer) | Suggests the monster's choice in the three steps; nothing happens until the DM rolls | — | ✅ |
| 6 | ⚙ System | Full Auto (DM plan) | Foggy plays the monster's turn; an undone auto turn is not replayed | — | ✅ |
| 7 | DM | "Player attacks waiting" | **Apply** or **Reject** each player's request | The result shows for everyone; the DM still presses Next | 🟡 |
| 8 | DM | More → Open the map | → `#map` (same tab) | The encounter is safe (database); the turn card's chosen action and target are lost | 🟡 |
| 9 | DM | More → End combat (confirm) | ⚙ Battle draft in the Logbook, session result, DM notes | Reopen and Clear (danger confirm) are available | ✅ |

**Problems**
- **P3-1 (High)** Each player turn costs the DM two actions: apply the request, then end the turn.
- **P3-2 (Medium)** The DM types every player's initiative.
- **P3-3 (Medium)** Map and Combat are separate pages; switching loses the turn card's state.

**Proposed**
1. ⚙ When setup opens, players see **Enter your initiative** on their Combat screen; it fills the DM's list. 💡
2. A player request offers **Apply and end turn** first; Apply alone stays. 💡
3. **Map** opens as a panel or tab inside Combat; the turn card keeps its state. 💡

### B. Combat: player

> **Built 2026-12-04:** Players have a **Map** button in the Combat bar, and the Map shows **← Back to combat (round N)** while an encounter runs. "End my turn" and player initiative are not built.

**Goal:** know when it is my turn, act, check the map, move, and end my turn without losing my place. **Entry:** Campaign →
Combat (sidebar).

**Today**

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | Player | Anywhere in the workspace | A fight starts | ⚙ Only the Combat page listens. **No badge, sound or notification elsewhere** says that combat started or that it is my turn | 🟡 |
| 2 | Player | Combat (players' view) | Waits | "Your turn in N turns"; hidden monster information never reaches players | ✅ |
| 3 | Player | My turn | Action → target → **Roll & send to the DM** | ⚙ The request appears in the DM's "Player attacks waiting" | ✅ |
| 4 | ⚙ System | — | DM applies or rejects | The result shows on my screen (live) | ✅ |
| 5 | Player | My turn | Wants to end the turn | **Players can't end their turn**; the DM does | 🟡 |
| 6 | Player | My turn | "On your turn" checklist (action, bonus action, movement, reaction) | A reminder for the player only; it shows the character's **speed** for movement, but nothing else from the character | 🟡 |
| 7 | Player | Combat | Wants the map (the brief's "press K") | **No Map link** in the player's Combat view and **no K shortcut**: Combat's only shortcuts (N, P, U) are DM-only. Goes through the sidebar → Map | 🟡 |
| 8 | Player | Map (`pages/map.js`) | Sees the shown map live; drags **my own token** if the DM allowed it | ⚙ Saved through a database function (only my token) | ✅ |
| 9 | Player | Map | Moves too far | No distance or speed check | 🟡 |
| 10 | Player | Map | Wants to go back | **No "Back to Combat"**; uses the sidebar | 🟡 |
| 11 | Player | Combat again | — | The encounter is intact (database), but my unfinished action and target choice are gone | 🟡 |
| 12 | Player | Combat | "Character sheet" | → campaign Characters details dialog (leaves Combat) | 🟡 |

**Problems**
- **B-1 (High)** No signal that it is my turn unless I'm already on Combat.
- **B-2 (High)** Map and back costs the player their place: no link there, no link back, choices lost.
- **B-3 (Medium)** Players can't end their own turn, so every turn waits on the DM's clicks.
- **B-4 (Medium)** The help on my turn isn't about my character (journey E, E-3).

**Proposed**
1. ⚙ On every campaign page, the bar shows **Combat · Round 3 · Your turn**, and players get a short sound. Tap → Combat. 💡
2. The player's Combat view has a **Map** tab on the same page, also opened with **K** (players get this one shortcut). My chosen
   action and target stay while I look; my token is highlighted with my **movement left**. Tokens already snap to the map's grid
   squares (journey M), so the distance can be counted in squares; with no grid, no number is shown. 💡
3. After the DM applies my action, **End my turn** sits under the result. 💡 Pressing it does one of two things, set by the DM
   in Combat settings:
   - ⚙ the turn advances at once ("Players end their own turns", on by default for new encounters) 💡;
   - or the DM gets a one-click "Mira is done → Next". 💡
4. ⚙ Turn ends automatically: when my request is applied, I have no bonus action or reaction left to declare, and the DM
   enabled it. 💡
5. **My character** drawer in Combat with the Guide's turn advice (journey E). 💡

### M. The shared map

**Goal:** everyone looks at the same board; players move their own tokens when the DM allows it. **Entry:** Campaign → Map;
Combat → More → Open the map (DM); Start combat publishes the encounter's map (journey C).

**Today** (`JS/Campaign/pages/map.js`, `campaign-maps.js`, `map-draw.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | ⚙ System | Map | Loading → "Loading the map…"; database not set up → says so (DM: which migration) | — | ✅ |
| 2 | DM | Map, nothing shared | Empty: "No map shared yet. Share one below, or start an encounter that has a map" | — | ✅ |
| 3 | DM | Map | **Share a map**: an adventure map asset, an image file, or a drawing; set its grid | A grid makes it a board: tokens snap to its squares | ✅ |
| 4 | DM | Map | Tokens: **Add tokens from Combat** (party and monsters), markers; "Line tokens up again" | Hidden monsters stay in the DM's browser only (stored apart) | ✅ |
| 5 | DM | Map | Choose the map **shown** to everyone; toggle **Players may move their own tokens** | ⚙ Everyone sees the shown map and visible tokens live | ✅ |
| 6 | ⚙ System | Start combat | The encounter's map is published with the tokens | — | ✅ |
| 7 | Player | Map | Watches; zoom is their own; drags **their own token** when allowed | ⚙ One small update checked by the database (`move_map_token`) | ✅ |
| 8 | Player | Map | Map not shown yet | "The Dungeon Master isn't showing a map right now." | ✅ |
| 9 | Anyone | Map | Wants Combat | No link back to Combat; distance is not counted | 🟡 |

**Problems:** the Map is a separate page during a fight (B-2, P3-3).

**Proposed:** keep this page for the DM's setup. During combat the same board is a **Map tab inside Combat** (journey B) with a
"← Combat" link here, and the moved token shows squares used out of the character's speed (grid squares already exist). 💡

### P5. Build an encounter

**Today: four ways in**

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Campaign → **Encounters** (`encounter-builder.js`) | Picks monsters; difficulty uses the campaign's rules edition (2024 XP budgets, or 2014 thresholds with multipliers) and says which rules it used | **Send to Combat** | ✅ |
| 2 | DM | Adventures → Editing Mode → Encounters editor | Saves encounters inside the adventure's sections | Start combat from the section (journey C) | ✅ |
| 3 | DM | Campaign → Bestiary | Opens a monster → **Add to the encounter** | Added to the campaign's Combat | ✅ |
| 4 | DM | Combat → More → **Add creature** | Mid-fight | Added | ✅ |

**Problem:** **P5-1 (Medium)** Two kinds of encounter (the adventure's saved ones and the builder's ad-hoc one) with no single
list. The DM can't tell where an encounter lives.

**Proposed:** Encounters becomes the list of **all** encounters: the adventure's, by section, plus ad-hoc ones, each with
**Run now** and the difficulty. Bestiary "Add to encounter" asks *which*: the running combat or a saved encounter. 💡

---

## 9. Logbook and Meeting in the Fog

### L1. Meeting in the Fog (the table call)

> **Built 2026-12-04:** During a call, links from the campaign to the Dashboard open in a new tab, so the call keeps running.

**Goal:** play online with voice and video, with the DM's music shared. **Entry:** Campaign Feed (the card); Overview session
card.

**Today** (`JS/Campaign/meeting/*.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Feed → Meeting in the Fog card | **Open the room for "<next Fog meeting>"**, or **Start a different call** | ⚙ Room created | ✅ |
| 2 | ⚙ System | Card | The server isn't configured | "Not set up"; buttons disabled | ⚪ |
| 3 | DM | Overview session card | Meeting in the Fog | Joins the room if open; otherwise goes to the Feed | ✅ |
| 4 | Player | Feed card | **Join** (when a room is open); otherwise "waiting for the DM" | — | ✅ |
| 5 | ⚙ System | Database | Room opened | Members get a notification, "Meeting in the Fog is open: join from the Campaign Feed", linking to the Feed. No badge in the workspace; a player already on another campaign page sees it only in the bell | 🟡 |
| 6 | ⚙ System | Join | The server issues a short-lived token (membership checked) → connect → the microphone permission is asked now; the camera stays off | The call panel opens at shell level | ✅ |
| 7 | Anyone | Call panel | Mic, camera, devices, people list; **minimise** to a dock | The call continues while moving between campaign sections | ✅ |
| 8 | ⚙ System | DM joins | **Share my music** is on by default | Players follow the DM's player; if autoplay is blocked, one click starts it; each player sets their own volume | ✅ |
| 9 | DM | Panel | **Close the room for everyone** | Everyone disconnects | ✅ |
| 10 | Anyone | — | Opens a Dashboard link in the same tab (character sheet, plans, Foggy saves) | **The call ends**: it lives in the campaign shell | 🟡 |

**Problems**
- **L1-1 (High)** The call's entry point is a card on the Feed. During a session people are on Combat, Map or Adventures.
- **L1-2 (High)** Leaving the campaign shell ends the call, and many links leave it (E-5, E2-1, F2-1).
- **L1-3 (Medium)** The "room is open" notification sends players to the Feed; nothing in the workspace itself shows that a call is live.

**Proposed**
1. The campaign bar holds the call control on every page: **Join call · 3 in**, or **In call** (mic toggle, open panel). 💡
2. ⚙ Room opened → the existing notification links straight to Join, and the bar shows the live call. 💡
3. ⚙ An online meeting's card shows Join at meeting time (journey D). 💡
4. During a call, links to the Dashboard open in a new tab and say so (decision **U-10**). 💡

### L2. Clip That and the Logbook

**Goal:** keep the story of the campaign with almost no effort, with the DM in control of what players see.

**Today** (`JS/Campaign/clip-that.js`, `pages/memories.js`, `logbook-sessions.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | Anyone | Every campaign page, dock bottom right | **Listen** (speech → text on this device; nothing recorded or uploaded) and **Clip that** (button or Alt+C) | A clip: the last 30 seconds of text, or typed text, plus the context (session, encounter, round, whose turn) | ✅ |
| 2 | ⚙ System | DM's clip | Saved at once as a **draft** memory (quote or moment) linked to the session; a small card offers fix words, who said it, publish, delete | — | ✅ |
| 3 | ⚙ System | Player's clip | Posted to the **Feed** as a "✂ Clip:" message that everyone sees; the DM's Logbook turns it into a draft when it arrives or when the DM next opens the campaign | Players' clips are public before the DM decides | 🟡 |
| 4 | ⚙ System | End combat / End session | Battle draft; session recap draft | — | ✅ |
| 5 | DM | Logbook (tabs: Archive · Sessions · Recaps · Campaign book · History) | Writes a memory: kind, players / DM only, text, pictures and video (plan) → Save as draft or Publish | Publishing a DM-only note asks first; Delete asks first | ✅ |
| 6 | DM | Logbook → Sessions | Session record: linked meeting, encounter results, the published recap; private notes (players never receive them) | **Draft with Foggy+** writes the recap, summary, threads and hooks for review; nothing saved until the DM accepts | ✅ |
| 7 | DM | Logbook → Recaps | "Write a meeting recap" (can start from the meeting's summary) | A second place to write recaps | 🟡 |
| 8 | ⚙ System | Plans | Text memories on every plan; pictures, video, Foggy recaps and the book need Adventurer or Dungeon Master | Enforced by the database (migration `20261201130000_logbook_basic_free.sql`, uncommitted; whether it is deployed was not verified) | ✅ |
| 9 | Anyone | Campaign ends (DM archives) → notification + Logbook | **Choose your binding**: a cover (Leather, Cloth, Parchment), then Digital US$9.99 or Printed US$34.99 (digital included); "Everyone without a copy" buys digital copies for the rest at the same price; "Not now" | Each person buys their own copy. Printed stays disabled until a printing partner is connected; the live Lemon Squeezy path is disabled until its checkout and webhook sell bindings. Demo checkout works | 🟡 |
| 9a | Anyone | Logbook → Campaign book (on the site) | Reads the book: watermarked with their name and the date; no print, save, copy, right-click or drag; hidden on Print Screen, tab switch or focus loss. Screenshots can't be fully blocked, and the page says so | The on-site book is not the digital copy | ✅ |
| 9b | Buyer | Logbook → Campaign book → Your digital copy | Checked with the server, then a clean print-ready view: cover page, the book, "Digital copy for <name>" on every page → print or save as PDF | Only for people the server records as owning a copy | ✅ |
| 10 | Player | Logbook | Reads published memories, recaps and history | — | ✅ |
| 11 | Anyone | Campaign → **Timeline** | Events from the Logbook on a vertical line | Repeats Logbook History and Sessions | 🟡 |

**Problems**
- **L2-1 (High)** Drafts arrive from four sources (clips, battles, session recaps, players' clips) but there is no "to review"
  list or count. The DM must hunt through tabs.
- **L2-2 (Medium)** Recaps can be written in Sessions or in Recaps.
- **L2-3 (Medium)** Players' clips are visible to everyone in the Feed before the DM curates them.
- **L2-4 (Low)** Timeline duplicates the Logbook (out of scope, decision **P-5**).

**Proposed**
1. ⚙ When drafts exist, the Logbook opens for the DM on **To review (5)**, one list across all sources: Publish / Edit /
   Delete / Keep private. 💡
2. One recap place: Sessions (the Recaps tab merges into it). 💡
3. Players' clips go to the DM's review list instead of the Feed (needs a policy change; decision **L-D1**), or stay in the
   Feed styled as a clip card. 💡
4. Remove Timeline from the sidebar; its data is in Sessions and History. 💡

---

## 10. Foggie

### F. Foggie on the Dashboard

> **Built 2026-12-04:** After "Save to Homebrew" or "Save to an adventure", a notice offers **Open**. Deleting a draft uses the in-app dialog.
>
> **Owner decision 2026-12-04:** Foggie is no longer a sidebar item: "he'll be with you when you need it". He opens from the page you are
> working on, as a drawer on that page (rebuilt later on 2026-12-04, owner: "make foggie unique in each page"), each with its own steps:
> - Adventures → **Write with Foggie**: premise, level range, length and tone → an outline (chapters, planned sections, twists) →
>   **Create this adventure** (a new draft).
> - Homebrew → **Make with Foggie**: kind (monster, NPC, spell, item), description, CR / spell level / rarity → the same stat block or
>   spell card the editor shows → **Save to Homebrew**.
> - Music → **Plan with Foggie**: an adventure and a chapter → catalog tracks with preview and Keep → **Create playlist**.
>
> Nothing is saved before the review step. Code: `JS/Dashboard/foggy/foggie-panel.js` plus one script per page. The `#foggy` studio
> and its saves are unchanged for old links. Music has no free-text scene field: the server ignores free text (changing that needs
> `supabase/functions/foggy-assistant`, owner approval).

**Goal:** start, create, review, edit, save, and use the content in a campaign. **Entry:** a "… with Foggy" button on Adventures,
Homebrew or Music (until 2026-12-04: Dashboard sidebar → Foggy).

**Today** (`JS/Dashboard/foggy/foggy-ui.js`, `foggy-studio.js`, `foggy-service.js`; server `foggy-generate`, Gemini)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | ⚙ System | Foggy | Checks access in the database (`foggy_access`): Adventurer = Foggie, Dungeon Master plan = Foggie+; Free → lock panel + See the plans | — | ✅ |
| 2 | ⚙ System | Foggy | The owner's switch (`app_flags 'foggy'`) is off | The composer is disabled and says why; the browser never calls an AI itself | ⚪ |
| 3 | Anyone | Tabs: **Chat · Write an adventure · Make · Pictures & maps · Music plan** | Picks a tab; types a request (suggestions offered), the kind (NPC, location, monster, item, spell, handout, map, portrait, outline) and the tone | — | ✅ |
| 4 | ⚙ System | Server | Generates; checks the plan and the daily fair-use cap; stores the **draft** | The draft appears in the drafts library; "remaining today" shown | ✅ |
| 5 | Anyone | Draft | Reviews it | **No editing of a draft** in Foggy; editing happens after saving, in the adventure or homebrew editor | 🟡 |
| 6 | Anyone | Draft | **Save to an adventure** (select) → added to the adventure's Assets (origin "foggy"); or **Save to Homebrew** for monsters, NPCs, spells and items (real stat blocks) | "Saved to Homebrew" shown on the draft; a failed homebrew save shows a native `alert` | 🟡 |
| 7 | Anyone | Draft | Delete | — | ✅ |
| 8 | DM | Later | Uses it: adventure assets in the campaign's adventure; homebrew via Campaign → Bestiary → the entry ("My homebrew") → **Share with this campaign**, then Add to the encounter | Several steps in other places; nothing in Foggy points there | 🟡 |

**Problems**
- **F-1 (Medium)** A draft can't be edited before it is saved.
- **F-2 (Medium)** After saving, there is no **Open** link to where it went, and no hint of the remaining steps to use it in a
  campaign (share homebrew with the campaign).
- **F-3 (Low)** Interface text mixes "Foggy" and "Foggie".

**Proposed**
1. Draft card: **Edit** (inline) → **Save to…** (an adventure, or Homebrew) → toast "Saved to Homebrew · Open". 💡
2. If the account has campaigns, the toast offers **Share with <campaign>** for homebrew. 💡
3. One product name everywhere (decision **U-2**). 💡

### F2. Foggie inside a campaign

> **Owner decision 2026-12-04:** the campaign sidebar has no Foggy item (`#foggy` opens Overview). Foggie stays in context: Logbook
> "Draft with Foggy+", Combat Foggy Assist / Full Auto, Prepare. Rows 1–5 below describe the page as it was.

**Today** (`JS/Campaign/pages/foggy.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | DM | Campaign sidebar → Foggy (DM only, PRO) | The same interface with campaign scope: the campaign's own drafts and adventure; "Prepare the next session" link at the top | — | ✅ |
| 2 | ⚙ System | Access | Campaign Foggy needs the **Dungeon Master plan** (Foggie+). An Adventurer DM has Foggie on the Dashboard but is locked here | Lock panel | ✅ |
| 3 | Player | — | No Foggy item; told it is for the DM | — | ✅ |
| 4 | DM | Foggy → **Listen** (Foggie+) | Listens at the table and suggests music cues (server `foggy-listen`) | Not exercised in this review | 🟡 |
| 5 | DM | Foggy | Links (plans, saved items) | `navigate()` opens the **Dashboard in the same tab**, leaving the campaign | 🟡 |
| 6 | DM | Elsewhere in the campaign | Foggy in context: Logbook "Draft with Foggy+", Combat Foggy Assist / Full Auto, Prepare "Ask Foggy+", Character Guide AI wording | Each one reviews before saving | ✅ |

**Problems**
- **F2-1 (Medium)** Links leave the campaign (and the call).
- **F2-2 (Medium)** The plan split is hard to understand: Foggie on the Dashboard with Adventurer, but Campaign Foggy only with
  the top plan.

**Proposed:** in a campaign, **Save to…** defaults to the campaign's adventure and offers "Share with this campaign" for
homebrew (💡). Dashboard links open in a new tab (💡). The lock panel names what Adventurer already includes and what the top
plan adds (💡).

---

## 11. Supporting: Marketplace, Store, Music, signals

### X1. Free Marketplace and Store

**Today** (`JS/Dashboard/marketplace/market-page.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | Anyone | Header icon next to the bell → `#marketplace` | Views: store, item, originals, community, listing, moderation, library, cart, checkout, orders | — | ✅ |
| 2 | Anyone | Originals | **Get it free** | Added to Homebrew / Adventures | ✅ |
| 3 | Anyone | Store → cart → checkout | Buys | Nothing ships; payment simulated while `demo_payments` is on; orders are real records | ⚪ |
| 4 | Anyone | Community, moderation | Browse listings already published; get free ones, buy paid ones; moderators review what is still pending | Present, but out of scope. **No creator side** (2026-12-06): no Creator tab, no Creator Studio or Become a Creator button, no new or edit listing, no Edit button on your own listing. Old links to `#marketplace/creator`, `/new` or `/edit/<id>` (account notifications too) open Community with a short note. Listings stay in the database and stay readable | 🟡 |
| 5 | DM | Campaign → Marketplace (hidden route) | Browse inside the workspace | Stays in the campaign | ✅ |

**Proposed:** keep Originals (free) and Store; remove community, creator, moderation and paid Marketplace items from the
interface without deleting data (decision **P-4**). The creator part is done (row 4); community and moderation remain. "Get it free" confirms with "Added to Homebrew · Open". 💡

### X2. Music in the campaign

**Today:** Campaign → Music (DM only) controls the same player and library as Dashboard → Music: keyboard shortcuts (Space,
N, P, S), scenes and cues, a playlist builder, a music log, and track details with "← Back to Music" ✅. Playlists and scenes
are stored **in this browser** 🟡. Players hear music only through Meeting in the Fog sharing ✅. Combat's More menu and
the encounter launcher offer music 🟡.

**Problem:** **X2-1 (Medium)** A DM on another device has no playlists or scenes.

**Proposed:** keep as is; account storage for playlists only if the owner approves a database change (decision **X-D1**).
Encounter music autoplay is covered in journey C.

### X3. Live signals and notifications

**Today**

| Signal | Exists? | Status |
|---|---|---|
| Scheduling: availability needed, reminders, everyone answered, please confirm, declined, confirmed, expired, not confirmed in time, cancelled | Database notifications with a link to the right page | ✅ |
| Campaign book unlocked | Database notification | ✅ |
| The campaign ended: choose your binding | Database notification (kind Book) once per member, sent when the DM archives the campaign; a gift copy notifies its recipient | ✅ |
| Colour per kind | Bell items carry a coloured bar and a label. Scheduling splits by what the message asks: Your answer (orange: please confirm, availability, reminders), Schedule (gold), Confirmed (green), Schedule change (red: declined, cancelled, expired). Then Meeting (cyan), Book (violet), Marketplace (blue), Character (olive), Account (pink), Campaign (indigo), Archive (slate: archived, restored, deleted), Settings and other (grey). Lighter in Dark Mode, darker in Light Mode | ✅ |
| Important ones as pop-ups | Unread scheduling (all four colours), Meeting and Book notifications from the last 7 days pop up once (at most three) when the site opens or when they arrive, with Open | ✅ |
| Feed unread messages | Sidebar badge (the only badge in the workspace) | ✅ |
| A notification on a second device | Delivered once, to the first browser that fetches it | 🟡 |
| Combat started / your turn | None outside the Combat page | 💡 |
| The call room opened | Database notification ("Meeting in the Fog is open", link to the Feed); no badge in the workspace | 🟡 |
| A session started | None | 💡 |
| A player joined / a character is ready | None | 💡 |
| Drafts waiting in the Logbook | None | 💡 |
| A meeting edited or cancelled | None | 💡 |

**Proposed:** one **campaign bar status area** (session · combat · call) driven by the Realtime events the shell already
receives. Notifications are added only for events that happen while the person may be away: a joined player, a ready
character, a meeting scheduled, changed or cancelled. Notification read-state per account across devices is a database change
(decision **U-7**).

### X4. Campaign Feed

**Today** (`JS/Campaign/pages/feed.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | Anyone | Campaign → Feed | Reads messages (DM and active members only, by RLS); **Load older** | — | ✅ |
| 2 | ⚙ System | Feed | Realtime on → new messages arrive live. Off → "Live updates are not connected. Refresh" | Load failure → message + Try again | ✅ |
| 3 | Anyone | Feed | Writes a message; deletes their own (the DM can delete any; nobody in an archived campaign) | — | ✅ |
| 4 | DM | A message | **Save to the Logbook** | A memory draft (journey L2) | ✅ |
| 5 | ⚙ System | Feed | Players' clips arrive as "✂ Clip:" messages (journey L2) | — | 🟡 |
| 6 | Anyone | Top of the Feed | Meeting in the Fog card (journey L1) | The call's only entry point besides the session card | 🟡 |
| 7 | ⚙ System | Sidebar | Unread badge on Feed | The workspace's only badge | ✅ |

**Proposed:** the Feed stays the message board; the call moves to the campaign bar (L1), and players' clips go to review (L2).

### X5. Monsters & Spells

> **Built 2026-12-04:** Signed-out visitors can now browse the same Monsters & Spells and the rules glossary at `Pages/library.html` (see E1).

**Today** (`JS/Dashboard/compendium/compendium-page.js`, `JS/Campaign/pages/bestiary.js`)

| # | Who | Where | Step | Result → next | Status |
|---|---|---|---|---|---|
| 1 | Anyone | Dashboard → Monsters & Spells | Search, filters, list, full entry (SRD 5.2.1 + my homebrew, marked) | ⚙ Tab, selection, search and filters kept for this browser tab | ✅ |
| 2 | Anyone | Deep link `#bestiary-spells/monster/<key>` (from an encounter) | Opens the entry with "← Back to <origin>" | — | ✅ |
| 3 | DM | Campaign → Bestiary | Monsters and spells; source shown and filterable (Official SRD / Campaign homebrew / My homebrew) | — | ✅ |
| 4 | DM | Campaign → Bestiary → a monster | **Add to the encounter** (Combat) | journey P5 | ✅ |
| 5 | DM | Campaign → Bestiary → "My homebrew" entry | **Share with this campaign** | Listed once, as campaign homebrew | ✅ |
| 6 | Player | Campaign → Bestiary | **Spells only**: monster stat blocks are DM material | — | ✅ |

**Proposed:** keep it as a reference serving Combat and the Character Guide (scope rule). Add to the encounter asks *which*
encounter (journey P5). The Character Guide's spell names could link to their entry here, inside the workspace. 💡

---

## 12. Loading, empty, error and permission states

Verified in code. "Missing" means no specific state was found.

| Where | Loading | Empty | Error | Permission / unavailable |
|---|---|---|---|---|
| Workspace (shell) | — | "No campaign selected" | "Could not open the campaign" + Back to the Dashboard | Not a member: "Campaign not found… Join with the invite code" |
| Any campaign section (router) | "Loading…" | — | "Could not open this section" + **Try again** | DM-only section: "<Section> is for the Dungeon Master" + Go to Overview; unknown section: "Section not found" |
| Overview | — | No meeting: "No meeting is scheduled" (DM: Schedule a meeting); setup banner | — | Archived banner |
| Meetings | — | "No upcoming meetings" (DM: schedule; archived says so); "No meeting history yet" | Message + **Try again** | Players answer and RSVP only |
| Characters | — | "No players yet. Share the invite code from Members" | Seat save failure message | Party locked after start; edition mismatch refused |
| Combat | — | DM: setup; player: no fight | **Missing**: behavior without Realtime not traced | Plan-locked modes stay visible with their plan |
| Map | "Loading the map…" | DM / player empty states | "Not set up" (migration named for the DM) | Token moves only when allowed, own token only |
| Adventures (campaign) | — | No adventure: Choose / Open Adventures; no chapters: "Write some in the editor" | — | Players see shared reveals only |
| Logbook | "Loading…" | Player: "Nothing in the Logbook yet"; DM: "Start the campaign's Logbook"; filters: "Nothing matches"; Recaps: "No completed meetings yet" | Message + Try again | Plan extras explained with a plans link; archived read-only |
| Feed | — | — | Message + Try again; "Live updates are not connected. Refresh" | Members only |
| Meeting in the Fog | "Connecting…", "Reconnecting…" | No room: waiting / Start (DM) | "Couldn't connect", "Disconnected", weak connection | "Not set up" |
| Foggy | — | "No drafts yet." (or "isn't set up on the server yet") | Drafts: message + Try again; access: message + Try again; homebrew save: native `alert` | Plan lock panel; owner switch off; Campaign Foggy is for the DM |
| Session Prep (`#prep`) | "Loading campaign data…" | — | **Broken**: always falls back to generic tips (P1-1) | DM only |
| Character wizard | — | — | Per-step validation | Edition locked for campaign drafts |

**Gaps:** loading states are missing on several pages that fetch data (Overview, Meetings, Characters, Feed show nothing while
loading, or keep the router's "Loading…"). Combat's no-Realtime behavior is unknown. Foggy's homebrew failure uses a native
alert. Recommended: one loading line ("Loading <section>…") and the router's error panel pattern for every fetch. 💡

---

## 13. Cross-journey problems

| # | Problem | Journeys | Severity | Fix |
|---|---|---|---|---|
| X-1 | **Leaving the campaign shell loses context**: back links don't cross shells, and the call ends | E, G2, E2, F2, L1 | High | Cross-shell return links; during a session, Dashboard links open in a new tab |
| X-2 | **No live status bar** in the campaign: session, combat, turn and call are invisible from other pages | C, B, L1 | High | Campaign bar status area |
| X-3 | **Duplicates**: two prep pages (one broken), two recap places, four encounter entry points, Timeline vs Logbook | P1, L2, P5 | High | One home per feature |
| X-4 | **Too much up front**: the long create form, three ways to schedule, 13 wizard steps | A, D, E | High | Progressive disclosure |
| X-5 | **Browser-only data**: characters, playlists, the reader position | E, X2 | High | Account storage (database decisions) |
| X-6 | **Inconsistent confirmations**: none, native `confirm()`, native `alert()`, the app's dialog | C3, F | Medium | One confirm dialog, Undo for reversible actions |
| X-7 | **Changes that reach nobody**: direct meetings, edits, cancellations, joins | D, S2, C2 | High | Notifications for those events |
| X-8 | **Names**: Meetings vs Meeting in the Fog; Foggy vs Foggie; Dungeon Master the role vs the plan | D, L1, F, E2 | Medium | Glossary (v2 section 10, unchanged) |

---

## 14. Implementation list

Status as of 2026-12-04. ✅ built · 🟡 partly built · — not started. Owners follow CLAUDE.md section 5. *DB* means the
change touches `supabase/**` and needs explicit owner approval; none of the built items touched the database.

| # | Change | Fixes | Effort | Owner | DB | Status |
|---|---|---|---|---|---|---|
| 1 | Retire the broken `#prep` page; sidebar "Prepare" → `#foggy/prepare` | P1-1 | S | campaign-specialist | — | ✅ The `sessionPrep` route is gone; old links open `#foggy/prepare` (route alias) |
| 2 | Campaign bar status area: session · combat / your turn · call control | X-2, B-1, C-1, L1-1, L1-3 | M | campaign-specialist (+ combat-music-specialist for Combat events); `campaign-shell.js` assigned | — | — |
| 3 | Player Combat: Map tab inside Combat with state kept; "End my turn"; enter own initiative | B-2, B-3, P3-2, P3-3 | L | combat-music-specialist | Maybe: if players write initiative or end turns through a new database function | 🟡 Players get a Map button in Combat; the Map shows "← Back to combat (round N)" while an encounter runs. The DM's attack table offers "Apply and end turn" first on the attacker's own turn. "End my turn" and player initiative are not built (may need the database) |
| 4 | "My character" drawer in Combat with the Guide's turn advice | E-3, B-4 | M | combat-music-specialist + dashboard-specialist (guide-view) | — | — |
| 5 | Wizard opened from a campaign returns to it (Save, Exit, Cancel); level-up returns and records | E-1, G2-1 | M | dashboard-specialist; `JS/fog-nav.js` assigned | — | 🟡 Exit from a wizard opened in a campaign returns to that campaign ("Back to <campaign>"); Save already did. Level-up not changed |
| 6 | Cross-shell back links; Dashboard links open in a new tab during a session or call | X-1, L1-2 | M | Manager assigns `fog-nav.js`, `router.js` | — | 🟡 During a call, Dashboard links from the campaign open in a new tab (`ctx.openDashboard`, plus a guard for plain links). Cross-shell back links not built |
| 7 | Create campaign: name + max players dialog; Overview setup checklist | A-1, A-3, A-4, A-5 | M | dashboard-specialist, campaign-specialist | **Yes**: the adventure becomes optional at creation (A-D1) | 🟡 Create Campaign is now a short form (name, adventure, party size, rules edition) with "More settings" folded; the stale tier list is gone. Overview shows the invite code with Copy while seats are open. The adventure is still required (A-D1 not approved) |
| 8 | Join lands on "Choose your character"; invite link | C2-1, C2-2 | S–M | dashboard-specialist, campaign-specialist | Invite link: maybe | 🟡 Join opens the campaign's Characters page. Invite link not built |
| 9 | Notifications: joined, character ready, meeting scheduled/edited/rescheduled/cancelled | X-7, C2-3, S2-1 | M | Manager | **Yes** | — |
| 10 | Schedule: one "Find a date" entry with More options; direct form as a link; rename Meetings → Schedule | D-1, D-3 | M | campaign-specialist | — | — |
| 11 | End session completes today's meeting and carries its summary | S2-2 | S | campaign-specialist | — | — |
| 12 | Logbook "To review" list; merge Recaps into Sessions | L2-1, L2-2 | M | campaign-specialist | — | — |
| 13 | Reading Mode offers to set the current section; encounter music autoplay | C-2, C-3 | S | campaign-specialist, combat-music-specialist | — | — |
| 14 | Encounters lists every encounter (adventure + ad hoc) with Run now | P5-1 | M | combat-music-specialist | — | — |
| 15 | Foggie: edit draft, "Save to…" with Open, Share with campaign | F-1, F-2, F2-1 | M | dashboard-specialist | — | 🟡 "Save to Homebrew / adventure" shows a notice with Open. Edit draft and Share not built |
| 16 | Archive with Undo; one confirm dialog | C3-1, X-6 | M | Manager assigns the shared module | — | ✅ Archive is immediate with an 8-second Undo; Delete uses one in-app confirm dialog (`FodUI.confirm`). The other native confirm/alert calls on the Dashboard (characters, music, Foggy) use it too |
| 17 | Entry logic and public Dashboard | E1-1 | L | Manager, dashboard-specialist; security review | — | ✅ As public home page + public library, not a public Dashboard (see E1) |
| 18 | Remove out-of-scope entries (community Marketplace, creator, Academy, Timeline, social profile) | X1, L2-4 | M | Manager, specialists | — (data kept) | 🟡 "Become a Creator" removed from both footers. Marketplace creator, new and edit views and their code removed (2026-12-06); old links open Community. `Pages/creators.html` remains, unlinked (owner to decide) |
| 19 | Account storage for characters (and playlists) | E-2, X2-1 | L | Manager | **Yes** | — |
| 20 | Loading line + error panel on every page that fetches; Foggy alert → inline message | Section 12 | S–M | campaign-specialist, dashboard-specialist | — | — |
| 21 | "Edit the text in Adventures ↗" in campaign Editing Mode; reader/editor links in a new tab during a session | P0-1, P0-2 | S | campaign-specialist | — | — |

Suggested order for what is left: 2 → 3 → 4 → 9–12 → the rest.

---

## 15. Decisions that need approval

| # | Decision | Recommendation |
|---|---|---|
| **A-D1** | Allow creating a campaign without an adventure (database rule relaxed at creation only; still required to Start) | Yes |
| **E-D1** | Store characters in the account (database), not only in the browser | Yes, it fixes the most damaging data-loss path |
| **E-D2** | "Suggested build" defaults in the wizard (no new mode, one button per step group) | Yes, after E-D1 |
| **L-D1** | Players' clips go to the DM's review list instead of the Feed (policy change) | Yes |
| **B-D1** | "Players end their own turns" on by default for new encounters | Yes; the DM can turn it off |
| **X-D1** | Account storage for playlists and scenes | Later |
| P-1 | Entry logic and public Dashboard | Approved and built as a public home page (see E1) |
| P-4 | Remove out-of-scope features from the interface, data kept | Yes |
| P-5 | Remove Timeline from the sidebar | Yes |
| U-1 | Rename Meetings → Schedule; call control in the campaign bar | Yes |
| U-2 | Product names (Foggie; the top plan not named like the role) | Owner's product decision. The app still says "Foggy" (about 250 places, many of them code names); not renamed in this change |
| U-3 | Invite links in addition to codes | Yes |
| U-7 | Notification read-state per account across devices | Later (database) |
| U-10 | During a session or call, Dashboard links open in a new tab | Approved; built for calls |

---

## 16. Not verified

Read from code only. These need a check against the running product:

- **Supabase project state**: which migrations are applied, especially the uncommitted `20261201130000_logbook_basic_free.sql`
  and `20261201120000_campaign_book_designs.sql`.
- **Background scheduler**: whether pg_cron or the `scheduler-tick` Edge Function actually runs every 10 minutes (reminders,
  expiry, "not confirmed in time").
- **Realtime**: whether it is enabled. Combat updates, player requests, the Feed and the call room all depend on it. The Feed
  offers Refresh when it is off; Combat behavior without Realtime was not traced.
- **Meeting in the Fog**: LiveKit configuration, the `meeting-fog` function, device permissions, music sync.
- **Foggie**: the owner's `foggy` switch, the Gemini secret, daily caps; `foggy-listen` (music cues) and Character Guide AI
  wording were not exercised.
- **Payments**: `demo_payments` state; the book's per-copy pricing and print readiness.
- **Auth**: e-mail confirmation and Google sign-in redirects.
- **Notification delivery timing**: whether the bell fetches on load only or also live.
- **Marketplace links from Create Campaign**: whether the form keeps its inputs when the user leaves and comes back.
- **Meeting edit / reschedule / cancel notifications**: none found in the code or migrations, so they are reported as missing.
