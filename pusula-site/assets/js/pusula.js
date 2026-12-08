/* Pusula: charts, list filters, live tender status, calendar links and the compass. Vanilla, no dependencies; every
   chart and list is already in the HTML as a table or a list, so without this file nothing is missing, only static. */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var AY = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
  var AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
  var NS = "http://www.w3.org/2000/svg";
  var P = window.Pusula = window.Pusula || {};

  var nf = function (v, dec) {
    return new Intl.NumberFormat("tr-TR", { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 }).format(v);
  };
  var fmtVal = function (v, cfg) {
    if (v == null || isNaN(v)) return "—";
    var s = nf(Math.abs(v), cfg.dec == null ? 1 : cfg.dec);
    var sign = v < 0 ? "−" : "";
    if (cfg.unit === "%") return sign + "%" + s;
    if (cfg.unit === "TL") return sign + s + " TL";
    return sign + s + (cfg.unit && cfg.unit !== "endeks" && cfg.unit !== "adet" ? " " + cfg.unit : "");
  };
  // "2024", "2024-03", "2024-03-15" → Date (UTC noon to dodge time zones)
  var toDate = function (s) {
    s = String(s);
    var y = +s.slice(0, 4), m = s.length >= 7 ? +s.slice(5, 7) - 1 : 0, d = s.length >= 10 ? +s.slice(8, 10) : 1;
    return new Date(Date.UTC(y, m, d, 12));
  };
  var fmtDate = function (s) {
    s = String(s);
    if (s.length === 4) return s;
    var d = toDate(s);
    if (s.length === 7) return AYLAR[d.getUTCMonth()] + " " + d.getUTCFullYear();
    return d.getUTCDate() + " " + AYLAR[d.getUTCMonth()] + " " + d.getUTCFullYear();
  };
  P.fmtVal = fmtVal; P.fmtDate = fmtDate;

  var el = function (tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  var niceTicks = function (lo, hi, n) {
    if (lo === hi) { lo -= 1; hi += 1; }
    var span = hi - lo, step = Math.pow(10, Math.floor(Math.log10(span / n)));
    var err = (n * step) / span;
    if (err <= 0.15) step *= 10; else if (err <= 0.35) step *= 5; else if (err <= 0.75) step *= 2;
    var t0 = Math.floor(lo / step) * step, t1 = Math.ceil(hi / step) * step, out = [];
    for (var t = t0; t <= t1 + step / 2; t += step) out.push(+t.toFixed(10));
    return out;
  };

  /* ── Charts ──
     <div class="chart" data-chart><script type="application/json">{ type, series:[{key,label,color,points}], unit, dec,
     step, events:[[date,label]], zero, range }</script></div>. Range buttons: [data-range="1Y|3Y|5Y|10Y|all"] inside the
     same .chart-card; series chips: input[data-series=key]. */
  function Chart(host) {
    var cfg = JSON.parse($("script", host).textContent);
    this.host = host; this.cfg = cfg; this.range = cfg.range || "all"; this.off = {};
    this.svg = el("svg", { role: "img", "aria-label": host.getAttribute("aria-label") || "" });
    this.tip = document.createElement("div"); this.tip.className = "tip"; this.tip.setAttribute("aria-hidden", "true");
    host.appendChild(this.svg); host.appendChild(this.tip);
    var self = this, card = host.closest(".chart-card") || host.parentNode;
    $$("[data-range]", card).forEach(function (b) {
      b.setAttribute("aria-pressed", b.dataset.range === self.range);
      b.addEventListener("click", function () {
        self.range = b.dataset.range;
        $$("[data-range]", card).forEach(function (x) { x.setAttribute("aria-pressed", x === b); });
        self.draw(true);
      });
    });
    $$("input[data-series]", card).forEach(function (c) {
      self.off[c.dataset.series] = !c.checked;
      c.addEventListener("change", function () { self.off[c.dataset.series] = !c.checked; self.draw(true); });
    });
    new ResizeObserver(function () { self.draw(false); }).observe(host);
    host.addEventListener("pointermove", function (e) { self.hover(e); });
    host.addEventListener("pointerleave", function () { self.unhover(); });
  }
  Chart.prototype.visible = function () {
    var cfg = this.cfg, self = this, series = cfg.series.filter(function (s) { return !self.off[s.key]; });
    var last = 0;
    cfg.series.forEach(function (s) { s.points.forEach(function (p) { last = Math.max(last, toDate(p[0]).getTime()); }); });
    var anyStep = cfg.step || cfg.series.some(function (s) { return s.step; });
    if (anyStep && cfg.stepTo) last = Math.max(last, toDate(cfg.stepTo).getTime());
    var yrs = { "1Y": 1, "3Y": 3, "5Y": 5, "10Y": 10 }[this.range];
    var from = yrs ? last - yrs * 365.25 * 864e5 : -Infinity;
    return { from: from, to: last, series: series.map(function (s) {
      var pts = s.points.map(function (p) { return { t: toDate(p[0]).getTime(), v: p[1], raw: p[0] }; });
      if (cfg.step || s.step) {
        // Event series (policy rate): carry the value up to each change and on to the end.
        var before = pts.filter(function (p) { return p.t < from; }).pop();
        pts = pts.filter(function (p) { return p.t >= from; });
        if (before && isFinite(from)) pts.unshift({ t: from, v: before.v, raw: before.raw });
        if (pts.length) pts.push({ t: last, v: pts[pts.length - 1].v, raw: pts[pts.length - 1].raw, tail: true });
      } else pts = pts.filter(function (p) { return p.t >= from && p.v != null; });
      return { s: s, pts: pts };
    }) };
  };
  Chart.prototype.draw = function () {
    var cfg = this.cfg, svg = this.svg, W = this.host.clientWidth, H = this.host.clientHeight;
    if (!W || !H) return;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var vis = this.visible(); this.vis = vis;
    var all = [];
    vis.series.forEach(function (x) { x.pts.forEach(function (p) { all.push(p); }); });
    if (!all.length) return;
    var bar = cfg.type === "bar";
    var t0 = Math.min.apply(null, all.map(function (p) { return p.t; }));
    var t1 = Math.max.apply(null, all.map(function (p) { return p.t; }));
    var vs = all.map(function (p) { return p.v; });
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    if (cfg.zero !== false && lo > 0 && (bar || cfg.zero)) lo = 0;
    var pad = (hi - lo) * 0.08;
    // Pad below the lowest value, but never push an all-positive series under zero.
    if (!bar && cfg.zero !== true) lo = lo >= 0 && lo - pad < 0 ? 0 : lo - pad;
    hi += pad;
    var ticks = niceTicks(lo, hi, W < 500 ? 4 : 5);
    lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1]);
    var L = W < 500 ? 40 : 54, R = 12, T = 14, B = 26;
    var n = bar ? vis.series[0].pts.length : 0;
    var bw = bar ? (W - L - R) / Math.max(1, n) : 0;
    var x = bar
      ? function (t) { var i = vis.series[0].pts.findIndex(function (p) { return p.t === t; }); return L + bw * (i + 0.5); }
      : function (t) { return t1 === t0 ? (L + W - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R); };
    var y = function (v) { return T + (1 - (v - lo) / (hi - lo)) * (H - T - B); };
    this.x = x; this.y = y; this.L = L; this.R = R; this.W = W; this.T = T; this.B = B; this.H = H;
    var g = el("g", { class: "grid" }, svg), ax = el("g", { class: "axis" }, svg);
    ticks.forEach(function (v) {
      if (v < lo || v > hi) return;
      el("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v === 0 ? "zero" : "" }, g);
      var tx = el("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end" }, ax);
      tx.textContent = cfg.unit === "%" ? "%" + nf(v, Math.abs(ticks[1] - ticks[0]) < 1 ? 1 : 0) : nf(v, Math.abs(ticks[1] - ticks[0]) < 1 ? 1 : 0);
    });
    // x labels: years (or every few years) for long spans, months for short ones.
    var spanY = (t1 - t0) / (365.25 * 864e5);
    if (bar) {
      var every = Math.ceil(n / (W / 54));
      vis.series[0].pts.forEach(function (p, i) {
        if (i % every && i !== n - 1) return;
        var tx = el("text", { x: x(p.t), y: H - 6, "text-anchor": "middle" }, ax);
        tx.textContent = String(p.raw).slice(0, 4);
      });
    } else {
      var d0 = new Date(t0), d1 = new Date(t1), labels = [];
      if (spanY > 2.2) {
        var stepY = Math.max(1, Math.ceil(spanY / (W / 70)));
        for (var yy = d0.getUTCFullYear() + 1; yy <= d1.getUTCFullYear(); yy += stepY) labels.push([Date.UTC(yy, 0, 1), String(yy)]);
      } else {
        var stepM = Math.max(1, Math.ceil((spanY * 12) / (W / 64)));
        for (var dt = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1)); dt <= d1; dt = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + stepM, 1)))
          labels.push([dt.getTime(), AY[dt.getUTCMonth()] + (dt.getUTCMonth() === 0 || labels.length === 0 ? " " + String(dt.getUTCFullYear()).slice(2) : "")]);
      }
      labels.forEach(function (l) {
        if (l[0] < t0 || l[0] > t1) return;
        el("line", { x1: x(l[0]), x2: x(l[0]), y1: H - B, y2: H - B + 4, stroke: "rgba(236,230,216,.18)" }, ax);
        var tx = el("text", { x: x(l[0]), y: H - 6, "text-anchor": "middle" }, ax);
        tx.textContent = l[1];
      });
    }
    // events (e.g. a methodology change), as quiet verticals
    (cfg.events || []).forEach(function (e) {
      var t = toDate(e[0]).getTime();
      if (t < t0 || t > t1) return;
      el("line", { class: "ev", x1: x(t), x2: x(t), y1: T, y2: H - B }, svg);
      var tx = el("text", { class: "ev-l", x: x(t) + 5, y: T + 10 }, svg); tx.textContent = e[1];
    });
    var self = this;
    vis.series.forEach(function (vsr, si) {
      var color = vsr.s.color || "var(--s" + (si + 1) + ")";
      if (bar) {
        var k = vis.series.length, w = Math.max(2, (bw * 0.72) / k);
        vsr.pts.forEach(function (p, i) {
          var bx = L + bw * (i + 0.5) - (w * k) / 2 + w * si;
          var r = el("rect", { class: "bar", x: bx, width: Math.max(1, w - 2), y: y(Math.max(0, p.v)), height: Math.abs(y(p.v) - y(0)), fill: color, rx: 1 }, svg);
          if (i === vsr.pts.length - 1 && cfg.lastHighlight !== false) r.setAttribute("fill", "var(--foil)");
        });
        return;
      }
      var d = "";
      vsr.pts.forEach(function (p, i) {
        var px = x(p.t), py = y(p.v);
        if (!i) d = "M" + px + " " + py;
        else if (cfg.step || vsr.s.step) d += " H" + px + " V" + py;
        else d += " L" + px + " " + py;
      });
      if (cfg.area && vis.series.length === 1) {
        var a = d + " V" + y(Math.max(lo, 0)) + " H" + x(vsr.pts[0].t) + " Z";
        el("path", { d: a, class: "ar", fill: color }, svg);
      }
      var path = el("path", { d: d, class: "ln", stroke: color }, svg);
      if (!reduced && self.animate !== false) {
        var len = path.getTotalLength();
        path.style.strokeDasharray = len; path.style.strokeDashoffset = len;
        path.getBoundingClientRect();
        path.style.transition = "stroke-dashoffset 1.6s cubic-bezier(.22,1,.36,1)";
        path.style.strokeDashoffset = 0;
        path.addEventListener("transitionend", function () { path.style.strokeDasharray = ""; }, { once: true });
      }
    });
    this.animate = false;
    this.xh = el("line", { class: "xh", y1: T, y2: H - B, x1: -10, x2: -10, visibility: "hidden" }, svg);
    this.dots = vis.series.map(function (vsr, si) { return el("circle", { class: "dot", r: 4, cx: -10, cy: -10, visibility: "hidden", fill: vsr.s.color || "var(--s" + (si + 1) + ")" }, svg); });
  };
  Chart.prototype.hover = function (e) {
    if (!this.vis || !this.vis.series.length) return;
    var r = this.host.getBoundingClientRect(), mx = e.clientX - r.left, cfg = this.cfg, self = this;
    var base = this.vis.series[0].pts.filter(function (p) { return !p.tail; });
    var anyStep = cfg.step || this.vis.series.some(function (s) { return s.s.step; });
    if (anyStep) {
      // the value in force at the pointer's date
      var tAt = this.vis.from, all = [];
      this.vis.series.forEach(function (s) { s.pts.forEach(function (p) { all.push(p.t); }); });
      var t0 = Math.min.apply(null, all), t1 = Math.max.apply(null, all);
      tAt = t0 + ((mx - this.L) / (this.W - this.L - this.R)) * (t1 - t0);
      tAt = Math.max(t0, Math.min(t1, tAt));
      var rows = this.vis.series.map(function (s) {
        var cur = null; s.pts.forEach(function (p) { if (p.t <= tAt && !p.tail) cur = p; });
        if (!cur) cur = s.pts[0];
        return { s: s.s, p: cur };
      });
      var px = this.x(tAt);
      this.xh.setAttribute("visibility", "visible");
      this.xh.setAttribute("x1", px); this.xh.setAttribute("x2", px);
      rows.forEach(function (row, i) { self.dots[i].setAttribute("visibility", "visible"); self.dots[i].setAttribute("cx", px); self.dots[i].setAttribute("cy", self.y(row.p.v)); });
      var head = cfg.step ? (cfg.stepLabel || "Geçerli oran") + " · " + fmtDate(rows[0].p.raw) + " kararı" : fmtDate(new Date(tAt).toISOString().slice(0, 10));
      this.showTip(px, Math.min.apply(null, rows.map(function (r) { return self.y(r.p.v); })), head, rows);
      return;
    }
    var best = null, bd = Infinity;
    base.forEach(function (p) { var d = Math.abs(self.x(p.t) - mx); if (d < bd) { bd = d; best = p; } });
    if (!best) return;
    var rows2 = this.vis.series.map(function (s) {
      var m = null; s.pts.forEach(function (p) { if (p.t === best.t) m = p; });
      return { s: s.s, p: m };
    });
    var bx = this.x(best.t);
    this.xh.setAttribute("visibility", "visible");
    this.xh.setAttribute("x1", bx); this.xh.setAttribute("x2", bx);
    rows2.forEach(function (row, i) {
      if (!row.p || cfg.type === "bar") { self.dots[i].setAttribute("visibility", "hidden"); return; }
      self.dots[i].setAttribute("visibility", "visible");
      self.dots[i].setAttribute("cx", bx); self.dots[i].setAttribute("cy", self.y(row.p.v));
    });
    var top = Math.min.apply(null, rows2.filter(function (r) { return r.p; }).map(function (r) { return self.y(r.p.v); }));
    this.showTip(bx, top, fmtDate(best.raw), rows2);
  };
  Chart.prototype.showTip = function (px, py, head, rows) {
    var cfg = this.cfg, html = "<b>" + head + "</b>";
    rows.forEach(function (row, i) {
      if (!row.p) return;
      html += (rows.length > 1 ? '<i style="background:' + (row.s.color || "var(--s" + (i + 1) + ")") + '"></i>' + row.s.label + " " : "") + "<span>" + fmtVal(row.p.v, row.s.unit ? row.s : cfg) + "</span><br>";
    });
    this.tip.innerHTML = html.replace(/<br>$/, "");
    var x = Math.max(80, Math.min(this.W - 80, px));
    this.tip.style.left = x + "px"; this.tip.style.top = Math.max(40, py) + "px";
    this.tip.classList.add("on");
  };
  Chart.prototype.unhover = function () {
    this.tip.classList.remove("on");
    if (this.xh) this.xh.setAttribute("visibility", "hidden");
    (this.dots || []).forEach(function (d) { d.setAttribute("visibility", "hidden"); });
  };
  P.Chart = Chart;
  var chartIO = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return;
      chartIO.unobserve(e.target);
      try { e.target.__chart = new Chart(e.target); } catch (err) { console.warn("chart", err); }
    });
  }, { rootMargin: "120px 0px" });
  P.initCharts = function (root) { $$("[data-chart]", root).forEach(function (h) { if (!h.__chart) chartIO.observe(h); }); };
  P.initCharts();

  /* ── List filters ──
     <div data-filter> holds controls and one [data-list] of [data-item]s. Controls:
       [data-f=key] buttons (one value each, data-v; "" = all, aria-pressed), input[data-fc=key] checkboxes (any of),
       input[data-fs] search, select[data-sort] (data-k on items: date/ndate…), [data-count], [data-empty].
     Items carry data-<key>="a b" (space-separated values) and data-text. State goes to the URL query. */
  $$("[data-filter]").forEach(function (box) {
    var list = $("[data-list]", box) || box, items = $$("[data-item]", list);
    var countEl = $("[data-count]", box), empty = $("[data-empty]", box), search = $("[data-fs]", box), sort = $("select[data-sort]", box);
    var state = {}, q = new URLSearchParams(location.search);
    var keys = {};
    $$("[data-f]", box).forEach(function (b) { keys[b.dataset.f] = 1; });
    // A button marked data-default is the starting choice for its key when the URL doesn't say otherwise.
    Object.keys(keys).forEach(function (k) { var d = $("[data-f=" + k + "][data-default]", box); state[k] = q.get(k) || (d ? d.dataset.v : ""); });
    if (search && q.get("q")) search.value = q.get("q");
    var apply = function (push) {
      var text = search ? search.value.trim().toLocaleLowerCase("tr") : "";
      var checks = {};
      $$("input[data-fc]", box).forEach(function (c) { (checks[c.dataset.fc] = checks[c.dataset.fc] || []); if (c.checked) checks[c.dataset.fc].push(c.value); });
      var n = 0;
      items.forEach(function (it) {
        var ok = true;
        for (var k in state) if (state[k] && (" " + (it.dataset[k] || "") + " ").indexOf(" " + state[k] + " ") < 0) ok = false;
        for (var c in checks) if ((" " + (it.dataset[c] || "") + " ").split(" ").filter(function (v) { return v && checks[c].indexOf(v) >= 0; }).length === 0) ok = false;
        if (ok && text && (it.dataset.text || it.textContent).toLocaleLowerCase("tr").indexOf(text) < 0) ok = false;
        it.hidden = !ok; if (ok) n++;
      });
      $$("[data-f]", box).forEach(function (b) { b.setAttribute("aria-pressed", (state[b.dataset.f] || "") === (b.dataset.v || "")); });
      if (countEl) countEl.textContent = n + " sonuç";
      if (empty) empty.hidden = n > 0;
      if (push) {
        var p = new URLSearchParams(location.search);
        for (var s in state) state[s] ? p.set(s, state[s]) : p.delete(s);
        text ? p.set("q", text) : p.delete("q");
        var qs = p.toString();
        history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
      }
      if (window.UZM && UZM.relayout) UZM.relayout();
    };
    $$("[data-f]", box).forEach(function (b) {
      b.addEventListener("click", function () { state[b.dataset.f] = b.dataset.v || ""; apply(true); });
    });
    $$("input[data-fc]", box).forEach(function (c) { c.addEventListener("change", function () { apply(true); }); });
    if (search) search.addEventListener("input", function () { apply(true); });
    if (sort) sort.addEventListener("change", function () {
      var k = sort.value, dir = sort.selectedOptions[0].dataset.dir === "asc" ? 1 : -1;
      items.slice().sort(function (a, b) {
        var x = a.dataset[k] || "", y = b.dataset[k] || "";
        if (!x) return 1; if (!y) return -1;
        return x < y ? -dir : x > y ? dir : 0;
      }).forEach(function (it) { list.appendChild(it); });
    });
    apply(false);
  });

  /* ── Tenders: status and countdown from the visitor's clock, so a page built days ago still marks past ones ── */
  var today = new Date();
  var dayDiff = function (iso) {
    var d = toDate(iso.slice(0, 10)), t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate(), 12);
    return Math.round((d.getTime() - t) / 864e5);
  };
  $$("[data-tender]").forEach(function (row) {
    var iso = row.dataset.when;
    if (!iso || row.dataset.status === "iptal") return;
    var left = dayDiff(iso), st = left < 0 ? "gecmis" : left <= 7 ? "yakin" : "acik";
    var pill = $(".pill", row), cd = $("[data-left]", row);
    row.dataset.status = st;
    row.classList.toggle("is-past", st === "gecmis");
    if (pill) { pill.className = "pill st-" + st; pill.textContent = st === "gecmis" ? "Geçmiş" : st === "yakin" ? (left === 0 ? "Bugün" : "Bu hafta") : "Açık"; }
    if (cd) {
      if (st === "gecmis") cd.innerHTML = '<span class="nd">' + (-left) + " gün önce</span>";
      else if (left === 0) cd.innerHTML = "Bugün<small>" + (row.dataset.time || "") + "</small>";
      else cd.innerHTML = left + "<small>gün kaldı</small>";
    }
    var ics = $("[data-ics]", row); if (ics) ics.hidden = st === "gecmis";
  });

  /* Unit prices: one item at a time, or all as small multiples. */
  var bfButtons = $$("[data-bf]");
  if (bfButtons.length) {
    var grid = $(".bf-grid");
    bfButtons.forEach(function (b) {
      b.addEventListener("click", function () {
        var k = b.dataset.bf;
        bfButtons.forEach(function (x) { x.setAttribute("aria-pressed", x === b); });
        $$("[data-bf-item]").forEach(function (c) { c.hidden = Boolean(k) && c.dataset.bfItem !== k; });
        grid.classList.toggle("one", Boolean(k));
        $$("[data-bf-item]:not([hidden]) [data-chart]").forEach(function (h) { if (h.__chart) h.__chart.draw(); });
      });
    });
  }

  /* Calendar subscription: a webcal:// link opens the visitor's calendar app (http(s) pages only). */
  $$("[data-webcal]").forEach(function (a) {
    if (!/^https?:$/.test(location.protocol)) return;
    a.href = new URL(a.getAttribute("href"), location.href).href.replace(/^https?:/, "webcal:");
  });

  /* Copy link */
  $$("[data-copy]").forEach(function (b) {
    b.addEventListener("click", function () {
      var done = function () { var t = b.textContent; b.textContent = "Kopyalandı"; setTimeout(function () { b.textContent = t; }, 1600); };
      if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(done, function () {});
    });
  });

  /* The compass in the hero leans toward the pointer (a little), like a needle near iron. */
  var cp = $(".compass");
  if (cp && !reduced && matchMedia("(pointer: fine)").matches) {
    var raf = 0, lastE = null;
    addEventListener("pointermove", function (e) {
      lastE = e;
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        var r = cp.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        var a = Math.atan2(lastE.clientX - cx, cy - lastE.clientY) * 180 / Math.PI;
        cp.style.setProperty("--nd", Math.max(-32, Math.min(32, a * 0.35)).toFixed(1) + "deg");
      });
    }, { passive: true });
  }
})();
