/* Pencere · where the viewer's eye is.
 *
 * Everything is in centimetres, in the screen's frame: x to the right, y up, z out of the screen toward the viewer,
 * origin at the centre of the viewport. Four sources can move the eye, in order of preference:
 *   head    the webcam, after consent (head.mjs feeds filtered positions here)
 *   tilt    a phone's DeviceOrientation, relative to how it was held when tilt was switched on
 *   pointer the mouse or a finger stands in for the head; idles into a slow drift so the depth shows itself
 *   sim     ?head=sim — a scripted path for testing; ?head=sim&hx=-1&hy=0&hz=60 holds one position
 */
import * as THREE from "three";

/* ── One Euro filter (Casiez, Roussel, Vogel 2012): smooth when still, quick when moving ── */
class LowPass {
  constructor() { this.y = null; }
  filter(x, a) { this.y = this.y === null ? x : a * x + (1 - a) * this.y; return this.y; }
}
export class OneEuro {
  constructor({ minCutoff = 1.0, beta = 0.02, dCutoff = 1.0 } = {}) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.x = new LowPass();
    this.dx = new LowPass();
    this.t = null;
  }
  static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(x, tSec) {
    const dt = this.t === null ? 1 / 30 : Math.max(1e-3, tSec - this.t);
    this.t = tSec;
    const prev = this.x.y;
    const dx = prev === null ? 0 : (x - prev) / dt;
    const edx = this.dx.filter(dx, OneEuro.alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.x.filter(x, OneEuro.alpha(cutoff, dt));
  }
  reset() { this.x = new LowPass(); this.dx = new LowPass(); this.t = null; }
}

const CAL_KEY = "pencere-cal";
const coarse = matchMedia("(pointer: coarse)").matches;
const small = Math.min(screen.width, screen.height) < 700;

export function defaults() {
  // a laptop: ~34 cm of screen at ~60 cm; a phone: ~7 cm of screen at ~32 cm
  return coarse && small ? { width: 7, dist: 32 } : { width: 34, dist: 60 };
}

