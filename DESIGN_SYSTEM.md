# Fog of the Dragon: Design System

> **Status: APPROVED v1.1 (2026-12-03). Implementation started 2026-12-04: see [section 14](#14-migration-plan-phase-2) for what is in the code and what is still to do.**
> Visual version: [DESIGN_SYSTEM_VISUAL.html](DESIGN_SYSTEM_VISUAL.html) (open it in a browser). **Owner decision 2026-12-04: the visual
> version is the standard. Where this document and DESIGN_SYSTEM_VISUAL.html differ, the visual version wins.**
> Companion document: [USER_FLOWS.md](USER_FLOWS.md) (navigation and user flows). Approving one does not approve the other.

This document defines what Fog of the Dragon (FOD) looks like, how its components behave, and how its art is made. It is
written so that a developer, a designer or a future Claude session can build a new FOD page without inventing a new design
language. Every value here is meant to become a shared token or a shared component. Section 15 lists the decisions that need
the owner's approval before implementation.

**How to read it**

| You are… | Read |
|---|---|
| Building or changing a page | 2 (principles), 4 to 7 (tokens), 8 (components), 11 (layout), 15 (checklist) |
| Adding images or art | 10 (art direction and image pipeline) |
| Adding animation | 9 (motion) |
| Reviewing a change | 2, 13 (correct and incorrect usage), 15 (checklist) |
| Planning the rollout | 1 (audit), 14 (migration plan), 16 (decisions) |

**Rules that override this document** (from [CLAUDE.md](CLAUDE.md)): Light Mode, Dark Mode, the dragon navigation animation,
and the FOD logo and branding are protected. `Styles/theme.css` changes need the owner's explicit approval for each change.
Where this document proposes a value that differs from the approved theme, it says so and lists it in section 16.

**Product scope this document serves** (owner decision, 2026-12-03; details in [USER_FLOWS.md](USER_FLOWS.md) section 0):
six core pillars (Scheduler, Combat, Logbook / Meeting in the Fog, Foggie, Character Guide, Campaign Management), with Store
(simple), a free-only Marketplace and the Bestiary and spells as supporting features. Become a Creator, the Dungeon Master
Academy and non-core social features are out of scope, so this document gives them no layouts or art. The AI assistant is
called **Foggie** (Foggie+ for the higher tier) in all interface text.

---

## Contents

1. [Current state audit](#1-current-state-audit)
2. [Design principles](#2-design-principles)
3. [Visual identity: "The Codex by Candlelight"](#3-visual-identity-the-codex-by-candlelight)
4. [Color tokens](#4-color-tokens)
5. [Typography](#5-typography)
6. [Spacing, sizing, shape and elevation](#6-spacing-sizing-shape-and-elevation)
7. [Breakpoints and layers](#7-breakpoints-and-layers)
8. [Components](#8-components)
9. [Motion and interaction](#9-motion-and-interaction)
10. [Illustration, imagery and the image pipeline](#10-illustration-imagery-and-the-image-pipeline)
11. [Page layouts and visual hierarchy](#11-page-layouts-and-visual-hierarchy)
12. [Accessibility and usability](#12-accessibility-and-usability)
13. [Correct and incorrect usage](#13-correct-and-incorrect-usage)
14. [Migration plan (Phase 2)](#14-migration-plan-phase-2)
15. [Checklist for a new or changed page](#15-checklist-for-a-new-or-changed-page)
16. [Decisions that need approval](#16-decisions-that-need-approval)

---

## 1. Current state audit

Measured on 2026-12-03 from the stylesheets, the page scripts and screenshots of the test harnesses
(`tests/ui/campaign-harness.html`, `tests/ui/characters-harness.html`, in-memory data, desktop 1440×900 and mobile 390×844).
The real Supabase back end, real accounts and payments were **not** exercised.

### 1.1 Why pages feel like different products

| Finding | Evidence | Effect |
|---|---|---|
| **Four token sets define the same roles with different values** | `Styles/main.css` (cool grays: bg `#0a0b0d`, accent `#b41e2d`, muted `#9ca3af`), `Styles/dashboard.css` (warm: bg `#080506`, accent `#8b1523`, muted `#6b5a51`), `Styles/auth.css` (violet-tinted: bg `#0b090c`, card `#141017`, accent `#8c1d2c`), `Styles/landing.css` (`--lp-*`, warm, matches dashboard). `Styles/theme.css` adds `--fod-*` on top. | The same "primary red" or "muted text" is a different color depending on which file a rule came from. |
| **`main.css` silently overrides `dashboard.css`** | Both shells load `dashboard.css` and then `main.css` (`Pages/dashboard.html:18-19`, `Pages/campaign.html:15-16`). Both declare `--primary-crimson`, `--primary-crimson-hover`, `--text-muted`, `--font-heading`, `--font-body`, `--transition-fast`, `--transition-normal`, so `main.css` wins. In Dark Mode `--primary-crimson` is `#b41e2d` while `--fod-accent` is `#8b1523`, and `--text-muted` is a cool gray `#9ca3af` inside a warm palette. | Two different reds and two muted-text colors on the same screen. |
| **Drift in raw values** | 275 distinct hex colors, 122 distinct `font-size` values, 53 distinct `border-radius` values, 171 distinct `box-shadow` values, about 20 different breakpoints (`640, 600, 560, 960, 760, 900, 768, 1000, 480, 992, 720, 700, 520, 420, 1100, 1024…`). `theme.css` holds 100+ generated `--fx-*` role tokens that preserve old literals. | No shared rhythm; every page invents its own sizes. |
| **Five font families** | Cinzel and Plus Jakarta Sans (shells and landing), Inter (`auth.css`), EB Garamond and Lato (reader and book), Georgia used directly. Body size is 14px in the shells and 16px on public pages. | Auth pages feel like another site. |
| **Button families** | `.btn-primary`, `.btn-secondary`, `.btn-outline-crimson`, `.btn-danger`, `.btn-danger-outline`, `.btn-outline-danger`, `.cw-btn-danger`, `.btn-back`, `.btn-link-action`, `.btn-dragon-save`… `.btn` is pill-shaped inside the shells (`dashboard-shared.css`) and 6px-rounded on public pages (`main.css`). In the screenshot of Campaigns, "Upgrade Quota" (`.btn-outline-crimson`) renders as plain text with no visible button boundary. | A primary button is not one component. |
| **Five dialog systems** | `.modal-backdrop/.modal-card`, `.cw-dialog` (`FogCampaignUI.dialog`), `.adv-modal`, `.hb-modal`, `.mk-modal`, plus native `confirm()` in the Dashboard (music, characters, adventure editor, encounters) while the Campaign workspace has a styled `FogCampaignUI.confirm`. | Destructive actions look and behave differently by page. |
| **Two title systems** | `.page-title` + `.page-header` (Dashboard, 32 files) and `.cw-page-title` + `.cw-page-head` (Campaign, 15 files). | Similar pages have different headers. |
| **Section accent colors change per page** | `dashboard-shared.css` sets `--page-accent` per section: azure (Feed, Meetings, Billing), brass (Members, Characters, Content, Marketplace), flame (Combat, Homebrew), verdant (Map, Bestiary), arcane (Music), mist (Logbook, Foggy). Titles, focus rings, tab underlines and card hovers take that hue. | Moving between sections changes the interface's colors, which is the strongest "different product" signal. |
| **Decoration and motion everywhere** | Animated per-section line-art watermark (`fog-motif`, 14s loop), pulsing gem on every card title (`fog-gem`, 4.5s loop), rising embers in empty states, floating empty-state icons, shimmering quota bars, a light sweep on every primary button, 3D tilt on cards, scroll-reveal on cards, staggered entrance on every route change, plus `JS/fog-creatures.js` (creatures in each section corner, eyes in the dark, bats and a dragon flying over the screen). `corner-shape` cut corners applied to anything whose class contains `card`, `panel`, `box`, `tile`, `banner`. | In the screenshots the line-art dragon passes over the Bestiary stat block and the One-Shot pricing card, lowering readability of content. |
| **Art comes from three unrelated sources** | `Assets/Images/monsters/` (331 portraits), `Assets/Images/marketplace/` (seed covers) and `Assets/Images/decorative/` (10 scenes) carry a visible **pollinations.ai watermark**, and some are wrong (the Aboleth portrait shows a lizard-man). `Assets/Pictures/originals/` (24 covers) are Gemini-generated dark painted scenes of good quality. Empty states and section corners use simple vector line art (`fog-creatures.js`, the combat skull, the treasure-chest mimic on Upgrade). | The product mixes watermarked AI art, painted art and cartoon vector art. |

### 1.2 What already works and must be kept

- The warm black and crimson palette of the shells and the landing page (`#080506`, `#100a0c`, `#180e11`, `#8b1523`, `#e85a6a`, `#eee7dd`), and the approved Light Mode parchment palette in `theme.css`.
- Cinzel for display headings, Plus Jakarta Sans for the interface.
- The campaign bar (`← Dashboard`, campaign name, status and role, Campaign Settings) as the workspace's location anchor.
- The contextual back bar (`FogNav`, `JS/fog-nav.js`): the origin travels in the URL.
- The Adventure Reader's parchment book (EB Garamond), which already reads like a manuscript.
- Reduced-motion handling exists for most animations.
- Honest states: pages say when Supabase, Realtime or payments aren't available instead of faking data.

---

## 2. Design principles

1. **The table comes first.** FOD supports a physical game. Anything used during play (combat, map, music, character sheet)
   is calm, dense and fast. Atmosphere lives at the edges, never on top of the work.
2. **One product, one voice.** The same role always has the same color, size, shape and behavior on every page.
   A page may change density, never the language.
3. **A manuscript, not a game menu.** The medieval feel comes from typography, fine rules, proportions, materials
   (ink, parchment, gold leaf, iron) and painted art. It does not come from heavy textures, fake wood, scrollwork on every
   box or animated creatures.
4. **Decoration is earned.** Ornament is used where the user pauses (a page title, a chapter opening, an empty state,
   a cover). It is never used where the user works (forms, tables, trackers, editors). See the tiers in 3.3.
5. **Crimson means "act here".** The red accent marks the primary action, the current location and focus. Gold marks
   craft and value (ornament, premium, the Dungeon Master's tools). Neither is used as wallpaper.
6. **Readable before beautiful.** Every text and control meets WCAG 2.2 AA in both themes. Decoration that lowers
   contrast or covers content is removed.
7. **Say where you are, what happens next, and how to go back.** (Detailed in USER_FLOWS.md.)

---

## 3. Visual identity: "The Codex by Candlelight"

### 3.1 The idea

FOD is a Dungeon Master's codex kept in a royal library at night: black vellum, crimson ink, a little gold leaf, warm
candlelight on parchment, and painted plates of castles, taverns and monsters. The interface is the modern, well-lit reading
desk on which that codex lies. Interface chrome is clean and modern; the codex shows through in headings, rules, frames,
covers and plates.

| Material | Interface translation |
|---|---|
| Black vellum | The dark surfaces (`--fod-bg`, `--fod-surface`) |
| Crimson ink | The accent (`--fod-accent`, `--fod-accent-text`) for actions and the current location |
| Gold leaf | `--fod-gold`: hairline rules, ornaments, premium marks. Never large fills. |
| Parchment | Light Mode surfaces; the Reader and Logbook book in both modes |
| Engraving | Icons and ornaments: single-weight line art, no fills, no gradients |
| Painted plates | Covers, heroes and bestiary plates (section 10) |
| Iron and stone | Borders and frames: thin, square-ish, with occasional chamfered corners |

### 3.2 Signature motifs (the only ones)

These four motifs make up FOD's ornament vocabulary. Do not add others without updating this document.

1. **The rubric rule.** A 1px hairline that fades to transparent, starting with a short 2px crimson segment (64px).
   Used under page titles and between major sections. (This is close to today's `.page-header` rule; it stays.)
2. **The fleuron divider.** A small centered ornament (a diamond, a four-petal flower or a dragon-scale) between two hairlines,
   in `--fod-gold-line`. Used between chapters in reading views, in empty states and on the landing page. Maximum one per screen
   section.
3. **The chamfer.** A cut corner (top-left and bottom-right) on featured frames: the campaign hero, dialogs, featured cards and
   cover frames. Implemented with `corner-shape: bevel` where supported, falling back to the normal radius. Not on ordinary
   cards, inputs or tabs.
4. **The illuminated initial.** A drop cap in Cinzel with a crimson or gold first letter, for the first paragraph of a
   chapter, an adventure section or a Logbook recap. Reading views only.

Heraldic shields, vines and leaves are allowed **only** inside painted art and in Tier 3 hero compositions (landing page,
campaign hero), never as CSS borders around interface panels.

### 3.3 Decoration tiers

| Tier | What it may contain | Where |
|---|---|---|
| **0: Working surface** | No ornament, no ambient motion, no watermarks. Hairline borders and the rubric rule under the page title only. | Combat, Map, Music controls, character sheet, wizard steps, editors (adventure, homebrew, book), forms, settings, tables, checkout, dialogs' content |
| **1: Index page** | Rubric rule, page title, optional single static section emblem (line art, ≤ 120px, ≤ 12% opacity, never overlapping text) in the header area | Dashboard lists (Campaigns, Characters, Adventures, Homebrew, Monsters & Spells), Campaign Feed, Meetings, Members, Logbook list |
| **2: Pause moment** | Fleuron dividers, chamfered frame, painted cover or vignette, illuminated initial, one slow ambient effect (fog drift) | Campaign Overview hero, empty states, Reader and Logbook book, Marketplace item detail, pricing |
| **3: Showcase** | Full painted hero, heraldic composition, parallax-free ambient fog, the logo artwork | Landing page, auth pages' art panel, About, 404 |

Rule: a page uses **one** tier for its main area. Its sidebars and header follow the shell, which is Tier 1.

### 3.4 What FOD must never look like

- A generic SaaS dashboard (indigo, pastel gradients, rounded-everything, emoji icons).
- An old game menu (stone textures, wooden buttons, scrollwork frames on every panel, glowing runes).
- A neon cyber-fantasy site (saturated purple and teal glows, lens flares).
- A grid of identical rounded boxes. Prefer lists, tables, dividers and headings for grouped information; use a card only when
  the item is a self-contained object (a campaign, a character, an adventure, a product).

---

## 4. Color tokens

### 4.1 Naming

- Canonical tokens are `--fod-*`. They already exist in `Styles/theme.css` for bg, surface, surface-2, border, text,
  text-muted, accent, accent-hover, accent-text and shadow. This proposal **extends** that set; it does not rename it.
- New CSS uses only `--fod-*` tokens. Older names (`--bg-dark-*`, `--primary-crimson*`, `--text-*`, `--bg-surface*`,
  `--auth-*`, `--lp-*`, `--cw-*`, `--fog-*`, `--fx-*`) become aliases of `--fod-*` during migration and are then retired
  (section 14).
- Values marked **(approved)** are today's approved Dark or Light values. Values marked **(new)** or **(changed)** need
  approval because they live in `theme.css` (decision D-1).

### 4.2 Dark theme (default)

**Surfaces**

| Token | Hex | Role | Status |
|---|---|---|---|
| `--fod-bg` | `#080506` | Page background ("obsidian") | approved |
| `--fod-surface` | `#100a0c` | Panels, cards, sidebar content, table bodies | approved |
| `--fod-surface-2` | `#180e11` | Raised: hover rows, menus, popovers, selected list item | approved |
| `--fod-surface-3` | `#1f1216` | Dialogs and the top layer of stacked surfaces | new |
| `--fod-surface-sunken` | `#0c0809` | Input fields, code, wells, the combat log | new |
| `--fod-surface-wine` | `#2a0f15` | Featured and highlighted areas (current turn, featured card tint, active session card). Use as a gradient stop, never a full page. | new |
| `--fod-scrim` | `rgba(8, 5, 6, 0.72)` | Behind dialogs and the mobile drawer | new |
| `--fod-image-scrim` | `linear-gradient(180deg, rgba(8,5,6,0) 0%, rgba(8,5,6,0.88) 100%)` | Over images that carry text | new |

**Borders**

| Token | Hex | Role | Status |
|---|---|---|---|
| `--fod-border` | `#2a1317` | Hairlines between areas, card outlines, table rules (decorative separation, 1.2:1) | approved |
| `--fod-border-strong` | `#4a2a30` | Hover outline of cards, active section dividers | new |
| `--fod-border-control` | `#7a5a5e` | Resting border of inputs, selects, checkboxes, secondary buttons (3.2:1 on surface, meets WCAG 1.4.11) | new |
| `--fod-gold-line` | `rgba(212, 168, 83, 0.35)` | Ornamental rules, fleurons, featured frames | new |

**Text**

| Token | Hex | Contrast on `#100a0c` | Role | Status |
|---|---|---|---|---|
| `--fod-text-strong` | `#ffffff` | 19.3 | Page titles, key numbers (use sparingly) | approved (`--text-highlight`) |
| `--fod-text` | `#eee7dd` | 16.0 | Body and labels ("bone") | approved |
| `--fod-text-muted` | `#a08f83` | 6.3 | Secondary text, descriptions, metadata ("ash") | approved |
| `--fod-text-faint` | `#8a7a6f` | 4.8 | Captions, placeholders, timestamps | **changed**: replaces `--text-muted: #6b5a51` (3.0:1, fails AA) |
| `--fod-text-disabled` | `#5f5450` | 2.7 | Disabled labels only (exempt from contrast rules) | new |
| `--fod-text-on-accent` | `#ffffff` | 9.4 on `#8b1523` | Text on crimson fills | new |

**Accent: crimson (primary)**

| Token | Hex | Role | Status |
|---|---|---|---|
| `--fod-accent` | `#8b1523` | Primary button fill, active navigation marker, checked controls, progress fill | approved |
| `--fod-accent-hover` | `#b81d32` | Hover fill (white text 6.4:1) | approved |
| `--fod-accent-active` | `#6e101c` | Pressed fill | new |
| `--fod-accent-text` | `#e85a6a` | Links, accent icons, focus ring, active tab label on dark (5.7:1) | approved |
| `--fod-accent-soft` | `rgba(139, 21, 35, 0.16)` | Selected row, active nav item background | new (exists as `--primary-crimson-glow` in Light) |
| `--fod-accent-border` | `rgba(184, 29, 50, 0.35)` | Outline of selected cards, hovered interactive cards | approved (`--primary-crimson-border`) |
| `--fod-focus` | `#e85a6a` | Focus ring color | new (alias of accent-text) |

**Accent: gold (secondary)**

| Token | Hex | Role | Status |
|---|---|---|---|
| `--fod-gold` | `#d4a853` | Ornaments, premium and plan marks, Dungeon Master-only markers, star ratings (8.9:1) | approved (`--fog-brass`) |
| `--fod-gold-soft` | `rgba(212, 168, 83, 0.14)` | Background of plan badges, featured callouts | new |

**States**

| Token | Text / icon hex | Fill hex (with white text) | Soft background | Role |
|---|---|---|---|---|
| `--fod-success` | `#5cb87a` (8.0:1) | `#2f7a4c` (5.2:1) | `rgba(92, 184, 122, 0.12)` | Saved, joined, ready, alive |
| `--fod-warning` | `#e0a43a` (8.9:1) | `#8a5a0e` | `rgba(224, 164, 58, 0.12)` | Needs attention, unsaved, quota near limit |
| `--fod-danger` | `#f07d88` (7.5:1) | `#a51c2e` (7.5:1) | `rgba(240, 125, 136, 0.12)` | Errors, destructive actions, 0 HP |
| `--fod-info` | `#5aa9e6` (7.7:1) | `#2a6fa8` | `rgba(90, 169, 230, 0.12)` | Neutral notices, help, scheduled |

Note: the brand accent and the danger color are both reds. Danger must **always** carry an icon and a word
("Error", "Delete", "0 HP"); color alone never signals danger (section 12).

**Interaction overlays** (laid over any surface)

| Token | Value | Use |
|---|---|---|
| `--fod-hover` | `rgba(238, 231, 221, 0.06)` | Hover on ghost buttons, rows, nav items |
| `--fod-pressed` | `rgba(238, 231, 221, 0.10)` | Pressed state of the same |
| `--fod-disabled-fill` | `#180e11` with `--fod-text-disabled` text and `--fod-border` border | Disabled buttons and inputs |

### 4.3 Light theme

Light Mode is approved. These are the approved `--l-*` values mapped to the same roles; only rows marked new need approval.

| Token | Light value | Status |
|---|---|---|
| `--fod-bg` | `#f4efe8` | approved |
| `--fod-surface` | `#fffdfa` | approved |
| `--fod-surface-2` | `#f8f3ed` | approved |
| `--fod-surface-3` | `#efe7dd` | approved (`--l-surface-3`) |
| `--fod-surface-sunken` | `#ffffff` | approved (`--auth-input-bg`) |
| `--fod-surface-wine` | `#f6e7e4` | new |
| `--fod-border` | `#e3d7ca` | approved |
| `--fod-border-strong` | `#cfbfae` | approved |
| `--fod-border-control` | `#9a8574` (3.5:1) | new (today inputs use `#d6c8b9`, 1.6:1) |
| `--fod-gold-line` | `rgba(143, 100, 16, 0.35)` | new |
| `--fod-text-strong` | `#1c1412` | approved |
| `--fod-text` | `#2a201c` | approved |
| `--fod-text-muted` | `#5b4b44` (8.2:1) | approved |
| `--fod-text-faint` | `#6a5a52` (6.5:1) | approved |
| `--fod-accent` | `#8b1523` | approved |
| `--fod-accent-hover` | `#a51c2e` | approved |
| `--fod-accent-text` | `#9a1b2b` (8.1:1) | approved |
| `--fod-gold` | `#8f6410` (5.2:1) | approved |
| `--fod-success` / fill | `#2c7f4c` / `#2c7f4c` | approved (`--cw-ok`) |
| `--fod-warning` / fill | `#9a6612` / `#9a6612` | approved (`--cw-warn`) |
| `--fod-danger` / fill | `#a51c2e` / `#a51c2e` | new |
| `--fod-info` / fill | `#2a6fa8` / `#2a6fa8` | approved (`--fog-azure`) |

The sidebar and header stay dark in both themes (approved rule in `theme.css`).

### 4.4 How colors combine

- **Proportions per screen (Dark):** about 85% blacks (bg and surfaces), 10% bone and ash text, at most 5% crimson,
  at most 2% gold. If a screen looks red, there is too much red.
- **One crimson fill per region.** Each page header, card or dialog has at most one `--fod-accent` filled button.
- **Crimson text** (`--fod-accent-text`) is for links and the current location, not for headings or decoration.
- **Gold** is for lines, small marks and premium badges. Gold text is limited to badges, prices and drop caps.
- **Section hues are retired from the chrome.** Page titles, focus rings, tab underlines and card hovers always use crimson.
  The six legacy hues (brass, arcane, mist, flame, azure, verdant) may survive only as small category markers
  (a 16px icon tint or a tag), if at all. Decision D-4.
- **Never** put crimson text on a crimson-tinted surface, gold on crimson fills, or muted text on `--fod-surface-wine`.

---

## 5. Typography

### 5.1 Families

| Token | Family | Use | Never |
|---|---|---|---|
| `--fod-font-display` | `'Cinzel', 'Cormorant SC', Georgia, serif` | Brand, H1 to H3, numbers in heroes, drop caps, nav group titles | Body text, labels, buttons, anything below 14px, full sentences in caps longer than 8 words |
| `--fod-font-ui` | `'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif` | Everything else in the interface: body, labels, buttons, tables, H4 to H6 | Headings above H4 on index pages |
| `--fod-font-reading` | `'EB Garamond', Georgia, serif` | Long-form reading: Adventure Reader, Logbook book, lore and read-aloud boxes | Interface controls, short labels |
| `--fod-font-mono` | `ui-monospace, 'Cascadia Mono', Consolas, monospace` | Invite codes, dice formulas (`2d6+3`) | Prose |

Retire: Inter (auth pages switch to Plus Jakarta Sans), Lato, and direct uses of Georgia. Load Cinzel 600 and 700 and
Plus Jakarta Sans 400, 500, 600 and 700 only; EB Garamond 400, 400 italic and 600 only on reading routes.

### 5.2 Type scale

Root size stays 16px; the shells' interface default stays 14px for density.

| Token | Size / line height | Family and weight | Letter spacing | Use |
|---|---|---|---|---|
| `--fod-type-display-xl` | `clamp(48px, 7vw, 88px)` / 1.0 | Display 700 | 0.01em | Landing hero only |
| `--fod-type-display` | 40px / 48px | Display 700 | 0.02em | Campaign hero name, marketing section titles |
| `--fod-type-h1` | 30px / 38px | Display 700 | 0.02em | Page title (one per page) |
| `--fod-type-h2` | 24px / 32px | Display 600 | 0.02em | Major sections, dialog titles on large dialogs |
| `--fod-type-h3` | 20px / 28px | Display 600 | 0.02em | Sub-sections, standard dialog titles, empty-state titles |
| `--fod-type-h4` | 16px / 24px | UI 600 | 0 | Card titles, panel titles |
| `--fod-type-h5` | 14px / 20px | UI 600 | 0 | Group labels inside cards |
| `--fod-type-overline` | 12px / 16px | UI 600, uppercase | 0.08em | Eyebrows ("Campaign", "Next session"), table headers |
| `--fod-type-body-lg` | 16px / 26px | UI 400 | 0 | Public pages' body, descriptions under page titles on wide screens |
| `--fod-type-body` | 14px / 21px | UI 400 | 0 | Interface default |
| `--fod-type-small` | 13px / 18px | UI 400 or 500 | 0 | Metadata, help text, secondary table cells, buttons-sm |
| `--fod-type-caption` | 12px / 16px | UI 500 | 0.01em | Timestamps, badges, legal lines. Minimum size anywhere. |
| `--fod-type-reading` | 18px / 30px | Reading 400 | 0 | Reader and book body text |
| `--fod-type-reading-sm` | 16px / 26px | Reading 400 | 0 | Read-aloud boxes, Logbook entries in lists |

Rules:

- One H1 per page. Headings go in order (no H2 → H4 jumps for styling; use classes for size).
- Cinzel is set in title case or small caps; never letter-spaced all-caps sentences.
- Nav group titles: `--fod-type-overline` in Cinzel 600, `--fod-text-faint`.
- Numbers that change (HP, initiative, prices, counts): `font-variant-numeric: tabular-nums`.
- Measure: body text max 72ch; reading text max 68ch; descriptions under titles max 70ch.
- Gradient-filled text (today's `.cw-page-title` gradient) is removed: titles are solid `--fod-text-strong`.

---

## 6. Spacing, sizing, shape and elevation

### 6.1 Spacing scale (4px base)

| Token | px | Typical use |
|---|---|---|
| `--fod-space-0-5` | 2 | Icon-to-badge nudge |
| `--fod-space-1` | 4 | Tight inline gaps |
| `--fod-space-2` | 8 | Icon and label, chips, between small buttons |
| `--fod-space-3` | 12 | Input padding-x, list item gaps |
| `--fod-space-4` | 16 | Card padding (mobile), form field gap |
| `--fod-space-5` | 20 | Card padding (desktop) |
| `--fod-space-6` | 24 | Dialog padding, gap between cards |
| `--fod-space-8` | 32 | Between sections inside a page |
| `--fod-space-10` | 40 | Page top padding |
| `--fod-space-12` | 48 | Between major page sections |
| `--fod-space-16` | 64 | Landing section padding (mobile) |
| `--fod-space-20` | 80 | Landing section padding (desktop) |

Use only these values for margin, padding and gap. Exceptions (1px hairlines, optical icon nudges) are commented in the CSS.

### 6.2 Control sizes

| Size | Height | Use |
|---|---|---|
| `sm` | 32px (hit area 40px with padding on touch) | Toolbars, table row actions, dense combat controls |
| `md` (default) | 40px | Forms, page actions, dialogs |
| `lg` | 48px | Landing CTAs, the single main action of an empty state or wizard step |
| Touch minimum | 44×44px | Any target on `pointer: coarse` |

### 6.3 Shape: radius and borders

FOD moves away from pills and big rounded cards toward architectural shapes (decision D-3).

| Token | Value | Use |
|---|---|---|
| `--fod-radius-xs` | 2px | Badges, tags, table cells with fills, checkbox |
| `--fod-radius-sm` | 4px | Buttons, inputs, selects, tabs (segmented), tooltips |
| `--fod-radius-md` | 6px | Cards, menus, popovers, toasts, images in cards |
| `--fod-radius-lg` | 10px | Dialogs, hero frames, cover frames |
| `--fod-radius-round` | 999px | Avatars, switches, count badges, radio buttons only |

| Border | Value | Use |
|---|---|---|
| Hairline | `1px solid var(--fod-border)` | Default separation |
| Control | `1px solid var(--fod-border-control)` | Inputs and secondary buttons at rest |
| Indicator | `2px solid var(--fod-accent)` | Active tab underline, active nav marker (left), current turn marker |
| Ornamental | `1px solid var(--fod-gold-line)` with a 3px inner gap (double rule via `outline` or `box-shadow: inset 0 0 0 3px var(--fod-surface), inset 0 0 0 4px var(--fod-gold-line)`) | Tier 2 featured frames only |

Chamfer: `corner-shape: bevel round bevel round` (top-left and bottom-right cut) on Tier 2 frames only: campaign hero,
dialogs, featured cards, cover frames, the plan-lock panel. It is a progressive enhancement; without browser support the
`--fod-radius-*` value is shown. Today's blanket rule (any class containing `card`, `panel`, `box`, `tile`, `banner`) is
removed.

### 6.4 Elevation

| Level | Dark | Light | Use |
|---|---|---|---|
| 0 | none | none | Flat sections, list rows |
| 1 | `0 1px 2px rgba(0,0,0,0.40)` | `0 1px 2px rgba(60,35,25,0.08)` | Cards at rest |
| 2 | `0 4px 12px rgba(0,0,0,0.45)` | `0 4px 12px rgba(60,35,25,0.10)` | Hovered interactive card, menus, toasts |
| 3 | `0 12px 32px rgba(0,0,0,0.55)` | `0 12px 32px rgba(60,35,25,0.14)` | Popovers, dropdown panels, the mobile drawer |
| 4 | `0 24px 64px rgba(0,0,0,0.65)` | `0 24px 64px rgba(60,35,25,0.18)` | Dialogs |

No colored glows on surfaces. The only glow allowed is the focus ring and a subtle crimson glow on the primary button hover
(`0 6px 18px -8px rgba(232, 90, 106, 0.55)`).

### 6.5 Content widths

| Token | Value | Use |
|---|---|---|
| `--fod-w-reading` | 68ch (about 720px) | Reader, Logbook book, legal pages |
| `--fod-w-form` | 640px | Single-column forms (create campaign, edit profile, settings groups) |
| `--fod-w-content` | 1200px | Dashboard and Campaign pages |
| `--fod-w-wide` | 1440px | Combat, Map, Marketplace grids, editors with side panels |
| `--fod-w-dialog-sm` / `-md` / `-lg` | 420px / 560px / 760px | Confirmations / standard dialogs / rich dialogs (stat blocks) |
| Shell header | 64px high | Both shells (existing `--header-height`) |
| Shell sidebar | 230px | Both shells (existing `--sidebar-width`) |

---

## 7. Breakpoints and layers

### 7.1 Breakpoints (replace the ~20 values in use)

| Name | Range | Layout behavior |
|---|---|---|
| `xs` | < 480px | One column, full-width buttons in dialogs and empty states, dialogs become bottom sheets |
| `sm` | 480–767px | One column, two-column card grids where cards are small |
| `md` | 768–1023px | Sidebar becomes a drawer (today: 992px), two-column grids |
| `lg` | 1024–1279px | Sidebar visible, two or three columns |
| `xl` | ≥ 1280px | Full layout, side panels in editors and combat |

Write media queries as `@media (max-width: 479px)`, `(max-width: 767px)`, `(max-width: 1023px)`, `(min-width: 1280px)`.
CSS custom properties cannot be used inside media queries, so these four numbers are the contract.

### 7.2 Layers (z-index)

| Token | Value | Use |
|---|---|---|
| `--fod-z-base` | 0 | Content |
| `--fod-z-raised` | 1 | Sticky table headers, overlapping avatars |
| `--fod-z-sticky` | 100 | Sticky toolbars, the campaign bar on scroll |
| `--fod-z-backdrop` | 850 | Mobile drawer backdrop (existing) |
| `--fod-z-sidebar` | 900 | Sidebar (existing) |
| `--fod-z-header` | 1000 | Header (existing) |
| `--fod-z-dropdown` | 1100 | Menus and dropdowns (existing) |
| `--fod-z-dock` | 1150 | Floating docks (Meeting in the Fog, Listen / Clip that) |
| `--fod-z-overlay` | 1200 | Dialog scrim |
| `--fod-z-dialog` | 1300 | Dialogs |
| `--fod-z-toast` | 1400 | Toasts |
| `--fod-z-tooltip` | 1500 | Tooltips |

Decorative layers (ambient fog, emblems) use `z-index: -1` inside an `isolation: isolate` container and never sit above content.

---

## 8. Components

Every component below has **one** implementation shared by both shells and the public pages. Class names follow what is most
used today (`.btn`, `.btn-primary`…), so the migration renames the fewest elements. Specs give Dark values; Light uses the
same tokens.

States common to all interactive components:

- **Hover:** only on `@media (hover: hover)`. Color and background change, no movement larger than 1px.
- **Focus:** `:focus-visible` shows `outline: 2px solid var(--fod-focus); outline-offset: 2px;`. Never removed without a
  replacement of equal visibility.
- **Active (pressed):** darker fill or `--fod-pressed` overlay, no scaling.
- **Disabled:** `--fod-disabled-fill`, `--fod-text-disabled`, `cursor: not-allowed`, no hover. Explain why with nearby text
  when the reason is not obvious (do not rely on a tooltip on a disabled button).
- **Transition:** `background-color, border-color, color, box-shadow` over `--fod-dur-fast` with `--fod-ease-standard`.

### 8.1 Buttons

| Variant | Class | Appearance | Hover | Active | Use |
|---|---|---|---|---|---|
| Primary | `.btn.btn-primary` | Fill `--fod-accent`, text `--fod-text-on-accent`, 1px border `rgba(255,255,255,0.08)`, inner highlight `inset 0 1px 0 rgba(255,255,255,0.08)` | Fill `--fod-accent-hover`, glow from 6.4 | Fill `--fod-accent-active` | The one main action of a region |
| Secondary | `.btn.btn-secondary` | Transparent, 1px `--fod-border-control`, text `--fod-text` | `--fod-hover` fill, border `--fod-text-muted` | `--fod-pressed` | Other actions next to a primary |
| Tertiary (ghost) | `.btn.btn-ghost` | No border, no fill, text `--fod-text-muted` | `--fod-hover` fill, text `--fod-text` | `--fod-pressed` | Low-emphasis actions, toolbars, "Cancel" in dense areas |
| Link | `.btn.btn-link` | Text `--fod-accent-text`, underline on hover | Underline | — | Inline navigation inside text |
| Destructive | `.btn.btn-danger` | Transparent, 1px `rgba(240,125,136,0.5)`, text `--fod-danger`, leading icon (trash or warning) | Fill `rgba(240,125,136,0.10)` | Fill `rgba(240,125,136,0.16)` | Starting a destructive action (opens a confirmation) |
| Destructive confirm | `.btn.btn-danger.btn-solid` | Fill `#a51c2e`, white text, leading icon | `#bb2236` | `#8a1626` | Only the final button inside a confirmation dialog |
| Icon | `.btn-icon` | Square, transparent, icon `--fod-text-muted` | `--fod-hover`, icon `--fod-text` | `--fod-pressed` | Close, more, toolbar actions. Always has `aria-label` and a tooltip |

| Size | Height | Padding-x | Font | Icon | Gap |
|---|---|---|---|---|---|
| `.btn-sm` | 32px | 12px | 13px / 600 | 16px | 6px |
| default | 40px | 16px | 14px / 600 | 18px | 8px |
| `.btn-lg` | 48px | 24px | 16px / 600 | 20px | 10px |
| `.btn-icon` sm / md / lg | 32 / 40 / 44px square | — | — | 16 / 18 / 20px | — |

Shape: `--fod-radius-sm`. Labels are verbs in sentence case ("Create campaign", "Start session"), no all caps, no
trailing punctuation, maximum about 3 words.

**Loading:** the button keeps its width, shows a 16px spinner in place of the leading icon (or before the label), changes
the label to the progressive form ("Saving…"), sets `aria-busy="true"` and `disabled`. Restore on completion; report the
result with a toast or inline message, not by changing the button label permanently.

**Groups:** in a row, primary goes last (right) on desktop. In dialogs on `xs`, buttons stack full-width with the primary on
top. Maximum one primary and two secondaries in a page header; further actions go in a "More" icon menu.

**Responsive:** below 480px, a page header's actions wrap under the title; empty-state and wizard main actions become
full-width.

Retire: `.btn-outline-crimson` (use secondary), `.btn-danger-outline`, `.btn-outline-danger`, `.cw-btn-danger`
(use `.btn-danger`), `.btn-back` (use the location bar, 8.11), the shine sweep on primary buttons and the pill radius.

### 8.2 Text inputs and text areas

| Property | Value |
|---|---|
| Height | 40px (text area: min 96px, resize vertical) |
| Padding | 0 12px (text area 10px 12px) |
| Background | `--fod-surface-sunken` |
| Border | 1px `--fod-border-control`, radius `--fod-radius-sm` |
| Text | 14px `--fod-text`; placeholder `--fod-text-faint` |
| Hover | Border `--fod-text-muted` |
| Focus | Border `--fod-accent-text` and ring `0 0 0 3px rgba(232, 90, 106, 0.25)` (no outline duplication) |
| Invalid | Border `--fod-danger`, message below in 13px `--fod-danger` with a warning icon, `aria-invalid="true"`, `aria-describedby` to the message |
| Disabled | `--fod-disabled-fill`, text `--fod-text-disabled` |
| Read-only | No border fill change, `--fod-surface` background, text selectable |

Label above the field: 13px / 600 / `--fod-text`, 6px gap. Help text below: 12px `--fod-text-faint`. Required fields say
"(required)" in the label, or optional fields say "(optional)" when most are required; never an unexplained asterisk.
Field-to-field vertical gap: 16px; group gap: 32px with an H4 group title. Character counters appear at 80% of the limit.

### 8.3 Selects, dropdown menus and comboboxes

| Type | When | Behavior |
|---|---|---|
| **Native select** (`select.fod-select`) | Simple choice, ≤ 15 plain options (sort order, size, CR filter) | Styled like a text input with a chevron; uses the platform list |
| **Menu** (action menu) | "More" actions, user menu, card menus | Opens from an icon or button; list of actions; destructive item last, separated, in `--fod-danger` |
| **Listbox / combobox** | Rich or long options (choose a character, an adventure, a monster) | Searchable field; results list; keyboard selectable |

Shared dropdown panel spec: `--fod-surface-2`, 1px `--fod-border-strong`, radius `--fod-radius-md`, elevation 3,
padding 4px, item height 36px (44px on touch), item padding 0 12px, 14px text, icon 16px. Hover and keyboard highlight:
`--fod-hover`; selected item: check icon and `--fod-accent-soft`.

Placement: opens **below** the trigger, aligned to the trigger's start edge, 4px gap; flips above only when there is no room.
Max height 320px with scrolling. Opens with `opacity 0→1` and `translateY(-4px)→0` over `--fod-dur-fast`; closes without
animation. Closes on Escape (focus returns to trigger), outside click, selection or Tab. Keyboard: arrow keys move, Enter
selects, typing jumps to the first match. ARIA: `aria-haspopup`, `aria-expanded`, `role="menu"`/`menuitem` or
`listbox`/`option`.

All dropdowns in the product (user menu, notifications, card menus, combat "More", filters) use this one panel and this one
behavior.

### 8.4 Checkboxes, radio buttons and switches

| Control | Spec |
|---|---|
| Checkbox | 18px box, radius `--fod-radius-xs`, 1px `--fod-border-control`, background `--fod-surface-sunken`; checked: `--fod-accent` fill, white check icon; indeterminate: white bar |
| Radio | 18px circle, same colors, checked: 8px `--fod-accent` dot inside a 2px accent ring |
| Switch | 36×20px track (`--fod-border-control` off, `--fod-accent` on), 16px thumb `--fod-text`. Use only for settings that apply immediately (theme, sounds), never in forms with a Save button |
| Option card | For choices that need a description (plan, character class, combat mode): a bordered row or card with a radio; selected: `--fod-accent-border` 1px plus `--fod-accent-soft` background |

The whole label is clickable. Rows are at least 44px tall on touch. Groups use `fieldset` and `legend`.

### 8.5 Tabs and segmented controls

| Type | Spec | Use |
|---|---|---|
| **Tabs** (page sub-sections) | Row of 14px / 600 labels in `--fod-text-muted`, 12px vertical padding, 20px between tabs, hairline under the row. Active: `--fod-text-strong` with a 2px `--fod-accent` underline. Hover: `--fod-text`. Count in a caption-size badge after the label ("Monsters 330") | Monsters / Spells, Marketplace sections, character sheet sections |
| **Segmented control** (view switch) | Inline group in a 1px `--fod-border-control` frame, radius `--fod-radius-sm`, items 32px high; selected item: `--fod-surface-2` fill and `--fod-text-strong` | Monthly / Yearly, List / Grid, DM view / Player view |

Behavior: tabs use `role="tablist"`, roving `tabindex`, Left and Right arrows. The selected tab is in the URL hash when
it changes what is shown (so Back and links work). On narrow screens the tab row scrolls horizontally with a 24px fade at the
overflowing edge; it never wraps onto two lines. Section hues are not used for tab underlines.

### 8.6 Sidebar navigation (both shells)

| Part | Spec |
|---|---|
| Group title | Cinzel 600, 12px, uppercase, 0.12em tracking, `--fod-text-faint`, 24px top margin, collapsible (existing) |
| Item | 40px high, 12px padding-x, 18px icon + 14px / 500 label, `--fod-text-muted` |
| Hover | `--fod-text`, `--fod-hover` background |
| Current | `--fod-text-strong`, `--fod-accent-soft` background, 2px `--fod-accent` bar on the start edge, `aria-current="page"` |
| Badge | Count badge (8.13) at the end of the row |
| Plan mark | Small gold-outline badge naming the plan ("DM plan"), replacing the generic "PRO" tag (see USER_FLOWS.md) |
| Mobile (< 1024px) | Drawer from the start edge, 280px, elevation 3, `--fod-scrim` backdrop, closes on item selection, Escape and backdrop |

The dragon animation on navigation items is protected and stays exactly as it is. Implementation must measure label
contrast over the dragon artwork and, if it is below 4.5:1, raise the label color or the item's background tint, not
change the animation (decision D-7).

### 8.7 Cards

| Type | Spec | Use |
|---|---|---|
| **Static card** | `--fod-surface`, 1px `--fod-border`, radius `--fod-radius-md`, elevation 1, padding 20px (16px below 768px). Header: H4 title + optional actions (icon buttons or a link) on the right, 12px below. | A self-contained group of information (Next meeting, Party) |
| **Interactive card** | Static card where the whole card is one link or button. Hover: border `--fod-accent-border`, elevation 2, no movement beyond `translateY(-1px)`, no tilt. Focus: focus ring around the card. Secondary actions inside are separate buttons and stop propagation. | Campaign, character, adventure, homebrew, product tiles |
| **Media card** | Interactive card with a cover image on top (aspect ratio per section 10.4), image radius matches the card's top corners, title and two lines of metadata, optional status badge over the image's top-start corner on an `--fod-image-scrim` | Campaign cards, adventure covers, marketplace items |
| **Featured card** | Tier 2: `--fod-surface-wine`-to-`--fod-surface` gradient, ornamental double gold rule, chamfered corners, radius `--fod-radius-lg` | The active session card, "Most popular" plan, featured Original |

Rules: do not nest cards inside cards (use a divider or a sub-heading instead). A row of key-value facts is a description
list, not a set of mini cards. On Overview-type pages, use at most one featured card per screen. Card title decoration (the
pulsing gem before `.cw-card-title`) is removed.

### 8.8 Modals and dialogs

One component (`FodDialog`), built on the native `<dialog>` element with `showModal()`.

| Part | Spec |
|---|---|
| Scrim | `--fod-scrim`; no blur by default (blur is expensive on low-end devices) |
| Panel | `--fod-surface-3`, 1px `--fod-border-strong`, radius `--fod-radius-lg`, chamfer, elevation 4, width `--fod-w-dialog-sm/md/lg`, max height `calc(100dvh - 48px)` |
| Header | H3 title (Cinzel 20px), optional one-line description in `--fod-text-muted`, close icon button at the top end |
| Body | Padding 24px, scrolls internally; header and footer stay visible |
| Footer | Actions aligned to the end; secondary then primary; 12px gap; hairline above when the body scrolls |
| `xs` screens | Bottom sheet: full width, radius only on top corners, max height 90dvh, buttons full width stacked, primary on top |
| Open | Scrim fades in over `--fod-dur-base`; panel `opacity 0→1`, `scale(0.98)→1` with `--fod-ease-enter` |
| Close | `opacity 1→0` over `--fod-dur-fast`, `--fod-ease-exit` |

Behavior: focus moves to the first field (or the least destructive button) on open; focus is trapped; Escape closes unless a
save is in progress; focus returns to the element that opened it; `aria-labelledby` points to the title. Clicking the scrim
closes only dialogs without unsaved input. Unsaved input asks "Discard changes?" first.

Retire: `.modal-backdrop/.modal-card`, `.adv-modal`, `.hb-modal`, `.mk-modal` and direct `.cw-dialog` markup, in favor of the
shared component (today's `FogCampaignUI.dialog` is the best starting point).

### 8.9 Confirmation dialogs

All confirmations use `FodDialog` at `sm` width. Native `confirm()` and `alert()` are not allowed.

| Element | Rule | Example |
|---|---|---|
| Title | The question, naming the object | "Delete "The Sunken Bell"?" |
| Body | The consequence and whether it can be undone, in one or two sentences | "Its chapters, encounters and images are removed. Campaigns that use it keep their progress but lose the text. This can't be undone." |
| Confirm button | The verb and object, destructive style with icon | "Delete adventure" |
| Cancel button | Secondary, focused by default for destructive actions | "Cancel" |
| Type to confirm | For irreversible actions on shared things (deleting a campaign, removing a player after start) | "Type the campaign name to confirm" (existing `requireText`) |

Do **not** confirm reversible or cheap actions (closing a panel, removing a filter, leaving a page with nothing unsaved).
Prefer Undo (a toast with "Undo" for 8 seconds) for single deletions that can be restored.

### 8.10 Tooltips

Background `--fod-surface-3`, 1px `--fod-border-strong`, text 12px / 16px `--fod-text`, padding 6px 10px, radius
`--fod-radius-sm`, max width 240px, elevation 2. Appear after 400ms hover or immediately on keyboard focus, disappear on
pointer leave, blur and Escape. Placement above the target, flipping when needed, 6px gap. Tooltips label icon buttons and
explain abbreviations (AC, CR, DC). They never hold the only copy of important information and never contain links or
buttons (use a popover).

### 8.11 Location bar (breadcrumbs and back)

Every page below the top level shows a location bar directly above the page header.

| Part | Spec |
|---|---|
| Back link | `← Back to <origin>` from FogNav (existing mechanism), 13px / 500, `--fod-accent-text`, 32px hit height |
| Trail | Breadcrumb after the back link: `Characters / Brienne Ashford / Level up`; separators `/` in `--fod-text-faint`; links in `--fod-text-muted`; current item `--fod-text`, not a link, `aria-current="page"` |
| Container | `nav aria-label="Location"`, 8px below the shell header or campaign bar, no background |
| Mobile | Shows only the back link and the current item; the trail is truncated with an ellipsis in the middle |

Top-level sections (sidebar items) show no location bar; their H1 and the highlighted sidebar item are the location.
Behavior rules are in USER_FLOWS.md (NR-2, NR-3).

### 8.12 Notifications: toasts, inline alerts and banners

| Type | Spec | When |
|---|---|---|
| **Toast** | `--fod-surface-2`, 1px `--fod-border-strong`, radius `--fod-radius-md`, elevation 2, 3px start-edge bar in the state color, 16px icon, 14px text, optional action link ("Open", "Undo"), close button. Bottom-end of the viewport on desktop, 16px from the edges and above the floating docks (`--fod-z-toast`); bottom center, full width minus 16px, on `xs`. Max 3 stacked; newest at the bottom. | Result of an action the user just took: saved, joined, copied, added to library |
| **Inline alert** | Full width of its container, `--fod-<state>` soft background, 3px start bar, icon, bold one-line title, optional body and action, radius `--fod-radius-sm` | A condition of the current page or form: "Realtime is off, press Refresh", "Unsaved changes" |
| **Page banner** | Same as inline alert, placed under the page header, dismissible only when it is informational | Campaign archived, party still gathering, demo payments |
| **Notification panel** | The header bell panel (existing) restyled with the dropdown panel spec | Events from elsewhere (new message, meeting scheduled) |

Timing: success and info toasts close after 5 seconds (pausing on hover and focus); errors and toasts with actions stay
until closed. Toasts use `role="status"` (`aria-live="polite"`); error toasts use `role="alert"`.

### 8.13 Badges and status indicators

| Type | Spec | Example |
|---|---|---|
| **Status badge** | 22px high, padding 0 8px, 12px / 600, radius `--fod-radius-xs` with chamfer where supported, state soft background + state text color, always a word | "In progress", "Recruiting", "Archived", "Draft", "Published" |
| **Role badge** | Same shape; DM in gold (`--fod-gold-soft` + `--fod-gold`), Player in neutral (`--fod-hover` + `--fod-text-muted`) | "Dungeon Master", "Player" |
| **Plan badge** | Gold outline, 12px / 600, lock or crown icon optional | "DM plan", "Adventurer plan" |
| **Count badge** | Min 18px circle, padding 0 5px, `--fod-accent` fill, white 11px / 700 tabular, `9+` above nine, `aria-label` with the full count | Feed unread count |
| **Live dot** | 8px circle in `--fod-success` with a 2s slow pulse (none under reduced motion) and a text label | "Live" for an open call or running combat |

Badge colors map to meanings, not to pages. "In progress" is always success-colored, "Recruiting" always info, "Archived"
always neutral, "Draft" always warning.

### 8.14 Tables and lists

| Property | Comfortable | Dense (combat, bestiary list, initiative) |
|---|---|---|
| Row height | 44px | 36px |
| Cell padding | 12px 16px | 8px 12px |
| Header | Overline style (12px uppercase, `--fod-text-faint`), hairline below, sticky when the table scrolls | Same |
| Row separators | Hairline `--fod-border` | Same |
| Hover | `--fod-hover` (only for clickable rows) | Same |
| Selected | `--fod-accent-soft` and 2px start-edge accent bar | Same |
| Numbers | Right-aligned, tabular | Same |

No zebra stripes. Clickable rows have one primary link (the name) so keyboard users can tab to it. On `xs`, tables with
more than three columns either scroll horizontally with a sticky first column or switch to a stacked list (label above value).
Lists of objects with an image use media list rows (48px thumbnail, title, metadata, trailing action) rather than cards when
there are more than about 12 items.

### 8.15 Empty states

| Part | Spec |
|---|---|
| Container | Centered in the area it replaces, max width 480px, padding 40px 24px; no box around it on index pages (Tier 2 frame only when it replaces a whole page) |
| Image | Optional engraved vignette or painted plate (section 10), max 160px high, static, `alt=""` |
| Title | H3 (Cinzel 20px): what is missing, in the user's words. "No campaigns yet" |
| Text | One or two sentences in `--fod-text-muted`: why it matters and what to do |
| Actions | One primary (the most likely next step) and at most one secondary |
| Role-aware | The DM and players see different text and actions (a player cannot "Schedule a meeting"; they see who can) |

No floating icons, rising embers or other animation in empty states. Copy patterns are in USER_FLOWS.md section 8.

### 8.16 Loading states

| Situation | Pattern |
|---|---|
| Page or section loading > 300ms | Skeleton blocks in the final layout's shapes (`--fod-surface-2` with a slow 1.6s opacity pulse 0.6→1; static under reduced motion) |
| Route change in a shell | Keep the previous page visible, show a 2px `--fod-accent` progress line under the header; swap when ready |
| Action in progress | Button loading state (8.1) |
| Background refresh | Small spinner (16px) next to the section title with "Updating…" for screen readers |
| Longer than 8 seconds | Replace the skeleton with a message: "Still loading the campaign… This is taking longer than usual." and a Retry |
| AI generation (Foggie) | Progress text describing the step ("Writing the encounter…"), a Cancel button, and no fake progress percentages |

Never show a blank page or a full-screen spinner over the shell.

### 8.17 Error states

| Scope | Pattern |
|---|---|
| Field | Inline message under the field (8.2) |
| Form | Inline alert at the top of the form summarizing the problems with links to each field; focus moves to it |
| Section | Replaces the section: icon, "Couldn't load meetings", the plain reason from the server when available, Retry button, link to help when relevant |
| Page | Existing `page-error-panel`, restyled: H2, reason, Retry and "Back to <parent>" |
| Not found | In-shell not-found page with the sidebar still visible (see USER_FLOWS.md) |
| Offline / Realtime off | Page banner (info) with Refresh |

Error text says what happened, why if known, and what to do. No codes without words, no blame ("You entered…").

### 8.18 Plan and permission lock panel

| Part | Spec |
|---|---|
| Frame | Tier 2 frame: `--fod-surface`, 1px `--fod-gold-line`, chamfer |
| Icon | Lock (plan) or shield (role), 20px, `--fod-gold` |
| Title | What the feature is: "Full Auto combat" |
| Text | What it does in one sentence, then who unlocks it: "Included in the Dungeon Master plan." For players: "Your Dungeon Master's plan decides which tools the campaign has." |
| Action | DM or account owner: "See plans" (secondary) opening the plans page with a return link. Players: no purchase action. |

Locked features stay visible where they would be used, with this panel or a disabled control plus a plan badge. Role-only
features (DM tools) are hidden from players' navigation but a direct link explains the restriction instead of failing.

### 8.19 Page header

| Part | Spec |
|---|---|
| Location bar | 8.11 (not on top-level pages) |
| Eyebrow | Optional overline: context such as "Adventure" or "Session 4" |
| Title | H1 (Cinzel 30px / 700, `--fod-text-strong`), one line, truncates with ellipsis on `xs` only if it is a user-generated name |
| Description | Optional, 14px (16px on public pages) `--fod-text-muted`, max 70ch |
| Actions | Aligned to the end, vertically centered with the title; max one primary + two secondaries + a More menu |
| Rule | Rubric rule (3.2) under the header, 16px below the description; static (no draw-in animation) |
| Spacing | 24px to the first content block |

---

## 9. Motion and interaction

### 9.1 Philosophy

Motion explains change (something opened, moved, was added) and confirms an action. Atmosphere may breathe very slowly at the
edges of Tier 2 and 3 pages. Nothing moves on its own in a working area, nothing loops quickly, and nothing delays the user.

### 9.2 Tokens

| Token | Value | Use |
|---|---|---|
| `--fod-dur-instant` | 80ms | Pressed states, checkbox ticks |
| `--fod-dur-fast` | 150ms | Hover, focus, dropdown open, toast exit, dialog close |
| `--fod-dur-base` | 220ms | Dialog open, drawer, tab content swap, toast enter |
| `--fod-dur-slow` | 320ms | Large panels, page entrance |
| `--fod-dur-ambient` | ≥ 40s | Ambient fog drift only |
| `--fod-ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Most transitions |
| `--fod-ease-enter` | `cubic-bezier(0.16, 1, 0.3, 1)` | Things appearing (today's `--fog-ease`) |
| `--fod-ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` | Things leaving |

Nothing interactive takes longer than 320ms. Exit is always faster than enter.

### 9.3 Patterns

| Interaction | Motion |
|---|---|
| Button hover | Color change only (primary adds the subtle glow) |
| Button press | Darker fill; no scale |
| Card hover | Border color + elevation 1→2, optional `translateY(-1px)`; no tilt, no rotation |
| Dropdown | Fade + 4px slide over 150ms; close instantly |
| Dialog | 8.8 |
| Mobile drawer | Slide from the start edge over 220ms, scrim fade |
| Tab switch | Content cross-fade over 150ms; underline moves over 220ms |
| Page change (shell routes) | The new page fades in over 220ms (opacity 0→1, `translateY(4px)→0`) once, as a whole. No staggered arrival of children. |
| Toast | Slide up 8px + fade over 220ms; exit fade over 150ms |
| List item added / removed | Height and opacity over 220ms |
| Dice roll, combat result | The one place allowed a short celebratory motion (≤ 600ms) because it marks a game event |
| Loading skeleton | 1.6s opacity pulse |

### 9.4 Ambient motion budget

- A page may have **one** ambient effect, only at Tier 2 or 3, only behind content, slower than 40s per cycle,
  under 6% visual intensity, and paused when the tab is hidden.
- Tier 0 and Tier 1 pages have **no** ambient motion. The shell's background fog drift (46s) is allowed only where the page's
  tier allows it.
- Nothing ever passes over content.

Today's animations, with the proposal (decision D-5):

| Animation (today) | File | Proposal |
|---|---|---|
| Dragon navigation animation | `Pages/*.html`, `JS/fod-shell.js`, `JS/Campaign/campaign-shell.js` | **Keep unchanged (protected)** |
| Fog bank drift behind content (46s) | `dashboard-shared.css` | Keep on Tier 2 pages; off on Tier 0 and 1 |
| Castle in the fog backdrop | `dashboard-shared.css` | Keep, static, Tier 1 and 2 only, never on Combat, Map, editors |
| Section line-art watermark rotating (14s) | `dashboard-shared.css` | Make static and Tier 1 only, or remove (it overlaps titles on narrow screens) |
| Title stroke draw-in, header rule draw-in | `dashboard-shared.css` | Remove the animation; keep the static rule |
| Staggered arrival on every route change | `dashboard-shared.css` | Replace with a single page fade (9.3) |
| Pulsing gem on every card title (4.5s) | `dashboard-shared.css` | Remove |
| Floating empty-state icon, rising embers | `dashboard-shared.css` | Remove |
| Shimmer on quota bars | `dashboard-shared.css` | Remove |
| Light sweep on primary buttons | `dashboard-shared.css` | Remove |
| 3D tilt and lift on cards; scroll-reveal of cards | `dashboard-shared.css` | Replace with 9.3 card hover; remove scroll-reveal |
| Creatures: corner creatures, eyes, bats, dragon fly-over | `JS/fog-creatures.js`, `Styles/creatures.css` | Remove from the shells. Optionally keep one static creature on Tier 3 pages (404, landing) |

### 9.5 Reduced motion

Under `prefers-reduced-motion: reduce`: all ambient and decorative animation stops; transitions longer than
`--fod-dur-fast` become 0ms or a plain cross-fade; skeleton pulses stop; the live dot does not pulse; dice show the result
without the tumble. The protected dragon navigation animation keeps whatever reduced-motion behavior it has today.

---

## 10. Illustration, imagery and the image pipeline

### 10.1 Art direction: "Plates from a dark codex"

All FOD art should look as if it came from the same illuminated book: hand-painted Renaissance-style fantasy, lit by a
single warm source, in a restrained palette.

**Three families, each with a job:**

| Family | Style | Used for |
|---|---|---|
| **A. Painted plates** | Oil-painting look, chiaroscuro (Rembrandt or Caravaggio lighting), visible brushwork, atmospheric depth, fog. Inspired by Renaissance and Romantic landscape painting and dark fantasy book illustration. | Campaign covers, adventure and marketplace covers, landing and auth heroes, Originals |
| **B. Bestiary plates** | Ink-and-wash or engraved illustration on dark toned paper, like a page from a medieval or Renaissance bestiary: one creature, full or three-quarter body, neutral pose that shows anatomy, subtle crimson and gold washes, vignette fading to the page tone. | Monster portraits (Monsters & Spells, Combat, Encounters), NPC portraits, homebrew creature art |
| **C. Engraved ornament** | Single-weight line art, no fills, no gradients, drawn in `--fod-gold` or `--fod-text-muted` (SVG, theme-aware). | Icons, fleurons, section emblems, empty-state vignettes, homebrew type medallions |

**Palette for painted and plate art:** shadows near `#0b0708`; midtones in umber, oxblood and iron gray; highlights in warm
ivory (`#eee7dd`) and candle amber; accents of crimson (`#8b1523` to `#e85a6a`) and gold (`#d4a853`). Saturation stays low
(roughly under 60%); blues and greens are desaturated toward gray. Bestiary plates sit on a toned ground near `#1a1214`
(Dark) so they also read on parchment in Light Mode.

**Composition:**

- One clear subject; the focal point in the central 60% (safe area for crops).
- Low horizon; dark negative space at the top or the start side when text sits over the image.
- One warm light source; deep, readable silhouettes.
- No text, letters, logos, signatures, frames or UI elements inside the image.
- No watermarks visible in the product.

**Forbidden or discouraged:**

| Forbidden | Why |
|---|---|
| Flat vector illustration, cartoon or chibi characters, mascots, emoji-like icons | Reads as a generic template; clashes with the codex |
| Anime, cel-shading, comic-book styles | Different genre |
| Glossy 3D renders, plastic or toy-like surfaces | Cheap-looking next to paintings |
| Photoreal stock photography | Breaks the illustrated world (exception: real product photos in the Store, and photos users upload) |
| Neon glows, lens flares, saturated purple or teal fantasy | Off-palette |
| Official D&D product identity (logos, the WotC-only creatures such as the beholder, mind flayer, displacer beast; named characters) and imitations of identifiable living artists | Licensing and originality |
| Mixing families inside one grid (a painted cover next to a vector cover) | Breaks consistency |

### 10.2 Where images go

| Place | Family | Treatment |
|---|---|---|
| Card cover | A | Top of a media card, `--fod-radius-md` on top corners, 1px `--fod-border` frame, status badge over an image scrim |
| Page hero (Campaign Overview, Adventure detail) | A | Behind the hero text with `--fod-image-scrim`; text never on the bright part; chamfered frame |
| Section background | — | Not used. The shell's single castle backdrop is the only background image (static, low opacity) |
| Bestiary plate | B | Square frame in the stat block, 1px `--fod-gold-line` inner rule, no scrim |
| Empty state | C, or a small B/A vignette | Max 160px high, static |
| Reading views (Reader, Logbook book) | A as chapter plates, C as fleurons | Plates at full reading width with a caption in italic reading type |
| Landing, auth, About | A heroes, C ornaments | Tier 3 compositions |
| Store product | Real product photos | Neutral dark background, 1:1, consistent lighting |
| User uploads (campaign covers, adventure images, Logbook pictures) | Any | Shown in the same frames; cropped to the frame's ratio with `object-fit: cover`; never stretched |

### 10.3 Image rules

- Every image has meaningful `alt` text, or `alt=""` when decorative.
- Images sit in a frame with a fixed aspect ratio (`aspect-ratio` CSS) so the layout does not jump while loading.
- Placeholder while loading: `--fod-surface-2` block with the frame's ratio; a missing image falls back to a family C emblem
  on `--fod-surface-2`, never a broken-image icon.
- Formats: WebP (AVIF optional) at quality 80; covers at most 1600px on the long side, bestiary plates 768px, thumbnails 320px.
  Lazy-load everything below the first screen.
- Light Mode: painted plates are shown as they are (no sepia filter on content images); only decorative backdrops may be
  toned down.

### 10.4 Aspect ratios

| Image type | Ratio | Size to produce |
|---|---|---|
| Card cover (campaign, adventure, marketplace listing) | 4:3 | 1600×1200 |
| Page hero / banner | 21:9 (keep the subject inside the central 16:9) | 2560×1097 |
| Landing hero | 16:9 | 2560×1440 |
| Bestiary plate / monster portrait | 1:1 | 1024×1024, delivered at 768 |
| NPC or character portrait | 4:5 | 1024×1280 |
| Handout | 3:4 | 1200×1600 |
| Battle map | Square grid, any ratio | Grid-aligned (existing `playable` flow) |
| Store product | 1:1 | 1200×1200 |
| Empty-state vignette | 1:1 or 3:2 | 480 on the long side |

### 10.5 Inventory: keep, replace, review

| Assets | Source | Proposal |
|---|---|---|
| `Assets/Pictures/FOD.jpg`, header art `dHeader.jpg`, logo, `Assets/Videos/dragonV.mp4`, `fog-dragon-frames/` | Brand | **Keep (protected)** |
| `Assets/Pictures/originals/*.webp` (24) | Gemini, 2026-11-26, painted | **Keep.** Closest to family A; re-grade or regenerate only the few that break the palette |
| `Assets/Pictures/originals/*.svg` (battle maps) | Hand-drawn SVG | Keep (functional maps) |
| `Assets/Pictures/side-back.jpg` (castle backdrop) | Existing | Keep as the single shell backdrop |
| `Assets/Images/monsters/*.webp` (331) | Pollinations, **visible watermark**, inconsistent and sometimes wrong | **Replace** with family B bestiary plates (priority 1: they appear in Monsters & Spells, Combat and Encounters) |
| `Assets/Images/marketplace/*.webp` (seed covers) | Pollinations, **visible watermark** | **Replace** with family A covers |
| `Assets/Images/decorative/*.webp` (10) | Pollinations, watermark; no code reference found | Replace if used (database seeds may reference them; verify) or remove from the repository |
| `Assets/Pictures/homebrew/*.svg` (8 medallions) | game-icons.net CC BY 3.0, composed by `tools/build-homebrew-art.mjs` | Keep for now as family C; restyle later to the engraved line style |
| `Assets/Pictures/landing/*.jpg` (2 photos) | Pexels and Unsplash | Replace the table photo with a family A painting at the next landing revision; the texture can stay |
| `Assets/Pictures/store/*` (product photos) | Product photos | Keep (photo exception), check consistent backgrounds; remove the stray `imaages.jpg` if unused |
| `JS/fog-creatures.js` line-art creatures, the combat skull and the Upgrade chest | Inline SVG, cartoon-leaning | Retire from the shells (9.4); replace empty-state art with family C vignettes |
| `JS/Dashboard/marketplace/store-art.js` (SVG product mockups labelled "Demo mockup") | Inline SVG | Keep while the Store is a demo; replace with photos when real products exist |

### 10.6 The image pipeline: options

The project's AI provider is **Gemini only** (`supabase/functions/_shared/gemini.ts`; `foggy-image` says "Provider: Gemini
only"; README: secrets `GEMINI_API_KEY`, `FOGGY_IMAGE_MODEL`, default `gemini-nano-banana-2.1`, about US$0.034 per 1K
picture; image generation usually needs a paid Gemini API plan). The 24 Originals were already made this way. Pollinations
is not configured anywhere in the code; its watermark on 400+ committed images shows it was used before.

| Option | Quality | Cost | Reliability | Licensing | Complexity | Fits the Gemini-only rule |
|---|---|---|---|---|---|---|
| **1. Gemini image model through a local build script** (recommended) | Good: the Originals show it can do family A well; family B needs prompt testing | About $0.034 per image at 1K; ~420 images ≈ $14 per pass, ~$45 with three candidates each | Quotas and model deprecations (the README notes `gemini-2.5-flash-image` shuts down 2027-03-15); the script must pin and log the model | Under Google's Gemini API terms, Google does not claim ownership of generated output (verify the current terms before relying on it); SynthID watermark is invisible | Low: one Node script in `tools/`, a manifest, a prompt template, a human review step | **Yes** (same provider and key) |
| 2. Pollinations or similar free services | Inconsistent; visible watermark on what we have | Free | No SLA, models change without notice | Terms unclear for commercial use | Low | **No**: reintroduces a provider the project dropped |
| 3. Public-domain historical art (museum open access, Wikimedia Commons: medieval bestiaries, Books of Hours, Renaissance engravings) | Authentic and beautiful for ornament, borders, textures, generic beasts; cannot depict specific SRD monsters or FOD locations | Free | Stable | Public domain or CC0 in most open-access collections; record each source | Medium: curation and attribution file | Not AI, so no conflict |
| 4. Commissioned illustrators | Best and most consistent | Roughly $50–$500+ per piece | Slow (weeks) | Clear with a written contract | High (management) | Not AI, so no conflict |
| 5. Other AI services (Midjourney, OpenAI images, local Stable Diffusion) | Varies, can be excellent | Subscriptions or GPU | Varies | Varies by service | Medium | **No** (new provider) |

### 10.7 Recommendation

1. **Generate with Gemini through a reviewed, script-based pipeline** for families A and B.
2. **Use curated public-domain engravings** as the source for family C ornaments, fleurons and textures (traced or used
   directly, with an attribution file).
3. **Commission** a small set of hero pieces (landing, auth) later if budget allows; these define the brand most.
4. **Never** generate at runtime for site art. Foggie's in-app image generation for users stays as it is (it is a product
   feature, not site art), but its default style string should use the same template so user art matches the site.

Pipeline design (to build in Phase 2, owned by the Manager because it lives in `tools/` and `Assets/`):

- `tools/build-art.mjs` reads `GEMINI_API_KEY` from the environment on the developer's machine (never committed, never in the
  browser), and a manifest `Assets/art/manifest.json` listing each asset: id, family, subject, ratio, target path, status
  (`todo`, `candidate`, `approved`), chosen candidate, model and date.
- It writes candidates to an untracked folder (for example `Assets/art/_candidates/`), never over existing files.
- A person reviews candidates (a simple local HTML contact sheet generated by the script) and marks one `approved`; only
  then does the script convert it to WebP at the target size and move it into place.
- The script logs the model id and prompt for each image in an attribution file, like `Assets/Pictures/originals/ATTRIBUTION.md`.
- Budget guard: a `--max` flag and a dry-run mode that prints the prompts and estimated cost.

Prompt template (family-specific blocks are joined in this order):

```
[SUBJECT] {subject, specific and concrete: creature or place, pose or viewpoint, one action at most}
[FAMILY A] Hand-painted dark fantasy illustration in the manner of a Renaissance oil painting, chiaroscuro lighting from a
single warm source, visible brushwork, atmospheric fog and depth, muted palette of umber, oxblood, iron gray and warm ivory
with small accents of crimson and old gold, low saturation.
[FAMILY B] Bestiary plate: ink and wash illustration on dark toned paper, as in a medieval or Renaissance bestiary,
a single creature shown full body in a clear three-quarter view that shows its anatomy, fine engraved line work, subtle
crimson and gold washes, soft vignette fading to the paper tone, no background scene.
[COMPOSITION] Subject centered within the central 60 percent, low horizon, dark negative space at the {top|left} for text,
{ratio} composition.
[EXCLUSIONS] No text, letters, numbers, logos, signatures, watermarks, borders or frames. Not a photograph, not a 3D render,
not anime, not cartoon, not flat vector art. No neon, no lens flare. No trademarked characters or official product designs.
```

Before generating all 331 monsters, test the template on 12 representative creatures (a dragon, an aberration, an
undead, a beast, a humanoid, an elemental, a construct, a fiend, a fey, a giant, an ooze, a monstrosity), review them with
the owner, and adjust. Monster subjects must follow the SRD description, not the name alone (the current Aboleth
portrait shows why).

---

## 11. Page layouts and visual hierarchy

### 11.1 What is global and what varies

| Always the same everywhere | May vary by context |
|---|---|
| Color tokens and their meanings | Density (comfortable vs dense rows, card padding) |
| Type families and scale | Number of columns and side panels |
| Button, input, dialog, dropdown, toast components | Decoration tier (section 3.3) |
| Shell header, sidebar, campaign bar | Whether a page has a hero image |
| Location bar and page header anatomy | Content width token |
| Focus ring, motion tokens | Section emblem (Tier 1 only) |
| Empty, loading, error and lock patterns | Reading typography (reading routes only) |

### 11.2 Page anatomy (both shells)

```
┌ Shell header (64px, dark in both themes) ───────────────────────────────┐
│ Sidebar (230px) │ [Campaign bar: ← Dashboard · Campaign name · status · role · Settings]  (Campaign only)
│                 │ Location bar  ← Back to …  /  trail                     (sub-pages only)
│                 │ Page header   Eyebrow · H1 · description · actions · rubric rule
│                 │ Toolbar       search · filters · view switch            (optional)
│                 │ Content       per layout below
│                 │ (footer)
└─────────────────┴────────────────────────────────────────────────────────┘
```

Content starts 24px below the header on desktop and 16px on mobile; page side padding is 32px (lg+), 24px (md), 16px (xs, sm).

### 11.3 Layout types

| Layout | Pages | Rules |
|---|---|---|
| **Index** (Tier 1) | Campaigns, Characters, Adventures, Homebrew, Marketplace browse, Monsters & Spells list, Logbook list | Page header with one primary "Create …" action; toolbar; grid of media cards (`repeat(auto-fill, minmax(280px, 1fr))`, 24px gap) or a table; empty state replaces the grid; quota or plan information as an inline alert, not a hero |
| **Overview / hub** (Tier 2) | Campaign Overview | Hero (cover, name, key facts) → one "next action" featured card (setup checklist, next session or live session) → two-column grid of static cards (Schedule, Party, Activity) → no "Jump to" duplicate of the sidebar |
| **Form / creation flow** (Tier 0) | Create campaign, character wizard, edit profile, campaign settings, homebrew editor fields | `--fod-w-form` single column; sections with H4 titles and hairlines; sticky footer bar with the primary action on long forms; multi-step flows show a step indicator ("Step 2 of 4 · Class"), Back and Next, and save drafts automatically |
| **Reading** (Tier 2) | Adventure Reader, Logbook book, legal pages | `--fod-w-reading`, reading typography, drop cap at chapter start, fleuron between chapters, a table of contents in a side panel on xl and a drawer below |
| **Editor** (Tier 0) | Adventure editor, homebrew editor, book editor | Three zones: outline (start, 280px), document (center, reading width), inspector (end, 320px, optional); toolbars are ghost buttons; autosave status in the header ("Saved 2 min ago") |
| **Live table** (Tier 0, dense) | Combat, Map, campaign Music controls | `--fod-w-wide`; dense rows; current turn highlighted with `--fod-surface-wine` and the 2px indicator; the primary action ("Next turn", "Roll & apply") is always visible without scrolling; no ambient effects; larger hit targets (44px) because it is used at the table on tablets |
| **Commerce** (Tier 1, Tier 2 for detail) | Marketplace (free items only), Store (simple, with its cart and checkout), Upgrade, Billing | Grids of media cards; item detail with a 4:3 cover, one primary action ("Get it free" in the Marketplace; price in gold tabular type in the Store); demo or not-yet-available states shown in an info banner, never as working buttons |
| **Character** | Characters list (Index), character sheet (Tier 0, dense sections with tabs), wizard (Form) | Sheet: key stats in a fixed summary band (AC, HP, initiative, speed, proficiency) using tabular numbers; sections as tabs; the Guide and tips in a side panel |
| **Settings** (Tier 0) | Account settings, campaign settings, profile | Sections in one column with H2 per group, each setting as a row (label and help on the start side, control on the end side); destructive actions grouped at the bottom under a "Danger zone" H3 with `--fod-danger` hairline |

### 11.4 Hierarchy rules

- The eye should land on: the page title, then the primary action, then the content. If a decoration, an image or a badge
  pulls attention first, reduce it.
- Use size, weight and spacing for hierarchy before color.
- One H1, one primary action per region, one featured card per screen.
- Group related items with whitespace and headings, not with extra boxes.

---

## 12. Accessibility and usability

| Area | Rule |
|---|---|
| Contrast | Body and labels ≥ 4.5:1; large text (≥ 24px, or ≥ 19px bold) ≥ 3:1; control boundaries and meaningful icons ≥ 3:1. Every token pair in section 4 lists its ratio; new pairs are checked before use. |
| Focus | Visible `:focus-visible` ring on every interactive element (8, common states); never `outline: none` alone; focus order follows the visual order; skip link "Skip to content" on both shells (exists in the Campaign shell). |
| Keyboard | Everything works with the keyboard: menus (arrows, Escape), tabs (arrows), dialogs (trap, Escape), drag-and-drop has a keyboard alternative (map tokens, initiative order). |
| Labels | Every input has a visible `<label>`; icon-only buttons have `aria-label` and a tooltip; links say where they go ("Open the Logbook", not "Click here"). |
| Icons | One icon set (the 24px stroke icons already used in navigation), 1.75–2px stroke, 16/18/20px sizes; icons accompany text in navigation and primary actions; standalone icons only for universal actions (close, more, search, notifications, cart). |
| Color independence | State is never shown by color alone: badges have words, errors have icons and text, HP bars have numbers. |
| Touch | Targets ≥ 44×44px on coarse pointers; 8px minimum spacing between adjacent targets; no hover-only actions. |
| Responsive | No horizontal scrolling of the page at 320px wide (tables may scroll inside their container); text zoom to 200% without loss. |
| Motion | Section 9.5. |
| Screen readers | Landmarks (`header`, `nav`, `main`, `aside`), one `h1`, live regions for toasts, combat turn changes and new Feed messages (polite), `aria-current` in navigation and breadcrumbs. |
| Language | Plain, short sentences; sentence case; D&D abbreviations (AC, DC, CR) explained by tooltip on first use per page. |
| Time | No time limits on reading; toasts with actions do not auto-dismiss. |

The medieval look never wins over readability: no blackletter or script fonts for interface text, no low-contrast "aged"
text, no textures behind body text.

---

## 13. Correct and incorrect usage

**Tokens, not literals**

```css
/* Correct */
.encounter-row { padding: var(--fod-space-2) var(--fod-space-3); border-bottom: 1px solid var(--fod-border); color: var(--fod-text); }

/* Incorrect: literal values, a new red, a radius from nowhere */
.encounter-row { padding: 7px 13px; border-bottom: 1px solid #3a1a20; color: #e9e1d6; border-radius: 14px; }
.encounter-row .danger { color: #ff4d4d; }
```

**One primary per region**

```html
<!-- Correct -->
<header class="page-header">
  <h1>Adventures</h1>
  <div class="page-actions">
    <button class="btn btn-secondary">Import</button>
    <button class="btn btn-primary">Create adventure</button>
  </div>
</header>

<!-- Incorrect: three crimson buttons compete -->
<button class="btn btn-primary">Import</button>
<button class="btn btn-primary">Create adventure</button>
<button class="btn btn-primary">Browse Marketplace</button>
```

**Confirmation**

```js
// Correct: the shared dialog, with consequence and a verb label
const ok = await FodDialog.confirm({
  title: 'Delete "The Sunken Bell"?',
  message: 'Its chapters, encounters and images are removed. This can\'t be undone.',
  confirmLabel: 'Delete adventure',
  danger: true,
});

// Incorrect: the browser's native box, no consequence, no verb
if (confirm('Are you sure?')) remove();
```

**Decoration**

| Correct | Incorrect |
|---|---|
| A static fleuron between two chapters in the Reader | Embers rising inside the Combat tracker |
| A painted cover on a campaign card | A cartoon skull in the Combat empty state next to a painted campaign hero |
| A rubric rule under "Monsters & Spells" | A line-art dragon flying across the stat block |
| Page titles in solid bone | Page titles with a gradient that changes hue per section |
| A gold "DM plan" badge on Full Auto | A generic "PRO" tag that does not say which plan |

**Cards vs lists**

| Correct | Incorrect |
|---|---|
| Campaign facts (status, DM, party, level) as a description list inside the hero | Six mini cards, one per fact |
| 300 monsters as a dense list with a detail panel | 300 media cards in a grid |

---

## 14. Migration plan (Phase 2)

### 14.1 Where the system lives in the code (2026-12-04)

| Part | File | Notes |
|---|---|---|
| Tokens (sections 4 to 7, 9.2) | `Styles/fod-tokens.css` | **New file instead of `theme.css` (D-1).** Loaded right after `theme.css` by both shells and the public pages. It only *adds* tokens and never redefines a value `theme.css` sets, so the approved Light and Dark Modes are unchanged and `theme.css` was not edited. |
| D-2 (one crimson, one muted grey) | `Styles/fod-tokens.css`, last rule | In Dark Mode, inside `.dashboard-body`, `--primary-crimson`, `--primary-crimson-hover` and `--text-muted` map back to `--fod-accent`, `--fod-accent-hover` and `--fod-text-faint`. `main.css` is untouched, so the introduction page keeps its own values. |
| Components (8.1, 8.2, 8.5, 8.7, 8.19) and motion (9) for both shells | `Styles/Dashboard/dashboard-shared.css`, section "Design System components" | Replaces the earlier "design language" layer: pill buttons, blanket cut corners, section hues, tilts, sweeps, floating icons, embers, shimmer and gems are gone. Buttons and fields are scoped to `.dashboard-body`, so page rules with higher specificity still win; Light Mode rules in `theme.css` still win in Light Mode. |
| Dialog, confirmation and toast (8.8, 8.9, 8.12) | `JS/fod-ui.js` (`FodUI.confirm`, `FodUI.alert`, `FodUI.toast`), styles at the end of `dashboard-shared.css` | Loaded by both shells. Native `confirm()` / `alert()` replaced on Campaigns, Characters (list, sheet, creator), Music and Foggy. The Campaign workspace keeps `FogCampaignUI.confirm` (already a `<dialog>`). |
| Public pages | `Pages/home.html`, `Pages/library.html`, `Styles/home.css`, `Styles/library.css`, `JS/fod-public.js`, `JS/library.js` | Built only with the tokens and the shared components. |

### 14.2 Stages

| Stage | Status | What was done / what is left |
|---|---|---|
| **0. Tokens** | Done | `Styles/fod-tokens.css` (see 14.1). Legacy names (`--bg-dark-*`, `--cw-*`, `--fx-*`…) still exist; new CSS uses `--fod-*`. |
| **1. Core components** | Done for the shells | Buttons, fields, tabs (crimson underline), cards, dialog, confirmation and toast. Left: tooltip (8.10) and the shared dropdown panel (8.3) still use each page's own markup. |
| **2. Page frame** | Partly | Static rubric rule and solid titles (no gradient text, no draw-in). Left: the location bar component (8.11) is still FogNav's existing back link; skeleton loading (8.16) not built. |
| **3. Motion and decoration** | Done, except the creature layer | One page fade, no staggered arrival, no loops in working areas; castle and fog drift switched off on Combat, Map, the encounter builder and the editors; section line-art mark is static, faint, crimson and hidden below 1024px. **Not done:** removing `JS/fog-creatures.js` (D-5): it includes a dragon fly-over and CLAUDE.md protects "the dragon animation", so it waits for the owner's explicit word. |
| **4. Area adoption** | Partly | Shell-wide rules cover every Dashboard and Campaign page. Left: page stylesheets still contain their own radii and colours (for example the combat turn bar's 22px corners and flame glow in `Styles/Campaign/campaign.css`); auth pages still use Inter (D-8). |
| **5. Art** | Not started | Needs the Gemini pipeline (D-6). Not started because of the task's Gemini budget rule: the new pages reuse existing FOD Originals art. Watermarked monster art (`Assets/Images/monsters/`) is still in use, also in the public library. |
| **6. QA** | Done for this change | Screenshots of both shells and the public pages, Dark and Light, at 1440 and 390 (home and library also at 1024 and 768); console checked. |

Shared files are serialized: no two agents hold `dashboard-shared.css`, `campaign.css`, `main.css` or `theme.css` at the same
time.

---

## 15. Checklist for a new or changed page

- [ ] Uses only `--fod-*` tokens; no new hex values, font sizes, radii, shadows or breakpoints.
- [ ] Picks one decoration tier (3.3) and respects it.
- [ ] One H1; page header anatomy (8.19); location bar on sub-pages (8.11).
- [ ] One primary button per region; labels are verbs; no native `confirm()` or `alert()`.
- [ ] Uses the shared components (8) instead of page-specific copies.
- [ ] Has empty, loading, error and (if relevant) lock states, role-aware.
- [ ] No ambient motion on Tier 0 and 1; respects reduced motion; no element passes over content.
- [ ] Images follow section 10 (family, ratio, frame, alt text, no watermark).
- [ ] Keyboard and screen-reader checks pass; contrast checked in Dark and Light.
- [ ] Screenshots at 1440, 1024, 768 and 390px in both themes; console clean.

---

## 16. Decisions that need approval

Implementation status (2026-12-04): D-1 done without touching `theme.css` (tokens in `Styles/fod-tokens.css`); D-2, D-3 and D-4 done in the shells; D-5 done except the creature layer; D-6 not started (Gemini budget); D-7 not measured yet; D-8 not done; D-9 kept.

| # | Decision | Recommendation | Why it needs approval |
|---|---|---|---|
| D-1 | Add the new `--fod-*` tokens to `Styles/theme.css` (surface-3, sunken, wine, border-strong, border-control, gold tokens, state tokens, text-faint, accent-active, motion, spacing, radius) | Yes | `theme.css` is protected; each change needs explicit approval |
| D-2 | Resolve the `main.css` override so the shells use one crimson (`#8b1523` fill / `#b81d32` hover / `#e85a6a` text) and one muted text color (`#a08f83`), instead of `#b41e2d` and the cool gray `#9ca3af` that `main.css` injects today | Yes | Visible change to the approved Dark Mode as it renders today (buttons and some text shift slightly) |
| D-3 | Shape language: 4px buttons and inputs, 6px cards, 10px dialogs, chamfer only on featured frames; retire pill buttons and 16–24px cards | Yes | The pill shape and blanket chamfers were a deliberate earlier design |
| D-4 | Retire per-section accent hues from titles, focus rings, tab underlines and card hovers; crimson everywhere, gold for ornament and plans | Yes | Visible change across every section |
| D-5 | Motion and decoration cleanup (section 9.4), including removing the creature layer (`fog-creatures.js`) from the shells | Yes | Removes an existing feature; it is decorative but was built on purpose |
| D-6 | Image pipeline: Gemini build-time script with human review, public-domain engravings for ornaments; replace the 400+ Pollinations-watermarked images, starting with monsters | Yes | Cost (≈ $15–$45 of Gemini usage, paid plan required), new `tools/` script, replaces assets |
| D-7 | If labels over the protected dragon navigation art measure below 4.5:1, raise the label color or tint the item background (animation untouched) | Yes | Touches the area around a protected element |
| D-8 | Auth pages switch from Inter to Plus Jakarta Sans and from the violet-tinted palette to the shared tokens | Yes | Auth pages are Manager-owned public pages with their own approved look |
| D-9 | Body text on public pages stays 16px; shells stay 14px; minimum size anywhere 12px | Yes | Confirms current density as the standard |
