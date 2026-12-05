/* Pencere · depth dioramas: a render or photo rebuilt in depth behind a window in the page.
 *
 * Each picture has a depth map made offline (Depth Anything V2, see _src/depth.py). The picture is laid on a finely
 * divided grid; every vertex is pushed back along the ray from the capture eye through its point on the window, to
 * the depth the map gives it. Seen from the capture eye the picture is exactly itself; seen from anywhere else it has
 * real parallax. Where depth jumps (a person against a far wall), the stretched triangles fade out and a second,
 * pushed-back layer shows through, so moving your head never tears the picture. The window has a reveal — the
 * thickness of the wall — and a slim frame at the glass.
 */
import * as THREE from "three";

const V = /* glsl */ `
uniform sampler2D uDepth;
uniform vec2 uOpen;
uniform float uOver;
uniform vec3 uEye0;
uniform float uNear, uFar;
uniform vec4 uCrop;
uniform float uLayer;
uniform vec2 uStep;
uniform float uExt;
uniform float uPx;
varying vec2 vUv;
varying float vStretch;
varying float vShift;
float depthAt(vec2 t) {
  vec3 m = texture2D(uDepth, t).rgb;
  float disp = uLayer > 0.5 ? m.g : m.r;
  return 1.0 / mix(1.0 / uFar, 1.0 / uNear, disp);
}
void main() {
  // the back layer reaches further out than the front, so a turned head never finds the edge of the picture
  vec2 u = (uv - 0.5) * uExt + 0.5;
  vec2 iuv = uCrop.xy + u * uCrop.zw;
  float d = depthAt(iuv);
  vec2 sx = vec2(uStep.x * uCrop.z, 0.0), sy = vec2(0.0, uStep.y * uCrop.w);
  float a = depthAt(iuv + sx), b = depthAt(iuv - sx), c = depthAt(iuv + sy), e = depthAt(iuv - sy);
  float lo = min(min(min(a, b), min(c, e)), d), hi = max(max(max(a, b), max(c, e)), d);
  vStretch = (hi - lo) / lo;
  // how far apart, in screen pixels, this eye pulls the near and far neighbours of this vertex: zero where the picture
  // was taken from, growing as the eye moves away from it
  float L = length((cameraPosition - uEye0).xy), Z = max(cameraPosition.z, 1.0);
  vShift = L * (hi / (Z + hi) - lo / (Z + lo)) / uPx;
  d *= 1.0 + uLayer * 0.035;
  vec3 p = vec3((u - 0.5) * uOpen * uOver, 0.0);
  vec3 pos = uEye0 + (p - uEye0) * ((uEye0.z + d) / uEye0.z);
  vUv = iuv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}`;
const F = /* glsl */ `
uniform sampler2D uImg, uDepth, uBg;
uniform float uOpacity, uLayer, uMask, uHaze;
uniform vec2 uCut;
uniform vec3 uHazeColor;
varying vec2 vUv;
varying float vStretch;
varying float vShift;
void main() {
  // the front layer is the picture; the back layer is its background plate, where near objects are already filled
  // in from what lies behind them, so whatever a moving eye uncovers is background, never a stretched object
  vec4 src = uLayer > 0.5 ? texture2D(uBg, vUv) : vec4(texture2D(uImg, vUv).rgb, 1.0);
  vec3 c = mix(src.rgb, uHazeColor, uHaze);
  float a = uOpacity;
  // a triangle that spans a depth step is torn, not surface: cut it cleanly and let the plate show
  // (with each picture's depth budget this rarely happens; it is the safety net for a true hard edge)
  if (uLayer < 0.5) a *= 1.0 - smoothstep(uCut.x, uCut.y, vStretch) * smoothstep(4.0, 7.0, vShift);
  // a hard edge where the room's own window glass is cut away (the plate carries its own, filled, glass mask)
  if (uMask > 0.5) a *= 1.0 - smoothstep(0.18, 0.5, uLayer > 0.5 ? 1.0 - src.a : texture2D(uDepth, vUv).b);
  if (a < 0.004) discard;
  gl_FragColor = vec4(c, a);
}`;

