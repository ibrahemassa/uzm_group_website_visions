/* Şantiye · page behaviour. One frame loop (loop.mjs) drives Lenis, the time-lapse and the crane cursor.
   The opening runs first (first visit of a session); then the page is built in front of the reader: sections stand
   in scaffolding behind a site net until they arrive, pictures are poured, rebar draws the grid, formwork is struck. */
import Lenis from "../../../assets/vendor/lenis/lenis.mjs";
import { onFrame, wake } from "./loop.mjs";
import { timelapse } from "./timelapse.mjs";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const doc = document.documentElement;
const U = (window.UZM = window.UZM || {});
const reduced = doc.classList.contains("rm") || matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
if (fine) doc.classList.add("fine");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const trNum = (n) => new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

/* ── Smooth scroll on fine pointers ── */
let lenis = null;
if (fine && !reduced) {
  lenis = new Lenis({ lerp: 0.1, smoothWheel: true, prevent: (n) => !!(n.closest && n.closest("dialog, [data-lenis-prevent]")) });
  U.lenis = lenis;
  onFrame((t) => { lenis.raf(t); return !!lenis.isScrolling; });
}
const scrollToEl = (el) => {
  const y = el.getBoundingClientRect().top + scrollY;
  if (lenis) lenis.scrollTo(y, { duration: Math.min(2.4, 0.8 + Math.abs(y - scrollY) / 4000) });
  else scrollTo({ top: y, behavior: "auto" });
};
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest('a[href^="#"]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const id = decodeURIComponent(a.getAttribute("href").slice(1));
  const el = id ? document.getElementById(id) : null;
  if (!el) return;
  e.preventDefault();
  scrollToEl(el);
  history.replaceState(null, "", "#" + id);
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
});

/* ── The opening ── */
const hero = $("#ust");
let demoDone = Promise.resolve();
if (doc.classList.contains("demo")) {
  try { sessionStorage.setItem("sy-demo", "1"); } catch (_) {}
  lenis?.stop();
  const ov = $("#yikim");
  const hooks = { onSay: () => doc.classList.add("say"), onReveal: () => hero.classList.add("is-built") };
  // if three.js is slow to arrive, the calm version plays instead of keeping the template up
  const run = reduced ? crossfade(ov, hooks) : Promise.race([import("./demolish.mjs"), sleep(6000).then(() => null)])
    .then((m) => (m ? m.demolish(ov, hooks) : crossfade(ov, hooks)))
    .catch((e) => { console.warn("Açılış sadeleştirildi.", e); return crossfade(ov, hooks); });
  demoDone = Promise.race([run, sleep(30000)]).then(() => {
    hero.classList.add("is-built");
    doc.classList.remove("demo", "say");
    ov.remove();
    lenis?.start();
    wake();
  });
} else {
  $("#yikim")?.remove();
}
U.demoDone = demoDone;

/* Reduced motion: the template simply gives way to black and the line, then to the page */
function crossfade(ov, hooks) {
  return new Promise((resolve) => {
    let gone = false;
    const go = () => {
      if (gone) return;
      gone = true;
      ov.classList.add("is-black", "is-hit");
      hooks.onSay();
      setTimeout(() => { hooks.onReveal(); ov.classList.add("is-out"); setTimeout(resolve, 750); }, 1300);
    };
    setTimeout(go, Math.max(300, 1200 - performance.now()));
    addEventListener("keydown", go, { once: true, capture: true });
    addEventListener("pointerdown", go, { once: true, capture: true });
  });
}

/* ── Header: away while reading down, back on the way up; the nav marks where you are ── */
const hdr = $("#hdr");
let lastY = scrollY;
onFrame(() => {
  const y = scrollY;
  if (Math.abs(y - lastY) > 4) {
    hdr.classList.toggle("hide", y > lastY && y > 420 && !hdr.contains(document.activeElement));
    lastY = y;
  }
  return false;
});
hdr.addEventListener("focusin", () => hdr.classList.remove("hide"));
const navLinks = $$(".hdr-nav a");
const navIO = new IntersectionObserver((es) => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    navLinks.forEach((a) => { if (a.getAttribute("href") === "#" + e.target.id) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
  }
}, { rootMargin: "-45% 0px -50% 0px" });
navLinks.forEach((a) => { const s = $(a.getAttribute("href")); if (s) navIO.observe(s); });

