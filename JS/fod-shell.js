/**
 * Shell pieces shared by the Dashboard (Pages/dashboard.html) and the Campaign workspace (Pages/campaign.html):
 * the notification bell and the dragon navigation animation. Moved here unchanged from JS/dashboard.js so both pages
 * use the same code (plus campaign links in notifications).
 */

/**
 * Notification bell: a panel listing events from this browser (FogNotifications in fog-account.js).
 */
function initNotifications() {
  const trigger = document.getElementById("notificationTrigger");
  const panel = document.getElementById("notificationPanel");
  const list = document.getElementById("notificationList");
  const indicator = document.getElementById("notificationIndicator");
  const store = window.FogNotifications;
  if (!trigger || !panel || !list || !store) return;
  const esc = window.FogAccount.escapeHtml;

  // Each kind of notification has its own colour and label (owner, 2026-12-05). The important kinds (meetings and the
  // scheduler, the campaign book) also pop up as a toast: once each, when the site opens or when they arrive.
  // The server sends every scheduling message as "schedule"; its titles are fixed, so they split it further (owner,
  // 2026-12-06: more colours): an answer the reader owes, a confirmed meeting, and a request that fell through.
  const KINDS = {
    answer: "Your answer", schedule: "Schedule", confirmed: "Confirmed", problem: "Schedule change",
    meeting: "Meeting", book: "Book", market: "Purchase", character: "Character", account: "Account",
    campaign: "Campaign", archive: "Archive", settings: "Settings", info: "Notice",
  };
  const IMPORTANT = ["answer", "schedule", "confirmed", "problem", "meeting", "book"];
  function baseKind(n) {
    const k = String(n.kind || "info").toLowerCase();
    if (k === "meetings" || k === "meeting" || k === "call") return "meeting";
    if (k === "marketplace" || k === "store") return "market";
    if (KINDS[k] && k !== "campaign") return k;
    // Campaign notifications saved before the kind was kept: tell meetings and scheduling apart by their words.
    if (k === "campaign" && /meeting|session|time works|availability|schedul|confirm/i.test(`${n.title} ${n.message}`)) return "schedule";
    return KINDS[k] ? k : "info";
  }
  function kindOf(n) {
    const k = baseKind(n);
    const title = String(n.title || "");
    if (k === "schedule") {
      if (/^meeting confirmed/i.test(title)) return "confirmed";
      if (/^(please confirm|could you make|availability needed|reminder|set your usual)/i.test(title)) return "answer";
      if (/^(a time was declined|not this time|no answers|not confirmed in time|scheduling cancelled)/i.test(title)) return "problem";
    }
    if (k === "campaign" && /^(campaign (archived|restored|deleted)|your campaigns were deleted)/i.test(title)) return "archive";
    return k;
  }

  function render() {
    const items = store.list();
    const unread = items.filter((n) => !n.read).length;
    indicator.hidden = unread === 0;
    trigger.setAttribute("aria-label", unread ? `Notifications, ${unread} unread` : "Notifications");
    document.getElementById("notificationMarkAll").disabled = unread === 0;
    document.getElementById("notificationClear").disabled = items.length === 0;
    list.innerHTML = items.length
      ? items.map((n) => `
          <li class="notification-item kind-${kindOf(n)}${n.read ? "" : " is-unread"}">
            <button type="button" class="notification-item-btn" data-id="${esc(n.id)}" data-link="${esc(n.link || "")}">
              <span class="notification-item-kind">${KINDS[kindOf(n)]}</span>
              <span class="notification-item-title">${esc(n.title)}</span>
              ${n.message ? `<span class="notification-item-message">${esc(n.message)}</span>` : ""}
              <span class="notification-item-time">${esc(window.FogAccount.relativeTime(n.createdAt))}</span>
            </button>
          </li>`).join("")
      : `<li class="notification-empty">No notifications yet.</li>`;
  }

  function setOpen(open) {
    trigger.setAttribute("aria-expanded", String(open));
    panel.classList.toggle("is-active", open);
    if (open) render();
  }

  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    setOpen(trigger.getAttribute("aria-expanded") !== "true");
  });
  document.addEventListener("click", (e) => {
    if (!panel.contains(e.target) && !trigger.contains(e.target)) setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && panel.classList.contains("is-active")) {
      setOpen(false);
      trigger.focus();
    }
  });

  /** Opens a notification's link (only the link shapes the site itself makes). */
  function openLink(link) {
    if (link && link.charAt(0) === "#") {
      setOpen(false);
      window.FogDashboardRouter?.navigateTo(link);
    } else if (link && /^dashboard\.html#[\w/-]+$/.test(link)) {
      // An account notification (for example a purchase receipt).
      setOpen(false);
      if (window.FogDashboardRouter) window.FogDashboardRouter.navigateTo(link.slice(link.indexOf("#")));
      else window.location.href = link;
    } else if (link && /^campaign\.html\?c=[0-9a-f-]{36}(#[\w/-]*)?$/i.test(link)) {
      // A campaign notification (in the Dashboard this opens the campaign workspace; inside it, the right section).
      setOpen(false);
      const here = window.location.pathname.split("/").pop() + window.location.search;
      if (link.split("#")[0] === here && window.FogCampaign) window.location.hash = link.split("#")[1] || "overview";
      else window.location.href = link;
    }
  }

  list.addEventListener("click", (e) => {
    const item = e.target.closest(".notification-item-btn");
    if (!item) return;
    store.markRead(item.dataset.id);
    openLink(item.dataset.link);
  });

  // Important notifications as toasts: each one once (remembered in this browser), only unread ones from the last week.
  // Shown when the page opens (after the server's notifications are fetched) and whenever new ones arrive.
  // ONE toast at a time, one line (the title; the full text is its tooltip and stays in the bell's panel), so it never
  // buries the page's own controls. None for a notification that points at the page already open (same campaign and
  // section): that page is already asking the question. The newest one wins; the rest wait in the bell's panel.
  const TOASTED_KEY = "fod_notifications_toasted";
  function toasted() { try { return JSON.parse(localStorage.getItem(TOASTED_KEY) || "[]"); } catch (e) { return []; } }
  /** True when a notification's link opens the section on screen now. */
  function pointsHere(link) {
    if (!link) return false;
    const top = (hash) => String(hash || "").replace(/^#/, "").split("/")[0];
    const hereTop = top(window.location.hash);
    const camp = /^campaign\.html\?c=([0-9a-f-]{36})(?:#([\w/-]*))?$/i.exec(link);
    if (camp) {
      if (!window.FogCampaign) return false;
      const hereId = new URLSearchParams(window.location.search).get("c") || "";
      return hereId.toLowerCase() === camp[1].toLowerCase() && (top(camp[2]) || "overview") === (hereTop || "overview");
    }
    if (window.FogCampaign) return false; // a Dashboard link, seen from a campaign
    const dash = /^(?:dashboard\.html)?#([\w/-]+)$/.exec(link);
    return !!dash && top(dash[1]) === hereTop;
  }
  let liveToast = null;
  /** Phones: the toast sits under the site header, over the page's title, and leaves every button there free (in a
   *  campaign, the settings gear beside its name): it ends before them, or moves below them when that leaves too
   *  little room. The place is undone when the toast goes. */
  function placeToast(el) {
    const stack = el && el.parentElement;
    if (!stack) return;
    const reset = () => { stack.style.removeProperty("--fod-toast-top"); stack.style.removeProperty("--fod-toast-right"); };
    reset();
    if (!(window.matchMedia && window.matchMedia("(max-width: 479px)").matches)) return;
    const band = stack.getBoundingClientRect();
    // The page's own controls under the toast (looked for with the toasts out of the way; hidden menus don't count).
    stack.style.visibility = "hidden";
    const under = Array.from(document.querySelectorAll("a[href], button, input, select, textarea, [role='button']")).filter((c) => {
      const b = c.getBoundingClientRect();
      if (!b.width || !b.height || b.bottom <= band.top || b.top >= band.bottom || b.right <= band.left || b.left >= band.right) return false;
      const x = Math.min(Math.max(b.left + b.width / 2, 0), window.innerWidth - 1);
      const y = Math.min(Math.max(b.top + b.height / 2, 0), window.innerHeight - 1);
      const hit = document.elementFromPoint(x, y);
      return !!hit && (hit === c || c.contains(hit));
    }).map((c) => c.getBoundingClientRect());
    stack.style.visibility = "";
    if (!under.length) return;
    const left = Math.min(...under.map((b) => b.left));
    if (left - band.left - 8 >= 240) stack.style.setProperty("--fod-toast-right", `${Math.round(window.innerWidth - left) + 8}px`);
    else stack.style.setProperty("--fod-toast-top", `${Math.round(Math.max(...under.map((b) => b.bottom))) + 8}px`);
    const watch = new MutationObserver(() => {
      if (el.isConnected) return;
      watch.disconnect();
      if (!liveToast || liveToast.el === el || !liveToast.el || !liveToast.el.isConnected) reset();
    });
    watch.observe(stack, { childList: true });
  }
  function popImportant() {
    if (!window.FodUI || !window.FodUI.toast) return;
    const seen = toasted();
    const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
    const fresh = store.list().filter((n) => !n.read && IMPORTANT.includes(kindOf(n)) && !seen.includes(n.id) && new Date(n.createdAt).getTime() > weekAgo);
    if (!fresh.length) return;
    // Every one of them counts as shown: the page in view answers some, the panel keeps the rest.
    try { localStorage.setItem(TOASTED_KEY, JSON.stringify(seen.concat(fresh.map((n) => n.id)).slice(-300))); } catch (e) { /* storage full */ }
    const n = fresh.find((x) => !pointsHere(x.link)); // the list is newest first
    if (!n) return;
    // The kind's label leads the toast, unless the title already says it ("Meeting confirmed: …").
    const label = KINDS[kindOf(n)];
    // On a phone the colour and icon already say the kind: the room goes to the title itself.
    const narrow = window.matchMedia && window.matchMedia("(max-width: 479px)").matches;
    const lead = narrow || String(n.title || "").toLowerCase().includes(label.toLowerCase()) ? "" : `${label}: `;
    if (liveToast) liveToast.close();
    liveToast = window.FodUI.toast(`${lead}${n.title}`, {
      kind: "info", tone: kindOf(n), duration: 8000,
      actionLabel: n.link ? "Open" : null,
      onAction: () => { store.markRead(n.id); openLink(n.link); },
    });
    if (liveToast) placeToast(liveToast.el);
    const text = liveToast && liveToast.el && liveToast.el.querySelector(".fod-toast-text");
    if (text) text.title = `${lead}${n.title}${n.message ? ` — ${n.message}` : ""}`;
    // Scrolling the page means working on it: the toast steps aside (the bell keeps the notification), so it never
    // sits on the buttons the person scrolls to.
    const mine = liveToast;
    const fromY = window.scrollY;
    const onScroll = () => {
      if (!mine || !mine.el || !mine.el.isConnected) { window.removeEventListener("scroll", onScroll); return; }
      if (Math.abs(window.scrollY - fromY) > 48) { window.removeEventListener("scroll", onScroll); mine.close(); }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
  }
  let popTimer = null;
  function schedulePop(delay) { clearTimeout(popTimer); popTimer = setTimeout(popImportant, delay); }

  document.getElementById("notificationMarkAll").addEventListener("click", () => store.markRead());
  document.getElementById("notificationClear").addEventListener("click", () => store.clear());

  window.addEventListener("fog:notifications", () => { render(); schedulePop(400); });
  render();
  schedulePop(1500); // after the campaign notifications have been fetched
}



/**
 * Fog of the Dragon - Interactive Dragon Navigation Controller (Fixed Smooth Reverse)
 */
class FogDragonNavController {
  constructor() {
    this.PLAYBACK_RATE = 0.35;
    this.navItems = [];
    this.init();
  }

  init() {
    const items = document.querySelectorAll('.fod-dragon-nav');
    items.forEach(item => this.bindNavItem(item));
  }

  bindNavItem(item) {
    const video = item.querySelector('.fod-dragon-video');
    const idleFrame = item.querySelector('.fod-dragon-idle');
    const finalFrame = item.querySelector('.fod-dragon-final');

    if (!video) return;

    const data = {
      container: item,
      video: video,
      idleFrame: idleFrame,
      finalFrame: finalFrame,
      isHovered: false,
      reverseInterval: null
    };

    this.navItems.push(data);
    this.setState(data, 'idle');
    video.playbackRate = this.PLAYBACK_RATE;

    // Hover Listeners
    item.addEventListener('mouseenter', () => this.handleHoverStart(data));
    item.addEventListener('mouseleave', () => this.handleHoverEnd(data));

    // Touch device safety
    item.addEventListener('touchstart', () => this.handleHoverStart(data), { passive: true });
  }

  setState(data, state) {
    data.container.classList.remove('state-idle', 'state-playing', 'state-finished');
    data.container.classList.add(`state-${state}`);
  }

async handleHoverStart(data) {
    data.isHovered = true;

    // ביטול מאזין רוורס פעיל אם המשתמש החזיר את העכבר באמצע
    if (data.onSeeked) {
      data.video.removeEventListener('seeked', data.onSeeked);
      data.onSeeked = null;
    }

    this.setState(data, 'playing');

    try {
      data.video.playbackRate = this.PLAYBACK_RATE;
      const playPromise = data.video.play();
      if (playPromise !== undefined) {
        await playPromise;
      }
    } catch (err) {
      if (data.isHovered) {
        this.setState(data, 'finished');
      }
    }
  }

  handleHoverEnd(data) {
    data.isHovered = false;
    data.video.pause();

    const video = data.video;
    const stepSize = 0.05; // גודל הקפיצה אחורה בשניות בכל פריים

    // ניקוי מאזין קודם ליתר ביטחון
    if (data.onSeeked) {
      video.removeEventListener('seeked', data.onSeeked);
      data.onSeeked = null;
    }

    // הגדרת פונקציית הרוורס שממתינה לסיום רנדור כל פריים (seeked)
    data.onSeeked = () => {
      if (data.isHovered) {
        video.removeEventListener('seeked', data.onSeeked);
        data.onSeeked = null;
        return;
      }

      if (video.currentTime > stepSize) {
        video.currentTime -= stepSize;
      } else {
        // הגעה חזרה לתחילת הווידאו
        video.currentTime = 0;
        video.removeEventListener('seeked', data.onSeeked);
        data.onSeeked = null;
        this.setState(data, 'idle');
      }
    };

    // הרשמה לאירוע seeked המבטיח זרימה חלקה
    video.addEventListener('seeked', data.onSeeked);

    // התחלת שרשרת הרוורס (קפיצה ראשונה)
    if (video.currentTime > stepSize) {
      video.currentTime -= stepSize;
    } else {
      video.currentTime = 0;
      this.setState(data, 'idle');
    }
  }
}

/* ---- Global Image Lightbox ---- */
(function () {
  document.addEventListener('click', function (e) {
    var img = e.target.closest('[data-lightbox]');
    if (!img || !img.src) return;
    e.preventDefault();
    var overlay = document.createElement('div');
    overlay.className = 'fog-lightbox';
    overlay.innerHTML = '<button type="button" class="fog-lightbox-close" aria-label="Close">&times;</button>' +
      '<img src="' + img.src + '" alt="' + (img.alt || '') + '">' +
      (img.dataset.lightbox ? '<span class="fog-lightbox-name">' + img.dataset.lightbox + '</span>' : '');
    document.body.appendChild(overlay);
    function close() { overlay.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(ev) { if (ev.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', function (ev) {
      if (ev.target === overlay || ev.target.classList.contains('fog-lightbox-close')) close();
    });
  });
})();