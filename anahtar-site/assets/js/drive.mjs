/* Anahtar · the drive. Loads the model, learns its ground, puts the cart at the gate and runs everything that moves:
 * input (keys, a touch stick, a gamepad), the cart, the camera (a lagging chase by hand; long cinematic moves on the
 * autopilot; a slow orbit of the place when parked), the stops, the autopilot, the minimap and the labels.
 *
 *   const d = await createDrive({ host, tags, minimap, flash, onProgress });
 *   d.on((type, data) => …); d.unlock(); d.autopilot(true); d.setNight(true);
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Engine, C, shared } from "./engine.mjs";
import { bakeGround } from "./ground.mjs";
import { Cart, CartPhysics } from "./cart.mjs";
import { Rings, Tracks, Dust, Lamps } from "./fx.mjs";
import { STOPS, START, PASSAGES } from "./stops.mjs";

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const WB = 2.3, TRACK = 1.56;

/* critically damped spring toward a target, exact for any dt */
function spring(cur, vel, target, omega, dt) {
  const x = cur.clone().sub(target);
  const e = Math.exp(-omega * dt);
  const tmp = vel.clone().addScaledVector(x, omega).multiplyScalar(dt);
  vel.addScaledVector(tmp, -omega).multiplyScalar(e);
  cur.copy(target).add(x.add(tmp).multiplyScalar(e));
}

/* A low skin under the model's ground, so the hairline seams between its meshes show land, not the void. */
function underlay(g, e) {
  const { N, H, CLS, ID, x0, z0, cell } = g, K = 4, M = Math.floor(N / K) + 1, fb = e.firstBuilding;
  const pos = new Float32Array(M * M * 3), col = new Float32Array(M * M * 3), ok = new Uint8Array(M * M);
  const pal = { [C.ROAD]: "#7d817c", [C.HARD]: "#c9c2b3", [C.GREEN]: "#93a57c", [C.GROUND]: "#b3baa0", [C.WATER]: "#7fb0b2" };
  const cc = {};
  for (const k in pal) cc[k] = new THREE.Color(pal[k]);
  const fallback = new THREE.Color("#a3ad8f");
  for (let vj = 0; vj < M; vj++) for (let vi = 0; vi < M; vi++) {
    let lo = Infinity, lc = -1;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const i = vi * K + di, j = vj * K + dj;
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const d = j * N + i, c = CLS[d];
      if (c < 0 || c === C.BUILD || c === C.GLASS || (fb >= 0 && ID[d] >= fb)) continue;
      if (H[d] < lo) { lo = H[d]; lc = c; }
    }
    const v = vj * M + vi, x = x0 + vi * K * cell, z = z0 + vj * K * cell;
    if (lo < Infinity && g.sdBoard(x, z) < -0.3) ok[v] = 1;
    pos.set([x, (lo < Infinity ? lo : 0) - 0.3, z], v * 3);
    const c3 = cc[lc] || fallback;
    col.set([c3.r, c3.g, c3.b], v * 3);
  }
  const idx = [];
  for (let j = 0; j < M - 1; j++) for (let i = 0; i < M - 1; i++) {
    const a = j * M + i, b = a + 1, c = a + M, d = c + 1;
    if (ok[a] && ok[b] && ok[c] && ok[d]) idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.receiveShadow = true;
  return m;
}

/* After dark: a pool of warm light around every home and a lamp every few metres along the roads, painted once
 * from the baked ground into a texture the model's ground reads. */
function glowMap(g, fb) {
  const { N, CLS, ID, x0, z0, cell } = g, S = 1024, k = S / (N * cell);
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const c = cv.getContext("2d");
  c.fillStyle = "#000"; c.fillRect(0, 0, S, S);
  const isB = (d) => CLS[d] === C.BUILD || CLS[d] === C.GLASS || (fb >= 0 && ID[d] >= fb);
  c.fillStyle = "rgba(255, 226, 190, 0.5)";
  for (let j = 1; j < N - 1; j += 1) for (let i = 1; i < N - 1; i += 1) {
    const d = j * N + i;
    if (!isB(d) || (isB(d - 1) && isB(d + 1) && isB(d - N) && isB(d + N))) continue;
    c.fillRect(i * cell * k - 2, j * cell * k - 2, 4, 4);
  }
  // lamps along the roads
  const lamps = [];
  for (let z = z0 + 3; z < z0 + N * cell; z += 4.5) for (let x = x0 + 3; x < x0 + N * cell; x += 4.5) {
    if (g.classAt(x, z) !== C.ROAD || g.dist(x, z) < 1.2 || g.sdBoard(x, z) > -4) continue;
    if (lamps.some((q) => Math.abs(q.x - x) < 18 && Math.abs(q.z - z) < 18 && Math.hypot(q.x - x, q.z - z) < 18)) continue;
    lamps.push({ x, z });
  }
  for (const p of lamps) {
    const px = (p.x - x0) * k, pz = (p.z - z0) * k, r = 5.5 * k;
    const grd = c.createRadialGradient(px, pz, 0, px, pz, r);
    grd.addColorStop(0, "rgba(240, 238, 230, 0.42)"); grd.addColorStop(0.4, "rgba(240, 238, 230, 0.14)"); grd.addColorStop(1, "rgba(240, 238, 230, 0)");
    c.fillStyle = grd; c.fillRect(px - r, pz - r, r * 2, r * 2);
  }
  const out = document.createElement("canvas");
  out.width = out.height = S;
  const o = out.getContext("2d");
  o.filter = "blur(4px)";
  o.drawImage(cv, 0, 0);
  o.filter = "none";
  o.globalCompositeOperation = "lighter";
  o.globalAlpha = 0.45;
  o.drawImage(cv, 0, 0);
  const tex = new THREE.CanvasTexture(out);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return { tex, box: new THREE.Vector4(x0, z0, 1 / (N * cell), 1 / (N * cell)), lamps };
}