/* ── The 4D chapter ── */
timelapse($("#izleyin"), { ready: demoDone, reduced });

/* ── Building in front of the reader ── */
const svgNS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(svgNS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  parent?.appendChild(n);
  return n;
};

function netFor(host, roll) {
  const net = document.createElement("div");
  net.className = "net" + (roll ? " roll" : "");
  net.setAttribute("aria-hidden", "true");
  net.innerHTML = '<div class="net-in"><span class="logo logo-group"></span><p>Yapım aşamasında · UZM Group</p></div>';
  host.appendChild(net);
  if (roll) {
    const bar = document.createElement("span");
    bar.className = "net-roller";
    bar.setAttribute("aria-hidden", "true");
    host.appendChild(bar);
  }
  return net;
}

/* A scaffold drawn to the element's size: standards, ledgers, braces, boards and couplers */
function scaffoldFor(host) {
  const pad = parseFloat(getComputedStyle(doc).fontSize) * 1.2;
  const w = host.offsetWidth + pad * 2, h = host.offsetHeight + pad * 2;
  const wrap = document.createElement("div");
  wrap.className = "scf";
  wrap.setAttribute("aria-hidden", "true");
  const svg = el("svg", { viewBox: `0 0 ${w.toFixed(0)} ${h.toFixed(0)}`, preserveAspectRatio: "none" }, wrap);
  const n = Math.max(2, Math.round(w / 160)), m = Math.max(2, Math.round(h / 120));
  const bw = w / n, lh = h / m;
  const lift = (j) => `${(((m - j) / m) * 0.55 + Math.random() * 0.12).toFixed(2)}s`;
  for (let j = 1; j < m; j++) {
    const y = j * lh;
    for (let i = 0; i < n; i++) {
      el("rect", { class: "board", x: (i * bw + 3).toFixed(1), y: (y - 5).toFixed(1), width: (bw - 6).toFixed(1), height: 4, style: `--d:${lift(j)};--bx:${i % 2 ? "-" : ""}140%` }, svg);
    }
  }
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < n; i++) {
      if ((i + j) % 2) continue;
      el("line", { class: "brace", x1: (i * bw).toFixed(1), y1: ((j + 1) * lh).toFixed(1), x2: ((i + 1) * bw).toFixed(1), y2: (j * lh).toFixed(1), pathLength: 1, style: `--d:${lift(j)}` }, svg);
    }
  }
  for (let j = 0; j <= m; j++) el("line", { class: "tube", x1: 0, y1: (j * lh).toFixed(1), x2: w.toFixed(1), y2: (j * lh).toFixed(1), pathLength: 1, style: `--d:${lift(j)}` }, svg);
  for (let i = 0; i <= n; i++) el("line", { class: "tube", x1: (i * bw).toFixed(1), y1: 0, x2: (i * bw).toFixed(1), y2: h.toFixed(1), pathLength: 1, style: `--d:${(0.55 + Math.random() * 0.25).toFixed(2)}s` }, svg);
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) el("rect", { class: "cpl", x: (i * bw - 2.5).toFixed(1), y: (j * lh - 2.5).toFixed(1), width: 5, height: 5, style: `--d:${lift(j)}` }, svg);
  host.appendChild(wrap);
  return wrap;
}

function formworkFor(host) {
  const f = document.createElement("div");
  f.className = "form";
  f.setAttribute("aria-hidden", "true");
  const cols = host.offsetWidth > 700 ? 4 : 3, rows = Math.max(2, Math.round(host.offsetHeight / 180));
  f.style.setProperty("--fc", cols);
  for (let i = 0; i < cols * rows; i++) {
    const p = document.createElement("i");
    const r = Math.floor(i / cols);
    p.style.cssText = `--d:${((rows - 1 - r) * 0.12 + (i % cols) * 0.07 + Math.random() * 0.06).toFixed(2)}s;--fx:${((Math.random() - 0.5) * 30).toFixed(0)}px;--fr:${((Math.random() - 0.5) * 14).toFixed(1)}deg`;
    f.appendChild(p);
  }
  host.appendChild(f);
  return f;
}