const loader = new THREE.TextureLoader();
const cache = new Map();
function tex(url, data = false) {
  if (cache.has(url)) return cache.get(url);
  const p = new Promise((res, rej) => loader.load(url, (t) => {
    t.colorSpace = THREE.NoColorSpace;
    if (data) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
    else { t.anisotropy = 4; t.minFilter = THREE.LinearMipmapLinearFilter; }
    t.magFilter = THREE.LinearFilter;
    res(t);
  }, undefined, rej));
  cache.set(url, p);
  return p;
}

function coverCrop(imgAspect, openAspect, focus = [0.5, 0.5]) {
  if (imgAspect > openAspect) {
    const s = openAspect / imgAspect;
    return new THREE.Vector4(Math.min(1 - s, Math.max(0, focus[0] - s / 2)), 0, s, 1);
  }
  const s = imgAspect / openAspect;
  return new THREE.Vector4(0, Math.min(1 - s, Math.max(0, (1 - focus[1]) - s / 2)), 1, s);
}

/* One picture: a front layer and a pushed-back layer. */
function makeLayerPair(cfg, grid, renderOrder) {
  const uniforms = {
    uImg: { value: null }, uDepth: { value: null }, uBg: { value: null },
    uOpen: { value: new THREE.Vector2(1, 1) }, uOver: { value: cfg.over ?? 1.2 }, uEye0: { value: new THREE.Vector3(0, 0, 60) },
    uNear: { value: cfg.near }, uFar: { value: cfg.far }, uCrop: { value: new THREE.Vector4(0, 0, 1, 1) },
    uLayer: { value: 0 }, uStep: { value: new THREE.Vector2(1 / grid.x, 1 / grid.y) },
    uOpacity: { value: 0 }, uMask: { value: cfg.mask ? 1 : 0 }, uHaze: { value: cfg.haze || 0 }, uHazeColor: { value: new THREE.Color(cfg.hazeColor || "#f4f2ee") },
    uCut: { value: new THREE.Vector2(cfg.cut?.[0] ?? 0.08, cfg.cut?.[1] ?? 0.16) }, uPx: { value: 0.024 },
  };
  const geo = new THREE.PlaneGeometry(1, 1, grid.x, grid.y);
  const mk = (layer, order) => {
    const m = new THREE.ShaderMaterial({ vertexShader: V, fragmentShader: F, uniforms: { ...uniforms, uLayer: { value: layer }, uExt: { value: layer ? 1.45 : 1 } }, transparent: true, depthWrite: true, depthTest: true });
    const mesh = new THREE.Mesh(geo, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return mesh;
  };
  const back = mk(1, renderOrder), front = mk(0, renderOrder + 1);
  return { cfg, uniforms, back, front, set(k, v) { back.material.uniforms[k].value = v; front.material.uniforms[k].value = v; } };
}

/* The reveal: four faces of the wall's thickness, lit from the upper left, and a slim frame where the glass sits. */
function makeReveal(wallColor) {
  const g = new THREE.Group();
  const base = new THREE.Color(wallColor);
  const shade = { top: 0.8, bottom: 1.03, left: 0.95, right: 0.88 };
  const faces = {};
  for (const k of ["top", "bottom", "left", "right"]) {
    const geo = new THREE.PlaneGeometry(1, 1, 1, 1);
    // darker toward the back of the reveal, where the frame casts its little shadow
    const col = new Float32Array(4 * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
    const mesh = new THREE.Mesh(geo, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    faces[k] = mesh;
    g.add(mesh);
  }
  const frameMat = new THREE.MeshBasicMaterial({ color: "#22282a", toneMapped: false });
  const bars = ["t", "b", "l", "r"].map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), frameMat); m.renderOrder = 21; m.frustumCulled = false; g.add(m); return m; });
  function layout(w, h, J) {
    const set = (mesh, k, pos, rot, sx, sy) => {
      mesh.position.copy(pos); mesh.rotation.set(...rot); mesh.scale.set(sx, sy, 1);
      const c = mesh.geometry.attributes.color, s = shade[k];
      // PlaneGeometry vertex order: (−,+) (+,+) (−,−) (+,−); the 'back' edge depends on the face's rotation
      const front = base.clone().multiplyScalar(s), backC = base.clone().multiplyScalar(s * 0.84);
      const isBackRow = (i) => {
        const v = new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position, i);
        v.applyEuler(mesh.rotation);
        return v.z < 0;
      };
      for (let i = 0; i < 4; i++) { const cc = isBackRow(i) ? backC : front; c.setXYZ(i, cc.r, cc.g, cc.b); }
      c.needsUpdate = true;
    };
    set(faces.top, "top", new THREE.Vector3(0, h / 2, -J / 2), [Math.PI / 2, 0, 0], w, J);
    set(faces.bottom, "bottom", new THREE.Vector3(0, -h / 2, -J / 2), [-Math.PI / 2, 0, 0], w, J);
    set(faces.left, "left", new THREE.Vector3(-w / 2, 0, -J / 2), [0, Math.PI / 2, 0], J, h);
    set(faces.right, "right", new THREE.Vector3(w / 2, 0, -J / 2), [0, -Math.PI / 2, 0], J, h);
    const t = Math.max(0.08, Math.min(w, h) * 0.006);
    bars[0].position.set(0, h / 2 - t / 2, -J); bars[0].scale.set(w, t, 1);
    bars[1].position.set(0, -h / 2 + t / 2, -J); bars[1].scale.set(w, t, 1);
    bars[2].position.set(-w / 2 + t / 2, 0, -J); bars[2].scale.set(t, h, 1);
    bars[3].position.set(w / 2 - t / 2, 0, -J); bars[3].scale.set(t, h, 1);
  }
  return { group: g, layout };
}

