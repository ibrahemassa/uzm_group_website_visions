/* Pencere · Vision 13. The screen becomes a window onto Levan.
 *
 * One WebGL canvas lies over the page and paints only inside the windows cut into it. Each window is a rectangle of
 * the physical screen; behind it is a scene in centimetres, and each frame the camera is put at the viewer's eye and
 * given the off-axis frustum through that rectangle (offaxis.mjs). The windows scroll with the page while the eye
 * stays put, so even scrolling shows them the way walking past real windows would. The eye comes from the webcam
 * (after consent), a phone's tilt, the pointer, or ?head=sim.
 *
 * Without WebGL, or with reduced motion, every window is a still picture (CSS parallax without reduced motion).
 */
import Lenis from "../../../assets/vendor/lenis/lenis.mjs";

const doc = document.documentElement;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const Q = new URLSearchParams(location.search);
const reducedPref = matchMedia("(prefers-reduced-motion: reduce)").matches;
const coarse = matchMedia("(pointer: coarse)").matches;
const low = coarse || Math.min(screen.width, screen.height) < 700 || Q.has("lite");
const IMG = "../assets/img/";
const fmt = (n) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const P = (window.PENCERE = { live: false });

function webglOK() {
  if (Q.get("gl") === "0") return false;
  try { const c = document.createElement("canvas"); return !!c.getContext("webgl2"); } catch (_) { return false; }
}
const canGL = webglOK();
if (!canGL) doc.classList.add("nogl");

/* ── Smooth scroll (not with reduced motion): keeps the canvas and the page in the same frame ── */
let lenis = null;
if (!reducedPref) {
  lenis = new Lenis({ lerp: 0.1, smoothWheel: true, prevent: (n) => !!(n.closest && n.closest("dialog, [data-lenis-prevent]")) });
  P.lenis = lenis;
}
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest('a[href^="#"]');
  if (!a || e.defaultPrevented) return;
  const id = a.getAttribute("href");
  const el = id === "#top" ? document.body : $(id);
  if (!el) return;
  e.preventDefault();
  if (lenis) lenis.scrollTo(id === "#top" ? 0 : el, { offset: -70 });
  else scrollTo({ top: id === "#top" ? 0 : el.getBoundingClientRect().top + scrollY - 70, behavior: "auto" });
  if (id !== "#top") { el.setAttribute("tabindex", "-1"); el.focus({ preventScroll: true }); }
});

/* ── Header: light over the dark window, linen over the walls ── */
const hd = $("#hd"), hero = $(".hero");
function headerState() { hd.classList.toggle("on-dark", hero.getBoundingClientRect().bottom > 64); }
headerState();
addEventListener("scroll", headerState, { passive: true });

/* ── Dialogs: native modal dialogs; focus goes back where it came from ── */
const dlgs = { visit: $("#dlg-visit"), cal: $("#dlg-cal"), cam: $("#dlg-cam") };
let opener = null;
function openDlg(name, from) {
  const d = dlgs[name];
  if (!d || d.open) return;
  opener = from || document.activeElement;
  if (name === "cal") syncCal();
  if (name === "visit") resetVisit();
  if (name === "cam") prepCam();
  lenis?.stop();
  d.showModal();
}
Object.values(dlgs).forEach((d) => {
  d.addEventListener("close", () => {
    lenis?.start();
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  });
  // a click on the backdrop closes
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  $$("[data-close]", d).forEach((b) => b.addEventListener("click", () => d.close()));
});
$$("[data-open]").forEach((b) => b.addEventListener("click", () => openDlg(b.dataset.open, b)));

