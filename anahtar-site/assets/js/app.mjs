/* Anahtar · the page. Chooses between the drive and the plain document, hands over the keys, and runs the parts
 * of the interface that are ordinary HTML: the stop panel (it borrows the document's own sections, so both views
 * show exactly the same content), the stop list, the booking dialog, the plan tabs and the HUD. */
import { STOPS } from "./stops.mjs";
import { Sound } from "./audio.mjs";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const doc = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const params = new URLSearchParams(location.search);
const coarse = matchMedia("(pointer: coarse)").matches || params.has("touch");
const phoneQ = matchMedia("(max-width: 760px)");
if (coarse) doc.classList.add("coarse");

const live = $("#live");
const say = (msg) => { live.textContent = ""; setTimeout(() => (live.textContent = msg), 60); };

function webgl() {
  try { const c = document.createElement("canvas"); return !!c.getContext("webgl2"); } catch (_) { return false; }
}
const canGL = webgl();
const sound = new Sound();
let drive = null, booting = null, mode = "klasik", unlocked = false;

/* ═══ Modes ═══ */
function setMode(next, { focus = true, target = null } = {}) {
  if (next === "drive" && !canGL) return;
  mode = next;
  closePanel({ returnFocus: false, now: true });
  sessionStorage.setItem("anahtar-mode", next);
  if (next === "drive") {
    closePanel({ returnFocus: false });
    doc.classList.remove("mode-klasik");
    doc.classList.add("mode-drive");
    scrollTo(0, 0);
    if (!drive && !booting) boot();
    if (drive && unlocked) drive.setPaused(false);
    if (focus) setTimeout(() => (unlocked ? $("#surus") : $("#fob-btn")).focus({ preventScroll: true }), 60);
  } else {
    closePanel({ returnFocus: false });
    drive?.setPaused(true);
    sound.quiet();
    doc.classList.remove("mode-drive", "intro", "panel-open");
    doc.classList.add("mode-klasik");
    if (focus) {
      const el = target ? document.getElementById(target) : $("#klasik");
      if (el) { el.setAttribute("tabindex", el.getAttribute("tabindex") ?? "-1"); el.focus({ preventScroll: true }); el.scrollIntoView({ block: "start" }); }
    }
  }
}

document.addEventListener("click", (ev) => {
  const go = ev.target.closest("[data-go]");
  if (go) {
    ev.preventDefault();
    const d = go.closest("dialog");
    if (d) d.close();
    setMode(go.dataset.go === "drive" ? "drive" : "klasik");
  }
});

/* ═══ The key fob, and loading the model behind it ═══ */
const fobBtn = $("#fob-btn"), fobFill = $("#fob-fill"), fobPct = $("#fob-pct"), fobStatus = $("#fob-status");
function setProgress(p) {
  fobFill.style.strokeDashoffset = String(339.3 * (1 - p));
  fobPct.textContent = Math.round(p * 100);
}
async function boot() {
  doc.classList.add("intro");
  booting = (async () => {
    try {
      const { createDrive } = await import("./drive.mjs");
      drive = await createDrive({ host: $("#stage"), tags: $("#tags"), minimap: $("#minimap"), flash: $("#flash"), onProgress: setProgress });
      window.ANAHTAR.drive = drive;
      wireDrive();
      $(".fob-screen").classList.add("ready");
      fobBtn.disabled = false;
      fobStatus.textContent = coarse ? "Hazır · kilidi açmak için dokunun" : "Hazır · kilidi açmak için basın ya da Enter";
      if (document.activeElement === document.body || document.activeElement === fobBtn) fobBtn.focus({ preventScroll: true });
    } catch (err) {
      console.warn("Anahtar: the drive could not start", err);
      const note = $("#k-note");
      note.hidden = false;
      note.textContent = "Sürüş deneyimi bu cihazda başlatılamadı; tüm içerik aşağıda.";
      setMode("klasik", { focus: false });
    }
  })();
}

