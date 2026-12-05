/* Anahtar · the cart. A small electric cart built from primitives — lacquered body, ivory canopy and benches,
 * champagne-silver pillars, wheels that steer and spin — and the physics that drive it: acceleration and braking,
 * steering that tightens at low speed and calms at high speed, a little slip and drift, body roll and pitch on soft
 * springs, a suspension that reads the ground under each wheel, and collisions against the model's distance field.
 *
 *   const cart = new Cart(envMap); scene.add(cart.root);
 *   const phys = new CartPhysics(ground); phys.place(x, z, heading); phys.step(dt, input); cart.sync(phys, dt);
 */
import * as THREE from "three";

const L = 3.6, WB = 2.3, TRACK = 1.56, WR = 0.34;

function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
/** A soft box: w along x, h along y, d along z, every edge rounded. */
function softBox(w, h, d, r = 0.06) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w - r * 2, h - r * 2, Math.min(r, (h - r * 2) / 2 - 0.001)), { depth: d - r * 2, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 4, curveSegments: 6 });
  g.translate(0, 0, -(d - r * 2) / 2);
  g.computeVertexNormals();
  return g;
}

const SCALE = 1.3;

export class Cart {
  constructor(envMap) {
    const paint = (this.paint = new THREE.MeshPhysicalMaterial({ color: "#0e3a2d", metalness: 0.3, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.06, envMap, envMapIntensity: 1.15 }));
    const ivory = new THREE.MeshStandardMaterial({ color: "#f2ece0", roughness: 0.5, envMap, envMapIntensity: 0.6 });
    const leather = new THREE.MeshStandardMaterial({ color: "#ece4d4", roughness: 0.68, envMap, envMapIntensity: 0.4 });
    const metal = new THREE.MeshStandardMaterial({ color: "#dcd6c8", metalness: 1, roughness: 0.24, envMap, envMapIntensity: 1.2 });
    const dark = new THREE.MeshStandardMaterial({ color: "#1a1e1c", roughness: 0.55, envMap, envMapIntensity: 0.5 });
    const tyre = new THREE.MeshStandardMaterial({ color: "#191c1b", roughness: 0.88 });
    const glass = new THREE.MeshStandardMaterial({ color: "#d9ece8", transparent: true, opacity: 0.2, roughness: 0.04, metalness: 0.1, envMap, envMapIntensity: 1.6, depthWrite: false });
    this.headMat = new THREE.MeshBasicMaterial({ color: "#f4f7ff" });
    this.tailMat = new THREE.MeshBasicMaterial({ color: "#7a1418" });
    this.accentMat = new THREE.MeshBasicMaterial({ color: "#9fe6c9" });

    this.root = new THREE.Group();   // on the ground, turned to the heading
    this.body = new THREE.Group();   // pitch, roll and bob on its springs
    this.root.add(this.body);

    /* The body: a side profile extruded across the width with deep bevels, wheel arches cut in. */
    const p = new THREE.Shape();
    p.moveTo(-1.72, 0.34);
    p.lineTo(-1.55, 0.34);
    p.absarc(-WB / 2, 0.34, 0.41, Math.PI, 0, true);
    p.lineTo(WB / 2 - 0.41, 0.34);
    p.absarc(WB / 2, 0.34, 0.41, Math.PI, 0, true);
    p.lineTo(1.74, 0.34);
    p.quadraticCurveTo(1.9, 0.38, 1.88, 0.58);
    p.quadraticCurveTo(1.84, 0.76, 1.56, 0.8);
    p.lineTo(0.98, 0.93);
    p.quadraticCurveTo(0.84, 0.97, 0.78, 0.86);
    p.lineTo(0.66, 0.6);
    p.lineTo(-0.5, 0.6);
    p.quadraticCurveTo(-0.62, 0.6, -0.66, 0.72);
    p.lineTo(-0.72, 0.86);
    p.lineTo(-1.5, 0.86);
    p.quadraticCurveTo(-1.82, 0.86, -1.84, 0.6);
    p.lineTo(-1.84, 0.46);
    p.quadraticCurveTo(-1.83, 0.34, -1.72, 0.34);
    const bodyG = new THREE.ExtrudeGeometry(p, { depth: 1.5, bevelEnabled: true, bevelThickness: 0.11, bevelSize: 0.08, bevelSegments: 5, curveSegments: 18 });
    bodyG.translate(0, 0, -0.75);
    bodyG.rotateY(-Math.PI / 2); // profile x (length) → local z (forward)
    bodyG.computeVertexNormals();
    const shell = new THREE.Mesh(bodyG, paint);
    shell.castShadow = false;
    this.body.add(shell);

    // a slim silver line along each flank, the way a coachbuilder signs the body
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(softBox(0.025, 0.035, 3.0, 0.012), metal);
      strip.position.set(sx * 0.935, 0.7, 0.05);
      this.body.add(strip);
    }
    // floor and dash
    const floor = new THREE.Mesh(softBox(1.5, 0.06, 1.2, 0.03), dark);
    floor.position.set(0, 0.62, 0.1);
    this.body.add(floor);