/* ── Visit booking (a demo: nothing is sent) ── */
const visit = $("[data-visit]"), done = $("[data-done]"), err = $("[data-err]");
function resetVisit() {
  visit.hidden = false; done.hidden = true; err.hidden = true;
  const day = $("#v-day");
  const t = new Date(); t.setDate(t.getDate() + 1);
  day.min = t.toISOString().slice(0, 10);
}
visit.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = new FormData(visit);
  const miss = [];
  if (!String(f.get("name") || "").trim()) miss.push("adınızı");
  if (String(f.get("tel") || "").replace(/\D/g, "").length < 10) miss.push("geçerli bir telefon numarası");
  if (!f.get("kvkk")) miss.push("iletişim iznini");
  $$("input[required]", visit).forEach((i) => i.setAttribute("aria-invalid", String((i.type === "checkbox" ? !i.checked : !String(i.value).trim()) || (i.type === "tel" && String(i.value).replace(/\D/g, "").length < 10))));
  if (miss.length) {
    err.textContent = "Lütfen " + miss.join(", ") + " ekleyin.";
    err.hidden = false;
    const first = $('[aria-invalid="true"]', visit);
    first && first.focus();
    return;
  }
  const name = String(f.get("name")).trim().split(/\s+/)[0];
  $("[data-done-h]").textContent = `Teşekkürler, ${name}.`;
  visit.hidden = true;
  done.hidden = false;
  done.focus();
  visit.reset();
  $$("[aria-invalid]", visit).forEach((i) => i.removeAttribute("aria-invalid"));
});

/* ── Homes and plans ── */
const UNITS = {
  "2-1": { title: "2+1 Daire", kind: "Daire", blurb: "Yeni başlangıçlar için: ferah, kullanışlı ve bahçe yaşamına açık.", set: "variants", plans: [["2+1 A", 64.83, 73.83, "levan--plan--2-1-a"], ["2+1 B", 69.2, 78.86, "levan--plan--2-1-b"], ["2+1 C", 70.17, 81.13, "levan--plan--2-1-c"]] },
  "3-1": { title: "3+1 Daire", kind: "Daire", blurb: "Aile yaşamına göre kurgulanmış geniş salonlar ve ebeveyn banyosu.", set: "variants", plans: [["3+1 A", 118.41, 135.95, "levan--plan--3-1-a"], ["3+1 B", 123.43, 141.21, "levan--plan--3-1-b"], ["3+1 C", 113.07, 127.93, "levan--plan--3-1-c"]] },
  "4-1": { title: "4+1 Daire", kind: "Daire", blurb: "Kalabalık aileler için cömert metrekare, gün ışığı ve geniş balkonlar.", set: "single", plans: [["4+1", 155.71, 178.13, "levan--plan--4-1"]] },
  "ikiz-villa": { title: "4+1 İkiz Villa", kind: "Villa", blurb: "Bodrum, zemin ve birinci kattan oluşan yaşam; özel bahçe.", set: "floors", net: 271.02, gross: 310.12, garden: 85.74, plans: [["Zemin kat", 0, 0, "levan--plan--ikiz-zemin"], ["1. kat", 0, 0, "levan--plan--ikiz-1-kat"], ["Bodrum", 0, 0, "levan--plan--ikiz-bodrum"]] },
  "mustakil-villa": { title: "5+1 Müstakil Villa", kind: "Villa", blurb: "Kendi bahçesi ve kendi kapısıyla; gökyüzüyle arada engel yok.", set: "floors", net: 329.89, gross: 378.1, plans: [["Zemin kat", 0, 0, "levan--plan--mustakil-zemin"], ["1. kat", 0, 0, "levan--plan--mustakil-1-kat"], ["Bodrum", 0, 0, "levan--plan--mustakil-bodrum"]] },
  malikane: { title: "6+1 Malikane", kind: "Malikane", blurb: "Levan'ın zirvesi: geniş tahsisli bahçesiyle.", set: "single", net: 268.35, gross: 301.8, garden: 1159.09, plans: [["6+1 Malikane", 0, 0, "levan--plan--malikane"]] },
};
const ASPECT = { "levan--plan--malikane": 1600 / 1194 };
const aspectOf = (img) => ASPECT[img] || (/ikiz|mustakil/.test(img) ? 1600 / 960 : 1600 / 918);
let unitId = "2-1", sheetIdx = 0, sheetsWin = null;
const tabs = $$("[data-tabs] [role=tab]");
function sheetSet(u) {
  return { kind: u.set, sheets: u.plans.map(([label, , , img]) => ({ img: IMG + img + ".webp", aspect: aspectOf(img), label })) };
}
function renderUnit(id, focusIdx = 0) {
  const u = UNITS[id];
  unitId = id; sheetIdx = focusIdx;
  tabs.forEach((t) => { const on = t.dataset.unit === id; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; });
  const panel = $("[data-unit-panel]");
  panel.setAttribute("aria-labelledby", "t-" + id);
  $("[data-u-kind]").textContent = u.kind;
  $("[data-u-title]").textContent = u.title;
  $("[data-u-blurb]").textContent = u.blurb;
  const sh = $("[data-u-sheets]");
  sh.innerHTML = "";
  if (u.plans.length > 1) {
    u.plans.forEach(([label], i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.setAttribute("aria-pressed", String(i === focusIdx));
      b.addEventListener("click", () => focusSheet(i));
      sh.appendChild(b);
    });
  }
  sh.hidden = u.plans.length < 2;
  sheetsWin?.show(sheetSet(u), focusIdx);
  focusSheet(focusIdx, true);
}
function focusSheet(i, quiet) {
  const u = UNITS[unitId];
  sheetIdx = i;
  const [label, net, gross, img] = u.plans[i];
  $$("[data-u-sheets] button").forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
  const m = u.set === "variants" || u.plans.length === 1 && net ? { net, gross } : { net: u.net, gross: u.gross, garden: u.garden };
  const dl = $("[data-u-m]");
  dl.innerHTML = "";
  const add = (k, v) => { const d = document.createElement("div"); d.innerHTML = `<dt>${k}</dt><dd>${fmt(v)}<small>m²</small></dd>`; dl.appendChild(d); };
  add("Net", m.net); add("Brüt", m.gross); if (m.garden) add("Bahçe", m.garden);
  const title = u.set === "floors" ? `${u.title} · ${label}` : label;
  const poster = $("[data-plan-poster]");
  poster.src = IMG + img + ".webp";
  poster.alt = `${title} planı`;
  poster.width = 1600; poster.height = Math.round(1600 / aspectOf(img));
  $("[data-plan-cap]").textContent = title;
  const open = $("[data-u-open]");
  open.href = IMG + img + ".webp";
  if (!quiet || sheetsWin) sheetsWin?.focus(i);
}
tabs.forEach((t, i) => {
  t.addEventListener("click", () => renderUnit(t.dataset.unit));
  t.addEventListener("keydown", (e) => {
    const k = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    let j = null;
    if (k) j = (i + k + tabs.length) % tabs.length;
    if (e.key === "Home") j = 0;
    if (e.key === "End") j = tabs.length - 1;
    if (j === null) return;
    e.preventDefault();
    tabs[j].focus();
    renderUnit(tabs[j].dataset.unit);
  });
});