function rebarFor(host) {
  const w = host.offsetWidth, h = host.offsetHeight;
  const wrap = document.createElement("div");
  wrap.className = "rbr";
  wrap.setAttribute("aria-hidden", "true");
  const svg = el("svg", { viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: "none" }, wrap);
  const s = 34;
  let k = 0;
  for (let x = 0; x <= w; x += s) el("line", { x1: x, y1: 0, x2: x, y2: h, pathLength: 1, style: `--d:${(k++ * 0.025).toFixed(3)}s` }, svg);
  k = 0;
  for (let y = s / 2; y <= h; y += s) el("line", { x1: 0, y1: y, x2: w, y2: y, pathLength: 1, style: `--d:${(0.25 + k++ * 0.03).toFixed(3)}s` }, svg);
  host.appendChild(wrap);
  return wrap;
}

const builders = $$("[data-build]");
const prepared = new Map();
function prepare(host) {
  if (reduced || prepared.has(host)) return;
  const kind = host.dataset.build;
  host.classList.add("bld");
  if (kind === "scaffold") prepared.set(host, { net: netFor(host, false) });
  else if (kind === "roll") prepared.set(host, { net: netFor(host, true) });
  else if (kind === "strike") prepared.set(host, { form: formworkFor(host) });
  else prepared.set(host, {});
}
async function build(host) {
  if (host.classList.contains("is-in")) return;
  host.classList.add("is-in");
  if (reduced) return;
  const kind = host.dataset.build, p = prepared.get(host) || {};
  if (kind === "scaffold") {
    const scf = scaffoldFor(host);
    await sleep(160);
    p.net.classList.add("drop");
    await sleep(650);
    scf.classList.add("down");
    await sleep(1700);
    scf.remove(); p.net.remove();
  } else if (kind === "roll") {
    await sleep(120);
    p.net.classList.add("drop");
    host.querySelector(".net-roller")?.classList.add("up");
    await sleep(1300);
    p.net.remove(); host.querySelector(".net-roller")?.remove();
  } else if (kind === "strike") {
    await sleep(150);
    p.form.classList.add("strike");
    await sleep(1600);
    p.form.remove();
  } else if (kind === "rebar") {
    const r = rebarFor(host);
    await sleep(30);
    r.classList.add("draw");
    await sleep(900);
    host.classList.add("cast");
    await sleep(900);
    r.classList.add("gone");
    await sleep(700);
    r.remove();
  } else if (kind === "survey") {
    // the survey lines are drawn by CSS once the figure is in
  }
}

const pours = $$(".pour");
const others = $$(".rebar, .sig, .survey");
function startBuilding() {
  builders.forEach(prepare);
  if (reduced) {
    builders.forEach((b) => b.classList.add("is-in"));
    pours.forEach((p) => p.classList.add("is-in"));
    others.forEach((o) => o.classList.add("is-in"));
    return;
  }
  const bio = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { bio.unobserve(e.target); build(e.target); }
  }, { threshold: 0.28, rootMargin: "0px 0px -8% 0px" });
  builders.forEach((b) => bio.observe(b));
  // keyboard users never wait behind a net
  document.addEventListener("focusin", (e) => { const b = e.target.closest?.("[data-build]"); if (b) { bio.unobserve(b); build(b); } });

  let batch = 0, batchT = 0;
  const pio = new IntersectionObserver((es) => {
    const now = performance.now();
    if (now - batchT > 250) batch = 0;
    batchT = now;
    for (const e of es) {
      if (!e.isIntersecting) continue;
      pio.unobserve(e.target);
      e.target.style.setProperty("--pd", (batch++ * 0.12).toFixed(2) + "s");
      e.target.classList.add("is-in");
    }
  }, { threshold: 0.18 });
  pours.forEach((p) => pio.observe(p));
  const oio = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { oio.unobserve(e.target); e.target.classList.add("is-in"); }
  }, { threshold: 0.3 });
  others.forEach((o) => oio.observe(o));
}
// nets go up straight away (below the fold nobody sees them being hung); building starts once the opening is done
if (!reduced) builders.forEach(prepare);
demoDone.then(() => {
  hero.classList.add("is-built");
  startBuilding();
});

