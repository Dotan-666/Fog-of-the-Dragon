/**
 * Global footer injected into Dashboard and Campaign shells.
 * The landing page (index.html) has its own static footer with the same structure.
 */
(function (global) {
  'use strict';

  var PREFIX = '';
  if (location.pathname.indexOf('/Pages/') !== -1) PREFIX = '../';

  var isSPA = /\/(dashboard|campaign)\.html/.test(location.pathname);
  var termsHref = isSPA ? '#terms' : PREFIX + 'Pages/Terms&Privacy/terms.html';
  var privacyHref = isSPA ? '#privacy' : PREFIX + 'Pages/Terms&Privacy/privacy.html';

  // Support Us: shown only when the site is configured with a contribution page (FOG_SUPPORT_URL); see JS/support.js.
  function supportLink() {
    var c = global.FOG_SUPABASE_CONFIG || {};
    return typeof c.supportUrl === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(c.supportUrl.trim()) ? '<a href="' + PREFIX + 'Pages/support.html">Support Us</a>' : '';
  }

  function footerHTML() {
    return '<footer class="site-footer">' +
      '<div class="container footer-container">' +
        '<div class="footer-brand">' +
          '<a href="' + PREFIX + 'Pages/home.html" class="brand-logo" aria-label="Fog of the Dragon home">' +
            '<svg class="brand-icon" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">' +
              '<path d="M16 3L4 9L16 15L28 9L16 3Z" stroke="currentColor" stroke-width="2"/>' +
              '<path d="M4 17L16 23L28 17" stroke="currentColor" stroke-width="2"/>' +
              '<path d="M4 23L16 29L28 23" stroke="#d62839" stroke-width="2"/>' +
            '</svg>' +
            '<span class="brand-name">FOG OF THE DRAGON</span>' +
          '</a>' +
          '<p class="footer-tagline">"Make the table better."</p>' +
          '<p class="copyright">&copy; 2026 Fog of the Dragon. All rights reserved.</p>' +
        '</div>' +
        '<div class="footer-nav">' +
          '<div class="footer-col">' +
            '<h4>Platform</h4>' +
            '<a href="' + PREFIX + 'Pages/dashboard.html#marketplace">Marketplace (soon)</a>' +
            '<a href="' + PREFIX + 'Pages/library.html">Monsters &amp; Spells</a>' +
            '<a href="' + PREFIX + 'index.html#pricing">Pricing</a>' +
            '<a href="' + PREFIX + 'index.html#features">Meeting in the Fog</a>' +
          '</div>' +
          '<div class="footer-col">' +
            '<h4>Legal &amp; Support</h4>' +
            '<a href="' + termsHref + '">Terms of Service</a>' +
            '<a href="' + privacyHref + '">Privacy Policy</a>' +
            '<a href="' + PREFIX + 'Pages/contact.html">Contact &amp; Support</a>' +
            '<a href="' + PREFIX + 'Pages/about.html">About Us</a>' +
            supportLink() +
            '<a href="https://discord.gg/8gJwdv6S7" target="_blank" rel="noopener noreferrer">Discord</a>' +
            '<a href="https://www.youtube.com/channel/UCeiLoY5WbbPVeS5C5DJLhNA" target="_blank" rel="noopener noreferrer">YouTube</a>' +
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