function unlock() {
  if (unlocked || !drive) return;
  unlocked = true;
  sound.init();
  if (sound.on) sound.chirp();
  syncSound();
  fobBtn.classList.add("pressed");
  setTimeout(() => fobBtn.classList.remove("pressed"), 160);
  doc.classList.add("unlocked");
  setTimeout(() => doc.classList.remove("intro"), 700);
  const hud = $("#hud");
  hud.hidden = false;
  drive.unlock();
  $("#surus").setAttribute("tabindex", "-1");
  $("#surus").focus({ preventScroll: true });
  say("Kilit açıldı. Levan'ın girişindesiniz. Ok tuşları ya da W, A, S, D ile sürün; Duraklar listesinden sürmeden de gezebilirsiniz.");
}
fobBtn.addEventListener("click", unlock);
fobBtn.addEventListener("pointerdown", () => fobBtn.classList.add("pressed"));
fobBtn.addEventListener("pointerup", () => fobBtn.classList.remove("pressed"));
addEventListener("keydown", (ev) => {
  if (mode !== "drive" || unlocked || !drive) return;
  if ((ev.key === "Enter" || ev.key === " ") && !ev.target.closest?.("a, button:not(#fob-btn)")) { ev.preventDefault(); unlock(); }
});
// the fob leans toward the pointer
$("#fob").addEventListener("pointermove", (ev) => {
  if (reduced) return;
  const fob = $("#fob-body"), r = fob.getBoundingClientRect();
  const x = (ev.clientX - (r.left + r.width / 2)) / innerWidth, y = (ev.clientY - (r.top + r.height / 2)) / innerHeight;
  fob.style.setProperty("--ry", `${x * 30}deg`);
  fob.style.setProperty("--rx", `${-y * 24 + 4}deg`);
});
$("#stage").addEventListener("pointerdown", () => drive?.skipIntro());

/* ═══ The panel: borrows a section of the document while it is open ═══ */
const panel = $("#panel"), panelBody = $("#panel-body"), kicker = $("#panel-kicker"), tourBox = $("#panel-tour");
let shown = null, holder = null, returnTo = null, shownStop = null;
function restoreSection() {
  if (shown && holder) { holder.replaceWith(shown); }
  shown = null; holder = null; shownStop = null;
}
function openPanel(id, { stop = null, focus = false } = {}) {
  const sec = document.getElementById(id);
  if (!sec) return;
  if (shown !== sec) {
    restoreSection();
    holder = document.createComment("panel");
    sec.before(holder);
    panelBody.append(sec);
    shown = sec;
  }
  shownStop = stop;
  for (const img of sec.querySelectorAll('img[loading="lazy"]')) img.loading = "eager";
  kicker.textContent = stop ? `Durak ${stop.n} / 08 · ${stop.name}` : "Levan Bahçeşehir";
  panel.setAttribute("aria-labelledby", sec.querySelector("h2")?.id || "panel-kicker");
  panel.hidden = false;
  if (focus) returnTo = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
  void panel.offsetWidth; // start the slide from where the panel waits, off-screen
  panel.classList.add("on");
  if (focus) panelBody.focus({ preventScroll: true });
  doc.classList.add("panel-open");
  drive?.setPanel(true, phoneQ.matches ? 2 : 1);
  tourBox.hidden = !(drive?.tourOn && stop);
  panelBody.scrollTop = 0;
}
function closePanel({ returnFocus = true, now = false } = {}) {
  if (!shown) return;
  const hadFocus = panel.contains(document.activeElement);
  panel.classList.remove("on");
  doc.classList.remove("panel-open");
  drive?.setPanel(false, 0);
  if (returnFocus && hadFocus) (returnTo && document.contains(returnTo) ? returnTo : $("#surus")).focus({ preventScroll: true });
  returnTo = null;
  // the section stays in the panel while it slides out, then goes home
  const sec = shown, done = () => { if (shown === sec && !panel.classList.contains("on")) { restoreSection(); panel.hidden = true; } };
  if (now || reduced) done(); else setTimeout(done, 600);
}
$("#panel-x").addEventListener("click", () => { closePanel(); if (drive?.tourOn) drive.next(); });
$("#panel-go").addEventListener("click", () => { closePanel(); if (drive?.tourOn) drive.next(); });
$("#tour-next").addEventListener("click", () => drive?.next());
$("#tour-stay").addEventListener("click", () => {
  const b = $("#tour-stay"), hold = b.getAttribute("aria-pressed") !== "true";
  b.setAttribute("aria-pressed", String(hold));
  b.textContent = hold ? "Turu sürdür" : "Burada kal";
  drive?.hold(hold);
});
addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && mode === "drive" && panel.classList.contains("on") && !document.querySelector("dialog[open]")) {
    ev.preventDefault();
    closePanel();
    if (drive?.tourOn) drive.next();
  }
});