/* ── Homes: tabs, plan variants, and the crane that sets each sheet on the table ── */
const IMG = "../assets/img/";
const UNITS = [
  { title: "2+1 Daire", blurb: "Yeni başlangıçlar için: ferah, kullanışlı ve bahçe yaşamına açık.", cover: ["levan--ic--2-1-salon.webp", 1600, 900, "2+1 dairede salon"],
    plans: [["2+1 A", 64.83, 73.83, null, [["levan--plan--2-1-a.webp", 1600, 918, null]]], ["2+1 B", 69.2, 78.86, null, [["levan--plan--2-1-b.webp", 1600, 918, null]]], ["2+1 C", 70.17, 81.13, null, [["levan--plan--2-1-c.webp", 1600, 918, null]]]] },
  { title: "3+1 Daire", blurb: "Aile yaşamına göre kurgulanmış geniş salonlar ve ebeveyn banyosu.", cover: ["levan--ic--3-1-salon.webp", 1600, 900, "3+1 dairede salon"],
    plans: [["3+1 A", 118.41, 135.95, null, [["levan--plan--3-1-a.webp", 1600, 918, null]]], ["3+1 B", 123.43, 141.21, null, [["levan--plan--3-1-b.webp", 1600, 918, null]]], ["3+1 C", 113.07, 127.93, null, [["levan--plan--3-1-c.webp", 1600, 918, null]]]] },
  { title: "4+1 Daire", blurb: "Kalabalık aileler için cömert metrekare, gün ışığı ve geniş balkonlar.", cover: ["levan--avlu-aksam.webp", 1200, 675, "Gün batımında bloklar arası avlu"],
    plans: [["4+1", 155.71, 178.13, null, [["levan--plan--4-1.webp", 1600, 918, null]]]] },
  { title: "4+1 İkiz Villa", blurb: "Bodrum, zemin ve birinci kattan oluşan yaşam; özel bahçe.", cover: ["levan--ikiz-villa-gece.webp", 1600, 1231, "Gece aydınlatmasıyla ikiz villalar"],
    plans: [["4+1 İkiz Villa", 271.02, 310.12, 85.74, [["levan--plan--ikiz-zemin.webp", 1600, 960, "Zemin kat"], ["levan--plan--ikiz-1-kat.webp", 1600, 960, "1. kat"], ["levan--plan--ikiz-bodrum.webp", 1600, 960, "Bodrum"]]]] },
  { title: "5+1 Müstakil Villa", blurb: "Kendi bahçesi ve kendi kapısıyla; gökyüzüyle arada engel yok.", cover: ["levan--villa-gece.webp", 1200, 923, "Gece bir müstakil villa"],
    plans: [["5+1 Müstakil Villa", 329.89, 378.1, null, [["levan--plan--mustakil-zemin.webp", 1600, 960, "Zemin kat"], ["levan--plan--mustakil-1-kat.webp", 1600, 960, "1. kat"], ["levan--plan--mustakil-bodrum.webp", 1600, 960, "Bodrum"]]]] },
  { title: "6+1 Malikane", blurb: "Levan'ın zirvesi: geniş tahsisli bahçesiyle.", cover: ["levan--gece-vaziyet.webp", 1600, 893, "Levan Bahçeşehir gece havadan"],
    plans: [["6+1 Malikane", 268.35, 301.8, 1159.09, [["levan--plan--malikane.webp", 1600, 1194, null]]]] },
];
const homes = $("#konutlar");
if (homes) {
  const tabs = $$('[role="tab"]', homes), panel = $("#home-panel");
  const tEl = $(".home-t", homes), bEl = $(".home-b", homes), vEl = $(".home-vars", homes), mEl = $(".home-m", homes);
  const cover = $(".home-cover img", homes), coverC = $(".home-cover-c", homes);
  const sheet = $(".sheet", homes), sImg = $(".sheet-img", homes), sName = $(".sheet-name", homes), sNo = $(".sheet-tag span:last-child", homes), table = $(".homes-table", homes);
  let cur = { u: 0, p: 0, s: 0 }, seen = false, moving = false, want = null;

  const sheets = () => {
    const out = [];
    UNITS[cur.u].plans.forEach((pl, pi) => pl[4].forEach((sh, si) => out.push({ pi, si, pl, sh })));
    return out;
  };
  const sheetNo = () => {
    let n = 0;
    for (let u = 0; u < cur.u; u++) UNITS[u].plans.forEach((pl) => (n += pl[4].length));
    UNITS[cur.u].plans.forEach((pl, pi) => { if (pi < cur.p) n += pl[4].length; });
    return n + cur.s + 1;
  };
  const renderInfo = () => {
    const unit = UNITS[cur.u], pl = unit.plans[cur.p];
    tEl.textContent = unit.title;
    bEl.textContent = unit.blurb;
    // variants: plan types (A/B/C) or floors (Zemin / 1. kat / Bodrum)
    vEl.textContent = "";
    const opts = unit.plans.length > 1 ? unit.plans.map((p, i) => [p[0], i, 0]) : pl[4].length > 1 ? pl[4].map((s, i) => [s[3], 0, i]) : [];
    vEl.hidden = !opts.length;
    vEl.setAttribute("aria-label", unit.plans.length > 1 ? "Plan tipi" : "Kat");
    for (const [label, pi, si] of opts) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.setAttribute("aria-pressed", String(pi === cur.p && si === cur.s));
      b.addEventListener("click", () => choose(cur.u, pi, si));
      vEl.appendChild(b);
    }
    mEl.innerHTML = "";
    const add = (k, v) => { const d = document.createElement("div"); d.innerHTML = `<dt>${k}</dt><dd>${trNum(v)}<small>m²</small></dd>`; mEl.appendChild(d); };
    add("Net", pl[1]); add("Brüt", pl[2]); if (pl[3]) add(unit.title.includes("Malikane") ? "Bahçe tahsisi" : "Bahçe", pl[3]);
    const c = unit.cover;
    if (!cover.src.endsWith(c[0])) { cover.src = IMG + c[0]; cover.width = c[1]; cover.height = c[2]; cover.alt = c[3] + ", görselleştirme"; coverC.textContent = c[3]; }
  };
  const sheetData = () => {
    const unit = UNITS[cur.u], pl = unit.plans[cur.p], sh = pl[4][cur.s];
    const name = sh[3] ? `${pl[0]} · ${sh[3]}` : pl[0];
    const alt = `${name.replace(" · ", ", ")} kat planı`;
    return { src: IMG + sh[0], w: sh[1], h: sh[2], name, alt, no: `Pafta ${String(sheetNo()).padStart(2, "0")} · Ölçeksiz` };
  };
  const putSheet = (d) => { sImg.src = d.src; sImg.width = d.w; sImg.height = d.h; sImg.alt = d.alt; sName.textContent = d.name; sNo.textContent = d.no; };
  const hoist = () => sheet.offsetTop + sheet.offsetHeight + 60;
  const lower = () => sheet.animate([
    { transform: `translateY(${-hoist()}px) rotate(1.6deg)` },
    { transform: "translateY(10px) rotate(-0.5deg)", offset: 0.7 },
    { transform: "translateY(-4px) rotate(0.25deg)", offset: 0.85 },
    { transform: "translateY(0) rotate(0)" },
  ], { duration: 1250, easing: "cubic-bezier(.25,.65,.3,1)", fill: "both" }).finished;
  const raise = () => sheet.animate([
    { transform: "translateY(0) rotate(0)" },
    { transform: "translateY(6px) rotate(0)", offset: 0.15 },
    { transform: `translateY(${-hoist()}px) rotate(-1.4deg)` },
  ], { duration: 620, easing: "cubic-bezier(.55,0,.8,.2)", fill: "both" }).finished;

  async function choose(u, p, s, focusTab) {
    cur = { u, p, s };
    tabs.forEach((t, i) => { t.setAttribute("aria-selected", String(i === u)); t.tabIndex = i === u ? 0 : -1; });
    panel.setAttribute("aria-labelledby", tabs[u].id);
    if (focusTab) tabs[u].focus();
    renderInfo();
    const d = sheetData();
    if (reduced || !seen) { putSheet(d); return; }
    swap(d);
  }
  // one crane: rapid choices don't queue up, the latest one is what gets set down next
  async function swap(d) {
    want = d;
    if (moving) return;
    moving = true;
    const load = (src) => { const i = new Image(); i.src = src; return i.decode().catch(() => {}); };
    while (want) {
      let x = want;
      want = null;
      await Promise.all([raise(), load(x.src)]);
      if (want) { x = want; want = null; await load(x.src); }
      putSheet(x);
      await lower();
    }
    moving = false;
  }
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => choose(i, 0, 0));
    t.addEventListener("keydown", (e) => {
      const n = tabs.length;
      let k = null;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") k = (i + 1) % n;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") k = (i - 1 + n) % n;
      else if (e.key === "Home") k = 0;
      else if (e.key === "End") k = n - 1;
      if (k === null) return;
      e.preventDefault();
      choose(k, 0, 0, true);
    });
  });
  choose(0, 0, 0);
  // the first sheet is set down by the crane when the table comes into view
  if (!reduced) {
    sheet.style.transform = "translateY(-120%)";
    sheet.style.visibility = "hidden";
    demoDone.then(() => {
      const io = new IntersectionObserver((es) => {
        if (!es[0].isIntersecting) return;
        io.disconnect();
        sheet.style.transform = "";
        sheet.style.visibility = "";
        seen = true;
        moving = true;
        lower().then(() => { moving = false; if (want) swap(want); });
      }, { threshold: 0.35 });
      io.observe(table);
    });
  } else seen = true;
}