    /* Benches */
    const bench = (z, y) => {
      const g = new THREE.Group();
      const seat = new THREE.Mesh(softBox(1.46, 0.2, 0.62, 0.08), leather);
      seat.position.set(0, y + 0.1, z);
      const back = new THREE.Mesh(softBox(1.46, 0.62, 0.16, 0.07), leather);
      back.position.set(0, y + 0.5, z - 0.36);
      back.rotation.x = -0.16;
      // green piping on the seat edge
      const pipe = new THREE.Mesh(softBox(1.48, 0.03, 0.03, 0.012), paint);
      pipe.position.set(0, y + 0.2, z + 0.31);
      g.add(seat, back, pipe);
      return g;
    };
    this.body.add(bench(0.02, 0.62), bench(-1.12, 0.88));

    /* Steering wheel */
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 10), dark);
    col.position.set(0.36, 1.05, 0.66);
    col.rotation.x = -0.65;
    this.body.add(col);
    this.wheelHub = new THREE.Group();
    this.wheelHub.position.set(0.36, 1.22, 0.53);
    this.wheelHub.rotation.x = -0.65 - Math.PI / 2 + Math.PI;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 10, 36), dark);
    const spoke = new THREE.Mesh(softBox(0.32, 0.03, 0.02, 0.008), metal);
    this.steer = new THREE.Group();
    this.steer.add(rim, spoke);
    this.wheelHub.add(this.steer);
    this.body.add(this.wheelHub);

    /* Canopy on four slim pillars */
    const roof = new THREE.Mesh(softBox(1.84, 0.1, 2.7, 0.05), paint);
    roof.position.set(0, 2.1, -0.46);
    roof.castShadow = false;
    this.body.add(roof);
    const roofLine = new THREE.Mesh(softBox(1.88, 0.04, 2.74, 0.018), metal);
    roofLine.position.set(0, 2.035, -0.46);
    const roofIn = new THREE.Mesh(softBox(1.8, 0.02, 2.64, 0.01), ivory);
    roofIn.position.set(0, 2.01, -0.46);
    this.body.add(roofIn);
    this.body.add(roofLine);
    const pillar = (x, z0, y0, z1, y1) => {
      const a = new THREE.Vector3(x, y0, z0), b = new THREE.Vector3(x, y1, z1);
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, len, 12), metal);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      this.body.add(m);
    };
    for (const sx of [-0.84, 0.84]) { pillar(sx, 0.86, 0.92, 0.72, 2.04); pillar(sx, -1.72, 0.86, -1.72, 2.04); }
    // windscreen
    const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 1.08), glass);
    ws.position.set(0, 1.5, 0.8);
    ws.rotation.x = -0.12;
    this.body.add(ws);

    /* Lamps: headlamps on the nose, a thin red line at the back, a mint light under the dash */
    this.lamps = [];
    for (const sx of [-0.56, 0.56]) {
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 24).rotateX(Math.PI / 2), metal);
      bezel.position.set(sx, 0.62, 1.88);
      bezel.rotation.y = 0;
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.095, 24), this.headMat);
      lens.position.set(sx, 0.62, 1.91);
      this.body.add(bezel, lens);
    }
    for (const sx of [-0.56, 0.56]) {
      const t = new THREE.Mesh(softBox(0.36, 0.06, 0.04, 0.02), this.tailMat);
      t.position.set(sx, 0.7, -1.9);
      this.body.add(t);
    }
    const glow = new THREE.Mesh(softBox(1.2, 0.02, 0.02, 0.008), this.accentMat);
    glow.position.set(0, 0.9, 0.86);
    this.body.add(glow);

    /* Wheels: a rounded tyre, a silver hub with five spokes and a green cap */
    const tyreProfile = [];
    const tw = 0.13;
    for (let i = 0; i <= 12; i++) {
      const a = -Math.PI / 2 + (i / 12) * Math.PI;
      tyreProfile.push(new THREE.Vector2(WR - 0.07 + Math.cos(a) * 0.07, Math.sin(a) * tw));
    }
    tyreProfile.unshift(new THREE.Vector2(0.2, -tw));
    tyreProfile.push(new THREE.Vector2(0.2, tw));
    const tyreG = new THREE.LatheGeometry(tyreProfile, 32).rotateZ(Math.PI / 2);
    const hubG = new THREE.CylinderGeometry(0.21, 0.21, 0.2, 28).rotateZ(Math.PI / 2);
    const capG = new THREE.CylinderGeometry(0.06, 0.06, 0.22, 16).rotateZ(Math.PI / 2);
    const spokeG = softBox(0.03, 0.16, 0.05, 0.012);
    this.wheels = [];
    const mk = (x, z, front) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, WR, z);
      const spin = new THREE.Group();
      spin.add(new THREE.Mesh(tyreG, tyre));
      spin.add(new THREE.Mesh(hubG, metal));
      const cap = new THREE.Mesh(capG, paint);
      spin.add(cap);
      for (let k = 0; k < 5; k++) {
        const s = new THREE.Mesh(spokeG, dark);
        const a = (k / 5) * Math.PI * 2;
        s.position.set(Math.sign(x) * 0.105, Math.cos(a) * 0.12, Math.sin(a) * 0.12);
        s.rotation.x = -a;
        spin.add(s);
      }
      pivot.add(spin);
      this.root.add(pivot);
      this.wheels.push({ pivot, spin, front, x, z });
    };
    mk(TRACK / 2, WB / 2, true); mk(-TRACK / 2, WB / 2, true); mk(TRACK / 2, -WB / 2, false); mk(-TRACK / 2, -WB / 2, false);

    /* Shadow: a soft contact shadow and a longer one cast away from the sun */
    const cv = document.createElement("canvas");
    cv.width = 128; cv.height = 256;
    const g = cv.getContext("2d");
    g.filter = "blur(14px)";
    g.fillStyle = "rgba(14,22,18,0.95)";
    g.beginPath(); g.roundRect(30, 34, 68, 188, 30); g.fill();
    const tex = new THREE.CanvasTexture(cv);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 5.2).rotateX(-Math.PI / 2), this.shadowMat);
    this.shadow.renderOrder = 1;
    this.castMat = this.shadowMat.clone();
    this.castMat.opacity = 0.3;
    this.cast = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 6.4).rotateX(-Math.PI / 2), this.castMat);
    this.cast.renderOrder = 1;

    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
    // a touch larger than life, as a model-maker would make it, so it reads against the buildings
    this.scale = SCALE;
    this.root.scale.setScalar(SCALE);
    this.shadow.scale.setScalar(SCALE);
    this.cast.scale.setScalar(SCALE);
    this.lightsOn = 0;
    this.blink = 0;
  }

  /** Lamps: n = night amount, blink = 0..1 unlock flash. Reflections dim with the light. */
  setLamps(n, blink = 0) {
    if (n !== this._n) {
      this._n = n;
      if (!this._env) { this._env = []; this.root.traverse((o) => { if (o.isMesh && o.material.envMap && !this._env.some((e) => e.m === o.material)) this._env.push({ m: o.material, k: o.material.envMapIntensity }); }); }
      for (const e of this._env) e.m.envMapIntensity = e.k * (1 - n * 0.82);
    }
    const head = Math.max(n, blink);
    this.headMat.color.setRGB(0.6 + head * 3.4, 0.62 + head * 3.4, 0.66 + head * 3.6);
    const tail = Math.max(n * 0.8, blink, this._brake || 0);
    this.tailMat.color.setRGB(0.42 + tail * 2.8, 0.06 + tail * 0.1, 0.08 + tail * 0.12);
    this.accentMat.color.setRGB(0.55 + n * 0.6 + blink * 1.5, 0.85 + n * 0.8 + blink * 1.5, 0.75 + n * 0.7 + blink * 1.5);
  }

  /** Put the meshes where the physics says the cart is. */
  sync(ph, sunDir) {
    this.root.position.set(ph.x, ph.y, ph.z);
    this.root.rotation.set(0, ph.heading, 0);
    this.root.updateMatrix();
    // the ground's own tilt under the cart, then the springs' pitch and roll on top
    this.root.rotation.set(0, 0, 0);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(ph.groundPitch, ph.heading, ph.groundRoll, "YXZ"));
    this.root.quaternion.copy(q);
    this.body.position.y = ph.bob;
    this.body.rotation.set(-ph.pitch, 0, ph.roll);
    for (const w of this.wheels) {
      w.pivot.rotation.y = w.front ? ph.steerAngle : 0;
      w.spin.rotation.x = ph.spin;
      w.pivot.position.y = WR + (w.front ? ph.suspF : ph.suspR);
    }
    this.steer.rotation.z = -ph.steerAngle * 3.2;
    this._brake = ph.braking ? 1 : 0;
    // shadows on the ground
    this.shadow.position.set(ph.x, ph.groundY + 0.06, ph.z);
    this.shadow.rotation.set(0, ph.heading, 0);
    if (sunDir) {
      const k = 1.1 / Math.max(0.3, sunDir.y);
      this.cast.position.set(ph.x - sunDir.x * k, ph.groundY + 0.07, ph.z - sunDir.z * k);
      this.cast.rotation.set(0, ph.heading, 0);
    }
  }
}