export async function createDrive({ host, tags, minimap, flash, onProgress }) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const e = await Engine.create(host, { onProgress });
  const g = bakeGround(e, { passages: PASSAGES });
  e.buildBoard(g.height);
  onProgress?.(0.98);
  e.scene.add(underlay(g, e));
  const glow = glowMap(g, e.firstBuilding);
  shared.uGlow.value = glow.tex;
  shared.uGlowBox.value.copy(glow.box);
  // the lamps themselves: small warm points on their posts, lit after dark
  const lampPts = new THREE.Points(
    new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(glow.lamps.flatMap((p) => [p.x, g.height(p.x, p.z) + 3.4, p.z]), 3)),
    new THREE.PointsMaterial({ color: "#fff4e2", size: 0.9, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false })
  );
  lampPts.visible = false;
  e.scene.add(lampPts);
  const start = g.snap(START.x, START.z, 2);
  g.flood(start.x, start.z, 1.1);

  /* stops, and what each one frames: the homes of its kind nearest the ring, or its own point */
  const stops = STOPS.map((s) => {
    const p = g.snap(s.at[0], s.at[1], 1.6);
    let look = V3(s.look[0], 0, s.look[1]);
    if (s.kind) {
      const near = e.ofKind(s.kind).map((n) => ({ n, d: Math.hypot(n.center.x - p.x, n.center.z - p.z) })).sort((a, b) => a.d - b.d).slice(0, s.kind === "daire" ? 4 : 5);
      look = near.reduce((acc, { n }) => acc.add(V3(n.center.x, 0, n.center.z)), V3()).multiplyScalar(1 / near.length);
    }
    look.y = g.height(look.x, look.z);
    return { ...s, x: p.x, z: p.z, y: g.height(p.x, p.z), look };
  });
  const byId = new Map(stops.map((s) => [s.id, s]));

  /* the cart, its reflections and its shadows */
  const pmrem = new THREE.PMREMGenerator(e.renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  const cart = new Cart(env);
  e.scene.add(cart.root, cart.shadow, cart.cast);
  const ph = new CartPhysics(g);
  ph.place(start.x, start.z, START.heading);
  const rings = new Rings(e.scene, stops, g);
  const tracks = new Tracks(e.scene);
  const dust = new Dust(e.scene);
  const lamps = new Lamps(e.scene);

  /* ── state ── */
  const listeners = new Set();
  const emit = (type, data) => listeners.forEach((f) => f(type, data));
  const seen = new Set();
  let at = null, autoOpened = false;      // the stop the cart is parked at
  let night = 0, nightTarget = 0, nightFrame = 0;
  let paused = true, unlocked = false, intro = null;
  let panelOpen = false, panelSide = 0;  // 0 = none, 1 = right (desktop), 2 = bottom (phone)
  let viewOff = 0, viewOffY = 0;
  let blink = 0, stuckT = 0, lastHintAt = 0, honkCool = 0;
  const input = { throttle: 0, steer: 0, brake: 0, analog: false };

  /* ── camera rig ── */
  const cam = e.camera;
  const rig = { pos: V3(), tgt: V3(), vp: V3(), vt: V3(), yaw: START.heading, focus: 0.5 };
  const portrait = () => e._w / e._h < 0.85;
  const poseFrom = (yaw, el, dist, target) => target.clone().add(V3(-Math.sin(yaw) * Math.cos(el) * dist, Math.sin(el) * dist, -Math.cos(yaw) * Math.cos(el) * dist));
  const cartTarget = (lead = 0) => V3(ph.x + Math.sin(ph.heading) * lead, ph.groundY + 1.2, ph.z + Math.cos(ph.heading) * lead);
  const overview = () => ({ yaw: START.heading + 0.75, el: 1.02, dist: portrait() ? 980 : 640, target: V3(240, 6, 214) });

  function followPose() {
    const sp = Math.abs(ph.vf);
    const far = portrait() ? 1.2 : 1;
    const dist = (74 + sp * 1.6) * far;
    return { yaw: rig.yaw, el: 0.78 - clamp(sp / 20) * 0.1, dist, target: cartTarget(clamp(sp * 0.7, 0, 12)) };
  }
  function parkPose(s, t) {
    // frame the place and the cart together, turning slowly round them
    const mid = s.look.clone().lerp(V3(ph.x, ph.groundY, ph.z), 0.55);
    const span = Math.hypot(s.look.x - ph.x, s.look.z - ph.z);
    const base = Math.atan2(s.look.x - ph.x, s.look.z - ph.z);
    const yaw = base + 0.55 + (reduced ? 0 : Math.sin(t * 0.07) * 0.35);
    const dist = Math.max(78, span * 2.4 + 36) * (portrait() ? 1.3 : 1);
    return { yaw, el: 0.56, dist, target: mid.setY(mid.y + 3) };
  }
  const SHOTS = [
    { off: 0.0, el: 0.6, dist: 70, t: 7 },     // chase
    { off: 1.3, el: 0.34, dist: 52, t: 6 },    // alongside
    { off: 0.6, el: 1.0, dist: 150, t: 7, spin: 0.09 }, // crane high
    { off: 2.55, el: 0.4, dist: 58, t: 6 },    // three-quarter front, leading
  ];
  let shotI = 0, shotT = 0;
  function tourPose(dt) {
    shotT += dt;
    if (shotT > SHOTS[shotI].t) { shotT = 0; shotI = (shotI + 1) % SHOTS.length; }
    const s = SHOTS[shotI];
    const far = portrait() ? 1.2 : 1;
    return { yaw: ph.heading + s.off + (s.spin || 0) * shotT, el: s.el, dist: s.dist * far, target: cartTarget(clamp(Math.abs(ph.vf) * 0.5, 0, 7)) };
  }
  function fitLens() {
    const f = portrait() ? 40 : 28;
    if (cam.fov !== f) { cam.fov = f; cam.updateProjectionMatrix(); }
  }
  // lift the camera when a building stands between it and the cart (the baked height map includes the roofs)
  function sightClear(a, b) {
    for (let i = 1; i <= 24; i++) {
      const t = 0.03 + (i / 24) * 0.72, x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t), z = lerp(a.z, b.z, t);
      if (g.height(x, z) > y - 0.6) return false;
    }
    return true;
  }
  rig.lift = 0;
  function unblock(pose, dt, snap) {
    let need = 0;
    // what has to stay in sight is the cart itself
    const probe = V3(ph.x, ph.groundY + 1.2, ph.z);
    const top = Math.max(pose.el, 1.12);
    // test along the camera's own direction, from the cart
    while (pose.el + need < top && !sightClear(probe, probe.clone().add(poseFrom(pose.yaw, pose.el + need, pose.dist, pose.target).sub(pose.target)))) need += 0.06;
    if (snap) rig.lift = need;
    else rig.lift += (need - rig.lift) * (1 - Math.exp(-dt * (need > rig.lift ? 5 : 0.7)));
    pose.el = Math.min(top, pose.el + rig.lift);
    return pose;
  }
  // whichever homes still stand in the line of sight are thinned out
  const fadeIds = new Set();
  function fadeBetween(a, b) {
    fadeIds.clear();
    const { N, ID, x0, z0, cell } = g;
    for (let i = 1; i <= 40; i++) {
      const t = 0.02 + (i / 40) * 0.8, x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t), z = lerp(a.z, b.z, t);
      if (g.height(x, z) <= y - 0.4) continue;
      // the cell and its neighbours, since the line can graze a corner
      const ci = Math.floor((x - x0) / cell), cj = Math.floor((z - z0) / cell);
      for (let dj = -2; dj <= 2; dj += 2) for (let di = -2; di <= 2; di += 2) {
        const ii = ci + di, jj = cj + dj;
        if (ii >= 0 && jj >= 0 && ii < N && jj < N) { const id = ID[jj * N + ii]; if (id >= e.firstBuilding) fadeIds.add(id); }
      }
    }
    e.setFade(fadeIds);
  }
  function applyCamera(pose, omega, dt, snap = false) {
    fitLens();
    if (!intro) unblock(pose, dt, snap);
    const p = poseFrom(pose.yaw, pose.el, pose.dist, pose.target);
    // never inside a building or under the ground
    const floor = g.height(p.x, p.z) + 4;
    if (p.y < floor) p.y = floor;
    if (snap) { rig.pos.copy(p); rig.tgt.copy(pose.target); rig.vp.set(0, 0, 0); rig.vt.set(0, 0, 0); }
    else { spring(rig.pos, rig.vp, p, omega, dt); spring(rig.tgt, rig.vt, pose.target, omega * 1.25, dt); }
    cam.position.copy(rig.pos);
    cam.lookAt(rig.tgt);
    if (!intro) fadeBetween(V3(ph.x, ph.groundY + 1.0, ph.z), rig.pos);
    else if (fadeIds.size) { fadeIds.clear(); e.setFade(fadeIds); }
  }
  function applyViewOffset(dt) {
    const w = e._w, h = e._h;
    const wantX = panelOpen && panelSide === 1 ? Math.min(470, w * 0.4) * 0.5 : 0;
    const wantY = panelOpen && panelSide === 2 ? Math.min(h * 0.68, 620) * 0.42 : 0;
    const k = reduced ? 1 : 1 - Math.exp(-dt * 4);
    viewOff += (wantX - viewOff) * k; viewOffY += (wantY - viewOffY) * k;
    if (Math.abs(viewOff) > 0.5 || Math.abs(viewOffY) > 0.5) cam.setViewOffset(w, h, viewOff, viewOffY, w, h);
    else cam.clearViewOffset();
  }

  /* ── input ── */
  const keys = new Set();
  const MAP = { KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down", KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right", Space: "brake" };
  const typing = (el) => el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName));
  const widget = (el) => el && el !== document.body && (typing(el) || el.matches?.('[role="tab"], summary, .strip, dialog *'));
  const anyDialog = () => !!document.querySelector("dialog[open]");
  function onKey(ev, down) {
    if (paused || !unlocked || anyDialog() || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const el = document.activeElement;
    if (typing(el)) return;
    const m = MAP[ev.code];
    if (m) {
      if (ev.code.startsWith("Arrow") && widget(el)) return;
      if (ev.code === "Space" && el && el !== document.body && el.closest("button, a, summary")) return;
      ev.preventDefault();
      if (down) { keys.add(m); takeover(); } else keys.delete(m);
      return;
    }
    if (!down || ev.repeat) return;
    if (ev.code === "KeyH") { honk(); }
    else if (ev.code === "KeyR") { respawn(); }
    else if (ev.code === "KeyO") { emit("request", "autopilot"); }
    else if (ev.code === "KeyN") { emit("request", "night"); }
  }
  addEventListener("keydown", (ev) => onKey(ev, true));
  addEventListener("keyup", (ev) => onKey(ev, false));
  addEventListener("blur", () => keys.clear());

  // touch stick: point where you want to go, relative to the screen
  const stick = { on: false, x: 0, y: 0, id: null, el: null, knob: null };
  function bindStick(el, knob) {
    stick.el = el; stick.knob = knob;
    const R = 50;
    const move = (ev) => {
      const r = el.getBoundingClientRect();
      let dx = ev.clientX - (r.left + r.width / 2), dy = ev.clientY - (r.top + r.height / 2);
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      stick.x = dx / R; stick.y = dy / R;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    el.addEventListener("pointerdown", (ev) => { stick.on = true; stick.id = ev.pointerId; el.setPointerCapture(ev.pointerId); el.classList.add("used"); move(ev); takeover(); ev.preventDefault(); });
    el.addEventListener("pointermove", (ev) => { if (stick.on && ev.pointerId === stick.id) move(ev); });
    const end = () => { stick.on = false; stick.x = stick.y = 0; knob.style.transform = ""; };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  function readInput() {
    let thr = 0, st = 0, br = 0, analog = false;
    if (keys.has("up")) thr += 1;
    if (keys.has("down")) thr -= 1;
    if (keys.has("left")) st += 1;
    if (keys.has("right")) st -= 1;
    if (keys.has("brake")) br = 1;
    if (stick.on) {
      const mag = clamp(Math.hypot(stick.x, stick.y));
      if (mag > 0.12) {
        // screen up = where the camera looks
        const yaw = Math.atan2(rig.tgt.x - rig.pos.x, rig.tgt.z - rig.pos.z);
        const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -Math.cos(yaw), rz = Math.sin(yaw);
        const dx = fx * -stick.y + rx * stick.x, dz = fz * -stick.y + rz * stick.x;
        const want = Math.atan2(dx, dz), d = wrap(want - ph.heading);
        if (Math.abs(d) > 2.5) { thr = -mag; st = 0; }
        else { st = clamp(d * 2.4, -1, 1); thr = mag * clamp(Math.cos(d) * 1.2, 0.3, 1); }
        analog = true;
      }
    }
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const ax = p.axes[0] || 0, rt = p.buttons[7]?.value || 0, lt = p.buttons[6]?.value || 0;
      if (Math.abs(ax) > 0.15 || rt > 0.05 || lt > 0.05) { st = -ax; thr = rt - lt; analog = true; takeover(); }
      if (p.buttons[1]?.pressed) br = 1;
      if (p.buttons[0]?.pressed && honkCool <= 0) honk();
    }
    input.throttle = clamp(thr, -1, 1); input.steer = clamp(st, -1, 1); input.brake = br; input.analog = analog;
    return Math.abs(thr) > 0 || Math.abs(st) > 0 || br > 0;
  }

  /* ── actions ── */
  function honk() {
    if (honkCool > 0) return;
    honkCool = 0.5;
    lamps.honk();
    emit("honk");
  }
  function doFlash() {
    if (!flash || reduced) return;
    flash.classList.add("on");
    requestAnimationFrame(() => requestAnimationFrame(() => flash.classList.remove("on")));
  }
  function placeAt(x, z, heading) {
    ph.place(x, z, heading);
    tracks.lift();
    rig.yaw = heading;
  }
  function respawn() {
    // back onto the nearest stretch of the tour, facing along it
    const path = tourPath.length ? tourPath : stops.map((s) => ({ x: s.x, z: s.z }));
    let bi = 0, bd = Infinity;
    path.forEach((p, i) => { const d = Math.hypot(p.x - ph.x, p.z - ph.z); if (d < bd) { bd = d; bi = i; } });
    const p = path[bi], q = path[Math.min(path.length - 1, bi + 1)], o = path[Math.max(0, bi - 1)];
    const h = Math.atan2(q.x - o.x, q.z - o.z) || ph.heading;
    doFlash();
    placeAt(p.x, p.z, h);
    stuckT = 0;
    emit("respawn");
  }

  /* ── stops ── */
  function arrive(s, byAuto) {
    if (at === s) return;
    at = s;
    autoOpened = true;
    const first = !seen.has(s.id);
    seen.add(s.id);
    e.setHighlight(s.kind);
    emit("arrive", { stop: s, first, auto: byAuto, seen: seen.size });
  }
  function leave() {
    if (!at) return;
    const s = at;
    at = null;
    e.setHighlight(null);
    emit("leave", { stop: s, autoOpened });
    autoOpened = false;
  }
  function checkStops() {
    let near = null, nd = Infinity;
    for (const s of stops) { const d = Math.hypot(s.x - ph.x, s.z - ph.z); if (d < nd) { nd = d; near = s; } }
    if (at && Math.hypot(at.x - ph.x, at.z - ph.z) > 9) leave();
    if (!ap.on && near && nd < 3.4 && ph.speed < 3.2) arrive(near, false);
    return { near, nd };
  }

  /* ── autopilot ── */
  const ap = { on: false, target: null, path: null, cum: null, pi: 0, state: "drive", dwell: 0, dwellFor: 11, hold: false, single: false, stuck: 0 };
  let tourPath = [];
  function plan(target) {
    const pts = g.route({ x: ph.x, z: ph.z }, { x: target.x, z: target.z });
    pts.unshift({ x: ph.x, z: ph.z });
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    ap.path = pts; ap.cum = cum; ap.pi = 0; ap.target = target; ap.state = "drive"; ap.stuck = 0; ap.turn = false;
  }
  function nextTarget() {
    const order = stops;
    const from = at ? order.indexOf(at) : -1;
    // the next unseen stop after where we are; once all are seen, simply the next one
    for (let k = 1; k <= order.length; k++) { const s = order[(from + k + order.length) % order.length]; if (!seen.has(s.id)) return s; }
    return from + 1 < order.length ? order[from + 1] : null;
  }
  function autopilot(on, stopId = null) {
    if (on) {
      const target = stopId ? byId.get(stopId) : nextTarget();
      if (!target) { emit("tour", { on: false, done: true }); return; }
      ap.on = true; ap.single = !!stopId;
      if (at === target) { ap.state = "stop"; ap.dwell = 0; ap.target = target; }
      else { if (at) leave(); plan(target); }
      shotI = 0; shotT = 0;
      emit("tour", { on: true, target });
    } else {
      if (!ap.on) return;
      ap.on = false;
      emit("tour", { on: false });
    }
  }
  function takeover() {
    if (!ap.on) return;
    autopilot(false);
    emit("takeover");
  }
  function apStep(dt) {
    if (ap.state === "stop") {
      input.throttle = 0; input.steer = 0; input.brake = 1;
      if (!ap.hold) ap.dwell += dt;
      emit("dwell", { t: ap.dwell / ap.dwellFor, hold: ap.hold });
      if (ap.dwell >= ap.dwellFor) next();
      return;
    }
    const P = ap.path, cum = ap.cum, last = P.length - 1;
    let bi = ap.pi, bd = Infinity;
    for (let i = ap.pi; i <= Math.min(last, ap.pi + 24); i++) { const d = Math.hypot(P[i].x - ph.x, P[i].z - ph.z); if (d < bd) { bd = d; bi = i; } }
    ap.pi = bi;
    const Ld = 4.2 + Math.abs(ph.vf) * 0.4;
    let j = ap.pi;
    while (j < last && cum[j] - cum[ap.pi] < Ld) j++;
    const T = P[j];
    const dx = T.x - ph.x, dz = T.z - ph.z, ld = Math.max(1.5, Math.hypot(dx, dz));
    const ang = wrap(Math.atan2(dx, dz) - ph.heading);
    const delta = Math.atan2(2 * WB * Math.sin(ang), ld);
    const maxDelta = 0.6 / (1 + Math.abs(ph.vf) / 10);
    const rem = cum[last] - cum[ap.pi] + Math.hypot(P[ap.pi].x - ph.x, P[ap.pi].z - ph.z) * 0.5;
    // facing the wrong way on a lane narrower than a turning circle: stop and turn on the spot, as a model maker's
    // hand would turn a toy, then drive on
    if (!ap.turn && Math.abs(ang) > 1.6 && ph.speed < 2.5 && rem > 4) ap.turn = true;
    if (ap.turn) {
      input.throttle = 0; input.steer = Math.sign(ang); input.brake = 1; input.analog = true;
      if (ph.speed < 0.8) ph.heading += Math.sign(ang) * Math.min(Math.abs(ang), (reduced ? 6 : 1.6) * dt);
      if (Math.abs(ang) < 0.3) ap.turn = false;
      return;
    }
    // ease off for the bends ahead
    let bend = 0;
    for (let k = ap.pi + 1; k < Math.min(last, ap.pi + 7); k++) {
      const a1 = Math.atan2(P[k].x - P[k - 1].x, P[k].z - P[k - 1].z), a2 = Math.atan2(P[k + 1].x - P[k].x, P[k + 1].z - P[k].z);
      bend = Math.max(bend, Math.abs(wrap(a2 - a1)));
    }
    let vT = 11 * (1 - 0.6 * clamp(bend / 0.5)) * (1 - 0.5 * clamp(Math.abs(ang) / 0.9));
    vT = Math.min(vT, 0.8 + Math.sqrt(2 * 2.4 * Math.max(0, rem - 0.6)));
    if (Math.abs(ang) > 1.5) vT = 2.5;
    input.steer = clamp(delta / maxDelta, -1, 1);
    input.throttle = clamp((vT - ph.vf) * 0.45, -1, 1);
    input.brake = 0; input.analog = true;
    if (rem < 1.6) { input.throttle = ph.vf > 0.3 ? -0.6 : 0; if (ph.speed < 1.0) { arrive(ap.target, true); ap.state = "stop"; ap.dwell = 0; ap.hold = false; } }
    // stuck against something: hop ahead along the route
    if (ph.speed < 0.4 && input.throttle > 0.3) ap.stuck += dt; else ap.stuck = Math.max(0, ap.stuck - dt);
    if (ap.stuck > 3) {
      const k = Math.min(last, ap.pi + 5), q = P[Math.min(last, k + 1)];
      doFlash();
      placeAt(P[k].x, P[k].z, Math.atan2(q.x - P[k].x, q.z - P[k].z) || ph.heading);
      ap.stuck = 0;
    }
  }
  function next() {
    ap.hold = false;
    if (ap.single) { autopilot(false); emit("tour", { on: false, arrived: ap.target }); return; }
    const t = nextTarget();
    if (!t || seen.size >= stops.length && at === stops[stops.length - 1]) { autopilot(false); emit("tour", { on: false, done: true }); return; }
    leave();
    plan(t);
    emit("tour", { on: true, target: t });
  }

  // the whole tour, once, for the minimap and for "R"
  function planTour() {
    let p = { x: start.x, z: start.z };
    const all = [];
    for (const s of stops) { const leg = g.route(p, { x: s.x, z: s.z }); all.push(...leg); p = { x: s.x, z: s.z }; }
    tourPath = all;
  }

  /* ── minimap ── */
  const MAP_X0 = 30, MAP_Z0 = -14, MAP_S = 430;
  const mm = minimap?.getContext("2d");
  const base = { day: null, night: null };
  function mapBase(isNight) {
    const k = isNight ? "night" : "day";
    if (base[k]) return base[k];
    const full = document.createElement("canvas");
    full.width = full.height = 512;
    g.drawMap(full, isNight);
    const out = document.createElement("canvas");
    out.width = out.height = minimap.width;
    const a = g.toMap(MAP_X0, MAP_Z0, 512), b = g.toMap(MAP_X0 + MAP_S, MAP_Z0 + MAP_S, 512);
    out.getContext("2d").drawImage(full, a.x, a.y, b.x - a.x, b.y - a.y, 0, 0, out.width, out.height);
    return (base[k] = out);
  }
  const mp = (x, z) => ({ x: ((x - MAP_X0) / MAP_S) * minimap.width, y: ((z - MAP_Z0) / MAP_S) * minimap.height });
  function drawMinimap(t) {
    if (!mm) return;
    const S = minimap.width, isN = night > 0.5;
    mm.clearRect(0, 0, S, S);
    mm.drawImage(mapBase(isN), 0, 0);
    // planned route
    if (ap.on && ap.path) {
      mm.save();
      mm.setLineDash([S * 0.012, S * 0.014]);
      mm.lineWidth = S * 0.011; mm.lineCap = "round";
      mm.strokeStyle = isN ? "#9fe6c9" : "#0e3a2d";
      mm.beginPath();
      for (let i = ap.pi; i < ap.path.length; i++) { const q = mp(ap.path[i].x, ap.path[i].z); i === ap.pi ? mm.moveTo(q.x, q.y) : mm.lineTo(q.x, q.y); }
      mm.stroke(); mm.restore();
    }
    for (const s of stops) {
      const q = mp(s.x, s.z), r = S * 0.026, on = seen.has(s.id);
      mm.beginPath(); mm.arc(q.x, q.y, r * (at === s ? 1.25 + 0.15 * Math.sin(t * 5) : 1), 0, Math.PI * 2);
      mm.fillStyle = on ? "#9fe6c9" : isN ? "#1a2622" : "#f7f4ec"; mm.fill();
      mm.lineWidth = S * 0.008; mm.strokeStyle = on ? "#0e3a2d" : isN ? "#9fe6c9" : "#0e3a2d"; mm.stroke();
      if (on) { mm.beginPath(); mm.moveTo(q.x - r * 0.45, q.y); mm.lineTo(q.x - r * 0.1, q.y + r * 0.38); mm.lineTo(q.x + r * 0.5, q.y - r * 0.35); mm.strokeStyle = "#0e3a2d"; mm.lineWidth = S * 0.007; mm.stroke(); }
    }
    // the cart, pointing where it goes
    const c = mp(ph.x, ph.z), a = ph.heading;
    mm.save();
    mm.translate(c.x, c.y);
    mm.rotate(-a + Math.PI);
    const k = S * 0.04;
    mm.beginPath(); mm.moveTo(0, -k * 1.1); mm.lineTo(k * 0.72, k * 0.8); mm.lineTo(0, k * 0.42); mm.lineTo(-k * 0.72, k * 0.8); mm.closePath();
    mm.fillStyle = isN ? "#9fe6c9" : "#0e3a2d"; mm.fill();
    mm.lineWidth = S * 0.007; mm.strokeStyle = isN ? "#0b110e" : "#f7f4ec"; mm.stroke();
    mm.restore();
  }

  /* ── labels over the rings ── */
  const tagEls = new Map();
  if (tags) {
    for (const s of stops) {
      const el = document.createElement("div");
      el.className = "tag";
      el.innerHTML = `<span class="n">${s.n}</span>${s.name}`;
      tags.appendChild(el);
      tagEls.set(s.id, el);
    }
  }
  const tmpV = V3();
  function drawTags() {
    for (const s of stops) {
      const el = tagEls.get(s.id);
      if (!el) continue;
      tmpV.set(s.x, s.y + 6.5, s.z);
      const d = cam.position.distanceTo(tmpV);
      const p = tmpV.project(cam);
      const vis = p.z < 1 && p.x > -1.1 && p.x < 1.1 && p.y > -1.1 && p.y < 1.2 && at !== s && !intro && d < 520;
      if (!vis) { if (el.style.opacity !== "0") el.style.opacity = "0"; continue; }
      const x = (p.x * 0.5 + 0.5) * e._w, y = (-p.y * 0.5 + 0.5) * e._h;
      const sc = clamp(90 / d, 0.62, 1);
      el.style.opacity = String(clamp((520 - d) / 160, 0, 1));
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, calc(-100% - 22px)) scale(${sc})`;
      el.classList.toggle("seen", seen.has(s.id));
    }
  }

  /* ── the loop ── */
  let last = performance.now(), mapTick = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const raw = (now - last) / 1000;
    const dt = clamp(raw, 0, 0.1);
    last = now;
    if (paused || document.hidden) return;
    tick(dt, now, true, raw);
  }
  function tick(dt, now, draw, raw = dt) {
    const t = now / 1000;
    honkCool -= dt;

    // night ↔ day
    if (night !== nightTarget) {
      const step = reduced ? 1 : dt / 1.8;
      night = nightTarget > night ? Math.min(nightTarget, night + step) : Math.max(nightTarget, night - step);
      nightFrame++;
      e.setNight(night);
      if (night !== nightTarget && nightFrame % 8) e.shadowsDirty = false;
    }

    // who drives
    const manual = readInput();
    if (intro) {
      input.throttle = 0; input.steer = 0; input.brake = 1;
      if (manual && intro.t > 0.15) intro.t = Math.max(intro.t, 0.999);
    } else if (ap.on) apStep(dt);
    else {
      // parking assist: inside a ring and not pressing on, the cart settles
      const near = stops.find((s) => Math.hypot(s.x - ph.x, s.z - ph.z) < 3.4);
      if (near && input.throttle <= 0 && !input.brake && ph.speed < 7) input.brake = 0.8;
    }
    ph.step(dt, input);
    if (ph.impact > 1.5) emit("bump", ph.impact);

    // stuck by hand?
    if (!ap.on && !intro && input.throttle !== 0 && ph.speed < 0.35) stuckT += dt; else stuckT = Math.max(0, stuckT - dt * 2);
    if (stuckT > 2.2 && t - lastHintAt > 6) { lastHintAt = t; emit("hint", "stuck"); }

    const { near, nd } = checkStops();

    // the cart
    blink = Math.max(0, blink - dt);
    const bl = blink > 0 ? (Math.sin((1.2 - blink) * Math.PI * 5) > 0 ? 1 : 0) : 0;
    cart.setLamps(night, bl);
    cart.sync(ph, e.light.dir);
    cart.castMat.opacity = 0.3 * (1 - night * 0.85);
    cart.shadowMat.opacity = 0.55 * (1 - night * 0.4);
    lamps.update(dt, ph, night);
    lampPts.visible = night > 0.05;
    lampPts.material.opacity = clamp((night - 0.4) / 0.6);

    // tracks and dust off the rear wheels
    const s = Math.sin(ph.heading), c = Math.cos(ph.heading);
    const side = { x: c, z: -s };
    for (const w of [0, 1]) {
      const sx = (w ? -1 : 1) * TRACK / 2;
      const wx = ph.x - s * WB / 2 + c * sx, wz = ph.z - c * WB / 2 - s * sx;
      const cls = g.classAt(wx, wz), soft = cls === C.GREEN || cls === C.GROUND;
      if (ph.speed > 0.6) tracks.mark(w, { x: wx, y: g.height(wx, wz) + 0.05, z: wz }, side, (soft ? 0.3 : 0.1) + clamp((ph.slip - 1.5) * 0.12, 0, 0.35), t);
      const rate = (soft && ph.speed > 3 ? ph.speed * 0.9 : 0) + (ph.slip > 2.4 ? ph.slip * 2.5 : 0);
      if (!reduced && Math.random() < rate * dt) dust.emit(wx, g.height(wx, wz), wz, -ph.vx, -ph.vz, 1, soft ? 1 : 0.7);
    }
    tracks.update(t, night);
    dust.update(dt, e._h * e.dpr * cam.projectionMatrix.elements[5] * 0.5, night);
    rings.update(dt, t, at ? at.id : near && nd < 30 ? near.id : null, seen, night);

    // camera
    if (ph.vf > 1.2 && !ap.on) rig.yaw += wrap(ph.heading - rig.yaw) * (1 - Math.exp(-dt * 1.1));
    if (ap.on) rig.yaw = ph.heading;
    if (intro) {
      intro.t = Math.min(1, intro.t + Math.min(raw, 0.5) / intro.dur);
      const k = easeIO(intro.t), a = intro.from, b = followPose();
      // the eye finds the cart first, then comes down to it: target leads, height follows
      const kt = 1 - Math.pow(1 - k, 2.2), ke = k * k;
      const pose = { yaw: a.yaw + wrap(b.yaw - a.yaw) * k, el: lerp(a.el, b.el, ke), dist: Math.exp(lerp(Math.log(a.dist), Math.log(b.dist), k)), target: a.target.clone().lerp(b.target, kt) };
      applyCamera(pose, 0, dt, true);
      if (intro.t > 0.82 && !intro.blinked) { intro.blinked = true; blink = 1.2; emit("greet"); }
      if (intro.t >= 1) { intro = null; emit("ready"); }
    } else if (ap.on && ap.state === "stop" && at) applyCamera(parkPose(at, t), 1.2, dt);
    else if (ap.on) applyCamera(tourPose(dt), 1.5, dt);
    else if (at && panelOpen && ph.speed < 0.6) applyCamera(parkPose(at, t), 1.4, dt);
    else applyCamera(followPose(), 3.0, dt);
    applyViewOffset(dt);

    // keep the cart (or the place) in the sharp band of the tilt-shift
    const fp = (at && panelOpen ? at.look.clone().lerp(V3(ph.x, ph.groundY, ph.z), 0.4) : V3(ph.x, ph.groundY + 1, ph.z)).project(cam);
    rig.focus += (clamp(fp.y * 0.5 + 0.5, 0.15, 0.85) - rig.focus) * (1 - Math.exp(-dt * 4));
    e.focusY = rig.focus;
    e.tilt = intro ? lerp(0.4, 1, intro.t) : ap.on && SHOTS[shotI].el < 0.4 ? 1.3 : 1;

    if (!draw) return;
    e.render(dt, now);
    drawTags();
    if (++mapTick % 2 === 0) drawMinimap(t);
    emit("frame", { speed: ph.speed, vf: ph.vf, throttle: Math.max(0, input.throttle), slip: ph.slip, braking: ph.braking });
  }
  requestAnimationFrame(frame);

  // first frame behind the fob: the whole model from above
  {
    const o = overview();
    applyCamera(o, 0, 0, true);
    e.render(0.016, performance.now());
  }
  onProgress?.(1);

  const api = {
    engine: e, ground: g, stops, physics: ph, input,
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    unlock() {
      unlocked = true; paused = false;
      blink = 0.9;
      lamps.honk();
      if (reduced) { applyCamera(followPose(), 0, 0, true); emit("ready"); }
      else intro = { t: 0, dur: 5.2, from: overview(), blinked: false };
      const idle = window.requestIdleCallback || ((f) => setTimeout(f, 400));
      idle(() => planTour());
    },
    skipIntro() { if (intro) intro.t = 0.999; },
    setPaused(p) { paused = p; if (!p) last = performance.now(); },
    get paused() { return paused; },
    setNight(on) { nightTarget = on ? 1 : 0; nightFrame = 0; },
    get night() { return nightTarget === 1; },
    autopilot, takeover, respawn, honk,
    hold(v) { ap.hold = v; },
    next() { if (ap.on && ap.state === "stop") next(); },
    get tourOn() { return ap.on; },
    setPanel(open, side) { panelOpen = open; panelSide = side; },
    bindStick,
    get at() { return at; },
    seen,
    teleport(id, heading) {
      const s = byId.get(id);
      if (!s) return;
      const p = tourPath.length ? tourPath : null;
      let h = heading ?? ph.heading;
      if (p && heading == null) { let bi = 0, bd = Infinity; p.forEach((q, i) => { const d = Math.hypot(q.x - s.x, q.z - s.z); if (d < bd) { bd = d; bi = i; } }); const a = p[Math.max(0, bi - 1)], b = p[Math.min(p.length - 1, bi + 1)]; h = Math.atan2(b.x - a.x, b.z - a.z); }
      placeAt(s.x, s.z, h);
      applyCamera(followPose(), 0, 0, true);
    },
    planTour,
    /** lab: run the world forward without drawing, then draw once */
    sim(seconds, step = 1 / 30) {
      let now = performance.now();
      for (let k = 0; k < seconds / step; k++) { now += step * 1000; tick(step, now, false); }
      tick(step, now + step * 1000, true);
    },
    get introOn() { return !!intro; },
  };
  return api;
}