// links inside sections that point at other parts of the story
document.addEventListener("click", (ev) => {
  const a = ev.target.closest("[data-open]");
  if (!a) return;
  if (mode !== "drive") { if (a.tagName === "BUTTON") { location.hash = a.dataset.open; } return; }
  ev.preventDefault();
  const d = a.closest("dialog");
  if (d) d.close();
  openPanel(a.dataset.open, { focus: true });
});

/* ═══ Stop list ═══ */
const sheet = $("#duraklar"), sheetList = $("#sheet-stops");
sheetList.innerHTML = STOPS.map((s) => `<li data-id="${s.id}"><span class="n" aria-hidden="true">${s.n}</span><span class="nm">${s.name}<small>${s.sub}</small><span class="sr-only seen-l"></span></span><span class="bt"><button type="button" class="rd" data-read="${s.id}" aria-label="${s.name}: bilgiyi oku">Oku</button><button type="button" class="go" data-drive="${s.id}" aria-label="${s.name}: otopilotla oraya git">Oraya sür</button></span></li>`).join("");
function refreshSheet() {
  for (const li of $$("li", sheetList)) {
    const on = drive?.seen.has(li.dataset.id);
    li.classList.toggle("seen", !!on);
    $(".seen-l", li).textContent = on ? " (gezildi)" : "";
  }
}
sheetList.addEventListener("click", (ev) => {
  const r = ev.target.closest("[data-read]"), d = ev.target.closest("[data-drive]");
  if (!r && !d) return;
  sheet.close();
  if (r) { const s = STOPS.find((x) => x.id === r.dataset.read); openPanel(`durak-${s.id}`, { stop: s, focus: true }); }
  if (d) { closePanel({ returnFocus: false }); drive?.autopilot(true, d.dataset.drive); $("#surus").focus({ preventScroll: true }); }
});
for (const b of [$("#btn-menu"), $("#map-open")]) b.addEventListener("click", () => { refreshSheet(); sheet.showModal(); });

/* ═══ Dialogs ═══ */
const dlg = $("#randevu"), form = $("#randevu-form"), done = $("#randevu-done"), err = $("#form-err");
document.addEventListener("click", (ev) => {
  if (ev.target.closest("[data-randevu]")) { ev.preventDefault(); form.hidden = false; done.hidden = true; err.textContent = ""; dlg.showModal(); }
  const c = ev.target.closest("[data-close]");
  if (c) c.closest("dialog")?.close();
});
for (const d of [dlg, sheet]) d.addEventListener("click", (ev) => { if (ev.target === d) d.close(); });
form.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const bad = [["#f-ad", "Adınızı yazın."], ["#f-tel", "Telefon numaranızı yazın."], ["#f-kvkk", "Onay kutusunu işaretleyin."]].find(([s]) => { const el = $(s); return el.type === "checkbox" ? !el.checked : !el.value.trim(); });
  $$("input", form).forEach((el) => el.removeAttribute("aria-invalid"));
  if (bad) { err.textContent = bad[1]; const el = $(bad[0]); el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", "form-err"); el.focus(); return; }
  form.hidden = true; done.hidden = false; done.focus(); form.reset();
});

