/** Dashboard → Foggy (#foggy): standalone content. The interface itself is FogFoggyUI (foggy-ui.js). */
(function (global) {
  'use strict';
  function init(container, params) {
    var host = container.querySelector('#foggy-root');
    // Foggy has no sidebar entry: pages open it for a task (#foggy/adventure, #foggy/make, #foggy/music…), with a Back link.
    return global.FogFoggyUI.mount(host, { scope: 'dashboard', tab: params && params.tab, navigate: function (hash) { global.FogDashboardRouter.navigateTo(hash); } });
  }
  global.FogPageInits = global.FogPageInits || {};
  global.FogPageInits.foggy = init;
})(window);
