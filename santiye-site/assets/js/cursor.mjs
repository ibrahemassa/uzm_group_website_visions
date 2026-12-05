/* Şantiye · the crane-cable cursor (fine pointers only, never with reduced motion). A trolley runs along an implied
   jib at the top of the window; from it a hairline cable lowers a hook block to just above the pointer. The trolley
   lags a little, the hook swings as a damped pendulum driven by the trolley's acceleration. Over something you can
   use, the hook grabs and names the action. The native cursor stays where it is. */
import { onFrame, wake } from "./loop.mjs";

const SEL = "a[href], button, summary, label, select, input, [data-hook], [role='tab']";

function labelFor(el) {
  if (!el || !el.closest) return "";
  const c = el.closest("a[href], button, summary, [role='tab'], select, input, label");
  if (!c) { const h = el.closest("[data-hook]"); return h ? h.dataset.hook : ""; }
  if (c.dataset.hook) return c.dataset.hook;
  if (c.matches("input, select, label")) return "";
  if (c.matches("a[href^='tel:']")) return "Ara";
  if (c.matches("a[href^='mailto:']")) return "Yaz";
  if (c.matches("a[href^='#']")) return "Git";
  if (c.matches("a")) return "Aç";
  if (c.matches("summary")) return c.parentElement.open ? "Kapat" : "Aç";
  return "Seç";
}

