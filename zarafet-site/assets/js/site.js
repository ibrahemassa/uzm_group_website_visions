/* Zarafet · the site's plain script (no framework, no libraries on load). Header state, the menu, dialogs (private
   visit, floor plans, image viewer), forms (checked here; in production they post to /api/contact, in this preview
   they say they did not send), the cookie notice, the hero film, the diary rail and the map, loaded only when asked for.
   Everything works without it except the dialogs, which fall back to their links (tel:, WhatsApp, the plan files). */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var doc = document.documentElement, body = document.body;
  var lang = (doc.lang || "tr").slice(0, 2);
  var reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var tr = function (a, b) { return lang === "tr" ? a : b; };

  /* ── Header: clear over a full-bleed picture until the page moves; steps aside while reading down, returns on the way up ── */
  var hdr = $("#hdr"), bar = $(".actionbar"), pres = $(".pres");
  var lastY = scrollY, hold = 0;
  var onScroll = function () {
    var y = scrollY, over = body.classList.contains("over");
    var solid = !over || y > innerHeight * 0.12;
    if (hdr) hdr.classList.toggle("solid", solid);
    var down = y > lastY + 4, up = y < lastY - 4;
    if (down && y > innerHeight * 0.6 && !document.querySelector("dialog[open]")) { hdr && hdr.classList.add("away"); pres && pres.classList.add("away"); }
    if (up || y < innerHeight * 0.6) { hdr && hdr.classList.remove("away"); pres && pres.classList.remove("away"); }
    if (bar) bar.classList.toggle("away", y < innerHeight * 0.5);
    if (down || up) lastY = y;
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ── Dialogs ── */
  var opener = null, plan = $("#plan");
  var open = function (d, from) {
    if (!d || d.open) return;
    opener = from || document.activeElement;
    d.showModal();
  };
  $$("dialog").forEach(function (d) {
    d.addEventListener("click", function (e) {
      if (e.target === d || e.target.closest("[data-close]")) d.close();
    });
    d.addEventListener("close", function () {
      var m = $(".hdr-menu");
      if (d.id === "menu" && m) m.setAttribute("aria-expanded", "false");
      if (opener && opener.focus && !document.querySelector("dialog[open]")) opener.focus({ preventScroll: true });
    });
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-open]");
    if (!b) return;
    e.preventDefault();
    var menu = $("#menu"), target = $("#" + b.dataset.open);
    if (menu && menu.open) menu.close();
    // from a floor plan, the visit form already knows which home
    if (b.dataset.open === "visit" && target) {
      var want = b.dataset.home || (b.hasAttribute("data-plan-visit") && plan && plan.dataset.home);
      if (want) { var r = $('input[name="home"][value="' + want + '"]', target); if (r) r.checked = true; }
    }
    if (plan && plan.open && target !== plan) { var from = opener; plan.close(); opener = from; }
    open(target, opener && b.hasAttribute("data-plan-visit") ? opener : b);
  });
  var menuBtn = $(".hdr-menu");
  if (menuBtn) menuBtn.addEventListener("click", function () { menuBtn.setAttribute("aria-expanded", "true"); open($("#menu"), menuBtn); });

  /* ── Floor plans: [data-plan="3-1"] (optionally data-plan-i) opens the plan dialog with a tab per plan / floor ── */
  var units = null;
  try { units = JSON.parse($("#units-data").textContent); } catch (e) { units = null; }
  var showPlan = function (id, start, from) {
    var u = units && units.units[id];
    if (!u || !plan) return false;
    var L = units.labels, tabs = $(".plan-tabs", plan), img = $(".plan-sheet img", plan), dl = $(".plan-areas", plan);
    // one tab per drawing: the variants of a flat (A, B, C) or the floors of a villa
    var items = [];
    u.plans.forEach(function (p) {
      p.sheets.forEach(function (s) { items.push({ p: p, s: s, label: s.floor ? s.floor : p.name }); });
    });
    $(".plan-title", plan).textContent = u.title;
    plan.dataset.home = u.home || "";
    tabs.innerHTML = "";
    tabs.hidden = items.length < 2;
    var show = function (i) {
      var it = items[i];
      img.src = it.s.src; img.width = it.s.w; img.height = it.s.h;
      img.alt = u.title + ", " + it.label + " " + L.plan;
      var row = function (k, v) { return "<div><dt>" + k + "</dt><dd>" + v + "<small>" + L.unit + "</small></dd></div>"; };
      dl.innerHTML = row(L.net, it.p.net) + row(L.gross, it.p.gross) + (it.p.garden ? row(L.garden, it.p.garden) : "");
      $$("button", tabs).forEach(function (b, j) { b.setAttribute("aria-selected", String(i === j)); b.tabIndex = i === j ? 0 : -1; });
    };
    items.forEach(function (it, i) {
      var b = document.createElement("button");
      b.type = "button"; b.setAttribute("role", "tab"); b.textContent = it.label;
      b.addEventListener("click", function () { show(i); });
      b.addEventListener("keydown", function (e) {
        var k = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!k) return;
        var n = (i + k + items.length) % items.length;
        show(n); $$("button", tabs)[n].focus();
      });
      tabs.appendChild(b);
    });
    show(Math.min(start || 0, items.length - 1));
    open(plan, from);
    return true;
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-plan]");
    if (b && showPlan(b.dataset.plan, +(b.dataset.planI || 0), b)) e.preventDefault();
  });

  /* ── Image viewer: [data-lb="group"] links to the large file; the group pages through ── */
  var lb = $("#lb");
  if (lb) {
    var items = [], at = 0, lbImg = $(".lb-fig img", lb);
    var lbShow = function (i) {
      at = (i + items.length) % items.length;
      var a = items[at], im = $("img", a);
      lbImg.src = a.getAttribute("href");
      lbImg.alt = im ? im.alt : "";
      $(".lb-cap", lb).textContent = a.dataset.cap || (im ? im.alt : "");
      $(".lb-count", lb).textContent = at + 1 + " / " + items.length;
      $(".lb-prev", lb).hidden = $(".lb-next", lb).hidden = items.length < 2;
    };
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[data-lb]");
      if (!a) return;
      e.preventDefault();
      items = $$('a[data-lb="' + a.dataset.lb + '"]');
      lbShow(items.indexOf(a));
      open(lb, a);
    });
    $(".lb-prev", lb).addEventListener("click", function () { lbShow(at - 1); });
    $(".lb-next", lb).addEventListener("click", function () { lbShow(at + 1); });
    lb.addEventListener("keydown", function (e) { if (e.key === "ArrowLeft") lbShow(at - 1); if (e.key === "ArrowRight") lbShow(at + 1); });
  }

  /* ── Forms: say what is missing next to the field; this preview never sends ── */
  $$("form[data-demo]").forEach(function (f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var bad = null;
      $$(".err", f).forEach(function (x) { x.remove(); });
      $$("[required]", f).forEach(function (inp) {
        var v = inp.value.trim();
        var ok = inp.type === "checkbox" ? inp.checked : inp.type === "tel" ? v.replace(/\D/g, "").length >= 7 : v.length >= (+inp.getAttribute("minlength") || 1);
        if (ok && inp.type === "email" && v) ok = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
        inp.setAttribute("aria-invalid", String(!ok));
        if (ok) { inp.removeAttribute("aria-describedby"); return; }
        var m = document.createElement("p");
        m.className = "err";
        m.id = inp.id + "-err";
        m.textContent = inp.type === "checkbox" ? tr("Devam etmek için onaylayın.", "Please confirm to continue.")
          : inp.type === "tel" ? tr("Telefon numaranızı yazın.", "Please enter your phone number.")
          : inp.tagName === "TEXTAREA" ? tr("Birkaç kelimeyle yazın (en az 10 karakter).", "Please write a few words (10 characters or more).")
          : tr("Bu alanı doldurun.", "Please fill in this field.");
        (inp.closest(".field") || inp.closest(".check")).after(m);
        inp.setAttribute("aria-describedby", m.id);
        bad = bad || inp;
      });
      if (bad) { bad.focus(); return; }
      if (f.hasAttribute("data-visit")) {
        var pick = function (n) { var r = $('input[name="' + n + '"]:checked', f); return r ? (r.dataset.label || r.value) : ""; };
        var day = $('input[name="day"]', f);
        var dayTxt = day && day.dataset.label ? day.dataset.label : (day ? day.value : "");
        $('input[name="message"]', f).value = tr("Ziyaret talebi: ", "Visit request: ") + [dayTxt, pick("time"), pick("home")].filter(Boolean).join(" · ");
      }
      var sent = $(".form-sent", f);
      sent.hidden = false;
      sent.focus();
      f.reset();
      if (f.hasAttribute("data-visit")) buildDays();
    });
  });

  /* ── Cookie notice: once, until acknowledged ── */
  var notice = $(".notice");
  var seen = false;
  try { seen = localStorage.getItem("zarafet-notice") === "1"; } catch (e) { seen = false; }
  if (notice && !seen) {
    // shown once the visitor starts reading, so the opening picture stays clear
    var showNotice = function () { if (scrollY > innerHeight * 0.3) { notice.hidden = false; removeEventListener("scroll", showNotice); } };
    addEventListener("scroll", showNotice, { passive: true });
    showNotice();
    $("[data-notice-ok]", notice).addEventListener("click", function () {
      notice.hidden = true;
      try { localStorage.setItem("zarafet-notice", "1"); } catch (e) { /* private mode: it simply shows again */ }
    });
  }

  /* ── Films: muted, looped, small file on small screens; never autoplay for reduced motion or data saver ── */
  $$("[data-film]").forEach(function (box) {
    var v = $("video", box), btn = $(".film-btn", box);
    if (!v) return;
    var save = navigator.connection && navigator.connection.saveData;
    var src = innerWidth < 900 ? v.dataset.small : v.dataset.large;
    var setBtn = function (playing) {
      if (!btn) return;
      btn.setAttribute("aria-pressed", String(!playing));
      $(".film-play", btn).hidden = playing;
      $(".film-pause", btn).hidden = !playing;
      $(".sr", btn).textContent = playing ? tr("Filmi durdurun", "Pause the film") : tr("Filmi oynatın", "Play the film");
    };
    v.addEventListener("playing", function () { v.classList.add("playing"); });
    var start = function () {
      if (!v.src) v.src = src;
      var p = v.play();
      if (p && p.catch) p.catch(function () { setBtn(false); });
      setBtn(true);
    };
    if (btn) {
      btn.hidden = false;
      btn.addEventListener("click", function () { if (v.paused) start(); else { v.pause(); setBtn(false); } });
    }
    if (!reduced && !save) start(); else setBtn(false);
    // a film nobody is looking at should not keep the processor busy
    var userPaused = false;
    if (btn) btn.addEventListener("click", function () { userPaused = v.paused; });
    if ("IntersectionObserver" in window) new IntersectionObserver(function (es) {
      var vis = es[0].isIntersecting;
      if (!vis && !v.paused) v.pause();
      else if (vis && v.paused && v.src && !userPaused && !reduced && !save) v.play().catch(function () {});
    }, { threshold: 0.15 }).observe(box);
  });

  /* ── Maps: a picture and a button until asked; then MapLibre with OpenFreeMap's light tiles ── */
  $$("[data-map]").forEach(function (box) {
    var btn = $(".map-load", box);
    if (!btn) return;
    btn.addEventListener("click", function () {
      btn.disabled = true;
      btn.textContent = tr("Harita yükleniyor…", "Loading the map…");
      var base = new URL(box.dataset.vendor.replace(/\/?$/, "/"), location.href).href;
      var css = document.createElement("link");
      css.rel = "stylesheet"; css.href = base + "maplibre-gl.css";
      document.head.appendChild(css);
      import(base + "maplibre-gl.mjs").then(function (ml) {
        ml.setWorkerUrl(base + "maplibre-gl-worker.mjs");
        var el = document.createElement("div");
        el.className = "map-canvas";
        box.appendChild(el);
        var pins = JSON.parse(box.dataset.map);
        // data-fly: start over the whole city and fly down to the first pin, buildings rising as it gets close
        var fly = box.hasAttribute("data-fly") && !reduced;
        var map = new ml.Map({
          container: el, style: "https://tiles.openfreemap.org/styles/positron",
          center: fly ? [28.97, 41.04] : pins[0].at, zoom: fly ? 8.6 : +(box.dataset.zoom || 12), pitch: 0,
          cooperativeGestures: true, attributionControl: { compact: true },
        });
        map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        pins.forEach(function (p) {
          var m = document.createElement("div");
          m.className = "map-pin" + (p.main ? " main" : "");
          m.innerHTML = "<span>" + p.label + "</span>";
          new ml.Marker({ element: m, anchor: "bottom" }).setLngLat(p.at).addTo(map);
        });
        map.on("load", function () {
          var first = (map.getStyle().layers.find(function (l) { return l.type === "symbol"; }) || {}).id;
          map.addLayer({ id: "zf-3d", source: "openmaptiles", "source-layer": "building", type: "fill-extrusion", minzoom: 13,
            paint: { "fill-extrusion-color": "#ddd6c9", "fill-extrusion-opacity": 0.9,
              "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 13, 0, 14.5, ["coalesce", ["get", "render_height"], 8]],
              "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0] } }, first);
          box.classList.add("map-on");
          // data-fit: frame every pin (offices, projects) instead of diving onto the first one
          if (box.hasAttribute("data-fit") && pins.length > 1) {
            var bounds = new ml.LngLatBounds(pins[0].at, pins[0].at);
            pins.forEach(function (p) { bounds.extend(p.at); });
            map.fitBounds(bounds, { padding: { top: 90, bottom: 50, left: 70, right: 70 }, maxZoom: +(box.dataset.zoom || 12), pitch: fly ? 35 : 0, duration: fly ? 4200 : 0, essential: false });
          } else if (fly) map.flyTo({ center: pins[0].at, zoom: +(box.dataset.zoom || 12) + 0.8, pitch: 55, bearing: 25, duration: 5200, essential: false, curve: 1.3 });
        });
      }).catch(function () {
        btn.disabled = false;
        btn.textContent = tr("Harita açılamadı, yeniden deneyin", "The map did not load, try again");
      });
    });
  });
  /* ── Visit form: the next fortnight as day chips (a plain date field without this script) ── */
  function buildDays() {
    var box = $("[data-days]");
    if (!box) return;
    $$(".chip", box).forEach(function (c) { c.remove(); });
    var fb = $(".days-fallback", box);
    if (fb) fb.remove();
    var loc = box.dataset.locale || "tr-TR";
    var wd = new Intl.DateTimeFormat(loc, { weekday: "short" }), dm = new Intl.DateTimeFormat(loc, { day: "numeric", month: "short" });
    var full = new Intl.DateTimeFormat(loc, { weekday: "long", day: "numeric", month: "long" });
    var hidden = $('input[name="day"]', box.form || document);
    if (!hidden) { hidden = document.createElement("input"); hidden.type = "hidden"; hidden.name = "day"; box.after(hidden); }
    var d = new Date(); d.setHours(12, 0, 0, 0);
    for (var i = 1; i <= 14; i++) {
      var x = new Date(d); x.setDate(d.getDate() + i);
      var iso = x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
      var lab = document.createElement("label");
      lab.className = "chip";
      lab.innerHTML = '<input type="radio" name="dayc" value="' + iso + '"><span><small>' + wd.format(x) + "</small>" + dm.format(x) + "</span>";
      var inp = lab.firstChild;
      inp.setAttribute("aria-label", full.format(x));
      (function (inp, x) {
        inp.addEventListener("change", function () { hidden.value = inp.value; hidden.dataset.label = full.format(x); });
      })(inp, x);
      if (i === 1) { inp.checked = true; hidden.value = iso; hidden.dataset.label = full.format(x); }
      box.appendChild(lab);
    }
  }
  buildDays();

  /* ── Rails: buttons page through, a thin bar shows where you are ── */
  $$("[data-rail-ctl]").forEach(function (ctl) {
    var rail = document.getElementById(ctl.dataset.railCtl);
    if (!rail) return;
    var barEl = $('[data-rail-bar="' + rail.id + '"]');
    var step = function () { var it = $(".rail-item", rail); return it ? it.getBoundingClientRect().width + parseFloat(getComputedStyle(rail).columnGap || 24) : 320; };
    $$("[data-rail]", ctl).forEach(function (b) {
      b.addEventListener("click", function () { rail.scrollBy({ left: +b.dataset.rail * step() * (innerWidth > 900 ? 2 : 1), behavior: reduced ? "auto" : "smooth" }); });
    });
    var upd = function () {
      var max = rail.scrollWidth - rail.clientWidth;
      var w = rail.clientWidth / rail.scrollWidth;
      if (barEl) { barEl.style.setProperty("--w", (w * 100).toFixed(2) + "%"); barEl.style.setProperty("--x", (max > 0 ? (rail.scrollLeft / max) * (1 - w) * 100 : 0).toFixed(2) + "%"); }
      var bs = $$("[data-rail]", ctl);
      bs[0].disabled = rail.scrollLeft < 4; bs[1].disabled = rail.scrollLeft > max - 4;
    };
    rail.addEventListener("scroll", upd, { passive: true });
    addEventListener("resize", upd);
    upd();
  });

  /* ── FAQ: the answer opens with a short glide (native details underneath) ── */
  if (!reduced) $$(".faq details").forEach(function (d) {
    var sum = $("summary", d), box = $("div", d);
    if (!sum || !box || !box.animate) return;
    sum.addEventListener("click", function (e) {
      e.preventDefault();
      if (d.open) {
        var a = box.animate([{ height: box.offsetHeight + "px", opacity: 1 }, { height: "0px", opacity: 0 }], { duration: 380, easing: "cubic-bezier(.22,.61,.12,1)" });
        a.onfinish = function () { d.open = false; };
      } else {
        d.open = true;
        box.animate([{ height: "0px", opacity: 0 }, { height: box.offsetHeight + "px", opacity: 1 }], { duration: 520, easing: "cubic-bezier(.16,1,.3,1)" });
      }
    });
  });
})();