/* ═══ Plan tabs (in the document and in the panel alike) ═══ */
function selectTab(tab, focus = false) {
  const list = tab.closest('[role="tablist"]');
  for (const t of $$('[role="tab"]', list)) {
    const on = t === tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    const p = document.getElementById(t.getAttribute("aria-controls"));
    if (p) p.hidden = !on;
  }
  if (focus) tab.focus();
}
document.addEventListener("click", (ev) => { const t = ev.target.closest('[role="tab"]'); if (t) selectTab(t); });
document.addEventListener("keydown", (ev) => {
  const t = ev.target.closest?.('[role="tab"]');
  if (!t) return;
  const tabs = $$('[role="tab"]', t.closest('[role="tablist"]')), i = tabs.indexOf(t);
  const k = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 }[ev.key];
  if (k === undefined) return;
  ev.preventDefault(); ev.stopPropagation();
  selectTab(tabs[(k + tabs.length) % tabs.length], true);
});

/* ═══ HUD ═══ */
const btnAuto = $("#btn-auto"), btnAutoL = $("#btn-auto-l"), btnNight = $("#btn-night"), btnSound = $("#btn-sound"), resume = $("#btn-resume");
const spd = $("#spd"), arc = $("#spd-arc"), gear = $("#gear"), hint = $("#hint"), visitedN = $("#visited-n");
function syncSound() { btnSound.setAttribute("aria-pressed", String(sound.on)); }
syncSound();
btnSound.addEventListener("click", () => { sound.init(); sound.setOn(!sound.on); syncSound(); say(sound.on ? "Ses açık." : "Ses kapalı."); });
function toggleNight() {
  if (!drive) return;
  const on = !drive.night;
  drive.setNight(on);
  btnNight.setAttribute("aria-pressed", String(on));
  setTimeout(() => (doc.dataset.light = on ? "night" : "day"), reduced ? 0 : 700);
  say(on ? "Gece. Pencereler ve farlar yandı." : "Gündüz.");
}
btnNight.addEventListener("click", toggleNight);
function toggleAuto() {
  if (!drive) return;
  if (drive.tourOn) drive.autopilot(false);
  else { closePanel({ returnFocus: false }); drive.autopilot(true); }
}
btnAuto.addEventListener("click", toggleAuto);
resume.addEventListener("click", () => { resume.hidden = true; closePanel({ returnFocus: false }); drive?.autopilot(true); });
$("#btn-horn").addEventListener("click", () => drive?.honk());
let hintBase = coarse ? "Çubuğu sürükleyerek sürün · halkaya girip durun" : hint.innerHTML;
function setHint(html, ms = 0) {
  hint.innerHTML = html;
  hint.classList.remove("dim");
  clearTimeout(setHint.t);
  if (ms) setHint.t = setTimeout(() => (hint.innerHTML = hintBase), ms);
}
let resumeT = 0;