export function crane() {
  const cv = document.createElement("canvas");
  cv.className = "crane";
  cv.setAttribute("aria-hidden", "true");
  const tag = document.createElement("span");
  tag.className = "crane-tag";
  tag.setAttribute("aria-hidden", "true");
  document.body.append(cv, tag);
  const g = cv.getContext("2d");
  let W = 0, H = 0, dpr = 1;
  const size = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
  };
  size();
  addEventListener("resize", () => { size(); wake(); });

  const s = { px: -100, py: -100, tx: -100, tv: 0, L: 60, Lv: 0, th: 0, w: 0, on: false, alpha: 0, grab: 0, label: "", seen: false };
  let target = null, lastEl = null;

  const pick = (el) => {
    lastEl = el;
    const hit = el && el.closest ? el.closest(SEL) : null;
    target = hit;
    const text = hit ? labelFor(el) : "";
    if (text !== s.label) {
      s.label = text;
      if (text) tag.textContent = text;
    }
    tag.classList.toggle("on", !!text && s.on);
  };
  addEventListener("pointermove", (e) => {
    if (e.pointerType && e.pointerType !== "mouse" && e.pointerType !== "pen") return;
    s.px = e.clientX; s.py = e.clientY;
    if (!s.seen) { s.seen = true; s.tx = s.px + 18; s.L = Math.max(40, s.py - 30); }
    s.on = true;
    pick(e.target);
    wake();
  }, { passive: true });
  document.addEventListener("pointerleave", () => { s.on = false; tag.classList.remove("on"); wake(); });
  addEventListener("blur", () => { s.on = false; tag.classList.remove("on"); wake(); });
  let scrollPending = false;
  addEventListener("scroll", () => {
    if (scrollPending || !s.seen) return;
    scrollPending = true;
    requestAnimationFrame(() => { scrollPending = false; pick(document.elementFromPoint(s.px, s.py)); });
  }, { passive: true });

  const GRAV = 9000;
  onFrame((now, dt) => {
    if (!s.seen) return false;
    const dlg = document.querySelector("dialog[open]");
    const showing = s.on && !dlg && !document.documentElement.classList.contains("demo");
    s.alpha += ((showing ? 1 : 0) - s.alpha) * Math.min(1, dt * 10);
    s.grab += ((target && showing ? 1 : 0) - s.grab) * Math.min(1, dt * 14);
    if (dlg) tag.classList.remove("on");

    // trolley: critically damped spring after the pointer; hoist: the hook block rides just above the pointer;
    // pendulum driven by the trolley's acceleration. Small fixed substeps keep it stable on slow frames.
    const xT = s.px + 18, om = 15, oL = 13;
    const LT = Math.max(36, s.py - 34 - s.grab * 5);
    const n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
    let ax = 0;
    for (let i = 0; i < n; i++) {
      ax = om * om * (xT - s.tx) - 2 * om * s.tv;
      s.tv += ax * h; s.tx += s.tv * h;
      const aL = oL * oL * (LT - s.L) - 2 * oL * s.Lv;
      s.Lv += aL * h; s.L += s.Lv * h;
      const a = -(GRAV / s.L) * Math.sin(s.th) - (ax / s.L) * Math.cos(s.th) - 3.2 * s.w;
      s.w += a * h; s.th += s.w * h;
    }
    s.th = Math.max(-0.75, Math.min(0.75, s.th));

    const hx = s.tx + Math.sin(s.th) * s.L, hy = Math.cos(s.th) * s.L;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (s.alpha > 0.01) {
      g.globalAlpha = s.alpha;
      // implied jib: a faint dashed line along the top, brightest at the trolley
      const grd = g.createLinearGradient(s.tx - 220, 0, s.tx + 220, 0);
      grd.addColorStop(0, "rgba(220,180,106,0)"); grd.addColorStop(0.5, "rgba(220,180,106,0.75)"); grd.addColorStop(1, "rgba(220,180,106,0)");
      g.strokeStyle = grd; g.lineWidth = 1; g.setLineDash([3, 4]);
      g.beginPath(); g.moveTo(s.tx - 220, 1.5); g.lineTo(s.tx + 220, 1.5); g.stroke();
      g.setLineDash([]);
      // trolley
      g.fillStyle = "#dcb46a";
      g.fillRect(s.tx - 9, 0, 18, 4);
      g.fillStyle = "#0c0d0e";
      g.fillRect(s.tx - 1, 4, 2, 2);
      // cable: dark under, chalk over, so it reads on concrete and on black
      const cable = () => { g.beginPath(); g.moveTo(s.tx, 5); g.lineTo(hx, hy); };
      g.lineCap = "round";
      cable(); g.strokeStyle = "rgba(10,11,12,0.55)"; g.lineWidth = 2.4; g.stroke();
      cable(); g.strokeStyle = "rgba(241,239,234,0.95)"; g.lineWidth = 0.9; g.stroke();
      // hook block and hook
      g.save();
      g.translate(hx, hy);
      g.rotate(-s.th);
      g.fillStyle = "#0c0d0e";
      g.fillRect(-5.5, -1, 11, 12);
      g.fillStyle = "#dcb46a";
      g.fillRect(-4.5, 0, 9, 10);
      g.fillStyle = "#0c0d0e";
      g.fillRect(-4.5, 4, 9, 1.4);
      const open = 1 - s.grab;
      g.beginPath();
      g.moveTo(0, 10.5);
      g.lineTo(0, 15);
      g.arc(-4, 15 + 0.5, 4, 0, Math.PI * (0.95 + 0.35 * (1 - open)), false);
      g.strokeStyle = "rgba(10,11,12,0.6)"; g.lineWidth = 3.2; g.stroke();
      g.strokeStyle = s.grab > 0.5 ? "#dcb46a" : "#f1efea"; g.lineWidth = 1.6; g.stroke();
      g.restore();
      g.globalAlpha = 1;
    }
    tag.style.transform = `translate3d(${Math.round(hx + 14)}px, ${Math.round(hy + 6)}px, 0)`;

    const moving = Math.abs(s.tv) > 0.5 || Math.abs(xT - s.tx) > 0.25 || Math.abs(s.Lv) > 0.5 || Math.abs(LT - s.L) > 0.25 || Math.abs(s.th) > 0.0015 || Math.abs(s.w) > 0.004;
    const fading = Math.abs(s.alpha - (showing ? 1 : 0)) > 0.01 || Math.abs(s.grab - (target && showing ? 1 : 0)) > 0.01;
    return moving || fading;
  });
  return { refresh: () => pick(lastEl) };
}
