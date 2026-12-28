/**
 * Fog of the Dragon — Dashboard hash router (fragment loader)
 *
 * Routes live in routes-config.js. Each route names an HTML fragment (Pages/Dashboard/),
 * page stylesheets (Styles/Dashboard/), scripts to load once (JS/), and a FogPageInits entry.
 * An init receives (container, params) and may return a cleanup function, which runs before
 * the next route loads.
 *
 * Contextual Back (FogNav, JS/fog-nav.js — shared with the Campaign workspace): a hash may carry "?from=<origin>&label=…"
 * (params.query has it). After a page renders, the router either upgrades the page's own ".btn-back" to "← Back to <label>"
 * (when an origin is known) or, on detail pages without one, shows the shared Back bar with the route's fallback.
 */
(function (global) {
  'use strict';

  var FRAGMENT_BASE = 'Dashboard/';
  var STYLE_BASE = '../Styles/Dashboard/';
  var SCRIPT_BASE = '../JS/';
  var activeStyles = Object.create(null); // href -> <link>
  var preloadedStyles = Object.create(null); // href -> <link media="print"> waiting for its route
  var scriptPromises = Object.create(null); // src -> Promise
  var currentRouteKey = null;
  var currentHash = null;
  var currentCleanup = null;
  var loadToken = 0;
  var leavingPage = false; // loads cancelled because the visitor is leaving aren't errors

  global.addEventListener('pagehide', function () { leavingPage = true; });
  global.addEventListener('pageshow', function () { leavingPage = false; });

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function parseHash() {
    var raw = (global.location.hash || '#start').replace(/^#/, '').split('?')[0];
    var parts = raw.split('/').filter(Boolean).map(function (p) { try { return decodeURIComponent(p); } catch (e) { return p; } });
    // #start (and an empty address): where signing in lands: Home (2026-12-24), with Resume Campaign and the shortcuts.
    if (parts.length === 0 || parts[0] === 'start') {
      return { name: 'home', params: {} };
    }
    // #bestiary-spells/homebrew: Monsters & Spells showing only your homebrew (read-only while Homebrew creation is off)
    if (parts[0] === 'bestiary-spells' && parts[1] === 'homebrew') {
      return { name: 'bestiary-spells', params: { src: 'homebrew' } };
    }
    if (parts[0] === 'bestiary-spells' && (parts[1] === 'monster' || parts[1] === 'spell') && parts[2]) {
      return { name: 'bestiary-spells', params: { kind: parts[1], key: parts.slice(2).join('/') } };
    }
    if (parts[0] === 'adventures' && parts[1]) {
      if (parts[2] === 'read') return { name: 'adventure-read', params: { id: parts[1] } };
      return { name: 'adventure-edit', params: { id: parts[1] } };
    }
    if (parts[0] === 'academy') {
      // #academy[/<view>/<id>]: stage/<n>, lesson/<id>, quiz/<id>, practice/<id>
      return { name: 'academy', params: { view: parts[1] || 'home', id: parts[2] || null } };
    }
    if (parts[0] === 'marketplace') {
      // The Marketplace was removed (2026-12-22). Old links and notifications open the page about what is free and what
      // Gold Coins are.
      return { name: 'upgrade', params: {} };
    }
    if (parts[0] === 'foggy' && parts[1]) {
      // #foggy/<tab>: Foggy opened for a task from another page (adventure, make, images, music, chat)
      return { name: 'foggy', params: { tab: parts[1] } };
    }
    if (parts[0] === 'billing' && parts[1] === 'revenue') {
      return { name: 'billing-revenue', params: { revenue: true } };
    }
    if (parts[0] === 'grimoire' && parts[1]) {
      return { name: 'homebrew-edit', params: { id: parts[1] } };
    }
    if (parts[0] === 'join') {
      // #join/<invite code>: an invite link from a Dungeon Master. Campaigns opens with the join step ready (campaigns.js).
      return { name: 'campaigns', params: { join: parts[1] || '' } };
    }
    if (parts[0] === 'campaigns' && parts[1]) {
      return { name: 'campaign-view', params: { id: parts[1] } };
    }
    if (parts[0] === 'characters') {
      if (parts.length === 1) {
        return { name: 'characters', params: {} };
      }
      if (parts[1] === 'new') {
        return { name: 'character-create', params: { draftId: parts[2] || null } };
      }
      var id = parts[1];
      if (parts[2] === 'edit') {
        return { name: 'character-edit', params: { id: id } };
      }
      if (parts[2] === 'levelup') {
        return { name: 'character-levelup', params: { id: id } };
      }
      return { name: 'character-view', params: { id: id } };
    }
    return { name: parts[0], params: {} };
  }

  // ---- contextual Back (FogNav) ----
  var BACK_FALLBACK = [
    [/^characters\/(?!new)[^/]+/, '#characters', 'Characters'],
    [/^adventures\/[^/]+/, '#adventures', 'Adventures'],
    [/^grimoire\/[^/]+/, global.FOD_HOMEBREW_EDITOR ? '#grimoire' : '#bestiary-spells/homebrew', global.FOD_HOMEBREW_EDITOR ? 'Homebrew' : 'Monsters & Spells'],
    [/^campaigns\/[^/]+/, '#campaigns', 'Campaigns'],
    [/^bestiary-spells\/(monster|spell)\//, '#bestiary-spells', 'Monsters & Spells'],
    [/^billing\/revenue/, '#billing', 'Billing'],
  ];
  if (global.FogNav) {
    global.FogNav.configure({
      fallback: function (path) {
        for (var i = 0; i < BACK_FALLBACK.length; i++) if (BACK_FALLBACK[i][0].test(path)) return { hash: BACK_FALLBACK[i][1], label: BACK_FALLBACK[i][2] };
        return null;
      },
    });
  }
  var backBar = null;
  function contextualBack(container) {
    if (!global.FogNav || !container) return;
    if (!backBar || !backBar.isConnected) {
      backBar = document.createElement('nav');
      backBar.className = 'fog-back dash-back';
      backBar.setAttribute('aria-label', 'Return');
      backBar.hidden = true;
      container.parentNode.insertBefore(backBar, container);
    }
    var q = global.FogNav.parse().query;
    var own = container.querySelector('.btn-back');
    if (own && q.from) {
      // The page's own Back button now goes where the visitor came from (the capture listener below runs first).
      own.setAttribute('data-fog-from', q.from);
      var label = '← Back to ' + (q.label || 'where you were');
      var span = own.querySelector('span');
      if (span) span.textContent = label.replace(/^← /, '');
      else {
        Array.prototype.slice.call(own.childNodes).forEach(function (n) { if (n.nodeType === 3) n.remove(); });
        own.appendChild(document.createTextNode(own.querySelector('svg') ? ' ' + label.replace(/^← /, '') : label));
      }
      own.setAttribute('href', '#' + q.from);
      own.setAttribute('aria-label', label.replace(/^← /, ''));
      backBar.hidden = true;
      global.FogNav.rendered(null);
      return;
    }
    global.FogNav.rendered(own ? null : backBar);
    if (own) backBar.hidden = true;
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.btn-back[data-fog-from]');
    if (!b || !global.FogNav) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    global.FogNav.back();
  }, true);

  function routeKey(route) {
    if (route.name === 'academy') return 'academy:' + route.params.view + ':' + (route.params.id || '');
    if (route.name === 'character-view' || route.name === 'character-edit' || route.name === 'character-levelup' || route.name === 'campaign-view' || route.name === 'adventure-edit' || route.name === 'adventure-read' || route.name === 'homebrew-edit') {
      return route.name + ':' + route.params.id;
    }
    if (route.name === 'character-create') {
      return route.name + ':' + (route.params.draftId || 'new');
    }
    return route.name;
  }

  function getRouteConfig(route) {
    var configs = global.FogDashboardRoutes || {};
    return Object.prototype.hasOwnProperty.call(configs, route.name) ? configs[route.name] : null;
  }

  function setActiveNav(route) {
    var config = getRouteConfig(route);
    var navPage = (config && config.nav) || route.name;
    document.querySelectorAll('.fod-dragon-nav[data-page]').forEach(function (el) {
      el.classList.toggle('nav-item-active', el.getAttribute('data-page') === navPage);
    });
  }

  /**
   * Starts downloading the next route's stylesheets without applying them (media="print"), so the new page
   * never appears unstyled and the old page isn't restyled while it's still on screen.
   * Resolves when they have loaded (or failed, or after 4 s).
   */
  function preloadPageStyles(styles) {
    var pending = [];
    (styles || []).forEach(function (file) {
      var href = STYLE_BASE + file;
      if (activeStyles[href] || preloadedStyles[href]) return;
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.media = 'print';
      link.setAttribute('data-fog-page-style', file);
      pending.push(new Promise(function (resolve) {
        link.onload = resolve;
        link.onerror = resolve;
        setTimeout(resolve, 4000);
      }));
      document.head.appendChild(link);
      preloadedStyles[href] = link;
    });
    return Promise.all(pending);
  }

  /** Apply the stylesheets the route needs (preloaded ones switch on now); remove the rest. */
  function syncPageStyles(styles) {
    var wanted = Object.create(null);
    (styles || []).forEach(function (file) {
      wanted[STYLE_BASE + file] = file;
    });
    Object.keys(activeStyles).forEach(function (href) {
      if (!wanted[href]) {
        activeStyles[href].remove();
        delete activeStyles[href];
      }
    });
    Object.keys(preloadedStyles).forEach(function (href) {
      if (wanted[href]) {
        preloadedStyles[href].media = 'all';
        activeStyles[href] = preloadedStyles[href];
      } else {
        preloadedStyles[href].remove(); // left over from a navigation that was abandoned
      }
      delete preloadedStyles[href];
    });
    Object.keys(wanted).forEach(function (href) {
      if (activeStyles[href]) return;
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.setAttribute('data-fog-page-style', wanted[href]);
      document.head.appendChild(link);
      activeStyles[href] = link;
    });
  }

  /** Loads each script once, in order. Later calls reuse the same promise. */
  function loadScripts(list) {
    return (list || []).reduce(function (chain, file) {
      return chain.then(function () {
        var src = SCRIPT_BASE + file;
        if (!scriptPromises[src]) {
          var run = function () { return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = src;
            s.onload = resolve;
            s.onerror = function () {
              delete scriptPromises[src];
              reject(new Error('Failed to load ' + src));
            };
            document.body.appendChild(s);
          }); };
          // The 2024 rules data never lands in the 2014 rules (FogEditions.asDefault, 2026-12-28)
          var Ed = global.FogEditions;
          scriptPromises[src] = Ed && Ed.asDefault && Ed.isDefaultData(file) ? Ed.asDefault(run) : run();
        }
        return scriptPromises[src];
      });
    }, Promise.resolve());
  }

  function showError(container, title, message, retry) {
    container.innerHTML =
      '<div class="dashboard-fragment page-error-panel">' +
      '<h2>' + escapeHtml(title) + '</h2>' +
      '<p>' + escapeHtml(message) + '</p>' +
      (retry ? '<button type="button" class="btn btn-primary" data-fog-retry>Try again</button> ' : '') +
      '<button type="button" class="btn ' + (retry ? 'btn-secondary' : 'btn-primary') + '" data-fog-nav="#campaigns">Return to Campaigns</button>' +
      '</div>';
    bindNavControls(container);
    var retryBtn = container.querySelector('[data-fog-retry]');
    if (retryBtn && retry) retryBtn.addEventListener('click', retry);
  }

  /** Unknown route or missing page: go to the site 404 page. Back returns to the last working page. */
  function showNotFound() {
    global.history.replaceState(null, '', currentHash || '#home');
    global.location.href = global.FogDashboardNotFoundPage || '404.html';
  }

  function bindNavControls(root) {
    if (!root) return;
    root.querySelectorAll('[data-fog-nav]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.preventDefault();
        navigateTo(el.getAttribute('data-fog-nav'));
      });
    });
  }

  /**
   * Painted vignettes in empty states (DESIGN_SYSTEM.md 8.15, JS/fod-plates.js): in a page's markup the empty state's own
   * icon carries data-empty-art="<topic>"; it is swapped for the topic's picture. Without FodPlates the icon stays.
   * Pages that write their empty states in script add FodPlates.emptyArt(topic) themselves.
   * A vignette that fails to load gives way to the icon it replaced, or disappears: never a broken image.
   */
  function applyEmptyArt(root) {
    if (!root || !global.FodPlates || typeof global.FodPlates.emptyArt !== 'function') return;
    root.querySelectorAll('[data-empty-art]').forEach(function (icon) {
      var holder = document.createElement('div');
      holder.innerHTML = global.FodPlates.emptyArt(icon.getAttribute('data-empty-art'));
      var img = holder.firstElementChild;
      if (!img) return;
      img.fodIcon = icon;
      icon.replaceWith(img);
    });
  }
  document.addEventListener('error', function (e) {
    var img = e.target;
    if (!img || !img.classList || !img.classList.contains('fod-empty-art') || !img.parentNode) return;
    if (img.fodIcon) img.replaceWith(img.fodIcon); else img.remove();
  }, true);

  function runCleanup() {
    if (typeof currentCleanup === 'function') {
      try {
        currentCleanup();
      } catch (err) {
        console.error('Page cleanup error:', err);
      }
    }
    currentCleanup = null;
  }

  function navigateTo(hash, replace) {
    var target = hash.charAt(0) === '#' ? hash : '#' + hash;
    if (replace) {
      global.history.replaceState(null, '', target);
    } else if (global.location.hash !== target) {
      global.location.hash = target.slice(1);
      return;
    }
    loadRoute(parseHash(), !!replace);
  }

  async function loadRoute(route, force) {
    var key = routeKey(route);
    var container = document.getElementById('page-content');
    if (!container) return;

    var config = getRouteConfig(route);
    if (config && config.external) {
      // Replace the hash first so Back returns to the previous dashboard page, not to a redirect loop.
      global.history.replaceState(null, '', currentHash || '#campaigns');
      global.location.href = typeof config.external === 'function' ? config.external(route.params) : config.external;
      return;
    }
    if (config && config.disabled) {
      // A switched-off page (Homebrew creation, see FOD_HOMEBREW_EDITOR in routes-config.js): go on to where its things are, and say why.
      if (global.FodUI && config.disabled.note) global.FodUI.toast(config.disabled.note, { kind: 'info' });
      navigateTo(config.disabled.to || '#campaigns', true);
      return;
    }
    if (!config && (global.FogDashboardPlannedPages || []).indexOf(route.name) < 0) {
      showNotFound();
      return;
    }
    if (!force && key === currentRouteKey && container.childElementCount > 0 && !(config && config.alwaysReload)) {
      contextualBack(container);
      return;
    }

    var token = ++loadToken;
    runCleanup();
    var previousHash = currentHash;
    currentRouteKey = key;
    currentHash = global.location.hash;
    setActiveNav(route);

    if (!config) {
      syncPageStyles([]);
      showError(
        container,
        'Page not available',
        'This section is not set up yet, so choose another item from the sidebar.'
      );
      return;
    }

    container.innerHTML = '<div class="dashboard-fragment page-loading">Loading…</div>';

    try {
      var results = await Promise.all([
        fetch(FRAGMENT_BASE + config.fragment).then(function (res) {
          if (res.status === 404) {
            var notFound = new Error('Fragment not found: ' + config.fragment);
            notFound.notFound = true;
            throw notFound;
          }
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.text();
        }),
        loadScripts(config.scripts),
        preloadPageStyles(config.styles),
      ]);
      if (token !== loadToken) return; // a newer navigation started while this one loaded

      syncPageStyles(config.styles || []);
      container.innerHTML = results[0];
      container.scrollTop = 0;
      global.scrollTo(0, 0);
      bindNavControls(container);
      applyEmptyArt(container);

      var init = typeof config.init === 'function'
        ? config.init
        : config.initName && global.FogPageInits && global.FogPageInits[config.initName];
      route.params.query = global.FogNav ? global.FogNav.parse().query : {};
      // A page never inherits the rules edition of the previous one (a 2014 character switches back to 2014 itself).
      if (global.FogEditions) global.FogEditions.use(global.FogEditions.DEFAULT);
      if (typeof init === 'function') {
        currentCleanup = init(container, route.params) || null;
      }
      contextualBack(container);
    } catch (err) {
      // The visitor left the page (or a newer navigation started) while this one was loading: not an error.
      if (token !== loadToken || err.name === 'AbortError' || leavingPage) return;
      if (err.notFound) {
        currentHash = previousHash;
        showNotFound();
        return;
      }
      console.error('Failed to load route', route, err);
      syncPageStyles([]);
      showError(
        container,
        'Could not load page',
        'The page could not be reached: check your connection or local server, then try again.',
        function () { loadRoute(route, true); }
      );
    }
  }

  function bindSidebarNav() {
    // Homebrew in the sidebar only while creating homebrew is on (FOD_HOMEBREW_EDITOR); otherwise #grimoire is redirected.
    document.querySelectorAll('[data-fod-homebrew]').forEach(function (el) { el.hidden = !global.FOD_HOMEBREW_EDITOR; });
    document.querySelectorAll('.fod-dragon-nav[data-page]').forEach(function (item) {
      item.addEventListener('click', function (e) {
        e.preventDefault();
        navigateTo('#' + item.getAttribute('data-page'));
        if (global.innerWidth <= 992 && typeof global.__fogCloseSidebar === 'function') {
          global.__fogCloseSidebar();
        }
      });
    });

    document.querySelectorAll('.dropdown-item[data-page]').forEach(function (item) {
      item.addEventListener('click', function (e) {
        e.preventDefault();
        navigateTo('#' + item.getAttribute('data-page'));
      });
    });
  }

  function init() {
    bindSidebarNav();
    global.addEventListener('hashchange', function () {
      loadRoute(parseHash(), false);
    });
    if (!global.location.hash) {
      global.history.replaceState(null, '', '#home');
    }
    loadRoute(parseHash(), true);
  }

  global.FogDashboardRouter = {
    init: init,
    navigateTo: navigateTo,
    parseHash: parseHash,
    loadScripts: loadScripts,
    escapeHtml: escapeHtml,
  };
})(window);