/* ── Visit dialog (a demo: nothing leaves the page) ── */
const dlg = $("#randevu");
if (dlg) {
  const form = $(".dlg-form", dlg), wrap = $(".dlg-form-wrap", dlg), done = $(".dlg-done", dlg), err = $(".dlg-err", dlg);
  const day = $("#f-gun", dlg);
  const t = new Date(); t.setMinutes(t.getMinutes() - t.getTimezoneOffset());
  day.min = t.toISOString().slice(0, 10);
  let opener = null;
  const open = (from) => {
    opener = from || document.activeElement;
    wrap.hidden = false; done.hidden = true; err.textContent = "";
    dlg.showModal();
    lenis?.stop();
    $("#f-ad", dlg).focus();
  };
  const close = () => dlg.open && dlg.close();
  dlg.addEventListener("close", () => {
    lenis?.start();
    form.reset();
    $$("[aria-invalid]", form).forEach((f) => f.removeAttribute("aria-invalid"));
    opener?.focus?.({ preventScroll: true });
  });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
  $$("[data-close]", dlg).forEach((b) => b.addEventListener("click", close));
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-open='randevu']");
    if (b) { e.preventDefault(); open(b); }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const bad = [];
    const name = $("#f-ad", form), tel = $("#f-tel", form), ok = $("#f-ok", form);
    if (name.value.trim().length < 3) bad.push([name, "Lütfen adınızı ve soyadınızı yazın."]);
    if (tel.value.replace(/\D/g, "").length < 10) bad.push([tel, "Lütfen size ulaşabileceğimiz bir telefon numarası yazın."]);
    if (!ok.checked) bad.push([ok, "Devam etmek için onay kutusunu işaretleyin."]);
    [name, tel, ok].forEach((f) => f.removeAttribute("aria-invalid"));
    if (bad.length) {
      bad.forEach(([f]) => f.setAttribute("aria-invalid", "true"));
      err.textContent = bad.map((b) => b[1]).join(" ");
      bad[0][0].focus();
      return;
    }
    err.textContent = "";
    wrap.hidden = true;
    done.hidden = false;
    $("h2", done).focus();
  });
}

/* ── The crane cursor ── */
if (fine && !reduced) import("./cursor.mjs").then((m) => { U.crane = m.crane(); }).catch(() => {});