/**
 * slides: [{ img, depth, near, far, focus, mask, outside: { img, depth, near, far, haze } }]
 * Returns a window for the stage.
 */
export function createDiorama({ slides, wall = "#ece7df", low = false, eye, reveal = true, reach = 7 }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(wall).multiplyScalar(0.6);
  const camera = new THREE.PerspectiveCamera();
  const seg = low ? 120 : 300;
  const rv = reveal ? makeReveal(wall) : null;
  if (rv) scene.add(rv.group);

  const items = slides.map((s, i) => {
    const aspect = s.aspect || 16 / 9;
    const grid = { x: aspect >= 1 ? seg : Math.round(seg * aspect), y: aspect >= 1 ? Math.round(seg / aspect) : seg };
    const pair = makeLayerPair(s, grid, 4);
    const out = s.outside ? makeLayerPair({ ...s.outside, over: (s.over ?? 1.2) * 1.2 }, { x: Math.round(grid.x * 0.6), y: Math.round(grid.y * 0.6) }, 1) : null;
    const g = new THREE.Group();
    g.add(pair.back, pair.front);
    if (out) g.add(out.back, out.front);
    g.visible = false;
    scene.add(g);
    return { s, i, pair, out, g, loaded: false, opacity: 0, target: 0 };
  });

  let active = 0, size = { w: 0, h: 0, cx: 0 }, J = 2;
  const win = {
    scene, camera, near: 1, far: 30000, ready: false, items,
    async load() {
      if (this._loading) return this._loading;
      this._loading = (async () => {
        const it = items[active];
        await loadItem(it);
        it.target = 1;
        this.ready = true;
        // the other slides follow quietly
        for (const o of items) if (o !== it) loadItem(o).catch(() => {});
      })();
      return this._loading;
    },
    layout(w, h, cx) {
      const eyeZ = eye ? eye.dist : 60;
      if (Math.abs(w - size.w) < 0.01 && Math.abs(h - size.h) < 0.01 && Math.abs(cx - size.cx) < 0.01 && eyeZ === size.z) return;
      size = { w, h, cx, z: eyeZ };
      J = Math.max(0.6, Math.min(w, h) * 0.075);
      if (rv) rv.layout(w, h, J);
      for (const it of items) applyLayout(it);
    },
    setSlide(i) {
      if (i === active || !items[i]) return;
      items[active].target = 0;
      active = i;
      loadItem(items[i]).then(() => { if (active === i) items[i].target = 1; });
    },
    get active() { return active; },
    tick(dt) {
      let moving = false;
      for (const it of items) {
        if (!it.loaded) continue;
        const d = it.target - it.opacity;
        if (Math.abs(d) > 0.002) { it.opacity += Math.sign(d) * Math.min(Math.abs(d), dt / 0.55); moving = true; } else it.opacity = it.target;
        const o = it.opacity * it.opacity * (3 - 2 * it.opacity);
        it.pair.set("uOpacity", o);
        it.out?.set("uOpacity", o);
        it.g.visible = it.opacity > 0.001;
      }
      return moving;
    },
  };

  /* The depth budget. A single photo knows nothing about what hides behind its near objects, so the nearest and
   * farthest things in it may drift apart by at most a few pixels, even with the eye at the furthest it can reach
   * (`reach`, cm: the stage caps each window's eye offset there). The picture as a whole still sits deep behind the
   * glass and moves against the window's reveal; only the relief inside it is kept within what stays clean. */
  function farFor(near, wantFar, budgetPx = 9) {
    const Z = size.z, px = eye ? eye.cmPerPx : 0.024;
    const k = near / (Z + near) + (budgetPx * px) / reach;
    const f = k >= 0.98 ? wantFar : (k * Z) / (1 - k);
    return Math.max(near * 1.02, Math.min(wantFar, f));
  }

  function applyLayout(it) {
    const { w, h, cx } = size;
    if (!w) return;
    // depths are given in window widths, so a picture keeps its proportions in any window
    const eye0 = new THREE.Vector3(-cx, 0, size.z);
    const near = Math.max(it.s.near * w, J * 1.6);
    const crop = coverCrop(it.s.aspect || 16 / 9, w / h, it.s.focus);
    it.pair.set("uOpen", new THREE.Vector2(w, h));
    it.pair.set("uEye0", eye0);
    it.pair.set("uPx", eye ? eye.cmPerPx : 0.024);
    it.pair.set("uCrop", crop);
    it.pair.set("uNear", near);
    it.pair.set("uFar", farFor(near, it.s.far * w, it.s.budget));
    if (it.out) {
      it.out.set("uOpen", new THREE.Vector2(w, h));
      it.out.set("uEye0", eye0);
      it.out.set("uPx", eye ? eye.cmPerPx : 0.024);
      it.out.set("uCrop", coverCrop(it.s.outside.aspect || 16 / 9, w / h, it.s.outside.focus));
      it.out.set("uNear", it.s.outside.near * w);
      it.out.set("uFar", farFor(it.s.outside.near * w, it.s.outside.far * w, it.s.outside.budget));
    }
  }

  async function loadItem(it) {
    if (it.loaded) return;
    if (it._p) return it._p;
    it._p = (async () => {
      const [img, dep, bg] = await Promise.all([tex(it.s.img), tex(it.s.depth, true), tex(it.s.bg || it.s.img)]);
      it.pair.set("uImg", img); it.pair.set("uDepth", dep); it.pair.set("uBg", bg);
      if (it.out) {
        const o = it.s.outside;
        const [oi, od, ob] = await Promise.all([tex(o.img), tex(o.depth, true), tex(o.bg || o.img)]);
        it.out.set("uImg", oi); it.out.set("uDepth", od); it.out.set("uBg", ob);
      }
      it.loaded = true;
      applyLayout(it);
    })();
    return it._p;
  }

  return win;
}
