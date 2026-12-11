/**
 * Fog of the Dragon — the public library (Pages/library.html).
 *
 * Monsters and Spells: the Dashboard's own browser (Pages/Dashboard/bestiary-spells.html with FogPageInits.compendium),
 * shown without sign-in. Signed-out visitors have no homebrew, so the "My homebrew" source filter is removed here.
 * Rules glossary: FogRules.glossary (SRD 5.2.1, verbatim), searchable.
 * The section is in the address: #monsters, #spells or #glossary (Back and shared links work).
 */
(function (global) {
  'use strict';

  var TAB_KEY = 'fog_cmp_tab'; // the compendium page remembers its tab here (JS/Dashboard/compendium/compendium-page.js)
  var host = document.getElementById('lib-compendium');
  var glossary = document.getElementById('lib-glossary');
  var mounted = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  function section() {
    var h = (global.location.hash || '').replace(/^#/, '');
    return h === 'spells' || h === 'glossary' ? h : 'monsters';
  }

  function mountCompendium() {
    if (mounted) return mounted;
    mounted = fetch('Dashboard/bestiary-spells.html', { cache: 'no-cache' })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.text(); })
      .then(function (html) {
        host.innerHTML = html.replace(/<body[\s\S]*$/i, '').replace(/<!--[\s\S]*?-->/g, '');
        var sub = host.querySelector('.page-subtitle');
        if (sub) sub.textContent = 'Every monster and spell from the D&D 2024 rules (System Reference Document 5.2.1). Search, filter and open the full stat block or spell text.';
        host.querySelectorAll('option[value="homebrew"]').forEach(function (o) { o.remove(); });
        if (!global.FogPageInits || !global.FogPageInits.compendium) throw new Error('The library code did not load.');
        global.FogPageInits.compendium(host, {});
      })
      .catch(function (e) {
        host.innerHTML = '<div class="dashboard-fragment"><div class="page-error-panel"><h2>Couldn’t load the library</h2><p>' + esc(e.message) +
          '. Check your connection and try again.</p><button type="button" class="btn btn-secondary" data-lib-retry>Try again</button></div></div>';
        mounted = null;
      });
    return mounted;
  }

  host.addEventListener('click', function (e) {
    if (e.target.closest('[data-lib-retry]')) show();
  });

  // ---- rules glossary ----
  var terms = null;
  function drawGlossary() {
    var G = global.FogRules && global.FogRules.glossary;
    var list = document.getElementById('lib-glossary-list');
    if (!G) { list.innerHTML = '<p>The glossary did not load.</p>'; return; }
    if (!terms) terms = Object.keys(G).map(function (k) { return G[k]; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var q = document.getElementById('lib-glossary-q').value.trim().toLowerCase();
    // matches in the term's name first (exact, then starting with the search, then containing it), then matches in the text
    function rank(t) {
      var n = t.name.toLowerCase();
      if (n === q) return 0;
      if (n.indexOf(q) === 0) return 1;
      if (n.indexOf(q) >= 0 || (t.tag || '').toLowerCase().indexOf(q) >= 0) return 2;
      return t.text.toLowerCase().indexOf(q) >= 0 ? 3 : -1;
    }
    var shown = !q ? terms : terms.filter(function (t) { return rank(t) >= 0; }).sort(function (a, b) { return rank(a) - rank(b) || a.name.localeCompare(b.name); });
    document.getElementById('lib-glossary-count').textContent = shown.length + (shown.length === 1 ? ' term' : ' terms');
    list.innerHTML = shown.map(function (t) {
      // the SRD text marks emphasis with _underscores_
      var text = esc(t.text).replace(/_([^_]+)_/g, '<em>$1</em>');
      return '<div class="lib-term"><dt>' + esc(t.name) + (t.tag ? ' <span class="lib-tag">' + esc(t.tag) + '</span>' : '') + '</dt><dd>' + text + '</dd></div>';
    }).join('') || '<p class="lib-empty">No term matches “' + esc(q) + '”.</p>';
    var meta = global.FogRules.meta;
    document.getElementById('lib-glossary-attrib').textContent = meta && meta.attribution ? meta.attribution : '';
  }
  document.getElementById('lib-glossary-q').addEventListener('input', drawGlossary);

  function show() {
    var s = section();
    document.querySelectorAll('[data-lib]').forEach(function (a) {
      if (a.getAttribute('data-lib') === s) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (s === 'glossary') {
      host.hidden = true;
      glossary.hidden = false;
      drawGlossary();
      return;
    }
    glossary.hidden = true;
    host.hidden = false;
    try { global.sessionStorage.setItem(TAB_KEY, s); } catch (e) { /* preference only */ }
    if (mounted) {
      // already open: switch the compendium's own tab
      var tab = host.querySelector('[data-cmp-tab="' + s + '"]');
      if (tab && tab.getAttribute('aria-selected') !== 'true') tab.click();
    } else {
      mountCompendium();
    }
  }

  // keep the address in step when the visitor uses the compendium's own tabs
  host.addEventListener('click', function (e) {
    var tab = e.target.closest('[data-cmp-tab]');
    if (tab && section() !== tab.getAttribute('data-cmp-tab')) history.replaceState(null, '', '#' + tab.getAttribute('data-cmp-tab'));
    if (tab) document.querySelectorAll('[data-lib]').forEach(function (a) {
      if (a.getAttribute('data-lib') === tab.getAttribute('data-cmp-tab')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  });

  global.addEventListener('hashchange', show);
  show();
})(window);