/* ── Amenities window ── */
const AM = [
  { name: "Kapalı havuz", img: "levan--tesis--havuz", alt: "Ahşap çıtalı tavanın altında kapalı havuz", depth: "havuz", aspect: 620 / 789, near: 0.36, far: 1.4 },
  { name: "Hamam", img: "levan--tesis--hamam", alt: "Mermer kurnaları ve turkuaz çinileriyle hamam", depth: "hamam", aspect: 1.5, near: 0.36, far: 1.25 },
  { name: "Golf sahası", img: "levan--gun--golf", alt: "Villaların önündeki golf sahasında vuruş yapan bir golfçü", depth: "golf", aspect: 1920 / 810, near: 0.38, far: 1.8, focus: [0.46, 0.5] },
  { name: "Spor salonu", img: "levan--tesis--spor-salonu", alt: "Ahşap kaplı spor salonunda koşu bandı ve bisiklet", depth: "spor", aspect: 1, near: 0.36, far: 1.2 },
];
let amWin = null;
$$("[data-am] button").forEach((b) => b.addEventListener("click", () => {
  const i = +b.dataset.slide, a = AM[i];
  $$("[data-am] button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  const p = $("[data-am-poster]");
  p.src = IMG + a.img + ".webp"; p.alt = a.alt;
  $("[data-am-cap]").textContent = a.name;
  amWin?.setSlide(i);
}));

/* ── No 3D: the windows are still pictures, with a gentle pointer parallax unless motion is reduced ── */
if (!reducedPref) {
  let raf = 0;
  addEventListener("pointermove", (e) => {
    if (P.live || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const nx = e.clientX / innerWidth - 0.5, ny = e.clientY / innerHeight - 0.5;
      $$(".win").forEach((w) => { w.style.setProperty("--px", (-nx * 14).toFixed(1) + "px"); w.style.setProperty("--py", (-ny * 10).toFixed(1) + "px"); });
    });
  }, { passive: true });
}

