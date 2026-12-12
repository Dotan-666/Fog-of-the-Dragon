/**
 * Shows the "Admin" item in the account menu to administrators only. The database decides (am_i_admin); if the
 * function does not exist yet, or the answer is not "true", the link stays hidden. This only shows a link: the page
 * and every admin function check the user again on the server.
 */
(function (global) {
  'use strict';
  function check() {
    var link = document.getElementById('adminMenuLink');
    var client = global.FogSupabase && global.FogSupabase.client;
    if (!link || !client || typeof client.rpc !== 'function') return;
    Promise.resolve(client.rpc('am_i_admin')).then(function (r) {
      if (r && !r.error && r.data === true) link.hidden = false;
    }, function () { /* stays hidden */ });
  }
  var ready = global.FogAccount && typeof global.FogAccount.ready === 'function' ? global.FogAccount.ready() : Promise.resolve();
  Promise.resolve(ready).then(check, check);
})(window);