function wireDrive() {
  drive.bindStick($("#joy"), $("#joy-knob"));
  drive.on((type, d) => {
    if (type === "frame") {
      const kmh = Math.round(d.speed * 3.6 * 0.35);
      if (spd.textContent !== String(kmh)) spd.textContent = kmh;
      arc.style.strokeDashoffset = String(157.1 * (1 - Math.min(1, d.speed / 20)));
      const g = drive.tourOn ? "OTO" : d.speed < 0.3 ? "P" : d.vf < -0.2 ? "R" : "D";
      if (gear.textContent !== g) gear.textContent = g;
      if (sound.on) sound.drive(d.speed, d.throttle, d.slip);
    } else if (type === "ready") {
      $("#hud").classList.add("on");
    } else if (type === "arrive") {
      openPanel(`durak-${d.stop.id}`, { stop: d.stop });
      if (sound.on) sound.chime();
      visitedN.textContent = d.seen;
      refreshSheet();
      say(`Durak ${d.stop.n}: ${d.stop.name}. Bilgi paneli açıldı.`);
      if (d.seen === STOPS.length) hintBase = "Tüm durakları gezdiniz · gerçeğini görmek için randevu alın";
      else if (d.seen === 1) hintBase = coarse ? hintBase : "Haritadaki noktalar duraklar · <kbd>O</kbd> otopilot · <kbd>N</kbd> gece";
      setHint(hintBase);
    } else if (type === "leave") {
      if (d.autoOpened && shown && shown.id === `durak-${d.stop.id}`) closePanel();
    } else if (type === "tour") {
      btnAuto.setAttribute("aria-pressed", String(d.on));
      btnAutoL.textContent = d.on ? "Otopilot açık" : "Otopilot";
      if (d.on) { resume.hidden = true; setHint("Otopilot sürüyor · istediğiniz an direksiyonu alın"); say(`Otopilot: ${d.target.name} durağına gidiliyor.`); tourBox.hidden = true; }
      else { tourBox.hidden = true; setHint(hintBase); }
      if (d.done) { say("Tur tamamlandı."); setHint("Tur tamamlandı · gerçeğini görmek için randevu alın", 9000); }
      $("#tour-stay").setAttribute("aria-pressed", "false"); $("#tour-stay").textContent = "Burada kal";
    } else if (type === "dwell") {
      if (shownStop) { tourBox.hidden = false; $("#tour-fill").style.width = `${Math.min(100, d.t * 100)}%`; $("#tour-l").textContent = d.hold ? "Tur bu durakta bekliyor" : "Sonraki durağa birazdan"; }
    } else if (type === "takeover") {
      resume.hidden = false;
      clearTimeout(resumeT);
      resumeT = setTimeout(() => (resume.hidden = true), 12000);
      say("Direksiyon sizde. Otopilota dönmek için düğmeyi kullanın.");
    } else if (type === "honk") {
      if (sound.on) sound.horn();
    } else if (type === "bump") {
      if (sound.on) sound.bump(d);
    } else if (type === "hint" && d === "stuck") {
      setHint(coarse ? "Sıkıştınız mı? Çubuğu geriye çekin" : "Sıkıştınız mı? <kbd>R</kbd> sizi yola geri koyar", 6000);
    } else if (type === "request") {
      if (d === "autopilot") toggleAuto();
      if (d === "night") toggleNight();
    }
  });
}

document.addEventListener("visibilitychange", () => { if (document.hidden) sound.quiet(); });
phoneQ.addEventListener("change", () => { if (shown) drive?.setPanel(true, phoneQ.matches ? 2 : 1); });

/* ═══ Start ═══ */
window.ANAHTAR = { setMode, openPanel, closePanel, unlock, get drive() { return drive; }, set drive(v) { drive = v; } };
const note = $("#k-note");
if (!canGL) {
  $("#k-drive").hidden = true;
  note.hidden = false;
  note.textContent = "Bu tarayıcı WebGL 2 desteklemediği için sürüş deneyimi açılamıyor; tüm içerik aşağıda.";
} else if (reduced && !params.has("surus")) {
  note.hidden = false;
  note.textContent = "Hareketi azaltma tercihiniz nedeniyle klasik görünümdesiniz. Dilerseniz sürüş deneyimini yine de başlatabilirsiniz.";
}
const wantDrive = canGL && (params.has("surus") || (!reduced && !params.has("klasik") && sessionStorage.getItem("anahtar-mode") !== "klasik" && !location.hash.slice(1)));
if (wantDrive) setMode("drive", { focus: false });
