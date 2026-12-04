/**
 * Adventures → "Write with Foggie": a premise and a few options (party levels, length, tone) become an outline of
 * chapters and planned sections. Nothing is saved until "Create this adventure", which makes a NEW draft adventure
 * through the studio's save path (FogFoggy.saveAdventureDraft → FogAdventureStore). "Try again" asks for another outline.
 *
 *   FogFoggie.adventures(root, { navigate, onCreated(adventureId) }) → panel (see foggie-panel.js)
 */
(function (global) {
  'use strict';

  var F = function () { return global.FogFoggy; };
  var LENGTHS = [
    ['one-shot', 'One-shot', 'a one-shot: a single session of about four hours'],
    ['short', '2–3 sessions', 'a short adventure of two or three sessions'],
    ['arc', '4–6 sessions', 'a longer arc of four to six sessions'],
  ];
  var ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  var KIND_LABEL = { scene: 'Scene', npc: 'NPC', location: 'Location', encounter: 'Encounter', item: 'Item', handout: 'Handout', note: 'Note' };

  function mount(root, opts) {
    opts = opts || {};
    var FP = global.FogFoggie;
    var esc = FP.esc;
    var brief = { premise: '', levelMin: '', levelMax: '', length: 'one-shot', tone: '' };
    var outline = null, threadId = null, created = null, view = 'brief';
    var p;

    function levelOptions(sel, none) {
      return '<option value="">' + none + '</option>' + Array.from({ length: 20 }, function (_, i) { var v = String(i + 1); return '<option value="' + v + '"' + (v === sel ? ' selected' : '') + '>' + v + '</option>'; }).join('');
    }
    function drawBrief() {
      view = 'brief';
      p.work.innerHTML =
        '<form class="foggie-adv-brief" novalidate>' +
          '<label class="foggie-field"><span>Premise</span>' +
          '<textarea class="form-control-dark" name="premise" rows="5" maxlength="2000" placeholder="A drowned village, a bell that rings by itself, a mayor who lies…">' + esc(brief.premise) + '</textarea>' +
          '<small>The heart of the story in a few sentences. Foggie proposes chapters and scenes; you decide whether to keep them.</small></label>' +
          '<div class="foggie-adv-opts">' +
            '<fieldset class="foggie-field foggie-levels"><legend>Party level</legend><span class="foggie-pair">' +
              '<select class="form-control-dark" name="levelMin" aria-label="Lowest party level">' + levelOptions(brief.levelMin, 'Any') + '</select><span aria-hidden="true">to</span>' +
              '<select class="form-control-dark" name="levelMax" aria-label="Highest party level">' + levelOptions(brief.levelMax, 'Any') + '</select></span></fieldset>' +
            '<label class="foggie-field"><span>Tone</span><select class="form-control-dark" name="tone">' + F().TONES.map(function (t) { return '<option value="' + esc(t[0]) + '"' + (t[0] === brief.tone ? ' selected' : '') + '>' + esc(t[1]) + '</option>'; }).join('') + '</select></label>' +
          '</div>' +
          '<fieldset class="foggie-field"><legend>Length</legend><div class="foggie-seg">' +
            LENGTHS.map(function (l) { return '<label class="foggie-seg-opt"><input type="radio" name="length" value="' + l[0] + '"' + (l[0] === brief.length ? ' checked' : '') + '><span>' + esc(l[1]) + '</span></label>'; }).join('') +
          '</div></fieldset>' +
        '</form>';
      p.foot('<button type="button" class="btn btn-primary" data-fa="outline">Draft the outline</button>');
    }
    function readBrief() {
      var f = p.work.querySelector('.foggie-adv-brief');
      if (!f) return;
      brief.premise = f.premise.value;
      brief.levelMin = f.levelMin.value;
      brief.levelMax = f.levelMax.value;
      brief.tone = f.tone.value;
      var r = f.querySelector('input[name=length]:checked');
      brief.length = r ? r.value : brief.length;
    }
    /** The options travel as plain text alongside the premise (the server's outline step reads both). */
    function answers() {
      var lo = Number(brief.levelMin) || null, hi = Number(brief.levelMax) || null;
      if (lo && hi && hi < lo) { var t = lo; lo = hi; hi = t; }
      var len = LENGTHS.filter(function (l) { return l[0] === brief.length; })[0];
      var tone = F().TONES.filter(function (t) { return t[0] === brief.tone && t[0]; })[0];
      return ['Party level: ' + (lo || hi ? (lo || hi) + (hi && hi !== lo ? '–' + hi : '') : 'any') + '.',
        'Length: ' + (len ? len[2] : 'any') + '.', tone ? 'Tone: ' + tone[1].toLowerCase() + '.' : ''].filter(Boolean).join('\n');
    }

    function drawOutline() {
      view = 'outline';
      var o = outline;
      var lv = o.levelMin ? 'Levels ' + o.levelMin + (o.levelMax && o.levelMax !== o.levelMin ? '–' + o.levelMax : '') : '';
      var extras = (o.twists || []).length + (o.sideQuests || []).length + (o.endings || []).length;
      p.work.innerHTML =
        '<article class="foggie-manuscript" aria-label="Outline preview">' +
          '<p class="foggie-kicker">Outline · not saved yet</p>' +
          '<h3 class="foggie-ms-title">' + esc(o.title) + '</h3>' +
          ([o.genre, o.theme, lv, o.chapters.length + ' chapter' + (o.chapters.length === 1 ? '' : 's')].filter(Boolean).length ? '<p class="foggie-ms-meta">' + [o.genre, o.theme, lv, o.chapters.length + ' chapter' + (o.chapters.length === 1 ? '' : 's')].filter(Boolean).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</p>' : '') +
          (o.pitch ? '<div class="foggie-ms-pitch">' + FP.para(o.pitch) + '</div>' : '') +
          '<ol class="foggie-toc">' + o.chapters.map(function (c, i) {
            return '<li class="foggie-toc-ch"><span class="foggie-toc-num" aria-hidden="true">' + (ROMAN[i] || i + 1) + '</span><div class="foggie-toc-body">' +
              '<h4>' + esc(c.title) + '</h4>' + (c.summary ? '<p class="foggie-toc-sum">' + esc(c.summary) + '</p>' : '') +
              ((c.sections || []).length ? '<ul class="foggie-toc-secs">' + c.sections.map(function (s) {
                return '<li><span class="foggie-toc-kind">' + esc(KIND_LABEL[s.kind] || s.kind) + '</span><span class="foggie-toc-sec">' + esc(s.title) + '</span></li>';
              }).join('') + '</ul>' : '') + '</div></li>';
          }).join('') + '</ol>' +
          (extras ? '<details class="foggie-ms-extra"><summary>Twists, side quests and endings (' + extras + ')</summary>' +
            [['Twists', o.twists], ['Side quests', o.sideQuests], ['Endings', o.endings]].filter(function (g) { return g[1] && g[1].length; }).map(function (g) {
              return '<p class="foggie-ms-extra-h">' + g[0] + '</p><ul>' + g[1].map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
            }).join('') + '</details>' : '') +
          '<p class="foggie-fine">Creating it makes a new draft adventure with these chapters; each planned section starts with its summary, ready for you to write. Twists and endings stay here as ideas.</p>' +
        '</article>';
      p.foot('<button type="button" class="btn btn-ghost" data-fa="brief">Edit the premise</button>' +
        '<span class="foggie-foot-end"><button type="button" class="btn btn-secondary" data-fa="again">Try again</button>' +
        '<button type="button" class="btn btn-primary" data-fa="create">Create this adventure</button></span>');
      p.scrollTop();
    }

    function drawCreated() {
      view = 'created';
      p.work.innerHTML = '<div class="foggie-done" role="status"><p class="foggie-kicker">Created</p><h3 class="foggie-ms-title">' + esc(created.title) + '</h3>' +
        '<p>It is in your Adventures as a draft with ' + created.chapters + ' chapter' + (created.chapters === 1 ? '' : 's') + '. Open it to write the scenes, NPCs and encounters.</p></div>';
      p.foot('<button type="button" class="btn btn-secondary" data-fa="new">Write another</button>' +
        '<button type="button" class="btn btn-primary" data-fa="open">Open the adventure</button>');
    }

    async function draft(again) {
      readBrief();
      if (brief.premise.trim().length < 5) { p.alert('Describe the premise in a sentence or two.'); var t = p.work.querySelector('textarea'); if (t) t.focus(); return; }
      p.alert(null); p.note(null);
      p.busy(again ? 'Foggie is trying another outline…' : 'Foggie is outlining the adventure…');
      var r = await F().adventureStep({ scope: 'dashboard', step: 'outline', threadId: threadId, payload: { idea: brief.premise.trim(), answers: answers(), instruction: again ? 'Propose a different outline from the previous one, for the same premise.' : '' } });
      if (!r.ok) { p.fail(r); return; }
      p.busy(null);
      if (r.threadId) threadId = r.threadId;
      var o = r.result;
      if (!o || !Array.isArray(o.chapters) || !o.chapters.length) { p.alert('Foggie answered without an outline. Try again.'); return; }
      outline = o;
      drawOutline();
      p.note(p.remaining(r.remainingToday));
    }

    async function create() {
      var o = outline;
      var lo = Number(brief.levelMin) || null, hi = Number(brief.levelMax) || null;
      var ws = {
        title: o.title, pitch: o.pitch, genre: o.genre, theme: o.theme,
        levelMin: o.levelMin || lo || null, levelMax: o.levelMax || hi || lo || null,
        chapters: o.chapters.map(function (c) {
          return { title: c.title, summary: c.summary, dmNotes: c.dmNotes, sections: (c.sections || []).map(function (s) { return { kind: s.kind, title: s.title, playerText: s.summary || '', dmNotes: '' }; }) };
        }),
      };
      p.alert(null);
      p.busy('Creating the adventure…');
      var res = await F().saveAdventureDraft(ws, null);
      p.busy(null);
      if (!res.ok) { p.alert(res.message || 'The adventure couldn\'t be created.'); return; }
      created = { id: res.adventureId, title: o.title, chapters: res.chapters };
      drawCreated();
      if (opts.onCreated) opts.onCreated(res.adventureId);
    }

    function onClick(e) {
      var b = e.target.closest('[data-fa]');
      if (!b || !p.el.contains(b)) return;
      var a = b.getAttribute('data-fa');
      if (a === 'outline') draft(false);
      else if (a === 'again') draft(true);
      else if (a === 'create') create();
      else if (a === 'brief') { p.alert(null); drawBrief(); p.work.querySelector('textarea').focus(); }
      else if (a === 'new') { brief.premise = ''; outline = null; created = null; threadId = null; p.alert(null); drawBrief(); p.work.querySelector('textarea').focus(); }
      else if (a === 'open') { var id = created && created.id; p.close(); if (id && opts.navigate) opts.navigate('#adventures/' + encodeURIComponent(id)); }
    }
    function onSubmit(e) { e.preventDefault(); }

    p = FP.panel({
      root: root, variant: 'adventures', navigate: opts.navigate,
      eyebrow: 'Foggie · adventure writing', title: 'Write with Foggie',
      lead: 'Start from a premise. Foggie outlines the chapters and scenes; you review the outline before anything is created.',
      ready: function () { drawBrief(); },
    });
    p.el.addEventListener('click', onClick);
    p.el.addEventListener('submit', onSubmit);
    p.el.addEventListener('input', function () { if (view === 'brief') readBrief(); });
    return p;
  }

  global.FogFoggie = global.FogFoggie || {};
  global.FogFoggie.adventures = mount;
})(window);
