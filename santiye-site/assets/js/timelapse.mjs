/* Şantiye · the 4D chapter. A pinned stage where scroll drives Levan's real architectural model from bare land to
   the first evening: digging, foundations, floors slab by slab, cranes, façades, landscape, lights. The phase rail
   pins real site photographs (dated only where the site log dates them); the sky runs fast and says so.
   Without WebGL, or with reduced motion, the chapter is a calm sequence of phase posters. */
import { glSupported, renderer } from "./gl.mjs";
import { onFrame, wake } from "./loop.mjs";

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const TMAX = 8;

export function timelapse(sec, { ready, reduced }) {
  const flat = () => {
    sec.classList.add("flat");
    const sub = sec.querySelector(".tl-sub");
    if (sub?.dataset.flat) sub.textContent = sub.dataset.flat;
  };
  if (reduced || !glSupported()) { flat(); return; }

  const stage = sec.querySelector(".tl-stage");
  const phases = [...sec.querySelectorAll(".tl-ph")];
  const loadN = sec.querySelector(".tl-load-n"), loadBar = sec.querySelector(".tl-load");
  const clock = sec.querySelector(".tl-clock"), sun = sec.querySelector(".tl-sun"), moon = sec.querySelector(".tl-moon");
  const bar = sec.querySelector(".tl-bar");
  let B = null, started = false, visible = false, Tcur = 0, Ttgt = 0, phase = -1, shown = -1;

  const progress = () => {
    const r = sec.getBoundingClientRect();
    const span = r.height - innerHeight;
    return span > 0 ? clamp(-r.top / span) : 0;
  };
  // a short still intro, the build, a short still end
  const toT = (p) => clamp((p - 0.035) / 0.93) * TMAX;

  const setPhase = (i) => {
    if (i === phase) return;
    phase = i;
    phases.forEach((li, k) => li.classList.toggle("on", k === i));
  };
  const fmt = (h) => {
    const x = ((h % 24) + 24) % 24, hh = Math.floor(x), mm = Math.floor((x - hh) * 6) * 10;
    return String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0");
  };
  const dial = (hour) => {
    const x = ((hour % 24) + 24) % 24;
    const place = (el, a) => {
      // a: 0 at the left horizon (rise), 1 at the right (set); outside that it is below the horizon
      const ang = Math.PI * (1 - a);
      el.setAttribute("cx", (60 + Math.cos(ang) * 52).toFixed(1));
      el.setAttribute("cy", (56 - Math.sin(ang) * 46).toFixed(1));
      el.style.opacity = a > -0.04 && a < 1.04 ? 1 : 0;
    };
    place(sun, (x - 6) / 13.5);
    place(moon, (((x - 19.5) % 24) + 24) % 24 / 11);
  };

  const apply = (T) => {
    const intro = T <= 0.12;
    sec.classList.toggle("past-intro", !intro);
    setPhase(intro ? -1 : Math.min(7, Math.floor(T + 0.0001)));
    bar.style.setProperty("--p", (T / TMAX).toFixed(4));
    if (B) {
      B.setT(T);
      B.setView(B.viewAt(T));
      const h = B.hourAt(T);
      clock.textContent = fmt(h);
      dial(h);
    }
  };

  async function start() {
    if (started) return;
    started = true;
    try {
      sec.querySelectorAll(".tl-photo img").forEach((i) => { i.loading = "eager"; });
      const { Build4D } = await import("./build4d.mjs");
      B = await Build4D.create(stage, {
        renderer: renderer(),
        onProgress: (p) => {
          loadN.textContent = Math.round(p * 100);
          loadBar.style.setProperty("--p", p.toFixed(3));
        },
      });
      sec.classList.add("is-ready");
      B.setVisible(visible);
      Tcur = Ttgt = toT(progress());
      apply(Tcur);
      shown = Tcur;
      wake();
    } catch (e) {
      console.warn("Zaman atlamalı bölüm açılamadı; afiş akışına geçildi.", e);
      B = null;
      flat();
    }
  }

  // load once the opening is over and the chapter is near (or the page has been idle a while)
  ready.then(() => {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: "150% 0px" });
    io.observe(sec);
    setTimeout(() => (window.requestIdleCallback || setTimeout)(() => start(), { timeout: 2000 }), 2500);
  });
  new IntersectionObserver((es) => {
    visible = es[0].isIntersecting;
    B?.setVisible(visible);
    if (visible) wake();
  }).observe(sec);

  apply(0);
  // for the lab checker: settle state, and a jump that skips the easing
  (window.UZM = window.UZM || {}).tl = { settled: () => !B || Tcur === Ttgt, get ready() { return !!B; }, jump: () => { Tcur = Ttgt = toT(progress()); shown = -1; wake(); } };
  onFrame((now, dt) => {
    if (sec.classList.contains("flat")) return false;
    if (!visible) return false;
    Ttgt = toT(progress());
    const k = 1 - Math.exp(-dt * 7);
    Tcur += (Ttgt - Tcur) * k;
    if (Math.abs(Ttgt - Tcur) < 0.0008) Tcur = Ttgt;
    if (Tcur !== shown) { apply(Tcur); shown = Tcur; }
    if (B) B.frame(now, dt);
    return Tcur !== Ttgt;
  });

  return { get engine() { return B; } };
}
