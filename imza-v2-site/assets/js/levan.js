/* Levan Bahçeşehir page: chapter index, the chronograph, day/night aerial, the six standards, site plan zones, plan
   sheets, a day under the sun's arc, the amenities menu, 360° tours. */
(function () {
  var U = window.UZM, $ = U.$, $$ = U.$$, clamp = U.clamp;
  var A = U.assets;

  /* Chapter index: shown between the hero and the footer; the chapter whose top has passed 40% of the screen is lit. */
  var toc = $(".toc"), tocLinks = $$(".toc a");
  var chapters = tocLinks.map(function (a) { return document.getElementById(a.getAttribute("href").slice(1)); });
  var hero = $(".ph"), footer = $(".ftr");
  var lastToc = -1;
  U.onScroll.push(function (y, vh) {
    var show = hero.getBoundingClientRect().bottom < vh * 0.35 && footer.getBoundingClientRect().top > vh * 0.6;
    toc.classList.toggle("on", show);
    var cur = -1;
    chapters.forEach(function (s, i) { if (s.getBoundingClientRect().top < vh * 0.4) cur = i; });
    if (cur !== lastToc) {
      tocLinks.forEach(function (a, i) { if (i === cur) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current"); });
      lastToc = cur;
    }
  });

  /* II. The lantern: night over the project; a warm pool of light shows the same view by day. The pointer carries
     it (easing behind), a finger drags its knob, the arrow keys move it, and the knob lights the whole scene. On first
     sight it drifts once across the picture, as if someone were walking with it, until the visitor takes it. */
  var ln = $(".lantern"), knob = $(".ln-knob", ln);
  var W = 1, H = 1, R = 200, lx = 0.5, ly = 0.52, tx = lx, ty = ly, raf = 0, touched = false, full = false, lnDrag = false;
  var paint = function () {
    ln.style.setProperty("--lx", (lx * W).toFixed(1) + "px");
    ln.style.setProperty("--ly", (ly * H).toFixed(1) + "px");
  };
  var follow = function () {
    cancelAnimationFrame(raf);
    (function step() {
      var k = U.reduced ? 1 : 0.16;
      lx += (tx - lx) * k; ly += (ty - ly) * k;
      paint();
      if (Math.abs(tx - lx) + Math.abs(ty - ly) > 0.0008) raf = requestAnimationFrame(step); else { lx = tx; ly = ty; paint(); }
    })();
  };
  var aim = function (x, y) { tx = clamp(x, 0.03, 0.97); ty = clamp(y, 0.04, 0.96); follow(); };
  var take = function () { if (!touched) { touched = true; ln.classList.add("touched"); } };
  var setR = function () { ln.style.setProperty("--lr", (full ? Math.hypot(W, H) * 1.15 : R).toFixed(0) + "px"); };
  U.onLayout.push(function () { W = ln.clientWidth || 1; H = ln.clientHeight || 1; R = clamp(W * 0.17, 105, 250); setR(); paint(); });
  var rel = function (e) { var r = ln.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  ln.addEventListener("pointermove", function (e) {
    if (e.pointerType === "mouse" || lnDrag) { take(); var p = rel(e); aim(p[0], p[1]); }
  });
  knob.addEventListener("pointerdown", function (e) { if (e.pointerType === "mouse") return; lnDrag = true; take(); knob.setPointerCapture(e.pointerId); });
  knob.addEventListener("pointermove", function (e) { if (lnDrag) { var p = rel(e); aim(p[0], p[1]); } });
  var lnUp = function () { lnDrag = false; };
  knob.addEventListener("pointerup", lnUp); knob.addEventListener("pointercancel", lnUp);
  knob.addEventListener("click", function () {
    full = !full; take();
    knob.setAttribute("aria-pressed", full);
    knob.firstChild.textContent = full ? "Sahneyi yeniden geceye çevirin" : "Sahnenin tamamını gündüz gösterin";
    ln.classList.toggle("full", full);
    setR();
  });
  knob.addEventListener("keydown", function (e) {
    var d = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.07], ArrowDown: [0, 0.07] }[e.key];
    if (!d) return;
    e.preventDefault(); take(); aim(tx + d[0], ty + d[1]);
  });
  if (!U.reduced) {
    var drift = 0;
    var lio = new IntersectionObserver(function (es) {
      if (!es[0].isIntersecting) { cancelAnimationFrame(drift); return; }
      if (touched) return;
      var t0 = performance.now();
      cancelAnimationFrame(drift);
      (function walk(t) {
        if (touched) return;
        var k = (t - t0) / 1000;
        if (k > 9) { aim(0.5, 0.55); return; }
        tx = 0.5 + Math.sin(k * 0.7) * 0.32; ty = 0.55 + Math.sin(k * 1.3 + 0.6) * 0.16;
        lx += (tx - lx) * 0.06; ly += (ty - ly) * 0.06; paint();
        drift = requestAnimationFrame(walk);
      })(t0);
    }, { threshold: 0.55 });
    lio.observe(ln);
  }

  /* V. Each home's picture can turn into its plan: the published plan, redrawn as a champagne line, writes itself
     over the darkened picture (pointing at it, or with its button). */
  $$(".unit-pic").forEach(function (f) {
    var b = $(".unit-draw", f), on = false;
    var set = function () { f.classList.toggle("drawn", on || f.classList.contains("hover")); };
    b.addEventListener("click", function () { on = !on; b.setAttribute("aria-pressed", on); set(); });
    if (U.fine) {
      f.addEventListener("pointerenter", function () { f.classList.add("hover"); set(); });
      f.addEventListener("pointerleave", function () { f.classList.remove("hover"); set(); });
    }
  });

  /* III. The six standards: the item nearest the middle of the screen is lit and its picture rises into the arch. */
  var whyItems = $$(".why-item"), whyPics = $$(".why-pics img"), whyRoll = $(".why-roll"), whyCap = $(".why-cap");
  var whyCur = 0;
  var whySet = function (i) {
    if (i === whyCur) return;
    whyPics.forEach(function (p, k) { p.classList.toggle("was", k === whyCur); p.classList.toggle("on", k === i); });
    whyItems.forEach(function (it, k) { it.classList.toggle("on", k === i); });
    whyRoll.style.setProperty("--i", i);
    whyCap.textContent = whyItems[i].dataset.cap;
    whyCur = i;
  };
  var wide = matchMedia("(min-width: 901px)");
  U.onScroll.push(function (y, vh) {
    if (!wide.matches) return;
    var best = 0, bestD = Infinity;
    whyItems.forEach(function (it, k) {
      var r = it.getBoundingClientRect();
      var d = Math.abs(r.top + r.height / 2 - vh / 2);
      if (d < bestD) { bestD = d; best = k; }
    });
    whySet(best);
  });

  /* IV. The site plan: while on screen it lights the three zones in turn, until the visitor picks one. */
  var map = $(".vz-map"), holes = $$(".vz-hole"), edges = $$(".vz-edge"), pins = $$(".vz-pin"), zones = $$(".zone");
  var zoneBtns = zones.map(function (z) { return $("h3 button", z); });
  var DWELL = 3600, auto = !U.reduced, seen = false, timer = 0, zActive = null;
  var zSet = function (i, running) {
    zActive = i;
    map.classList.toggle("lit", i !== null);
    holes.forEach(function (h, k) { h.classList.toggle("on", k === i); });
    edges.forEach(function (h, k) { h.classList.toggle("on", k === i); });
    pins.forEach(function (p, k) { p.setAttribute("aria-pressed", k === i); });
    zoneBtns.forEach(function (b, k) { b.setAttribute("aria-pressed", k === i); });
    zones.forEach(function (z, k) {
      z.classList.toggle("dim", i !== null && k !== i);
      z.classList.remove("run", "on");
      if (k === i) {
        z.style.setProperty("--dwell", DWELL + "ms");
        void z.offsetWidth;
        z.classList.add(running ? "run" : "on");
      }
    });
  };
  var cycle = function () {
    clearInterval(timer);
    if (!auto || !seen) return;
    zSet(zActive === null ? 0 : zActive, true);
    timer = setInterval(function () { zSet(((zActive === null ? -1 : zActive) + 1) % 3, true); }, DWELL);
  };
  var pick = function (i) { auto = false; clearInterval(timer); zSet(i, false); };
  pins.forEach(function (p, i) {
    p.addEventListener("click", function () { pick(i); });
    p.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") pick(i); });
  });
  zones.forEach(function (z, i) {
    zoneBtns[i].addEventListener("click", function () { pick(i); });
    z.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") pick(i); });
  });
  if (auto) {
    new IntersectionObserver(function (es) {
      seen = es[0].isIntersecting;
      if (seen) cycle(); else clearInterval(timer);
    }, { threshold: 0.4 }).observe(map);
  }

  /* V. Plan sheets: the flats' variants share one sheet with tabs; the villas show their three floors. */
  var sheet = function (key, w, h, label) { return { src: A + "img/levan--plan--" + key + ".webp", w: w, h: h, label: label }; };
  var floors = function (base) { return [sheet(base + "-zemin", 1600, 960, "Zemin kat"), sheet(base + "-1-kat", 1600, 960, "1. kat"), sheet(base + "-bodrum", 1600, 960, "Bodrum")]; };
  var UNITS = [
    { title: "2+1 Daire", sheets: [sheet("2-1-a", 1600, 918, "2+1 A"), sheet("2-1-b", 1600, 918, "2+1 B"), sheet("2-1-c", 1600, 918, "2+1 C")] },
    { title: "3+1 Daire", sheets: [sheet("3-1-a", 1600, 918, "3+1 A"), sheet("3-1-b", 1600, 918, "3+1 B"), sheet("3-1-c", 1600, 918, "3+1 C")] },
    { title: "4+1 Daire", sheets: [sheet("4-1", 1600, 918, "4+1")] },
    { title: "4+1 İkiz Villa", sheets: floors("ikiz") },
    { title: "5+1 Müstakil Villa", sheets: floors("mustakil") },
    { title: "6+1 Malikane", sheets: [sheet("malikane", 1600, 1194, "6+1")] }
  ];
  $$(".unit-open").forEach(function (b) {
    b.addEventListener("click", function () {
      var u = UNITS[+b.dataset.unit];
      U.openPlan({ title: u.title, sheets: u.sheets, start: +b.dataset.sheet }, b);
    });
  });

  /* VII. 360° tours: Kuula loads only after "start"; the dates switch the tour, live or not. */
  var stage = $(".tour-stage"), dateBtns = $$(".tour-dates button"), when = $(".tour-when time"), tab = $(".tour-tab");
  var url = function (id) { return "https://kuula.co/share/collection/" + id + "?logo=1&info=0&fs=1&vr=0&initload=1&autorotate=0.1&thumbs=1"; };
  var tourAt = 0;
  var label = function (b) { return b.querySelector("time").textContent; };
  var load = function () {
    var b = dateBtns[tourAt];
    var f = $("iframe", stage);
    if (!f) {
      f = document.createElement("iframe");
      f.setAttribute("allow", "fullscreen; xr-spatial-tracking; gyroscope; accelerometer");
      f.allowFullscreen = true;
      stage.appendChild(f);
    }
    f.title = "Levan Bahçeşehir şantiyesinin " + label(b) + " tarihli 360° turu";
    f.src = url(b.dataset.id);
    stage.classList.add("live");
  };
  $(".tour-start").addEventListener("click", load);
  dateBtns.forEach(function (b, i) {
    b.addEventListener("click", function () {
      tourAt = i;
      dateBtns.forEach(function (o, k) { o.setAttribute("aria-pressed", k === i); });
      when.textContent = label(b); when.setAttribute("datetime", b.dataset.date);
      tab.href = url(b.dataset.id);
      if (stage.classList.contains("live")) load();
    });
  });

  (function () {
    if (!$("#dial")) return;
    /* ── II. The chronograph: turn the hand to the minutes you have; each ring fills toward its place and lights when
       the place is within reach. A focusable range input carries the same value for the keyboard and screen readers. ── */
    var dial = $("#dial"), dialBox = $(".loc-dial"), dialIn = $(".dial-in");
    var ticks = dial.querySelector(".ticks"), NS = U.NS;
    for (var i = 0; i < 60; i++) {
      if (i % 15 === 0) continue;
      var ang = (i / 60) * Math.PI * 2, q = i % 5 === 0, r1 = q ? 186 : 190, r2 = 198;
      var l = document.createElementNS(NS, "line");
      l.setAttribute("x1", (220 + Math.sin(ang) * r1).toFixed(2)); l.setAttribute("y1", (220 - Math.cos(ang) * r1).toFixed(2));
      l.setAttribute("x2", (220 + Math.sin(ang) * r2).toFixed(2)); l.setAttribute("y2", (220 - Math.cos(ang) * r2).toFixed(2));
      l.setAttribute("class", q ? "tick q" : "tick");
      ticks.appendChild(l);
    }
    var DEST = [{ m: 15, r: 168, n: "5. Levent" }, { m: 20, r: 146, n: "İstanbul Havalimanı" }, { m: 15, r: 124, n: "İSTOÇ" }];
    var arcs = $$(".arc", dial), goals = $$(".goal", dial), hand = $(".hand", dial), rdN = $(".rd-n", dial), rdL = $(".rd-l", dial);
    var destBtns = $$(".dests button");
    goals.forEach(function (g, k) {
      var a = DEST[k].m * 6 * Math.PI / 180;
      g.setAttribute("transform", "translate(" + (220 + Math.sin(a) * DEST[k].r).toFixed(1) + " " + (220 - Math.cos(a) * DEST[k].r).toFixed(1) + ")");
    });
    var mins = 0;
    var listNames = function (ns) { return ns.length < 2 ? ns.join("") : ns.slice(0, -1).join(", ") + " ve " + ns[ns.length - 1]; };
    var setMin = function (m) {
      mins = clamp(m, 0, 30);
      hand.style.setProperty("--deg", (mins * 6).toFixed(2) + "deg");
      var names = [];
      DEST.forEach(function (d, k) {
        var reach = mins >= d.m - 0.01;
        arcs[k].style.strokeDashoffset = (60 - Math.min(mins, d.m)).toFixed(2);
        arcs[k].classList.toggle("reach", reach);
        goals[k].classList.toggle("reach", reach);
        destBtns[k].classList.toggle("reach", reach);
        if (reach) names.push(d.n);
      });
      var n = Math.round(mins);
      rdN.textContent = n;
      rdL.textContent = n >= 20 ? "+ İSTANBUL HAVALİMANI" : n >= 15 ? "5. LEVENT · İSTOÇ" : "YOLDA";
      dialIn.value = n;
      dialIn.setAttribute("aria-valuetext", n + " dakika: " + (names.length ? listNames(names) : "henüz bir varış noktası yok"));
    };
    var sweepRaf = 0;
    var sweepTo = function (to, from) {
      cancelAnimationFrame(sweepRaf);
      if (U.reduced) { setMin(to); return; }
      var a = from === undefined ? mins : from, t0 = performance.now(), D = 500 + Math.abs(to - a) * 45;
      (function tick(t) {
        var k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
        setMin(a + (to - a) * e);
        if (k < 1) sweepRaf = requestAnimationFrame(tick);
      })(t0);
    };
    var press = function (k) { destBtns.forEach(function (b, j) { b.setAttribute("aria-pressed", j === k); }); };
    destBtns.forEach(function (b, k) { b.addEventListener("click", function () { press(k); sweepTo(DEST[k].m); }); });
    dialIn.addEventListener("input", function () { cancelAnimationFrame(sweepRaf); press(-1); setMin(+dialIn.value); });
    var fromPointer = function (e) {
      var r = dial.getBoundingClientRect();
      var dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      var deg = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
      var m = deg / 6;
      if (m > 30) m = m > 45 ? 0 : 30;
      return m;
    };
    var dragging = false;
    dialBox.addEventListener("pointerdown", function (e) {
      dragging = true; dialBox.classList.add("dragging"); dialBox.setPointerCapture(e.pointerId);
      cancelAnimationFrame(sweepRaf); press(-1); setMin(fromPointer(e));
    });
    dialBox.addEventListener("pointermove", function (e) { if (dragging) setMin(fromPointer(e)); });
    var endDrag = function () { if (!dragging) return; dragging = false; dialBox.classList.remove("dragging"); sweepTo(Math.round(mins)); };
    dialBox.addEventListener("pointerup", endDrag);
    dialBox.addEventListener("pointercancel", endDrag);
    setMin(15);
    if (!U.reduced) {
      setMin(0);
      var dio = new IntersectionObserver(function (es) {
        if (!es[0].isIntersecting) return;
        dio.disconnect();
        setTimeout(function () { if (mins === 0) { press(0); sweepTo(15, 0); } }, 300);
      }, { threshold: 0.5 });
      dio.observe(dialBox);
    }
  })();

  (function () {
    if (!$(".day")) return;
    /* ── VI. The sun crosses the day's arc as the section is read; the moment nearest it is lit ── */
    var day = $(".day"), arcP = $(".da-lit"), arcSvg = $(".day-arc"), sun = $(".sun"), dayFigs = $$(".day-f");
    var dayTop = 0, dayH = 0, arcBox = null, figX = [], arcLen = arcP.getTotalLength(), lastT = -1, dayOn = false;
    U.onLayout.push(function () {
      var r = day.getBoundingClientRect();
      dayTop = r.top + scrollY; dayH = day.offsetHeight;
      dayOn = getComputedStyle(sun).display !== "none";
      var ar = arcSvg.getBoundingClientRect();
      arcBox = { x: ar.left - r.left, y: ar.top - r.top, w: ar.width, h: ar.height };
      figX = dayFigs.map(function (f) { return f.offsetLeft + f.offsetWidth / 2; });
      lastT = -1;
    });
    U.onScroll.push(function (y, vh) {
      if (!dayOn) return;
      var start = dayTop - vh * 0.75, end = dayTop + dayH - vh * 0.45;
      var t = U.reduced ? 0.5 : clamp((y - start) / Math.max(1, end - start), 0, 1);
      if (Math.abs(t - lastT) < 0.001) return;
      lastT = t;
      var p = arcP.getPointAtLength(t * arcLen);
      var x = arcBox.x + (p.x / 1000) * arcBox.w, yy = arcBox.y + (p.y / 500) * arcBox.h;
      sun.style.setProperty("--sx", x.toFixed(1) + "px"); sun.style.setProperty("--sy", yy.toFixed(1) + "px");
      day.style.setProperty("--t", t.toFixed(4));
      var lit = 0, bd = Infinity;
      figX.forEach(function (fx, i) { var d = Math.abs(fx - x); if (d < bd) { bd = d; lit = i; } });
      day.classList.toggle("running", t > 0 && t < 1);
      dayFigs.forEach(function (f, i) { f.classList.toggle("lit", i === lit); });
    });
  })();

  (function () {
    if (!$(".amen-list")) return;
    /* ── VII. Amenities: the picture comes to the cursor ── */
    var list = $(".amen-list"), prev = $(".amen-preview"), prevArch = $(".amen-preview .arch");
    if (U.fine) {
      var imgs = {};
      var px = -400, py = -400, tx = px, ty = py, running = false, active = null;
      var loop = function () {
        px += (tx - px) * 0.14; py += (ty - py) * 0.14;
        prev.style.setProperty("--x", (px - 115).toFixed(1) + "px");
        prev.style.setProperty("--y", (py - 330).toFixed(1) + "px");
        if (active || Math.abs(tx - px) > 0.5) requestAnimationFrame(loop); else running = false;
      };
      var start = function () { if (!running) { running = true; requestAnimationFrame(loop); } };
      $$("span", list).forEach(function (sp) {
        sp.addEventListener("pointerenter", function (e) {
          list.classList.add("hovering");
          $$("span", list).forEach(function (o) { o.classList.toggle("cur", o === sp); });
          var key = sp.dataset.img;
          if (!key) { prev.classList.remove("on"); active = null; return; }
          if (!imgs[key]) {
            var im = new Image();
            im.src = A + "img/" + key + ".webp"; im.alt = ""; im.decoding = "async";
            prevArch.appendChild(im); imgs[key] = im;
          }
          Object.keys(imgs).forEach(function (k) { imgs[k].classList.toggle("on", k === key); });
          if (!active) { px = tx = e.clientX; py = ty = e.clientY; }
          active = key;
          prev.classList.add("on");
          start();
        });
      });
      list.addEventListener("pointermove", function (e) { tx = e.clientX; ty = e.clientY; start(); });
      list.addEventListener("pointerleave", function () { list.classList.remove("hovering"); prev.classList.remove("on"); active = null; });
    }
  })();

  U.relayout();
})();