/* ── Physics ── */
const SUB = 1 / 120;
export class CartPhysics {
  constructor(ground) {
    this.g = ground;
    this.x = 0; this.z = 0; this.y = 0; this.heading = 0;
    this.vx = 0; this.vz = 0; this.yawRate = 0;
    this.steer = 0; this.steerAngle = 0; this.spin = 0;
    this.pitch = 0; this.pitchV = 0; this.roll = 0; this.rollV = 0; this.bob = 0; this.bobV = 0;
    this.suspF = 0; this.suspR = 0; this.groundPitch = 0; this.groundRoll = 0; this.groundY = 0;
    this.speed = 0; this.vf = 0; this.vl = 0; this.slip = 0; this.braking = false;
    this.impact = 0; this.acc = 0;
    this.maxF = 20; this.maxR = 7;
    this.safe = { x: 0, z: 0, heading: 0 };
    this._g = { x: 0, z: 0 };
  }

  place(x, z, heading) {
    this.x = x; this.z = z; this.heading = heading;
    this.vx = this.vz = this.yawRate = 0;
    this.y = this.groundY = this.g.height(x, z);
    this.pitch = this.roll = this.bob = this.pitchV = this.rollV = this.bobV = 0;
    this.safe = { x, z, heading };
  }

  /** input: { throttle -1..1, steer -1..1 (left +), brake 0..1 (handbrake) } */
  step(dt, input) {
    this.acc += Math.min(dt, 0.1);
    this.impact = 0;
    let n = 0;
    while (this.acc >= SUB && n < 10) { this._sub(SUB, input); this.acc -= SUB; n++; }
    if (n === 10) this.acc = 0;
    this._visual(dt);
  }

