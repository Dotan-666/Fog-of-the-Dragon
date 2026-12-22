/**
 * Route registry for the Campaign workspace (Pages/campaign.html). One entry per section.
 *
 * label    text in the navigation
 * icon     SVG markup (24x24, stroke) for the navigation
 * access   'all' (every member) or 'dm' (Dungeon Master only: players are told so instead of loading anything)
 * page     key in window.FogCampaignPages; the page object has render(root, ctx, params) → optional cleanup function
 * scripts  files under JS/ loaded once, in order, before the page renders
 * styles   stylesheets under Styles/ added while the route is active
 * nav      false for routes that are not in the section list (Settings has its own button in the header)
 *
 * The campaign itself is identified by the page address (campaign.html?c=<id>), never by the section.
 */
(function (global) {
  'use strict';

  var sets = global.FogScriptSets || { CHARACTER: [], MUSIC: [] };
  var CHAR = sets.CHARACTER;
  // campaign-party.js (avatars, character summaries) reads the character engine only when asked, so BASE can load it first.
  var BASE = ['Dashboard/campaign-store.js', 'Campaign/campaign-data.js', 'Campaign/campaign-party.js'];
  var PARTY = BASE.concat(CHAR);
  var ADMIN_STYLES = ['Dashboard/create-campaign.css', 'Dashboard/campaign-view.css'];
  var COMPENDIUM = [
    'character-engine/data/srd-5.2.1-core.js',
    'character-engine/data/srd-5.2.1-spells.js',
    'Dashboard/compendium/compendium-store.js',
    'Dashboard/compendium/compendium-render.js',
    'Dashboard/homebrew/homebrew-model.js',
    'Dashboard/homebrew/homebrew-store.js',
    'Dashboard/compendium/compendium-page.js', // also exposes FogCompendiumPage.loadHomebrew
  ];
  var COMBAT = ['character-engine/data/srd-5.2.1-glossary.js', 'Campaign/combat-model.js', 'Campaign/combat-session.js', 'Campaign/combat-actions.js', 'Campaign/combat-auto.js', 'Campaign/dice.js', 'Dashboard/foggy/foggy-service.js', 'Dashboard/music/audio-catalog.js'];
  var ADVENTURE = ['Dashboard/adventures/adventure-model.js', 'Dashboard/content-images.js', 'Dashboard/adventures/adventure-store.js'];

  function icon(paths) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
  }

  // (History: nine items in three groups on 2026-12-04, "the fewest tabs" / "tab groups … maximum of 3".) Items follow
  // navOrder inside their group. navAccess: 'dm' hides an item from players' sidebar while the page stays reachable (players open the shared map
  // from Combat). The Encounter Builder left the sidebar: Combat setup links to it, and its route is unchanged.
  // Free core (owner, 2026-12-22): four items, one plain list (a group named '' has no title): Overview (the hub, with
  // the next session and the last recap), Combat, Party (each character's quick guide) and Logbook (recaps and the
  // Campaign Book). Feed, Schedule, Map, Bestiary and Adventure left the sidebar; their pages still open from links
  // (Overview → All meetings, Combat → Bestiary / Map, Settings → Adventure).
  global.FogCampaignNavGroups = [''];
  // Features switched off for everyone. Meeting in the Fog (voice/video) is hidden since 2026-12-22; its code stays in
  // JS/Campaign/meeting/ and comes back by setting this to true.
  global.FogFeatures = global.FogFeatures || {};
  if (global.FogFeatures.meeting == null) global.FogFeatures.meeting = false;
  // Old links and notifications that used the former section name.
  // Old addresses that still open the right page. #sessionPrep was a second, broken copy of session preparation
  // (it looked for a service that does not exist); the working one is Foggy → Prepare the next session.
  // Members, Music, Timeline and Foggy were removed from the campaign workspace on 2026-12-04 (their page files stay in
  // the code). Their old addresses open the closest page: the party lives in Settings, the history in the Logbook.
  global.FogCampaignRouteAliases = {
    memories: 'logbook', members: 'settings/members', timeline: 'logbook/history', music: 'overview', foggy: 'overview', sessionPrep: 'overview',
  };

  global.FogCampaignRoutes = {
    overview: {
      label: 'Overview', group: '', navOrder: 1, access: 'all', page: 'overview',
      icon: icon('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'),
      scripts: PARTY.concat(ADVENTURE, ['Campaign/schedule-model.js', 'Campaign/pages/scheduler-ui.js', 'Campaign/session-card.js', 'Campaign/pages/overview.js']),
      styles: ['Dashboard/campaign-view.css'], // the scheduler card
    },
    feed: {
      label: 'Feed', nav: false, access: 'all', page: 'feed',
      icon: icon('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
      scripts: BASE.concat(['Campaign/pages/feed.js']),
      styles: [],
    },
    meetings: {
      label: 'Schedule', nav: false, access: 'all', page: 'meetings',
      icon: icon('<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'),
      scripts: BASE.concat(['Campaign/schedule-model.js', 'Campaign/pages/scheduler-ui.js', 'Campaign/pages/meetings.js']),
      styles: ['Dashboard/campaign-view.css'],
    },
    characters: {
      label: 'Party', group: '', navOrder: 3, access: 'all', page: 'characters',
      icon: icon('<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
      // the quick guide's scripts load with the page, so "What can I do on my turn?" opens at once (pages/characters.js still loads them if missing)
      scripts: PARTY.concat(['character-engine/data/srd-5.2.1-glossary.js', 'character-engine/character-guide.js', 'Dashboard/characters/guide-view.js', 'Campaign/pages/characters.js']),
      styles: ADMIN_STYLES,
    },
    combat: {
      // The tracker is free (2026-12-22): Manual and Full Auto (local rules) for every DM; Foggy Assist uses Foggie credits.
      label: 'Combat', group: '', navOrder: 2, access: 'all', page: 'combat',
      icon: icon('<path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/><path d="M9.5 6.5L21 18v3h-3L6.5 9.5"/>'),
      scripts: PARTY.concat(COMPENDIUM, COMBAT, ['Campaign/pages/combat.js']),
      styles: ['Dashboard/compendium.css', 'Campaign/combat.css'], // the stat block dialog (rules scoped to .compendium-page); the combat layout
    },
    map: {
      label: 'Map', nav: false, access: 'all', page: 'map',
      icon: icon('<path d="M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4z"/><path d="M8 2v16"/><path d="M16 6v16"/>'),
      scripts: BASE.concat(ADVENTURE, ['Campaign/campaign-maps.js', 'Campaign/map-draw.js', 'Campaign/pages/map.js']),
      styles: [],
    },
    content: {
      label: 'Adventure', nav: false, access: 'dm', page: 'content',
      icon: icon('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>'),
      // (the DM's encounter tools load their own scripts after the page appears: see pages/content.js)
      scripts: PARTY.concat(ADVENTURE, ['Dashboard/adventures/adventure-pdf.js', 'Dashboard/adventures/adventure-reader.js', 'Campaign/pages/content.js']),
      styles: ['Dashboard/adventure-reader.css'],
    },
    encounterBuilder: {
      // A planning aid that feeds the free tracker (like the Bestiary's "Add to encounter"), so it carries no plan tag.
      label: 'Encounter Builder', access: 'dm', page: 'encounterBuilder', nav: false,
      icon: icon('<circle cx="12" cy="12" r="10"/><path d="M12 8v8"/><path d="M8 12h8"/>'),
      scripts: PARTY.concat(COMPENDIUM, ['Campaign/pages/encounter-builder.js']),
      styles: [],
    },
    bestiary: {
      label: 'Bestiary', nav: false, access: 'all', page: 'bestiary',
      icon: icon('<path d="M12 2l2.4 5 5.6.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.6-.8z"/>'),
      scripts: BASE.concat(COMPENDIUM, COMBAT, ['Campaign/pages/bestiary.js']),
      styles: ['Dashboard/compendium.css'],
    },
    logbook: {
      label: 'Logbook', group: '', navOrder: 4, access: 'all', page: 'memories',
      icon: icon('<path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/>'),
      scripts: BASE.concat(['fog-payments.js', 'Campaign/book-render.js', 'Campaign/book-editor.js', 'Dashboard/foggy/foggy-service.js', 'Campaign/logbook-editor.js', 'Campaign/logbook-sessions.js', 'Campaign/pages/memories.js']),
      styles: ['Dashboard/campaign-view.css', 'Campaign/book-offer.css'],
    },
    marketplace: {
      label: 'Marketplace', access: 'all', page: 'marketplace', nav: false,
      icon: icon('<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>'),
      scripts: ['Dashboard/adventures/adventure-model.js', 'Dashboard/content-images.js', 'Dashboard/adventures/adventure-store.js', 'Dashboard/homebrew/homebrew-model.js', 'Dashboard/homebrew/homebrew-store.js',
        'Dashboard/marketplace/store-art.js', 'Dashboard/marketplace/market-service.js', 'Dashboard/marketplace/market-page.js', 'Campaign/pages/marketplace.js'],
      styles: ['Dashboard/marketplace.css'],
    },
    terms: {
      label: 'Terms of Service', access: 'all', page: 'legalTerms', nav: false,
      scripts: ['Campaign/pages/legal.js'],
      styles: ['Dashboard/legal.css'],
    },
    privacy: {
      label: 'Privacy Policy', access: 'all', page: 'legalPrivacy', nav: false,
      scripts: ['Campaign/pages/legal.js'],
      styles: ['Dashboard/legal.css'],
    },
    settings: {
      label: 'Campaign Settings', access: 'all', page: 'settings', nav: false, // opened from the Campaign Settings button in the campaign bar, not the sidebar
     
      icon: icon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
      scripts: PARTY.concat(ADVENTURE, ['Campaign/pages/members.js', 'Campaign/pages/settings.js']), // Members is a section of Settings
      styles: ADMIN_STYLES,
    },
  };

  global.FogCampaignDefaultRoute = 'overview';
})(window);
