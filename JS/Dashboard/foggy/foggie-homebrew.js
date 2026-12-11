/**
 * Homebrew → "Make with Foggie": pick a kind (monster, NPC, spell or magic item: the kinds the server can make), describe
 * it and set its challenge rating, spell level or rarity. Foggie's draft is shown as the same stat block or spell card the
 * Homebrew editor previews (FogCompendiumRender.homebrew). Nothing is in Homebrew until "Save to Homebrew", which uses
 * the studio's save path (FogFoggy.saveToHomebrew → FogHomebrewModel validation → FogHomebrewStore).
 *
 *   FogFoggie.homebrew(root, { navigate, onSaved(entryId) }) → panel (see foggie-panel.js)
 */
(function (global) {
  'use strict';

  var F = function () { return global.FogFoggy; };
  var HM = function () { return global.FogHomebrewModel; };
  var KINDS = ['monster', 'npc', 'spell', 'magic-item'];
  var PLACEHOLDER = {
    monster: 'A swarm of drowned crabs that nests in shipwrecks and pulls swimmers under…',
    npc: 'A nervous lighthouse keeper who knows more than she says…',
    spell: 'A cantrip that lets a bard throw their voice into an object…',
    'magic-item': 'A compass that points to what its holder fears most…',
  };

  function mount(root, opts) {
    opts = opts || {};
    var FP = global.FogFoggie;
    var esc = FP.esc;
    var req = { kind: 'monster', text: '', rank: '' };
    var draft = null, saved = null, view = 'brief';
    var p;

    function rankField() {
      var M = HM(), k = req.kind;
      if (k === 'monster' || k === 'npc') {
        return '<label class="foggie-field foggie-rank"><span>Challenge rating</span><select class="form-control-dark" name="rank"><option value="">' + (k === 'npc' ? 'Not a fighter / any' : 'Any') + '</option>' +
          M.CR_LIST.map(function (c) { return '<option value="' + esc(c) + '"' + (c === req.rank ? ' selected' : '') + '>CR ' + esc(c) + '</option>'; }).join('') + '</select></label>';
      }
      if (k === 'spell') {
        return '<label class="foggie-field foggie-rank"><span>Spell level</span><select class="form-control-dark" name="rank"><option value="">Any</option>' +
          Array.from({ length: 10 }, function (_, i) { var v = String(i); return '<option value="' + v + '"' + (v === req.rank ? ' selected' : '') + '>' + (i ? 'Level ' + i : 'Cantrip') + '</option>'; }).join('') + '</select></label>';
      }
      return '<label class="foggie-field foggie-rank"><span>Rarity</span><select class="form-control-dark" name="rank"><option value="">Any</option>' +
        M.RARITIES.map(function (r) { return '<option' + (r === req.rank ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select></label>';
    }
    function drawBrief() {
      view = 'brief';
      var M = HM();
      p.work.innerHTML =
        '<form class="foggie-hb-brief" novalidate>' +
          '<fieldset class="foggie-field"><legend>What should Foggie make?</legend><div class="foggie-hb-kinds">' +
          KINDS.map(function (k) {
            var K = M.KINDS[k];
            return '<button type="button" class="hb-kind-tile" data-fh-kind="' + k + '" aria-pressed="' + (k === req.kind) + '">' +
              '<img class="hb-kind-icon" src="' + esc(M.artUrl(k)) + '" alt="" width="40" height="40"><strong>' + esc(K.label) + '</strong><span>' + esc(K.hint) + '</span></button>';
          }).join('') + '</div></fieldset>' +
          '<label class="foggie-field"><span>Describe it</span><textarea class="form-control-dark" name="text" rows="4" maxlength="2000" placeholder="' + esc(PLACEHOLDER[req.kind]) + '">' + esc(req.text) + '</textarea>' +
          '<small>Foggie writes it in the 2024 rules format as homebrew, not as an official rules entry.</small></label>' +
          rankField() +
        '</form>';
      p.foot('<button type="button" class="btn btn-primary" data-fh="make">Make the ' + esc(M.KINDS[req.kind].label.toLowerCase()) + '</button>');
    }
    function readBrief() {
      var f = p.work.querySelector('.foggie-hb-brief');
      if (!f) return;
      req.text = f.text.value;
      req.rank = f.rank.value;
    }
    function message() {
      var extra = !req.rank ? '' : req.kind === 'spell' ? (req.rank === '0' ? ' It is a cantrip.' : ' Spell level ' + req.rank + '.')
        : req.kind === 'magic-item' ? ' Rarity: ' + req.rank + '.' : ' Challenge rating ' + req.rank + '.';
      return req.text.trim() + extra;
    }

    function entryOf(d) {
      var hb = d && d.body && d.body.homebrew;
      return hb ? HM().normalize({ kind: hb.kind, name: hb.name, summary: hb.summary, data: hb.data }) : null;
    }
    function drawDraft() {
      view = 'draft';
      var e = entryOf(draft);
      var K = HM().KINDS[e.kind];
      p.work.innerHTML =
        '<div class="foggie-hb-result">' +
          '<p class="foggie-kicker"><img src="' + esc(HM().artUrl(e.kind)) + '" alt="" width="20" height="20"> ' + esc(K.label) + ' draft · not saved yet</p>' +
          '<div class="compendium-page foggie-hb-block"><article class="cmp-detail" aria-label="Preview of ' + esc(e.name) + '">' + global.FogCompendiumRender.homebrew(e) + '</article></div>' +
          (draft.body.dmNotes ? '<details class="foggie-hb-secrets"><summary>Secrets for the Dungeon Master</summary>' + FP.para(draft.body.dmNotes) + '</details>' : '') +
          '<p class="foggie-fine">Saving adds it to your Homebrew, where you can change anything in the editor. Your monsters and spells also appear in Monsters &amp; Spells.</p>' +
        '</div>';
      p.foot('<button type="button" class="btn btn-ghost" data-fh="brief">Change the request</button>' +
        '<span class="foggie-foot-end"><button type="button" class="btn btn-secondary" data-fh="again">Try again</button>' +
        '<button type="button" class="btn btn-primary" data-fh="save">Save to Homebrew</button></span>');
      p.scrollTop();
    }
    function drawSaved() {
      view = 'saved';
      p.work.innerHTML = '<div class="foggie-done" role="status"><p class="foggie-kicker">Saved to Homebrew</p><h3 class="foggie-done-title">' + esc(saved.name) + '</h3>' +
        '<p>It is in your Homebrew now. Open it in the editor to fine-tune the numbers, add a picture or change the text.</p></div>';
      p.foot('<button type="button" class="btn btn-secondary" data-fh="new">Make another</button>' +
        '<button type="button" class="btn btn-primary" data-fh="open">Open in the editor</button>');
    }

    async function make() {
      readBrief();
      var invalid = req.text.trim().length < 3 ? 'Describe what you want (at least a few words).' : null;
      if (invalid) { p.alert(invalid); var t = p.work.querySelector('textarea'); if (t) t.focus(); return; }
      p.alert(null); p.note(null);
      p.busy('Foggie is writing your ' + HM().KINDS[req.kind].label.toLowerCase() + '…');
      var r = await F().generateEntity({ scope: 'dashboard', kind: req.kind, message: message() });
      if (!r.ok) { p.fail(r); return; }
      p.busy(null);
      var row = (r.drafts || [])[0];
      var d = row ? F().fromRow(row) : null;
      if (!d || !entryOf(d)) { p.alert('Foggie answered without a draft. Try again.'); return; }
      draft = d;
      drawDraft();
      p.note(p.remaining(r.remainingToday));
    }
    async function save() {
      p.alert(null);
      p.busy('Saving to your Homebrew…');
      var r = await F().saveToHomebrew(draft.body.homebrew, draft.id);
      p.busy(null);
      if (!r.ok) { p.alert(r.message || 'It couldn\'t be saved.'); return; }
      saved = { id: r.id, name: entryOf(draft).name };
      p.note(null);
      drawSaved();
      if (opts.onSaved) opts.onSaved(r.id);
    }

    function onClick(e) {
      var k = e.target.closest('[data-fh-kind]');
      if (k && p.el.contains(k)) {
        readBrief();
        if (req.kind !== k.getAttribute('data-fh-kind')) { req.kind = k.getAttribute('data-fh-kind'); req.rank = ''; }
        drawBrief();
        var again = p.work.querySelector('[data-fh-kind="' + req.kind + '"]');
        if (again) again.focus();
        return;
      }
      var b = e.target.closest('[data-fh]');
      if (!b || !p.el.contains(b)) return;
      var a = b.getAttribute('data-fh');
      if (a === 'make' || a === 'again') make();
      else if (a === 'save') save();
      else if (a === 'brief') { p.alert(null); p.note(null); drawBrief(); p.work.querySelector('textarea').focus(); }
      else if (a === 'new') { req.text = ''; req.rank = ''; draft = null; saved = null; p.alert(null); p.note(null); drawBrief(); p.work.querySelector('textarea').focus(); }
      else if (a === 'open') { var id = saved && saved.id; p.close(); if (id && opts.navigate) opts.navigate('#grimoire/' + encodeURIComponent(id)); }
    }

    p = FP.panel({
      root: root, variant: 'homebrew', navigate: opts.navigate,
      eyebrow: 'Foggie · homebrew', title: 'Make with Foggie',
      lead: 'Describe a creature, character, spell or item. Foggie drafts a full stat block or spell card for you to review before it goes into your Homebrew.',
      ready: function () { drawBrief(); },
    });
    p.el.addEventListener('click', onClick);
    p.el.addEventListener('submit', function (e) { e.preventDefault(); });
    p.el.addEventListener('input', function () { if (view === 'brief') readBrief(); });
    return p;
  }

  global.FogFoggie = global.FogFoggie || {};
  global.FogFoggie.homebrew = mount;
})(window);