export class Eye {
  constructor({ reduced = false } = {}) {
    const d = defaults();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(CAL_KEY) || "null"); } catch (_) {}
    this.width = saved?.width || d.width;
    this.dist = saved?.dist || d.dist;
    this.reduced = reduced;
    this.pos = new THREE.Vector3(0, 0, this.dist);
    this.target = this.pos.clone();
    this.mode = "pointer";
    this.lastInput = -1e9;
    this.listeners = new Set();
    this.t = 0;
    this.offset = new THREE.Vector2(); // recentre offset (head mode)
    const q = new URLSearchParams(location.search);
    if (q.get("head") === "sim") {
      this.mode = "sim";
      const n = (k) => (q.has(k) ? parseFloat(q.get(k)) : null);
      this.simFixed = n("hx") !== null || n("hy") !== null || n("hz") !== null ? { x: n("hx") ?? 0, y: n("hy") ?? 0, z: n("hz") } : null;
    }
    this._bindPointer();
  }

  /** cm per CSS pixel: the calibrated screen width spread over the viewport */
  get cmPerPx() { return this.width / Math.max(320, innerWidth); }
  get range() { return { x: this.width * 0.44, y: this.width * 0.24 }; }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, data) { this.listeners.forEach((f) => f(type, data)); }

  calibrate({ width, dist } = {}) {
    if (width) this.width = width;
    if (dist) this.dist = dist;
    try { localStorage.setItem(CAL_KEY, JSON.stringify({ width: this.width, dist: this.dist })); } catch (_) {}
    if (this.mode !== "head") this.target.z = this.dist;
    this.emit("calibrate", { width: this.width, dist: this.dist });
  }

  resetCalibration() {
    try { localStorage.removeItem(CAL_KEY); } catch (_) {}
    const d = defaults();
    this.calibrate(d);
  }

  /** Merkezle: wherever the viewer is now becomes the middle. */
  recentre() {
    if (this.mode === "head" && this.raw) {
      this.offset.set(this.raw.x, this.raw.y);
    } else if (this.mode === "tilt" && this.tiltNow) {
      this.tiltBase = { ...this.tiltNow };
    } else {
      this.target.set(0, 0, this.dist);
    }
    this.emit("recentre");
  }

  /** One slow look from side to side (when the model first stands in its case). */
  playIntro() { if (!this.reduced && this.mode === "pointer" && this.lastInput < 0) this.introT0 = this.t; }

  setMode(mode) {
    if (this.mode === "sim") return;
    this.mode = mode;
    if (mode === "pointer") this.target.set(0, 0, this.dist);
    this.emit("mode", mode);
  }

  /* ── sources ── */
  _bindPointer() {
    const move = (x, y) => {
      if (this.mode !== "pointer") return;
      const r = this.range;
      const nx = (x / innerWidth) * 2 - 1, ny = (y / innerHeight) * 2 - 1;
      this.target.set(nx * r.x, -ny * r.y, this.dist);
      this.lastInput = performance.now();
    };
    addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" || e.pointerType === "pen") move(e.clientX, e.clientY); }, { passive: true });
    addEventListener("touchmove", (e) => { const t = e.touches[0]; if (t) move(t.clientX, t.clientY); }, { passive: true });
    document.addEventListener("pointerleave", () => { if (this.mode === "pointer") this.lastInput = performance.now() - 2600; });
  }

  /** Phones: tilting the phone moves the eye relative to the screen. */
  async startTilt() {
    if (typeof DeviceOrientationEvent === "undefined") throw new Error("no-orientation");
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== "granted") throw new Error("denied");
    }
    this.tiltBase = null;
    const fx = new OneEuro({ minCutoff: 1.2, beta: 0.04 }), fy = new OneEuro({ minCutoff: 1.2, beta: 0.04 });
    let got = false;
    this._tilt = (e) => {
      if (e.beta === null || e.gamma === null) return;
      got = true;
      this.tiltNow = { beta: e.beta, gamma: e.gamma };
      if (!this.tiltBase) this.tiltBase = { ...this.tiltNow };
      const rad = Math.PI / 180;
      const db = Math.max(-35, Math.min(35, e.beta - this.tiltBase.beta)) * rad;
      const dg = Math.max(-35, Math.min(35, e.gamma - this.tiltBase.gamma)) * rad;
      // right edge away from you (γ up) puts your eye to the screen's left; top edge away (β down) puts it below
      const t = performance.now() / 1000, gain = 1.25;
      const x = fx.filter(-Math.sin(dg) * this.dist * gain, t);
      const y = fy.filter(Math.sin(db) * this.dist * gain, t);
      this.target.set(x, y, this.dist);
    };
    addEventListener("deviceorientation", this._tilt);
    this.setMode("tilt");
    await new Promise((r) => setTimeout(r, 900));
    if (!got) { this.stopTilt(); throw new Error("no-data"); }
  }

  stopTilt() {
    if (this._tilt) removeEventListener("deviceorientation", this._tilt);
    this._tilt = null;
    if (this.mode === "tilt") this.setMode("pointer");
  }

  /** From head.mjs: a filtered position in cm, before recentring. */
  feedHead(x, y, z) {
    this.raw = { x, y, z };
    this.target.set(x - this.offset.x, y - this.offset.y, Math.max(20, Math.min(200, z)));
  }

  /** Advances the eye; returns true when it moved enough to redraw. */
  update(dt, now) {
    this.t += dt;
    if (this.mode === "sim") {
      const r = this.range;
      if (this.simFixed) this.target.set(this.simFixed.x * r.x, this.simFixed.y * r.y, this.simFixed.z ?? this.dist);
      else {
        const t = this.t;
        this.target.set(Math.sin(t * 0.55) * r.x * 0.9, Math.sin(t * 0.83 + 0.6) * r.y * 0.8, this.dist + Math.sin(t * 0.31) * this.dist * 0.12);
      }
      if (this.simFixed) { const moved = this.pos.distanceToSquared(this.target) > 1e-6; this.pos.copy(this.target); return moved; }
    } else if (this.mode === "pointer" && !this.reduced && now - this.lastInput > 3200) {
      const r = this.range;
      const ip = this.introT0 == null ? 2 : (this.t - this.introT0) / 4.6;
      if (ip < 1 && this.lastInput < 0) {
        // the first look: one slow sweep from side to side, so the glass shows it is a window
        this.target.set(Math.sin(ip * Math.PI * 2) * Math.sin(ip * Math.PI) * r.x * 0.75, Math.sin(ip * Math.PI) * r.y * 0.35, this.dist);
      } else {
        // nobody is steering: drift slowly so the window keeps showing its depth
        const t = this.t;
        this.target.set(Math.sin(t * 0.33) * r.x * 0.38, Math.sin(t * 0.47 + 1.1) * r.y * 0.32, this.dist);
      }
    }
    const intro = this.introT0 != null && this.t - this.introT0 < 4.6 && this.lastInput < 0;
    const rate = this.mode === "head" ? 22 : this.mode === "tilt" ? 12 : this.mode === "sim" ? 30 : intro ? 4 : now - this.lastInput > 3200 ? 1.6 : 5.5;
    const k = 1 - Math.exp(-dt * rate);
    const before = this.pos.clone();
    this.pos.lerp(this.target, k);
    return before.distanceToSquared(this.pos) > 1e-6;
  }
}