/* ── Dock and status ── */
const dock = $("[data-dock]"), st = $("[data-st]"), face = $("[data-face] i");
const STATUS = {
  pointer: coarse ? "Parmağınızla bakıyorsunuz" : "Fare ile bakıyorsunuz",
  tilt: "Telefonun eğimiyle bakıyorsunuz",
  sim: "Test yolu · head=sim",
  asking: "Kamera izni bekleniyor…",
  loading: "Yüz bulma modeli yükleniyor…",
  searching: "Kamera açık · yüzünüz aranıyor",
  tracking: "Kamera açık · yüzünüz izleniyor",
  noface: "Yüz bulunamadı · kameraya dönün",
  nogl: "Bu tarayıcıda 3B kapalı · durağan pencereler",
  rm: "Hareket azaltma açık · durağan pencereler",
};
function status(key, text) {
  dock.dataset.state = key;
  st.textContent = text || STATUS[key] || key;
}
const camBtns = $$("[data-cam]");
function camUI(on) {
  camBtns.forEach((b) => {
    if (b.hasAttribute("data-cam-dock")) {
      $("[data-cam-l]", b).textContent = on ? "Kamerayı durdurun" : "Kamerayla bakın";
      $("[data-cam-s]", b).textContent = on ? "Durdur" : "Kamera";
      b.setAttribute("aria-pressed", String(on));
    }
    else b.textContent = on ? "Kamerayı durdurun" : "Kamerayla bakın";
  });
}

/* ── Camera consent ── */
let tracker = null;
const camErr = $("[data-cam-err]"), camGo = $("[data-cam-go]");
function prepCam() {
  const insecure = !window.isSecureContext;
  $("[data-insecure]").hidden = !insecure;
  camGo.disabled = insecure;
  camErr.hidden = true;
}
camBtns.forEach((b) => b.addEventListener("click", () => {
  if (tracker) { tracker.stop(); tracker = null; camUI(false); return; }
  openDlg("cam", b);
}));
const CAM_ERR = {
  denied: "Kamera izni verilmedi. İzni tarayıcınızın adres çubuğundaki simgeden açabilirsiniz; o zamana kadar fareyle bakabilirsiniz.",
  nocamera: "Bu cihazda kullanılabilir bir kamera bulunamadı.",
  insecure: "Bu sayfa güvenli bağlantı (https) üzerinden açılmadığı için tarayıcınız kameraya izin vermiyor.",
  model: "Yüz bulma modeli yüklenemedi. Sayfayı yenileyip yeniden deneyin.",
};
camGo.addEventListener("click", async () => {
  if (!P.live) start3D();
  if (!P.eye) return;
  camGo.disabled = true;
  camErr.hidden = true;
  let mod;
  try { mod = await import("./head.mjs"); } catch (_) { showCamErr("model"); return; }
  let recentred = false, frames = 0;
  const t = new mod.HeadTracker(P.eye, {
    onStatus: (s) => {
      if (s === "loading" && dlgs.cam.open) dlgs.cam.close();
      if (s === "off") { status(P.eye.mode === "tilt" ? "tilt" : "pointer"); return; }
      status(s);
    },
    onFace: (f) => {
      if (!f) return;
      face.style.left = (f.x * 100).toFixed(1) + "%";
      face.style.top = (f.y * 100).toFixed(1) + "%";
      // the first steady look at the screen becomes the middle of the window
      if (!recentred && ++frames > 10) { recentred = true; P.eye.recentre(); }
    },
  });
  tracker = P.tracker = t;
  dock.dataset.mode = "head";
  camUI(true);
  try {
    await t.start();
  } catch (e) {
    tracker = null;
    dock.dataset.mode = P.eye.mode;
    camUI(false);
    t.stop();
    showCamErr(e.code || "model");
    status("error", e.code === "denied" ? "Kamera izni verilmedi" : e.code === "insecure" ? "Kamera için https gerekli" : e.code === "nocamera" ? "Kamera bulunamadı" : "Kamera başlatılamadı");
  } finally {
    camGo.disabled = !window.isSecureContext;
  }
});
function showCamErr(code) {
  camErr.textContent = CAM_ERR[code] || CAM_ERR.model;
  camErr.hidden = false;
  if (!dlgs.cam.open) openDlg("cam", camBtns[0]), (camErr.hidden = false), (camErr.textContent = CAM_ERR[code] || CAM_ERR.model);
}

