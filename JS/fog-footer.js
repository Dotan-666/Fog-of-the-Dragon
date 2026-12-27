/**
 * Global footer injected into Dashboard and Campaign shells.
 * The landing page (index.html) has its own static footer with the same structure.
 */
(function (global) {
  'use strict';

  // Links are relative to the page's base: the Dashboard shows at the site root but its <base> is Pages/dashboard.
  var basePath = location.pathname;
  try { basePath = new URL(document.baseURI).pathname; } catch (e) { /* old browser: the address */ }
  var PREFIX = basePath.indexOf('/Pages/') !== -1 ? '../' : '';

  var inDashboard = global.FOD_SHELL === 'dashboard';
  var isSPA = inDashboard || /\/campaign(\.html)?$/.test(location.pathname); // clean addresses on the live host too
  var coinsHref = inDashboard ? '#upgrade' : isSPA ? 'dashboard.html#upgrade' : PREFIX + 'index.html#pricing';
  var supportHref = inDashboard ? '#support' : isSPA ? 'dashboard.html#support' : PREFIX + 'Pages/support.html';
  var termsHref = isSPA ? '#terms' : PREFIX + 'Pages/Terms&Privacy/terms.html';
  var privacyHref = isSPA ? '#privacy' : PREFIX + 'Pages/Terms&Privacy/privacy.html';

  function footerHTML() {
    return '<footer class="site-footer">' + // copy-ok: legal footer: copyright, licence and DMCA lines (joined into this footer string)
      '<div class="container footer-container">' +
        '<div class="footer-brand">' +
          '<a href="' + PREFIX + 'index.html" class="brand-logo" aria-label="Fog of the Dragon home">' +
            '<svg class="brand-icon" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">' +
              '<path d="M16 3L4 9L16 15L28 9L16 3Z" stroke="currentColor" stroke-width="2"/>' +
              '<path d="M4 17L16 23L28 17" stroke="currentColor" stroke-width="2"/>' +
              '<path d="M4 23L16 29L28 23" stroke="#d62839" stroke-width="2"/>' +
            '</svg>' +
            '<span class="brand-name">FOG OF THE DRAGON</span>' +
          '</a>' +
          '<p class="footer-tagline">"Make the table better."</p>' +
          '<p class="copyright">&copy; 2026 Fog of the Dragon. All rights reserved.</p>' + // copy-ok: legal copyright line
        '</div>' +
        '<div class="footer-nav">' +
          '<div class="footer-col">' +
            '<h4>Product</h4>' +
            '<a href="' + PREFIX + 'index.html#features">Features</a>' +
            '<a href="' + PREFIX + 'index.html#pricing">Pricing</a>' +
            '<a href="' + coinsHref + '">Gold Coins</a>' +
            '<a href="' + PREFIX + 'Pages/library.html">Monsters &amp; Spells</a>' +
          '</div>' +
          '<div class="footer-col">' +
            '<h4>Company</h4>' +
            '<a href="' + PREFIX + 'Pages/about.html">About Us</a>' +
            '<a href="' + PREFIX + 'Pages/contact.html">Contact &amp; Support</a>' +
            '<a href="' + supportHref + '">Support Us</a>' +
          '</div>' +
          '<div class="footer-col">' +
            '<h4>Community</h4>' +
            '<a href="https://discord.gg/8gJwdv6S7" target="_blank" rel="noopener noreferrer">Discord</a>' +
            '<a href="https://www.youtube.com/channel/UCeiLoY5WbbPVeS5C5DJLhNA" target="_blank" rel="noopener noreferrer">YouTube</a>' +
          '</div>' +
          '<div class="footer-col">' +
            '<h4>Legal</h4>' +
            '<a href="' + termsHref + '">Terms of Service</a>' +
            '<a href="' + privacyHref + '">Privacy Policy</a>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="container footer-bottom">' +
        '<p class="footer-attribution">Game rules content is available under the <a href="https://opengamefoundation.org/ogl/ogl-1-0a/" target="_blank" rel="noopener">Open Game License v1.0a</a> and <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">Creative Commons Attribution 4.0</a>. Copyright/DMCA inquiries: <a class="footer-email" href="mailto:support@fogofthedragon.com">support&#64;fogofthedragon.com</a> (or use the <a href="' + PREFIX + 'Pages/contact.html">contact form</a>)</p>' +
      '</div>' +
    '</footer>';
  }

  function inject() {
    if (document.querySelector('.site-footer')) return;
    var main = document.querySelector('main.dashboard-content') || document.querySelector('main');
    if (!main) return;
    main.insertAdjacentHTML('afterend', footerHTML());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inject);
  } else {
    inject();
  }

  global.FogFooter = { inject: inject };
})(window);
