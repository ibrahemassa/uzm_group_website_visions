/* Zarafet · Levan page: the home-type tabs, the "on this page" bar that marks where you are, and the 360° tours,
   which load from Kuula only once a visitor starts one. Without this script every home type shows in turn and the
   tour dates open Kuula in a new tab. */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var lang = document.documentElement.lang || "tr";
  var tr = function (a, b) { return lang.indexOf("tr") === 0 ? a : b; };

  /* ── Home types: ARIA tabs, arrows and Home/End move between them ── */
  var list = $("[data-tabs]");
  if (list) {
    var tabs = $$('[role="tab"]', list);
    var select = function (i, focus) {
      tabs.forEach(function (t, j) {
        var on = i === j;
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
      });
      if (focus) tabs[i].focus();
      tabs[i].scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { select(i); });
      t.addEventListener("keydown", function (e) {
        var k = e.key, n = tabs.length, to = null;
        if (k === "ArrowRight") to = (i + 1) % n;
        else if (k === "ArrowLeft") to = (i - 1 + n) % n;
        else if (k === "Home") to = 0;
        else if (k === "End") to = n - 1;
        if (to === null) return;
        e.preventDefault();
        select(to, true);
      });
    });
    // links to a type (from the site plan, or #tip-… in the address) open its tab
    var openFromHash = function (id) {
      var i = tabs.findIndex(function (t) { return t.getAttribute("aria-controls") === "tip-" + id; });
      if (i > -1) select(i);
      return i > -1;
    };
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("[data-tab-link]");
      if (!a) return;
      openFromHash(a.dataset.tabLink);
      e.preventDefault();
      var sec = document.getElementById("konutlar");
      if (window.ZF && ZF.lenis) ZF.lenis.scrollTo(sec, { duration: 1.6 }); else sec.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
    if (location.hash.indexOf("#tip-") === 0) openFromHash(location.hash.slice(5));
  }

  /* ── On this page: mark the section being read ── */
  var links = $$(".lnav-list a");
  if (links.length && "IntersectionObserver" in window) {
    var secs = links.map(function (a) { return document.getElementById(a.getAttribute("href").slice(1)); });
    var lnavList = $(".lnav-list"), current = -1, after = document.getElementById("iletisim");
    var mark = function () {
      var line = innerHeight * 0.35, at = -1;
      secs.forEach(function (s, i) { if (s && s.getBoundingClientRect().top <= line) at = i; });
      if (after && after.getBoundingClientRect().top <= line) at = -1;
      if (at === current) return;
      current = at;
      links.forEach(function (a, i) { if (i === at) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
      if (at > -1 && lnavList.scrollWidth > lnavList.clientWidth) {
        var a = links[at], left = a.offsetLeft - (lnavList.clientWidth - a.offsetWidth) / 2;
        lnavList.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
      }
    };
    var ticking = false;
    addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(function () { ticking = false; mark(); }); } }, { passive: true });
    mark();
  }

  /* ── 360° tours: the dates are links to Kuula; here they load the chosen tour into the stage instead ── */
  var tour = $(".tour");
  if (tour) {
    var stage = $(".tour-stage", tour), startBtn = $(".tour-start", tour), dates = $$("[data-tour]", tour);
    var tab = $(".tour-tab a", tour), when = $(".tour-when time", tour), at = 0, frame = null;
    var label = function (i) { return dates[i].querySelector("time").textContent; };
    var load = function () {
      if (!frame) {
        frame = document.createElement("iframe");
        frame.setAttribute("allow", "fullscreen; xr-spatial-tracking; gyroscope; accelerometer");
        frame.setAttribute("allowfullscreen", "");
        frame.setAttribute("data-lenis-prevent", "");
        stage.appendChild(frame);
        stage.classList.add("tour-on");
      }
      frame.title = tr("Levan Bahçeşehir şantiyesinin " + label(at) + " tarihli 360° turu", "360° tour of the Levan Bahçeşehir site, " + label(at));
      frame.src = dates[at].href;
    };
    var pick = function (i) {
      at = i;
      dates.forEach(function (a, j) { a.setAttribute("aria-current", String(i === j)); });
      if (tab) tab.href = dates[i].href;
      if (when) { when.textContent = label(i); when.setAttribute("datetime", dates[i].querySelector("time").getAttribute("datetime")); }
    };
    dates.forEach(function (a, i) {
      // in this page they play here, so they no longer open a new tab
      a.removeAttribute("target");
      var nt = $(".nt", a);
      if (nt) nt.remove();
      a.addEventListener("click", function (e) { e.preventDefault(); pick(i); load(); });
    });
    if (startBtn) { startBtn.hidden = false; startBtn.addEventListener("click", load); }
  }
})();
