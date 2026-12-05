/* Pencere · floor plans as paper sheets hanging at different depths behind (and one in front of) the glass.
 *
 * Apartment types hang their A/B/C variants one behind the other; villas hang their floors — basement deepest, first
 * floor nearest. The chosen sheet comes forward through the glass. Each sheet throws a soft shadow onto the pale
 * back wall, which slides against the sheet as the eye moves: the surest depth cue there is.
 */
import * as THREE from "three";

const WALL_F = /* glsl */ `
uniform vec3 uBase, uLine;
uniform float uStep;
uniform vec3 uUse;
varying vec3 vW;
float gl1(float c, float s) { float g = c / s; return 1.0 - min(abs(fract(g - 0.5) - 0.5) / max(fwidth(g), 1e-4), 1.0); }
void main() {
  float l = 0.0;
  if (uUse.x > 0.5) l = max(l, gl1(vW.x, uStep));
  if (uUse.y > 0.5) l = max(l, gl1(vW.y, uStep));
  if (uUse.z > 0.5) l = max(l, gl1(vW.z, uStep));
  vec3 c = mix(uBase, uLine, l * 0.5);
  // a little darker toward the back corners
  gl_FragColor = vec4(c, 1.0);
}`;
const WALL_V = /* glsl */ `
varying vec3 vW;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

function shadowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.filter = "blur(10px)";
  g.fillStyle = "rgba(30,26,20,1)";
  g.fillRect(26, 26, 76, 76);
  const t = new THREE.CanvasTexture(c);
  return t;
}

const loader = new THREE.TextureLoader();

export function createSheets({ low = false } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e6e1d8");
  const camera = new THREE.PerspectiveCamera();
  const uniforms = { uBase: { value: new THREE.Color("#e9e4db") }, uLine: { value: new THREE.Color("#c9c1b4") }, uStep: { value: 2 } };
  const walls = ["left", "right", "floor", "ceil", "back"].map((name) => {
    const use = name === "back" ? [1, 1, 0] : name === "left" || name === "right" ? [0, 1, 1] : [1, 0, 1];
    const shade = { left: 0.94, right: 0.9, floor: 1.0, ceil: 0.86, back: 0.97 }[name];
    const m = new THREE.ShaderMaterial({
      vertexShader: WALL_V, fragmentShader: WALL_F, side: THREE.DoubleSide,
      uniforms: { ...uniforms, uBase: { value: new THREE.Color("#e9e4db").multiplyScalar(shade) }, uUse: { value: new THREE.Vector3(...use) } },
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  });
  const shTex = shadowTexture();
  const sheets = new Map(); // url → { group, sheet, shadow, mat }
  let current = [], size = { w: 0, h: 0 }, D = 30, focus = 0, set = null;

  function sheetFor(s) {
    if (sheets.has(s.img)) return sheets.get(s.img);
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0, toneMapped: false });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    const backing = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: "#f8f6f1", transparent: true, opacity: 0, toneMapped: false }));
    backing.position.z = -0.02;
    group.add(backing, sheet);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    shadow.renderOrder = 1;
    scene.add(group, shadow);
    const e = { group, sheet, backing, shadow, mat, aspect: s.aspect, pos: new THREE.Vector3(0, 0, -D), target: new THREE.Vector3(0, 0, -D), op: 0, opT: 0, rot: 0, rotT: 0, loaded: false };
    loader.load(s.img, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      mat.map = t;
      mat.needsUpdate = true;
      e.loaded = true;
      win.dirty = true;
    });
    sheets.set(s.img, e);
    return e;
  }

  function arrange() {
    const { w, h } = size;
    if (!w || !set) return;
    const n = current.length;
    const tall = h > w * 1.05;
    const sw = tall ? w * (n > 1 ? 0.8 : 0.86) : Math.min(w * (n > 1 ? 0.6 : 0.72), h * 1.25 * (current[0]?.aspect || 1.7));
    current.forEach((e, i) => {
      const k = (i - focus + n) % n; // 0 = in front
      const sh = sw / e.aspect;
      e.size = { w: sw, h: sh };
      e.group.scale.set(1, 1, 1);
      e.sheet.scale.set(sw, sh, 1);
      e.backing.scale.set(sw * 1.025, sh + sw * 0.025, 1);
      if (n === 1) {
        e.target.set(0, 0, -D * 0.22);
        e.rotT = 0;
      } else {
        // front sheet pokes through the glass; the others step back and aside
        const z = [w * 0.05, -D * 0.38, -D * 0.72][k];
        const x = tall ? [0, -w * 0.06, w * 0.06][k] : [0, -w * 0.18, w * 0.2][k] * (set.kind === "floors" ? 0.55 : 1);
        const y = tall ? [-h * 0.12, h * 0.16, h * 0.32][k] : [-h * 0.02, h * 0.1, h * 0.16][k] * (set.kind === "floors" ? 1.4 : 1);
        e.target.set(x, y, z);
        e.rotT = [0, -0.012, 0.016][k];
      }
      e.opT = 1;
    });
  }

  const win = {
    scene, camera, near: 1, far: 5000, ready: true, dirty: true,
    layout(w, h) {
      if (Math.abs(w - size.w) < 0.01 && Math.abs(h - size.h) < 0.01) return;
      size = { w, h };
      D = Math.max(w, h) * 0.9;
      const [L, R, Fl, C, B] = walls;
      L.scale.set(D, h, 1); L.rotation.set(0, Math.PI / 2, 0); L.position.set(-w / 2, 0, -D / 2);
      R.scale.set(D, h, 1); R.rotation.set(0, -Math.PI / 2, 0); R.position.set(w / 2, 0, -D / 2);
      Fl.scale.set(w, D, 1); Fl.rotation.set(-Math.PI / 2, 0, 0); Fl.position.set(0, -h / 2, -D / 2);
      C.scale.set(w, D, 1); C.rotation.set(Math.PI / 2, 0, 0); C.position.set(0, h / 2, -D / 2);
      B.scale.set(w, h, 1); B.position.set(0, 0, -D);
      uniforms.uStep.value = w / 20;
      walls.forEach((m) => (m.material.uniforms.uStep.value = w / 20));
      arrange();
      win.dirty = true;
    },
    /** set: { kind: "variants" | "floors" | "single", sheets: [{ img, aspect, label }] }, focus index */
    show(next, f = 0) {
      set = next;
      const want = next.sheets.map(sheetFor);
      for (const e of sheets.values()) if (!want.includes(e)) e.opT = 0;
      current = want;
      focus = f;
      arrange();
      win.dirty = true;
    },
    focus(i) { focus = i; arrange(); win.dirty = true; },
    tick(dt) {
      const k = 1 - Math.exp(-dt * 5.5);
      let moving = win.dirty;
      win.dirty = false;
      for (const e of sheets.values()) {
        if (e.pos.distanceToSquared(e.target) > 1e-5) { e.pos.lerp(e.target, k); moving = true; } else e.pos.copy(e.target);
        if (Math.abs(e.rot - e.rotT) > 1e-5) { e.rot += (e.rotT - e.rot) * k; moving = true; }
        const ot = e.loaded ? e.opT : 0;
        if (Math.abs(e.op - ot) > 0.003) { e.op += (ot - e.op) * Math.min(1, k * 1.4); moving = true; } else e.op = ot;
        e.group.position.copy(e.pos);
        e.group.rotation.set(0, 0, e.rot);
        e.mat.opacity = e.op;
        e.backing.material.opacity = e.op;
        e.group.visible = e.op > 0.002;
        // its shadow on the back wall: lit from the upper left, softer and wider the further it falls
        if (e.size) {
          const gap = Math.max(0.1, e.pos.z + D);
          e.shadow.position.set(e.pos.x + gap * 0.12, e.pos.y - gap * 0.16, -D + 0.05);
          const grow = 1.15 + gap / D * 0.5;
          e.shadow.scale.set(e.size.w * grow * 1.3, e.size.h * grow * 1.3 + e.size.w * 0.05, 1);
          e.shadow.material.opacity = e.op * 0.34 * (1 - gap / D * 0.45);
          e.shadow.visible = e.group.visible;
          // the nearer sheets are drawn last
          e.group.renderOrder = 2 + Math.round((e.pos.z + D) * 10);
          e.sheet.renderOrder = e.backing.renderOrder = e.group.renderOrder;
        }
      }
      return moving;
    },
  };
  void low;
  return win;
}