/* ── Tilt (phones) ── */
$$("[data-tilt]").forEach((b) => b.addEventListener("click", async () => {
  if (!P.live) start3D();
  if (!P.eye) return;
  if (P.eye.mode === "tilt") { P.eye.stopTilt(); status("pointer"); return; }
  try {
    await P.eye.startTilt();
    status("tilt");
  } catch (e) {
    status("error", e.message === "denied" ? "Eğim izni verilmedi" : "Bu cihaz eğim bilgisi vermiyor");
  }
}));

/* ── Calibration ── */
const calW = $("[data-cal-w]"), calD = $("[data-cal-d]");
function syncCal() {
  if (!P.eye) { calW.value = 34; calD.value = 60; }
  else { calW.value = P.eye.width; calD.value = P.eye.dist; }
  $("[data-cal-w-o]").textContent = calW.value + " cm";
  $("[data-cal-d-o]").textContent = calD.value + " cm";
}
calW.addEventListener("input", () => { P.eye?.calibrate({ width: +calW.value }); $("[data-cal-w-o]").textContent = calW.value + " cm"; });
calD.addEventListener("input", () => { P.eye?.calibrate({ dist: +calD.value }); $("[data-cal-d-o]").textContent = calD.value + " cm"; });
$("[data-cal-reset]").addEventListener("click", () => { P.eye?.resetCalibration(); syncCal(); });
$$("[data-centre]").forEach((b) => b.addEventListener("click", () => P.eye?.recentre()));

/* ── Reduced motion: a calm path, with 3D one deliberate click away ── */
const btn3d = $("[data-3d]");
btn3d.addEventListener("click", () => {
  try { sessionStorage.setItem("pencere-3d", "1"); } catch (_) {}
  doc.classList.remove("rm");
  btn3d.hidden = true;
  start3D();
});

renderUnit("2-1");

if (!canGL) {
  status("nogl");
  camBtns.forEach((b) => (b.hidden = true));
  $$("[data-tilt]").forEach((b) => (b.hidden = true));
} else if (doc.classList.contains("rm")) {
  status("rm");
  btn3d.hidden = false;
} else {
  start3D();
}

