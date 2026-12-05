/* Anahtar · small things that make the drive feel real: parking rings with a column of light, tyre tracks that fade,
 * puffs of dust off the lawns, a headlamp after dark and a ripple when the horn sounds. */
import * as THREE from "three";

/* ── Parking rings ── */
const RING_V = /* glsl */ `
varying vec2 vUv; varying vec3 vP;
void main() { vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const RING_F = /* glsl */ `
uniform vec3 uColor; uniform float uTime; uniform float uOn; uniform float uSeen; uniform float uNight;
varying vec2 vUv; varying vec3 vP;
void main() {
  float r = length(vP.xz);
  float a = atan(vP.z, vP.x);
  // a crisp band with soft edges, and travelling dashes around it
  float band = smoothstep(2.55, 2.75, r) * (1.0 - smoothstep(3.05, 3.25, r));
  float dash = step(0.45, fract(a * 6.0 / 3.14159 + uTime * 0.25));
  float inner = (1.0 - smoothstep(0.0, 2.7, r)) * 0.18 * (0.6 + 0.4 * sin(uTime * 2.0 - r * 2.0));
  float halo = exp(-pow((r - 2.9) / 0.9, 2.0)) * 0.35;
  float al = band * mix(0.65, 1.0, dash) + inner * (1.0 - uSeen * 0.6) + halo;
  al *= mix(0.75, 1.0, uOn) * (1.0 - uSeen * 0.35);
  gl_FragColor = vec4(uColor * (0.9 + uOn * 0.3), al * (1.0 - uNight * 0.35));
}`;
const COL_F = /* glsl */ `
uniform vec3 uColor; uniform float uTime; uniform float uOn; uniform float uSeen; uniform float uNight;
varying vec2 vUv; varying vec3 vP;
void main() {
  float h = vUv.y;
  float fade = pow(1.0 - h, 2.2);
  float shimmer = 0.85 + 0.15 * sin(uTime * 1.6 + h * 8.0);
  float edge = 0.55 + 0.45 * pow(abs(sin(vUv.x * 3.14159 * 1.0)), 0.5);
  float al = fade * shimmer * edge * mix(0.22, 0.4, uOn) * (1.0 - uSeen * 0.65) * (0.8 - uNight * 0.2);
  gl_FragColor = vec4(uColor * (1.1 + uNight * 0.5), al);
}`;

export class Rings {
  constructor(scene, stops, ground) {
    this.items = [];
    this.uTime = { value: 0 };
    this.uNight = { value: 0 };
    const ringG = new THREE.RingGeometry(1.6, 4.2, 96, 1).rotateX(-Math.PI / 2);
    const colG = new THREE.CylinderGeometry(3.0, 3.0, 18, 48, 1, true).translate(0, 9, 0);
    for (const s of stops) {
      const y = ground.height(s.x, s.z);
      const color = new THREE.Color("#a7ecd0");
      const u = { uColor: { value: color }, uTime: this.uTime, uOn: { value: 0 }, uSeen: { value: 0 }, uNight: this.uNight };
      const ring = new THREE.Mesh(ringG, new THREE.ShaderMaterial({ uniforms: u, vertexShader: RING_V, fragmentShader: RING_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      ring.position.set(s.x, y + 0.12, s.z);
      ring.renderOrder = 2;
      const col = new THREE.Mesh(colG, new THREE.ShaderMaterial({ uniforms: u, vertexShader: RING_V, fragmentShader: COL_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      col.position.set(s.x, y, s.z);
      col.renderOrder = 3;
      scene.add(ring, col);
      this.items.push({ stop: s, ring, col, u, on: 0, y });
    }
  }
  update(dt, t, active, seen, night) {
    this.uTime.value = t;
    this.uNight.value = night;
    for (const it of this.items) {
      const target = it.stop.id === active ? 1 : 0;
      it.on += (target - it.on) * (1 - Math.exp(-dt * 5));
      it.u.uOn.value = it.on;
      const s = seen.has(it.stop.id) ? 1 : 0;
      it.u.uSeen.value += (s - it.u.uSeen.value) * (1 - Math.exp(-dt * 3));
      it.u.uColor.value.set(s ? "#e9f6ef" : "#a7ecd0");
      const k = 1 + it.on * 0.08 * Math.sin(t * 4);
      it.ring.scale.setScalar(k);
    }
  }
}

/* ── Tyre tracks: a ring buffer of quads on the ground, each fading with its age ── */
export class Tracks {
  constructor(scene, max = 1400) {
    this.max = max;
    this.n = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 4 * 3);
    this.birth = new Float32Array(max * 4).fill(-1e4);
    this.alpha = new Float32Array(max * 4);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) { const v = i * 4; idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6); }
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aBirth", new THREE.BufferAttribute(this.birth, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(240, 0, 200), 2000);
    this.uTime = { value: 0 };
    this.uColor = { value: new THREE.Color("#2f342f") };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime, uColor: this.uColor },
      vertexShader: "attribute float aBirth; attribute float aAlpha; uniform float uTime; varying float vA; void main(){ float age = uTime - aBirth; vA = aAlpha * clamp(1.0 - age / 12.0, 0.0, 1.0) * clamp(age * 6.0, 0.0, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform vec3 uColor; varying float vA; void main(){ if (vA < 0.004) discard; gl_FragColor = vec4(uColor, vA); }",
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.last = [null, null];
  }
  /** wheel: 0 left rear, 1 right rear; p = {x,y,z}; side = unit vector across the cart */
  mark(wheel, p, side, a, t) {
    const l = this.last[wheel];
    if (!l) { this.last[wheel] = { ...p }; return; }
    const d = Math.hypot(p.x - l.x, p.z - l.z);
    if (d < 0.45) return;
    if (d > 4) { this.last[wheel] = { ...p }; return; }
    const i = this.n % this.max, v = i * 4, w = 0.13;
    const P = this.pos;
    P.set([l.x - side.x * w, l.y, l.z - side.z * w, l.x + side.x * w, l.y, l.z + side.z * w, p.x - side.x * w, p.y, p.z - side.z * w, p.x + side.x * w, p.y, p.z + side.z * w], v * 3);
    for (let k = 0; k < 4; k++) { this.birth[v + k] = t; this.alpha[v + k] = a; }
    this.n++;
    this.last[wheel] = { ...p };
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.aBirth.needsUpdate = true; g.attributes.aAlpha.needsUpdate = true;
  }
  lift() { this.last = [null, null]; }
  update(t, night) { this.uTime.value = t; this.uColor.value.set(night > 0.5 ? "#0d1112" : "#2f342f"); }
}

/* ── Dust: soft puffs off the lawns and on a slide ── */
export class Dust {
  constructor(scene, max = 220) {
    this.max = max;
    this.p = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.al = new Float32Array(max);
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aAl", new THREE.BufferAttribute(this.al, 1).setUsage(THREE.DynamicDrawUsage));
    this.uScale = { value: 800 };
    this.uColor = { value: new THREE.Color("#ece5d3") };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uScale: this.uScale, uColor: this.uColor },
      vertexShader: "attribute float aSize; attribute float aAl; uniform float uScale; varying float vA; void main(){ vA = aAl; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }",
      fragmentShader: "uniform vec3 uColor; varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0; float a = (1.0 - r) * vA; if (a < 0.003) discard; gl_FragColor = vec4(uColor, a * a * 1.4); }",
      transparent: true, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vz, n, strength = 1) {
    for (let i = 0; i < n; i++) {
      if (this.p.length >= this.max) this.p.shift();
      this.p.push({ x: x + (Math.random() - 0.5) * 0.5, y: y + 0.2, z: z + (Math.random() - 0.5) * 0.5, vx: vx * 0.25 + (Math.random() - 0.5) * 1.6, vy: 0.7 + Math.random() * 1.1, vz: vz * 0.25 + (Math.random() - 0.5) * 1.6, age: 0, life: 1.1 + Math.random() * 0.9, s0: 0.5 + Math.random() * 0.5, k: strength });
    }
  }
  update(dt, scale, night) {
    this.uScale.value = scale;
    this.uColor.value.set(night > 0.5 ? "#5e6a72" : "#ece5d3");
    const P = this.p;
    for (let i = P.length - 1; i >= 0; i--) {
      const q = P[i];
      q.age += dt;
      if (q.age > q.life) { P.splice(i, 1); continue; }
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      q.vx *= 0.96; q.vz *= 0.96; q.vy *= 0.94;
    }
    for (let i = 0; i < this.max; i++) {
      const q = P[i];
      if (!q) { this.al[i] = 0; continue; }
      const t = q.age / q.life;
      this.pos[i * 3] = q.x; this.pos[i * 3 + 1] = q.y; this.pos[i * 3 + 2] = q.z;
      this.size[i] = q.s0 + t * 2.6;
      this.al[i] = (1 - t) * 0.42 * q.k * Math.min(1, q.age * 8);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.aSize.needsUpdate = true; g.attributes.aAl.needsUpdate = true;
  }
}

/* ── Headlamp: one spot from the nose (always present, so the model's shaders never recompile) and two beams on the road ── */
export class Lamps {
  constructor(scene) {
    this.spot = new THREE.SpotLight(0xf1f4ff, 0, 60, 0.62, 0.75, 1.1);
    this.spot.castShadow = false;
    scene.add(this.spot, this.spot.target);
    const cv = document.createElement("canvas");
    cv.width = 64; cv.height = 128;
    const g = cv.getContext("2d");
    const grd = g.createLinearGradient(0, 128, 0, 0);
    grd.addColorStop(0, "rgba(255,255,255,0.9)"); grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(26, 128); g.lineTo(38, 128); g.lineTo(64, 0); g.lineTo(0, 0); g.closePath(); g.fill();
    const tex = new THREE.CanvasTexture(cv);
    this.beamMat = new THREE.MeshBasicMaterial({ map: tex, color: 0xdfe8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(9, 16).rotateX(-Math.PI / 2).translate(0, 0, 8 + 1.8), this.beamMat);
    this.beam.renderOrder = 2;
    scene.add(this.beam);
    // the horn: a ripple on the ground
    this.rippleMat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 1 }, uColor: { value: new THREE.Color("#bff2dc") } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform float uT; uniform vec3 uColor; varying vec2 vUv; void main(){ float r = length(vUv - 0.5) * 2.0; float w = smoothstep(uT - 0.08, uT, r) * (1.0 - smoothstep(uT, uT + 0.02, r)); float a = w * (1.0 - uT); if (a < 0.003) discard; gl_FragColor = vec4(uColor, a * 0.9); }",
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.ripple = new THREE.Mesh(new THREE.PlaneGeometry(22, 22).rotateX(-Math.PI / 2), this.rippleMat);
    this.ripple.visible = false;
    this.ripple.renderOrder = 2;
    scene.add(this.ripple);
    this.rt = 1;
  }
  honk() { this.rt = 0; this.ripple.visible = true; }
  update(dt, ph, night) {
    const s = Math.sin(ph.heading), c = Math.cos(ph.heading);
    this.spot.position.set(ph.x + s * 2.0, ph.groundY + 1.0, ph.z + c * 2.0);
    this.spot.target.position.set(ph.x + s * 18, ph.groundY - 1.5, ph.z + c * 18);
    this.spot.target.updateMatrixWorld();
    this.spot.intensity = night * 120;
    this.beamMat.opacity = night * 0.09;
    this.beam.position.set(ph.x, ph.groundY + 0.1, ph.z);
    this.beam.rotation.y = ph.heading;
    if (this.rt < 1) {
      this.rt = Math.min(1, this.rt + dt * 1.4);
      this.rippleMat.uniforms.uT.value = this.rt;
      this.ripple.position.set(ph.x, ph.groundY + 0.15, ph.z);
      if (this.rt >= 1) this.ripple.visible = false;
    }
  }
}