  _sub(dt, inp) {
    const g = this.g;
    const sin = Math.sin(this.heading), cos = Math.cos(this.heading);
    // forward (+z local) and left (+x local) in the world
    let vf = this.vx * sin + this.vz * cos;
    let vl = this.vx * cos - this.vz * sin;
    const thr = inp.throttle || 0;
    this.braking = false;
    let a = 0;
    if (thr > 0.05) {
      if (vf < -0.4) { a = 24 * thr; this.braking = true; }
      else a = 13.5 * thr * (1 - Math.max(0, vf) / this.maxF) + 0.6;
    } else if (thr < -0.05) {
      if (vf > 0.4) { a = -26 * -thr; this.braking = true; }
      else a = -8 * -thr * (1 - Math.max(0, -vf) / this.maxR) - 0.4;
    }
    // rolling resistance and air
    const drag = (0.9 + 0.012 * vf * vf) * Math.sign(vf);
    vf += (a - drag) * dt;
    if (Math.abs(thr) < 0.05 && Math.abs(vf) < 0.25) vf *= 0.9;
    if (inp.brake) { vf *= Math.exp(-dt * 1.8 * inp.brake); this.braking = vf > 0.5; }
    // steering: quick and tight when slow, calm when fast
    const sp = Math.abs(vf);
    const maxDelta = 0.6 / (1 + sp / 10);
    const target = (inp.steer || 0) * maxDelta;
    const rate = inp.analog ? 9 : 5.5;
    this.steerAngle += Math.max(-rate * dt, Math.min(rate * dt, target - this.steerAngle));
    let omega = (vf * Math.tan(this.steerAngle)) / WB;
    if (inp.brake) omega *= 1.35;
    this.yawRate = omega;
    this.heading += omega * dt;
    // grip: the lateral slide fades quickly on tarmac, slowly with the handbrake → a little drift
    const grip = inp.brake ? 1.8 : 7.5 - Math.min(3.5, Math.abs(omega * vf) * 0.12);
    vl *= Math.exp(-grip * dt);
    const s2 = Math.sin(this.heading), c2 = Math.cos(this.heading);
    this.vx = vf * s2 + vl * c2;
    this.vz = vf * c2 - vl * s2;
    // slopes: gravity along the ground
    const e = 1.2, hx = (g.height(this.x + e, this.z) - g.height(this.x - e, this.z)) / (2 * e), hz = (g.height(this.x, this.z + e) - g.height(this.x, this.z - e)) / (2 * e);
    this.vx -= Math.max(-0.35, Math.min(0.35, hx)) * 9.8 * dt * 0.55;
    this.vz -= Math.max(-0.35, Math.min(0.35, hz)) * 9.8 * dt * 0.55;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this._collide();
    this.vf = vf; this.vl = vl;
  }