/* Lenis needs a frame loop even without 3D */
if (lenis && !P.live) {
  const tick = (t) => { if (!P.live) { lenis.raf(t); requestAnimationFrame(tick); } };
  requestAnimationFrame(tick);
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
async function start3D() {
  if (P.live || P.starting || !canGL) return;
  P.starting = true;
  const THREE = await import("three");
  const [{ Eye }, { kooima, rectCorners }, { createVitrine }, { createDiorama }, { createSheets }] = await Promise.all([
    import("./eye.mjs"), import("./offaxis.mjs"), import("./vitrine.mjs"), import("./diorama.mjs"), import("./sheets.mjs"),
  ]);
  const eye = (P.eye = new Eye({ reduced: reducedPref }));
  dock.dataset.mode = eye.mode;
  status(eye.mode === "sim" ? "sim" : "pointer");
  eye.on((type, v) => { if (type === "mode") { dock.dataset.mode = v; if (v === "pointer") status("pointer"); } });

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: !low, alpha: true, powerPreference: "high-performance", stencil: false });
  } catch (_) {
    P.starting = false;
    doc.classList.add("nogl");
    status("nogl");
    return;
  }
  const dpr = Math.min(devicePixelRatio || 1, low ? 1.25 : 1.6);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setSize(innerWidth, innerHeight);
  const cv = renderer.domElement;
  cv.className = "stage";
  cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);
  P.renderer = renderer;

  /* windows */
  const wins = (P.wins = []);
  const add = (name, w, o = {}) => {
    const el = $(`[data-win="${name}"]`);
    if (!el) return;
    const x = { name, el, w, gain: o.gain ?? 1, lim: o.lim, key: "" };
    wins.push(x);
    return x;
  };
  const loadEl = $("[data-load]"), loadN = $("[data-load-n]"), loadBar = $("[data-load-bar]"), loadT = $("[data-load-t]");
  const vit = createVitrine({
    renderer, low,
    modelUrl: new URL("../../../assets/model/levan.glb", import.meta.url).href,
    onProgress: (p) => { const n = Math.round(p * 100); loadN.textContent = n; loadBar.style.width = n + "%"; },
    onReady: (e) => {
      if (e) { loadT.textContent = "Maket yüklenemedi"; loadN.textContent = "—"; return; }
      loadEl.classList.add("done");
      loadEl.setAttribute("aria-hidden", "true");
      if (hero.getBoundingClientRect().bottom > innerHeight * 0.5) setTimeout(() => eye.playIntro(), 600);
    },
  });
  add("vitrine", vit);
  // each picture comes with its depth map and a background plate (what lies behind its near objects); see _src/depth.py
  const D = (name, img, aspect, near, far, o = {}) => ({ img: IMG + img + ".webp", depth: "assets/depth/" + name + ".png", bg: "assets/depth/" + name + "-bg.webp", aspect, near, far, ...o });
  // a picture holds only so much of the world: its window takes the eye's movement damped, and softly capped
  const REACH = [7, 4.5];
  const dio = (name, slides, o) => add(name, createDiorama({ slides, low, eye, wall: o?.wall, reach: REACH[0] }), { gain: 0.56, lim: REACH });
  dio("villa", [D("villa", "levan--ikiz-villa", 1600 / 1231, 0.34, 1.6, { focus: [0.5, 0.56] })]);
  dio("aksam", [D("aksam", "levan--villa-aksam", 1920 / 810, 0.32, 1.1, { focus: [0.5, 0.5] })]);
  dio("avluaksam", [D("avlu-aksam", "levan--avlu-aksam", 1200 / 675, 0.32, 1.7)]);
  dio("salon", [D("salon", "levan--ic--2-1-salon", 1600 / 900, 0.4, 1.0, { mask: true, focus: [innerWidth < 700 ? 0.7 : 0.5, 0.5], outside: D("avlu", "levan--avlu", 1800 / 1013, 2.4, 7.5, { haze: 0.1, focus: [0.5, 0.42] }) })], { wall: "#e3ddd2" });
  amWin = dio("amenities", AM.map((a) => D(a.depth, a.img, a.aspect, a.near, a.far, { focus: a.focus })), { wall: "#100f0d" })?.w;
  dio("gece", [D("gece", "levan--gece-vaziyet", 1600 / 893, 0.5, 2.4, { focus: [0.5, 0.5] })]);
  dio("saha", [D("saha", "saha--kazi-havadan", 1776 / 801, 0.45, 2.1)], { wall: "#e3ddd2" });
  sheetsWin = createSheets({ low });
  add("plans", sheetsWin, { gain: 0.75 });
  sheetsWin.show(sheetSet(UNITS[unitId]), sheetIdx);

  // load each window's pictures as it comes near
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    const x = wins.find((w) => w.el === e.target);
    x?.w.load?.();
    io.unobserve(e.target);
  }), { rootMargin: "120% 0px" });
  wins.forEach((x) => x.w.load && io.observe(x.el));

  /* the frame loop */
  const corners = rectCorners(1, 1);
  const pe = new THREE.Vector3(), e0 = new THREE.Vector3();
  let last = performance.now(), lastKey = "", dirty = true;
  addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); dirty = true; });
  eye.on(() => { dirty = true; });
  document.addEventListener("visibilitychange", () => { dirty = true; last = performance.now(); });
  const em = { ray: $("[data-em-ray]"), eye: $("[data-em-eye]"), x: $("[data-em-x]"), z: $("[data-em-z]") };
  let emT = 0;
  function eyeMap() {
    const W = eye.width, k = 60 / W, sx = 80, sy = 40;
    const ex = sx + eye.pos.x * k, ey = Math.min(146, sy + eye.pos.z * k);
    const L = sx - 30, R = sx + 30, back = 4;
    const ext = (px) => ex + (px - ex) * ((back - ey) / (sy - ey));
    em.ray.setAttribute("d", `M${ex.toFixed(1)} ${ey.toFixed(1)} L${ext(L).toFixed(1)} ${back} L${ext(R).toFixed(1)} ${back} Z`);
    em.eye.setAttribute("cx", ex.toFixed(1));
    em.eye.setAttribute("cy", ey.toFixed(1));
    em.x.textContent = "x " + (eye.pos.x >= 0 ? "+" : "−") + Math.abs(eye.pos.x).toFixed(1);
    em.z.textContent = "z " + eye.pos.z.toFixed(0) + " cm";
  }

  function frame(now) {
    requestAnimationFrame(frame);
    lenis?.raf(now);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (document.hidden) return;
    const moved = eye.update(dt, now);
    const vw = innerWidth, vh = innerHeight, s = eye.cmPerPx;
    let need = moved || dirty, key = "";
    const list = [];
    for (const x of wins) {
      if (!x.w.ready) continue;
      const r = x.el.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw || r.width < 2) continue;
      // only the windows on screen tick: loops pause when they are scrolled away
      if (x.w.tick && x.w.tick(dt)) need = true;
      key += `${x.name}${r.left | 0},${r.top.toFixed(1)},${r.width | 0},${r.height | 0};`;
      list.push([x, r]);
    }
    if (key !== lastKey) { need = true; lastKey = key; }
    if (!need) return;
    dirty = false;
    if (moved && now - emT > 50 && hero.getBoundingClientRect().bottom > 0) { emT = now; eyeMap(); }
    renderer.setScissorTest(false);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.setScissorTest(true);
    for (const [x, r] of list) {
      const w = r.width * s, h = r.height * s;
      const cx = (r.left + r.width / 2 - vw / 2) * s, cy = (vh / 2 - (r.top + r.height / 2)) * s;
      x.w.layout(w, h, cx);
      pe.set(eye.pos.x - cx, eye.pos.y - cy, eye.pos.z);
      if (x.gain !== 1) {
        // pictures only hold so much of the world: their windows take the eye's movement damped and softly capped,
        // so even a head leaning far to one side never sees past what the picture knows
        e0.set(-cx, 0, eye.dist);
        pe.sub(e0).multiplyScalar(x.gain);
        if (x.lim) {
          pe.x = x.lim[0] * Math.tanh(pe.x / x.lim[0]);
          pe.y = x.lim[1] * Math.tanh(pe.y / x.lim[1]);
          pe.z = Math.max(-0.2 * eye.dist, Math.min(0.5 * eye.dist, pe.z));
        }
        pe.add(e0);
      }
      rectCorners(w, h, corners);
      kooima(x.w.camera, corners[0], corners[1], corners[2], pe, x.w.near ?? 1, x.w.far ?? 20000);
      const y = vh - r.bottom;
      renderer.setViewport(r.left, y, r.width, r.height);
      renderer.setScissor(r.left, y, r.width, r.height);
      x.w.beforeRender?.({ w: r.width * dpr, h: r.height * dpr });
      renderer.render(x.w.scene, x.w.camera);
    }
  }
  P.live = true;
  P.starting = false;
  doc.classList.add("live");
  eyeMap();
  requestAnimationFrame(frame);
}
