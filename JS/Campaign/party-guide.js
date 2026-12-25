/**
 * The character quick guide ("What can I do on my turn?": Actions, Bonus Actions, Spells) as a dialog, for one member
 * of the campaign. Shared by Party (pages/characters.js) and Combat (pages/combat.js: a player character's name opens it,
 * so nobody leaves the fight to look up what they can do). Styles: Styles/Campaign/party-guide.css.
 *
 *   FogPartyGuide.open(ctx, userId, { from, fromLabel })  -> Promise<{ ok, message, dialog }>
 *       from:      the route the guide is opened from ('characters/<id>' or 'combat'), for the spell links' way back
 *       fromLabel: the name shown on that way back (defaults to the character's name)
 *   FogPartyGuide.load() -> Promise<boolean>   loads the guide's scripts once (they come with the Party route already)
 *
 * The guide is worked out from the character shared with the campaign (FogCampaignParty.summarize) by
 * FogGuideView.renderTurn, the same view as the character sheet.
 */
(function (global) {
  'use strict';

  var UI = function () { return global.FogCampaignUI; };
  var P = function () { return global.FogCampaignParty; };
  function esc(s) { return UI().esc(s); }

  var GUIDE_SCRIPTS = ['character-engine/data/srd-5.2.1-glossary.js', 'character-engine/character-guide.js', 'Dashboard/characters/guide-view.js'];
  var guideReady = null;
  function load() {
    if (global.FogGuideView && global.FogGuideView.renderTurn && global.FogCharacterGuide) return Promise.resolve(true);
    if (!guideReady) {
      guideReady = global.FogCampaignRouter && global.FogCampaignRouter.loadScripts
        ? Promise.resolve(global.FogCampaignRouter.loadScripts(GUIDE_SCRIPTS)).then(function () { return !!(global.FogGuideView && global.FogGuideView.renderTurn); }, function () { guideReady = null; return false; })
        : Promise.resolve(false);
    }
    return guideReady;
  }

  /** Link to a spell's full page in the Bestiary (same tab, "← Back to <from>" there). */
  function spellHref(from, label) {
    if (!global.FogNav || !global.FogCampaignRouter) return null;
    return function (id) { return global.FogNav.link(global.FogCampaignRouter.hrefFor('bestiary', ['spell', id]), label, { from: from }); };
  }

  function detailHtml(m, s, from, fromLabel) {
    var ed = esc(global.FogEditions ? global.FogEditions.short(global.FogEditions.ofCharacter(m.character)) : '5e 2024');
    var guide = global.FogGuideView.renderTurn(s.doc, s.derived, { spellHref: spellHref(from, fromLabel || m.characterName), footnote: 'Worked out from the character shared with the campaign, with the ' + ed + ' rules.' });
    return '<div class="cw-detail"><header class="tg-head"><h2 class="cw-dialog-title">' + esc(m.characterName) + '</h2><p class="cw-muted">' + esc(s.line) + ' · played by ' + esc(m.displayName) + (m.isMe ? ' · you' : '') + '</p></header>' + guide + '</div>';
  }

  async function open(ctx, userId, opts) {
    opts = opts || {};
    var c = ctx.campaign;
    var member = (c.roster || []).find(function (m) { return m.userId === userId; });
    if (!member) return { ok: false, message: 'That player isn\'t in this campaign any more.' };
    if (!member.character) return { ok: false, message: member.displayName + ' hasn\'t chosen a character for this campaign yet.' };
    var s = P().summarize(member.character, c);
    if (!s || !s.derived) return { ok: false, message: 'This character couldn\'t be read by the rules engine.' };
    if (!(await load())) return { ok: false, message: 'The character guide couldn\'t be loaded, so check your connection and try again.' };
    var from = opts.from || ('characters/' + encodeURIComponent(member.userId));
    var offTurn = function () {};
    var sheetId = member.isMe && P().localSheetId ? P().localSheetId(member.character) : null;
    var d = UI().dialog('<div class="cw-dialog-body cw-turn-dialog">' + detailHtml(member, s, from, opts.fromLabel) + '<div class="cw-dialog-actions">' +
      (sheetId ? '<a class="btn btn-secondary btn-sm" href="' + esc(ctx.dashboardUrl('#characters/' + sheetId)) + '">Full character sheet</a>' : '') +
      '<button type="button" class="btn btn-secondary btn-sm" data-dialog-close>Close</button></div></div>', { label: member.characterName, onClose: function () { offTurn(); } });
    d.el.classList.add('cw-dialog-turn');
    offTurn = global.FogGuideView.bindTurn(d.el.querySelector('[data-turn-guide]'));
    var firstTab = d.el.querySelector('.tg-tab.is-active');
    if (firstTab) firstTab.focus();
    // following a spell link leaves the page: close the dialog first (the way back returns to where it was opened)
    d.el.addEventListener('click', function (ev) { if (ev.target.closest('a.tg-link')) d.close(); });
    return { ok: true, dialog: d };
  }

  global.FogPartyGuide = { open: open, load: load };
})(window);
