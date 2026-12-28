/**
 * Route registry for dashboard fragments
 *
 * fragment  HTML file in Pages/Dashboard/
 * styles    page stylesheets in Styles/Dashboard/ (added while the route is active)
 * scripts   files under JS/ loaded once, in order, before the page init runs
 * initName  key in window.FogPageInits
 * nav       sidebar item to highlight (defaults to the route name)
 * external  full-page URL (relative to Pages/dashboard.html) for pages that are not fragments
 */
(function (global) {
  'use strict';

  var CHARACTER_SCRIPTS = [
    'character-engine/data/srd-5.2.1-core.js',
    'character-engine/data/srd-5.2.1-spells.js',
    'character-engine/rules-api.js',
    'character-engine/content-packs.js',
    'character-engine/homebrew-rules.js', // homebrew races, classes and backgrounds as character options (both editions)
    'character-engine/character-options.js',
    'character-engine/derive-character.js',
    'character-engine/validate-character.js',
    'Dashboard/characters/character-store.js',
    'Dashboard/characters/character-registry.js', // the plan's character limit (decided by the database)
    'Dashboard/characters/character-ui.js',
  ];

  // Creator and sheet also load the rules glossary, Guided Tips and the Character Guide.
  var CHARACTER_GUIDE_SCRIPTS = CHARACTER_SCRIPTS.concat([
    'character-engine/data/srd-5.2.1-glossary.js',
    'character-engine/guided-tips.js',
    'character-engine/synergies.js',
    'character-engine/character-guide.js',
    'Dashboard/characters/tips-popover.js',
    'Dashboard/characters/guide-ai.js',
    'Dashboard/characters/guide-view.js',
    'Dashboard/campaign-store.js', // characters built for a campaign seat are sent to it on save
    'Dashboard/homebrew/homebrew-model.js', // the creator offers your homebrew races, classes and backgrounds
    'Dashboard/homebrew/homebrew-store.js',
  ]);

  // Shared music engine (the Music page and the Campaign workspace's Music section use the same player).
  var MUSIC_SCRIPTS = ['Dashboard/music/audio-catalog.js', 'Dashboard/music/music-store.js', 'Dashboard/music/music-player.js'];

  // Homebrew (sidebar: Homebrew → #grimoire). The renderer is shared with Monsters & Spells.
  var HOMEBREW_SCRIPTS = ['character-engine/data/srd-5.2.1-core.js', 'Dashboard/compendium/compendium-render.js', 'Dashboard/homebrew/homebrew-model.js', 'Dashboard/content-images.js', 'Dashboard/homebrew/homebrew-store.js'];

  // Each of these pages has its own Foggie (opened beside the page, not the #foggy studio): the shared panel frame, plus the
  // page's Foggie. Generation goes through foggy-service.js only (Edge Functions; no AI in the browser). Styles: foggy.css.
  var FOGGIE_SCRIPTS = ['Dashboard/foggy/foggy-service.js', 'Dashboard/foggy/foggie-panel.js'];

  // Script sets the Campaign workspace (Pages/campaign.html) reuses, so the lists exist once.
  global.FogScriptSets = { CHARACTER: CHARACTER_SCRIPTS, MUSIC: MUSIC_SCRIPTS };

  // Homebrew creation (#grimoire, #grimoire/<id>): switched off for launch on 2026-12-24 and back on at the owner's request
  // (2026-12-27); Home links it. Setting this to false again sends both routes to your homebrew, read-only, in
  // Monsters & Spells (#bestiary-spells/homebrew), and Home drops its Homebrew row.
  var FOD_HOMEBREW_EDITOR = true;
  var HOMEBREW_OFF = FOD_HOMEBREW_EDITOR ? null : { to: '#bestiary-spells/homebrew', note: 'Creating homebrew is switched off for now, but your homebrew is shown here.' };
  global.FOD_HOMEBREW_EDITOR = FOD_HOMEBREW_EDITOR;

  global.FogDashboardRoutes = {
    // Home (2026-12-24): where signing in lands (#start). Resume Campaign, three shortcuts, your other campaigns, and
    // (2026-12-27) "Continue writing" your latest adventure draft (adventure store) and the way into Homebrew.
    home: {
      fragment: 'home.html',
      styles: ['home.css'],
      scripts: ['Dashboard/campaign-store.js', 'Dashboard/adventures/adventure-model.js', 'Dashboard/adventures/adventure-store.js', 'Dashboard/home.js'],
      initName: 'home',
      alwaysReload: true,
    },
    campaigns: {
      fragment: 'campaigns.html',
      styles: ['campaigns.css'],
      scripts: ['Dashboard/campaign-store.js', 'Dashboard/campaigns.js'],
      initName: 'campaigns',
    },
    'create-campaign': {
      fragment: 'create-campaign.html',
      styles: ['create-campaign.css'],
      // Every campaign runs one of the DM's adventures (chosen or created on this page).
      scripts: ['Dashboard/adventures/adventure-model.js', 'Dashboard/adventures/adventure-store.js', 'Dashboard/campaign-store.js', 'Dashboard/create-campaign.js'],
      initName: 'createCampaign',
      nav: 'campaigns',
      alwaysReload: true,
    },
    // A campaign opens in its own workspace (Pages/campaign.html), not in the Dashboard. Old links and
    // notifications (#campaigns/<id>) land on the campaign's Overview.
    'campaign-view': {
      external: function (params) { return 'campaign.html?c=' + encodeURIComponent(params.id) + '#overview'; },
    },
    characters: {
      fragment: 'characters.html',
      styles: ['characters.css'],
      scripts: CHARACTER_SCRIPTS.concat(['Dashboard/characters/character-import.js', 'Dashboard/characters/characters-home.js']),
      initName: 'characters',
    },
    'character-create': {
      fragment: 'character-wizard.html',
      styles: ['character-shared.css', 'character-wizard.css', 'character-guide.css'],
      scripts: CHARACTER_GUIDE_SCRIPTS.concat(['Dashboard/characters/character-wizard.js']),
      initName: 'characterCreate',
      nav: 'characters',
      alwaysReload: true,
    },
    'character-edit': {
      fragment: 'character-wizard.html',
      styles: ['character-shared.css', 'character-wizard.css', 'character-guide.css'],
      scripts: CHARACTER_GUIDE_SCRIPTS.concat(['Dashboard/characters/character-wizard.js']),
      initName: 'characterEdit',
      nav: 'characters',
      alwaysReload: true,
    },
    'character-levelup': {
      fragment: 'character-wizard.html',
      styles: ['character-shared.css', 'character-wizard.css', 'character-guide.css'],
      scripts: CHARACTER_GUIDE_SCRIPTS.concat(['Dashboard/characters/character-wizard.js']),
      initName: 'characterLevelUp',
      nav: 'characters',
      alwaysReload: true,
    },
    'character-view': {
      fragment: 'character-sheet.html',
      styles: ['character-shared.css', 'character-sheet.css', 'character-guide.css'],
      scripts: CHARACTER_GUIDE_SCRIPTS.concat(['Dashboard/characters/character-pdf.js', 'Dashboard/characters/character-sheet.js']),
      initName: 'characterView',
      nav: 'characters',
      alwaysReload: true,
    },
    profile: {
      fragment: 'profile.html',
      styles: ['profile.css'],
      scripts: ['Dashboard/campaign-store.js', 'Dashboard/profile.js'],
      initName: 'profile',
      alwaysReload: true,
    },
    // Support (2026-12-27): its own page, apart from Gold Coins and plans; one-time or monthly, the three Supporter
    // amounts through Paddle or any amount on the contribution page (FOG_SUPPORT_URL).
    support: {
      fragment: 'support.html',
      styles: ['upgrade.css'],
      scripts: ['fog-payments.js', 'support.js', 'Dashboard/support-page.js'],
      initName: 'support',
      nav: 'upgrade',
      alwaysReload: true,
    },
    upgrade: {
      fragment: 'upgrade.html',
      styles: ['upgrade.css'],
      scripts: ['fog-payments.js', 'Dashboard/upgrade.js', 'support.js'],
      initName: 'upgrade',
    },
    // Billing: the real plan, plus clearly labelled demo data from the mock Lemon Squeezy store when FOG_DEMO_BILLING=true.
    billing: {
      fragment: 'billing.html',
      styles: ['billing.css'],
      scripts: ['fog-payments.js', 'Dashboard/billing/mock-lemonsqueezy.js', 'Dashboard/billing/billing-page.js'],
      initName: 'billing',
      nav: 'upgrade',
      alwaysReload: true,
    },
    'billing-revenue': {
      fragment: 'billing.html',
      styles: ['billing.css'],
      scripts: ['fog-payments.js', 'Dashboard/billing/mock-lemonsqueezy.js', 'Dashboard/billing/billing-page.js'],
      initName: 'billing',
      nav: 'upgrade',
      alwaysReload: true,
    },
    // Admin: the site owner's read-only view (capacity, usage, estimated cost, payments). The page asks the database,
    // which answers only for users in app_admins; the menu link stays hidden for everyone else (admin-link.js).
    admin: {
      fragment: 'admin.html',
      styles: ['billing.css', 'admin.css'],
      scripts: ['Dashboard/admin/admin-page.js'],
      initName: 'admin',
      alwaysReload: true,
    },
    settings: {
      fragment: 'settings.html',
      styles: ['settings.css'],
      scripts: ['Dashboard/campaign-store.js', 'Dashboard/settings.js'],
      initName: 'settings',
      alwaysReload: true,
    },
    music: {
      fragment: 'music.html',
      styles: ['music.css', 'foggy.css'],
      // The player keeps playing after you leave the page (these scripts stay loaded).
      // Plan with Foggie reads one of your adventures (adventure store) and suggests tracks from this library.
      scripts: MUSIC_SCRIPTS.concat(['Dashboard/adventures/adventure-model.js', 'Dashboard/adventures/adventure-store.js'], FOGGIE_SCRIPTS, ['Dashboard/foggy/foggie-music.js', 'Dashboard/music/music-page.js']),
      initName: 'music',
      alwaysReload: true,
    },
    'bestiary-spells': {
      fragment: 'bestiary-spells.html',
      styles: ['compendium.css'],
      // SRD 5.2.1 spells come from the character engine data (one copy in the project); monsters from Assets/Data;
      // the user's homebrew monsters and spells from Supabase (homebrew store).
      scripts: ['character-engine/data/srd-5.2.1-core.js', 'character-engine/data/srd-5.2.1-spells.js', 'Dashboard/compendium/compendium-store.js', 'Dashboard/compendium/compendium-render.js', 'Dashboard/homebrew/homebrew-model.js', 'Dashboard/homebrew/homebrew-store.js', 'Dashboard/compendium/compendium-page.js'],
      initName: 'compendium',
      alwaysReload: true,
    },
    // Adventures are back on (owner, 2026-12-24); Homebrew creation follows FOD_HOMEBREW_EDITOR (above). A route with
    // `disabled: { to, note }` sends the visitor on instead of opening its page (router.js).
    adventures: {
      fragment: 'adventures.html',
      styles: ['adventures.css', 'foggy.css'],
      scripts: ['Dashboard/adventures/adventure-model.js', 'Dashboard/adventures/adventure-pdf-import.js', 'Dashboard/content-images.js', 'Dashboard/adventures/adventure-store.js'].concat(FOGGIE_SCRIPTS, ['Dashboard/foggy/foggie-adventures.js', 'Dashboard/adventures/adventures-library.js']),
      initName: 'adventures',
      alwaysReload: true,
    },
    'adventure-edit': {
      fragment: 'adventure-editor.html',
      styles: ['adventures.css'],
      scripts: ['Dashboard/adventures/adventure-model.js', 'Dashboard/content-images.js', 'Dashboard/adventures/adventure-store.js', 'Dashboard/compendium/compendium-store.js', 'Dashboard/music/audio-catalog.js', 'Dashboard/adventures/adventure-encounters.js', 'Dashboard/adventures/adventure-pdf.js', 'Dashboard/adventures/adventure-maps.js', 'Dashboard/adventures/adventure-editor.js'],
      initName: 'adventureEditor',
      nav: 'adventures',
      alwaysReload: true,
    },
    grimoire: {
      disabled: HOMEBREW_OFF,
      fragment: 'homebrew.html',
      styles: ['compendium.css', 'homebrew.css', 'foggy.css'],
      scripts: HOMEBREW_SCRIPTS.concat(FOGGIE_SCRIPTS, ['Dashboard/foggy/foggie-homebrew.js', 'Dashboard/homebrew/homebrew-library.js']),
      initName: 'homebrew',
      alwaysReload: true,
    },
    'homebrew-edit': {
      disabled: HOMEBREW_OFF,
      fragment: 'homebrew-editor.html',
      styles: ['compendium.css', 'homebrew.css'],
      scripts: HOMEBREW_SCRIPTS.concat(['Dashboard/homebrew/homebrew-editor.js']),
      initName: 'homebrewEditor',
      nav: 'grimoire',
      alwaysReload: true,
    },
    // Reading view: the adventure as a parchment book (DM view or Player view).
    'adventure-read': {
      fragment: 'adventure-reader.html',
      styles: ['adventure-reader.css'],
      scripts: ['Dashboard/adventures/adventure-model.js', 'Dashboard/content-images.js', 'Dashboard/adventures/adventure-store.js', 'Dashboard/adventures/adventure-pdf.js', 'Dashboard/adventures/adventure-reader.js'],
      initName: 'adventureReader',
      nav: 'adventures',
      alwaysReload: true,
    },
    // Foggy: the AI assistant (chat, adventure writing, stat blocks, pictures and maps, music plans). AI runs only in the
    // Edge Functions; everything it makes is saved only when the user approves (JS/Dashboard/foggy/foggy-service.js).
    // No page links here any more (Adventures, Homebrew and Music have their own Foggie); kept so old #foggy links work.
    // Dungeon Master Academy: #academy[/stage|lesson|quiz|practice/<id>] (content built from docs/academy/ by tools/build-academy.mjs)
    academy: {
      fragment: 'academy.html',
      styles: ['academy.css'],
      scripts: ['Dashboard/academy/academy-page.js'],
      initName: 'academy',
      nav: 'academy',
      alwaysReload: true,
    },
    foggy: {
      fragment: 'foggy.html',
      styles: ['foggy.css'],
      scripts: ['Dashboard/adventures/adventure-model.js', 'Dashboard/content-images.js', 'Dashboard/adventures/adventure-store.js', 'Dashboard/homebrew/homebrew-model.js', 'Dashboard/homebrew/homebrew-store.js']
        .concat(MUSIC_SCRIPTS, ['Dashboard/foggy/foggy-service.js', 'Dashboard/foggy/foggy-studio.js', 'Dashboard/foggy/foggy-ui.js', 'Dashboard/foggy/foggy-page.js']),
      initName: 'foggy',
      alwaysReload: true,
    },
    'edit-profile': {
      external: 'Dashboard/edit-profile.html',
    },
    terms: {
      fragment: 'legal-terms.html',
      styles: ['legal.css'],
    },
    privacy: {
      fragment: 'legal-privacy.html',
      styles: ['legal.css'],
    },
  };

  // Sidebar sections that exist but aren't built yet: shown as "not set up yet" instead of 404.
  global.FogDashboardPlannedPages = [];

  // Shown for unknown routes and missing fragments (relative to Pages/dashboard.html).
  global.FogDashboardNotFoundPage = '404.html';
})(window);
