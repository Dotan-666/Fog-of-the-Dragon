# Campaign book pricing: what the server still needs

Status: **proposal, not applied.** Needs the site owner's approval: it changes the database, payments and fulfilment (CLAUDE.md 5.4, 9).

## The prices (decided by the site owner, 2026-12-03)

| | One copy | The whole party, bought at once |
|---|---|---|
| Digital | $19.99 | $14.99 each |
| Printed | $39.99 | $34.99 each |

"The whole party" means one copy for every active member of the campaign (DM included), bought in one order.

## What is already done (client)

- Logbook → Campaign book shows the new offer: Digital / Printed, Just me / The whole party, the per-copy table, the total and the saving (`JS/Campaign/pages/memories.js`, `BOOK_PRICES`; `Styles/Campaign/book-offer.css`).
- The buy button stays **disabled** until the server says it sells per copy: `campaign_feature_access` must return `book_pricing >= 2`. Printed copies also need `book_print_ready = true`. Nothing else in the client has to change when the server is ready.
- Checkout sends a `campaign_book` cart item with `options: { format, party, copies }`, and `unitCents` set to the total. Live checkout uses these product keys: `campaign_book_digital`, `campaign_book_digital_party`, `campaign_book_printed`, `campaign_book_printed_party`.

## What the server still sells today

`public.create_order` charges a fixed **$4.99** per campaign_book item, and one purchase unlocks the book for the whole campaign (unique `campaign_entitlements` row per campaign). The client therefore never sends a purchase at the new prices yet.

## Server changes needed

1. **Per-person ownership.** Add a table such as `campaign_book_copies (campaign_id, user_id, format, order_id, created_at)`, unique on `(campaign_id, user_id, format)`. Make `private.campaign_book_unlocked` (and `campaign_book()`) check the caller's own copy, the DM's top plan, or an old campaign-wide purchase.
2. **`create_order` pricing.** Price on the server from `options.format` and `options.party`:
   - Digital: 1999 for one copy, or 1499 × the active member count for the party.
   - Printed: 3999 for one copy, or 3499 × the active member count for the party.
   - Reject a party order if the copy count doesn't match the current active members.
   - Printed orders set `has_physical` (shipping address and fulfilment).
3. **Fulfilment** (`complete_order` / the webhook) inserts one copy per buyer, or one per active member for a party order.
4. **`campaign_feature_access`** returns `book_pricing: 2`, `book_print_ready` (false until a printer is connected) and a per-user `book_unlocked`.
5. **Lemon Squeezy:** create the four products / variants and add the keys to `supabase/functions/_shared/lemonsqueezy.ts` and `payments-checkout`. Party products are sold with quantity = copies.
6. **Printing partner** for printed books. This is a new external service and needs its own decision.

## Questions for the site owner

- Does the *Dungeon Master* plan still include the digital book for free? The offer currently says it does, as today.
- Does a printed copy include the digital book too?
- Someone who joins after a party purchase: do they buy their own copy at $19.99?
- Do existing $4.99 campaign-wide purchases stay campaign-wide? Proposed: yes, they keep working.
