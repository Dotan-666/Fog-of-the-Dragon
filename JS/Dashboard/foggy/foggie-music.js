/**
 * Music → "Plan with Foggie": choose one of your adventures and the session (a chapter, or the whole adventure). Foggie
 * reads it on the server and suggests music, ambience and sound effects from THIS music library only (FogFoggy.musicPlan
 * sends the catalog and drops any track that isn't in it). The suggestions become a track list you can preview, trim and
 * name; "Create playlist" makes it through the music store (FogMusicStore.createPlaylist / addToPlaylist).
 *
 * The server plans music from an adventure's chapters and scenes, so the "session" is a chapter of an adventure.
 *
 *   FogFoggie.music(root, { navigate, onCreated(playlistId) }) → panel (see foggie-panel.js)
 */
(function (global) {
  'use strict';

  var F = function () { return global.FogFoggy; };
  var Cat = function () { return global.FogAudioCatalog; };
  var KIND_LABEL = { music: 'Music', ambience: 'Ambience', sfx: 'Sound effect' };
  var WHEN_LABEL = { start: 'Starts', change: 'Changes to', sfx: 'Sound effect', stop: 'Stop' };

  function mount(root, opts) {
    opts = opts || {};
    var FP = global.FogFoggie;
    var esc = FP.esc;
    var adventures = null, advId = '', chapterId = '', adventure = null;
    var tracks = [], dropped = 0, silent = 0, name = '', created = null, view = 'brief';
    var p;

    async function loadAdventures() {
      if (!global.FogAdventureStore) { adventures = []; return; }
      var r = await global.FogAdventureStore.list();
      adventures = r.ok ? r.adventures.filter(function (a) { return a.status !== 'archived'; }) : [];
      if (!r.ok) p.alert(r.message);
    }
    async function loadAdventure(id) {
      adventure = null; chapterId = '';
      if (!id) return;
      var r = await global.FogAdventureStore.get(id);
      if (r.ok) adventure = r.adventure; else p.alert(r.message);
    }

    async function drawBrief() {
      view = 'brief';
      if (!adventures) {
        p.work.innerHTML = '<p class="foggie-wait"><span class="foggie-spin" aria-hidden="true"></span> Loading your adventures…</p>';
        p.foot('');
        await loadAdventures();
        if (!advId && adventures.length) { advId = adventures[0].id; await loadAdventure(advId); }
      }
      if (!adventures.length) {
        p.work.innerHTML = '<div class="foggie-empty"><p class="foggie-empty-title">Foggie plans music from an adventure.</p>' +
          '<p>Write an adventure with a few chapters first; Foggie then picks music, ambience and sound effects for each scene from this library.</p></div>';
        p.foot('<button type="button" class="btn btn-secondary" data-fm="adventures">Go to Adventures</button>');
        return;
      }
      var chapters = adventure ? adventure.content.chapters : [];
      p.work.innerHTML =
        '<form class="foggie-mu-brief" novalidate>' +
          '<label class="foggie-field"><span>Adventure</span><select class="form-control-dark" name="adv">' +
            adventures.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === advId ? ' selected' : '') + '>' + esc(a.title) + '</option>'; }).join('') + '</select></label>' +
          '<fieldset class="foggie-field"><legend>Session</legend>' +
          (chapters.length ? '<div class="foggie-mu-sessions">' +
            '<label class="foggie-mu-session"><input type="radio" name="ch" value=""' + (!chapterId ? ' checked' : '') + '><span><strong>Whole adventure</strong><small>' + chapters.length + ' chapter' + (chapters.length === 1 ? '' : 's') + '</small></span></label>' +
            chapters.map(function (c, i) {
              return '<label class="foggie-mu-session"><input type="radio" name="ch" value="' + esc(c.id) + '"' + (c.id === chapterId ? ' checked' : '') + '><span><strong>' + esc(c.title) + '</strong><small>Chapter ' + (i + 1) + ' · ' + c.sections.length + ' scene' + (c.sections.length === 1 ? '' : 's') + '</small></span></label>';
            }).join('') + '</div>'
            : '<p class="foggie-fine">' + (adventure ? 'This adventure has no chapters yet. Foggie needs its chapters and scenes to plan the music.' : 'Loading the chapters…') + '</p>') +
          '</fieldset>' +
          '<p class="foggie-fine">Foggie only suggests tracks that are in your music library. You can preview, remove and rename before the playlist is made.</p>' +
        '</form>';
      p.foot('<button type="button" class="btn btn-primary" data-fm="plan"' + (chapters.length ? '' : ' disabled') + '>Plan the music</button>');
    }

    function placeOf(cue) {
      var out = null;
      (adventure ? adventure.content.chapters : []).forEach(function (c) {
        if (cue.chapterId === c.id) out = out || { chapter: c, section: null };
        c.sections.forEach(function (s) { if (cue.sectionId === s.id) out = { chapter: c, section: s }; });
      });
      return out;
    }
    /** Cues → one row per track (in the order Foggie gave them), keeping the moments each track is for. */
    function toTracks(cues) {
      var byRef = {}, list = [];
      silent = 0;
      cues.forEach(function (c) {
        var where = placeOf(c);
        if (chapterId && where && where.chapter.id !== chapterId) return; // another session
        if (!c.ref) { silent++; return; }
        var t = Cat().get(c.ref.slice(4));
        if (!t) return;
        var row = byRef[c.ref];
        if (!row) { row = byRef[c.ref] = { ref: c.ref, name: t.name, kind: t.kind, category: t.category, moments: [], keep: true }; list.push(row); }
        row.moments.push({ text: c.moment, when: c.when, where: where ? (where.section ? where.section.title : where.chapter.title) : '' });
      });
      return list;
    }

    function drawPlan() {
      view = 'plan';
      var kept = tracks.filter(function (t) { return t.keep; }).length;
      p.work.innerHTML =
        '<div class="foggie-mu-result">' +
          '<label class="foggie-field"><span>Playlist name</span><input type="text" class="form-control-dark" name="plname" maxlength="60" value="' + esc(name) + '"></label>' +
          (tracks.length ? '<p class="foggie-kicker">' + tracks.length + ' track' + (tracks.length === 1 ? '' : 's') + ' from your library · ' + kept + ' in the playlist</p>' +
          '<ol class="foggie-cues">' + tracks.map(function (t, i) {
            var cat = Cat().categoryLabel ? Cat().categoryLabel(t.category) : t.category;
            return '<li class="foggie-cue' + (t.keep ? '' : ' is-out') + '">' +
              '<button type="button" class="music-play" data-fm="play" data-i="' + i + '" aria-label="Preview ' + esc(t.name) + '">▶</button>' +
              '<span class="foggie-cue-text"><strong>' + esc(t.name) + '</strong><small>' + esc((KIND_LABEL[t.kind] || t.kind) + ' · ' + cat) + '</small>' +
              '<span class="foggie-cue-moments">' + t.moments.map(function (m) { return '<span>' + esc((WHEN_LABEL[m.when] ? WHEN_LABEL[m.when] + ': ' : '') + m.text + (m.where ? ' (' + m.where + ')' : '')) + '</span>'; }).join('') + '</span></span>' +
              '<label class="foggie-cue-keep"><input type="checkbox" data-fm-keep="' + i + '"' + (t.keep ? ' checked' : '') + '><span>Keep</span></label></li>';
          }).join('') + '</ol>'
          : '<div class="foggie-empty"><p class="foggie-empty-title">No tracks for this session.</p><p>Foggie didn\'t find music in your library for ' + (chapterId ? 'this chapter' : 'this adventure') + '. Try again, or choose another session.</p></div>') +
          (dropped || silent ? '<p class="foggie-fine">' + [dropped ? dropped + ' suggestion' + (dropped === 1 ? '' : 's') + ' named tracks that aren\'t in your library and ' + (dropped === 1 ? 'was' : 'were') + ' left out.' : '', silent ? (silent === 1 ? '1 moment is a "stop the music" cue, which isn\'t a track.' : silent + ' moments are "stop the music" cues, which aren\'t tracks.') : ''].filter(Boolean).join(' ') + '</p>' : '') +
        '</div>';
      p.foot('<button type="button" class="btn btn-ghost" data-fm="brief">Back</button>' +
        '<span class="foggie-foot-end"><button type="button" class="btn btn-secondary" data-fm="again">Try again</button>' +
        '<button type="button" class="btn btn-primary" data-fm="create"' + (kept ? '' : ' disabled') + '>Create playlist</button></span>');
      p.scrollTop();
    }
    function drawCreated() {
      view = 'created';
      p.work.innerHTML = '<div class="foggie-done" role="status"><p class="foggie-kicker">Playlist created</p><h3 class="foggie-done-title">' + esc(created.name) + '</h3>' +
        '<p>' + created.count + ' track' + (created.count === 1 ? '' : 's') + ' are in Playlists &amp; Scenes, ready to play here or from the campaign page during the session.</p></div>';
      p.foot('<button type="button" class="btn btn-secondary" data-fm="new">Plan another</button>' +
        '<button type="button" class="btn btn-primary" data-fm="open">Open the playlist</button>');
    }

    async function plan() {
      p.alert(null); p.note(null);
      p.busy('Foggie is reading the adventure and choosing music…');
      var r = await F().musicPlan({ scope: 'dashboard', adventureId: advId });
      if (!r.ok) { p.fail(r); return; }
      p.busy(null);
      dropped = r.dropped || 0;
      tracks = toTracks(r.cues || []);
      var ch = chapterId && adventure ? adventure.content.chapters.filter(function (c) { return c.id === chapterId; })[0] : null;
      name = ((adventure ? adventure.title : 'Adventure') + (ch ? ' · ' + ch.title : '')).slice(0, 60);
      drawPlan();
      p.note(p.remaining(r.remainingToday));
    }
    function create() {
      var S = global.FogMusicStore;
      var field = p.work.querySelector('[name=plname]');
      name = field ? field.value.trim() : name;
      if (!name) { p.alert('Give the playlist a name.'); if (field) field.focus(); return; }
      var refs = tracks.filter(function (t) { return t.keep; }).map(function (t) { return t.ref; });
      if (!S) { p.alert('Playlists aren\'t available here.'); return; }
      var made = S.createPlaylist(name);
      if (!made.ok) { p.alert(made.message); return; }
      for (var i = 0; i < refs.length; i++) {
        var add = S.addToPlaylist(made.playlist.id, refs[i]);
        if (!add.ok) { p.alert('The playlist was created, but not every track could be added: ' + add.message); break; }
      }
      created = { id: made.playlist.id, name: made.playlist.name, count: (S.getPlaylist(made.playlist.id) || { items: refs }).items.length };
      p.alert(null); p.note(null);
      drawCreated();
    }

    async function onClick(e) {
      var b = e.target.closest('[data-fm]');
      if (!b || !p.el.contains(b) || b.disabled) return;
      var a = b.getAttribute('data-fm');
      if (a === 'plan' || a === 'again') plan();
      else if (a === 'create') create();
      else if (a === 'brief') { p.alert(null); p.note(null); drawBrief(); }
      else if (a === 'new') { tracks = []; created = null; p.alert(null); p.note(null); drawBrief(); }
      else if (a === 'play') { var t = tracks[Number(b.getAttribute('data-i'))]; var P = global.FogMusicPlayer; if (t && P) (t.kind === 'sfx' && P.playEffect ? P.playEffect(t.ref) : P.play(t.ref)); }
      else if (a === 'open') { var id = created && created.id; p.close(); if (id && opts.onCreated) opts.onCreated(id); }
      else if (a === 'adventures') { p.close(); if (opts.navigate) opts.navigate('#adventures'); }
    }
    async function onChange(e) {
      var t = e.target;
      if (t.name === 'adv') { advId = t.value; p.alert(null); adventure = null; drawBrief(); await loadAdventure(advId); if (view === 'brief') drawBrief(); }
      else if (t.name === 'ch') chapterId = t.value;
      else if (t.hasAttribute('data-fm-keep')) {
        tracks[Number(t.getAttribute('data-fm-keep'))].keep = t.checked;
        var f = p.work.querySelector('[name=plname]'); if (f) name = f.value;
        drawPlan();
        var again = p.work.querySelector('[data-fm-keep="' + t.getAttribute('data-fm-keep') + '"]'); if (again) again.focus();
      }
    }

    p = FP.panel({
      root: root, variant: 'music', navigate: opts.navigate,
      eyebrow: 'Foggie · music planning', title: 'Plan with Foggie',
      lead: 'Choose an adventure and a session. Foggie suggests music, ambience and sound effects from your library, and you shape them into a playlist.',
      ready: function () { drawBrief(); },
    });
    p.el.addEventListener('click', onClick);
    p.el.addEventListener('change', onChange);
    p.el.addEventListener('submit', function (e) { e.preventDefault(); });
    return p;
  }

  global.FogFoggie = global.FogFoggie || {};
  global.FogFoggie.music = mount;
})(window);
