/**
 * FodPlates: the painted plates (DESIGN_SYSTEM_VISUAL.html, section 8, family A) used when something has no picture of its own.
 * A campaign or adventure always gets the same plate (picked from its id), so it is recognisable from one visit to the next.
 * Files: Assets/Pictures/plates/ (made with tools/build-art.mjs; prompts in Assets/Images/ART-ATTRIBUTION.md).
 *
 * FodPlates.campaignHero(id)  → URL of a 21:9 scene for the Overview hero
 * FodPlates.campaignCover(id) → URL of the same scene at 4:3, for the campaign card
 * FodPlates.adventureCover(id)→ URL of a 4:3 adventure cover
 * FodPlates.portrait(cls)     → URL of the 4:5 class portrait ("Wizard", "fighter" …), or null for an unknown class
 */
(function (global) {
  'use strict';

  // Resolve the folder from this script's own address, so the paths work from Pages/ and from tests/ui/ alike.
  var here = (document.currentScript && document.currentScript.src) || '';
  var BASE = here ? here.replace(/JS\/fod-plates\.js(\?.*)?$/, 'Assets/Pictures/plates/') : '../Assets/Pictures/plates/';

  var SCENES = ['drowned-keep', 'mountain-pass', 'ruined-abbey', 'forest-road', 'tavern-hall', 'cavern-city'];
  var ADVENTURES = ['dragon-gate', 'ghost-ship', 'red-moon-village', 'storm-tower', 'candle-crypt', 'war-camp'];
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
  };
})(window);