  _collide() {
    const g = this.g, r = 0.98;
    for (let it = 0; it < 3; it++) {
      let hit = false;
      const sin = Math.sin(this.heading), cos = Math.cos(this.heading);
      for (const off of [1.12, 0, -1.12]) {
        const cx = this.x + sin * off, cz = this.z + cos * off;
        const d = g.dist(cx, cz) - r;
        if (d >= 0) continue;
        const n = g.grad(cx, cz, this._g);
        if (!isFinite(n.x) || (n.x === 0 && n.z === 0)) continue;
        this.x += n.x * -d; this.z += n.z * -d;
        const vn = this.vx * n.x + this.vz * n.z;
        if (vn < 0) {
          this.impact = Math.max(this.impact, -vn);
          this.vx -= n.x * vn * 1.3; this.vz -= n.z * vn * 1.3;
          this.vx *= 0.92; this.vz *= 0.92;
        }
        hit = true;
      }
      if (!hit) break;
    }
    if (g.dist(this.x, this.z) < 0.25) {
      // deep inside something: back to the last good place
      this.x = this.safe.x; this.z = this.safe.z;
      this.vx *= -0.2; this.vz *= -0.2;
    } else if (g.dist(this.x, this.z) > 1.6) {
      this.safe.x = this.x; this.safe.z = this.z; this.safe.heading = this.heading;
    }
  }

  _visual(dt) {
    const g = this.g;
    const sin = Math.sin(this.heading), cos = Math.cos(this.heading);
    const prevSpeed = this.speed;
    this.speed = Math.hypot(this.vx, this.vz);
    const vf = this.vx * sin + this.vz * cos;
    this.slip = Math.abs(this.vl);
    this.spin += (vf * dt) / WR;
    // ground under each axle and side
    const ch = g.height(this.x, this.z);
    const hAt = (f, l) => Math.min(g.height(this.x + sin * f + cos * l, this.z + cos * f - sin * l), ch + 0.6);
    const fl = hAt(WB / 2, TRACK / 2), fr = hAt(WB / 2, -TRACK / 2), rl = hAt(-WB / 2, TRACK / 2), rr = hAt(-WB / 2, -TRACK / 2);
    const front = (fl + fr) / 2, rear = (rl + rr) / 2, left = (fl + rl) / 2, right = (fr + rr) / 2;
    const gy = (front + rear) / 2;
    const tp = Math.atan2(front - rear, WB), tr = Math.atan2(left - right, TRACK);
    const k = 1 - Math.exp(-dt * 14);
    this.groundPitch += (-tp - this.groundPitch) * k;
    this.groundRoll += (tr - this.groundRoll) * k;
    // the body follows the ground on a spring, so kerbs and slopes give a little bob
    const prevY = this.groundY;
    this.groundY = gy;
    this.y = gy;
    const bump = (gy - prevY) / Math.max(dt, 1e-3);
    this.bobV += (-this.bob * 160 - this.bobV * 11) * dt - bump * 0.02;
    this.bob += this.bobV * dt;
    this.bob = Math.max(-0.12, Math.min(0.12, this.bob));
    // pitch under acceleration and braking, roll in the turns
    const along = (this.speed - prevSpeed) / Math.max(dt, 1e-3) * Math.sign(vf || 1);
    const lat = vf * this.yawRate;
    const pT = Math.max(-0.07, Math.min(0.07, along * 0.006));
    const rT = Math.max(-0.09, Math.min(0.09, -lat * 0.0065));
    this.pitchV += ((pT - this.pitch) * 90 - this.pitchV * 9) * dt;
    this.pitch += this.pitchV * dt;
    this.rollV += ((rT - this.roll) * 80 - this.rollV * 8) * dt;
    this.roll += this.rollV * dt;
    this.suspF = Math.max(-0.05, Math.min(0.05, -this.pitch * 0.6));
    this.suspR = -this.suspF;
  }
}

export { L as CART_LENGTH };
