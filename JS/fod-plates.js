/**
 * FodPlates: the painted plates (DESIGN_SYSTEM_VISUAL.html, section 8, family A) used when something has no picture of its own.
 * A campaign or adventure always gets the same plate (picked from its id), so it is recognisable from one visit to the next.
 * Files: Assets/Pictures/plates/ (made with tools/build-art.mjs; prompts in Assets/Images/ART-ATTRIBUTION.md).
 *
 * FodPlates.campaignHero(id)  → URL of a 21:9 scene for the Overview hero
 * FodPlates.campaignCover(id) → URL of the same scene at 4:3, for the campaign card
 * FodPlates.adventureCover(id)→ URL of a 4:3 adventure cover
 * FodPlates.portrait(cls)     → URL of the 4:5 class portrait ("Wizard", "fighter" …), or null for an unknown class
 * FodPlates.vignette(topic)   → URL of a small 1:1 painted still life for an empty state (topics below; unknown → campfire)
 * FodPlates.emptyArt(topic)   → the same as an <img class="fod-empty-art"> (decorative, alt=""; styled in dashboard-shared.css)
 * FodPlates.planEmblem(plan)  → URL of the 1:1 emblem of a plan (free, adventurer, dungeon-master, guildmaster, one-shot), or null
 */
(function (global) {
  'use strict';

  // Resolve the folder from this script's own address, so the paths work from Pages/ and from tests/ui/ alike.
  var here = (document.currentScript && document.currentScript.src) || '';
  var BASE = here ? here.replace(/JS\/fod-plates\.js(\?.*)?$/, 'Assets/Pictures/plates/') : '../Assets/Pictures/plates/';

  // Six more scenes and covers since 2026-12-06 (owner: more pictures, each used many times).
  var SCENES = ['drowned-keep', 'mountain-pass', 'ruined-abbey', 'forest-road', 'tavern-hall', 'cavern-city',
    'desert-ruins', 'frozen-citadel', 'swamp-village', 'coastal-harbor', 'elven-wood', 'volcanic-forge'];
  var ADVENTURES = ['dragon-gate', 'ghost-ship', 'red-moon-village', 'storm-tower', 'candle-crypt', 'war-camp',
    'sunken-library', 'giant-bridge', 'witch-hut', 'dwarven-vault', 'barrow-mound', 'masked-ball'];
  // Empty-state vignettes: one picture per topic, shared by every empty state about that topic.
  var VIGNETTES = {
    campfire: 'campfire',   // campaigns, sessions, nothing started yet
    quill: 'quill-map',     // adventures, homebrew, content, notes
    armor: 'armor',         // characters, party, members
    tome: 'tome',           // logbook, memories, the book, timeline
    letter: 'letter',       // feed, messages, notifications
    hourglass: 'hourglass', // schedule, meetings
    dice: 'dice',           // combat, encounters
    lute: 'lute',           // music, playlists
    lantern: 'lantern',     // search with no results, bestiary, maps
    chest: 'chest',         // library, marketplace, cart, purchases
  };
  var PLANS = ['free', 'adventurer', 'dungeon-master', 'guildmaster', 'one-shot'];
  var CLASSES = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];

  function pick(list, id) {
    var s = String(id || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return list[h % list.length];
  }

  global.FodPlates = {
    campaignHero: function (id) { return BASE + 'campaign-hero-' + pick(SCENES, id) + '.webp'; },
    campaignCover: function (id) { return BASE + 'campaign-cover-' + pick(SCENES, id) + '.webp'; },
    adventureCover: function (id) { return BASE + 'adventure-cover-' + pick(ADVENTURES, id) + '.webp'; },
    portrait: function (cls) {
      var k = String(cls || '').trim().toLowerCase();
      return CLASSES.indexOf(k) >= 0 ? BASE + 'portrait-' + k + '.webp' : null;
    },
    aboutHero: function () { return BASE + 'about-hero.webp'; },
    vignette: function (topic) { return BASE + 'empty-' + (VIGNETTES[topic] || VIGNETTES.campfire) + '.webp'; },
    emptyArt: function (topic) { return '<img class="fod-empty-art" src="' + this.vignette(topic) + '" alt="" width="160" height="160" loading="lazy" decoding="async">'; },
    planEmblem: function (plan) {
      var k = String(plan || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
      return PLANS.indexOf(k) >= 0 ? BASE + 'plan-' + k + '.webp' : null;
    },
  };
})(window);
