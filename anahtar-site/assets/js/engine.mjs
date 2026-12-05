/* Anahtar · the stage. The architect's SketchUp model of Levan (levan.glb) loaded, reduced to one mesh per material
 * class with a building id on every vertex, cut square like a model on its base board, and lit as a warm afternoon
 * or a blue night. One renderer, one composer: a render pass, bloom after dark and a light tilt-shift that keeps the
 * cart in focus and lets the edges of the frame go soft, as a macro lens would on a real model.
 *
 *   const e = await Engine.create(host, { onProgress });
 *   e.setNight(1); e.setHighlight("villa"); e.focusY = 0.55; e.render(dt);
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

/* The base board: a rounded rectangle round the site (metres; north is −z, east +x). */
export const BOARD = { x0: 14, x1: 462, z0: -26, z1: 424, r: 34 };
BOARD.cx = (BOARD.x0 + BOARD.x1) / 2; BOARD.cz = (BOARD.z0 + BOARD.z1) / 2;
BOARD.hx = (BOARD.x1 - BOARD.x0) / 2; BOARD.hz = (BOARD.z1 - BOARD.z0) / 2;

/* Material classes. ROAD is split from the other hard surfaces so the asphalt reads as a darker board. */
export const C = { BUILD: 0, GLASS: 1, ROAD: 2, HARD: 3, GREEN: 4, WATER: 5, GROUND: 6 };
const KEYS = [C.BUILD, C.GLASS, C.ROAD, C.HARD, C.GREEN, C.WATER, C.GROUND];

/** Which kind of home a model node is. Blocks A–C hold the apartments; V, İ and M are plots. */
export function kindOf(name) {
  if (/^block_/.test(name)) return "daire";
  if (/^unit_I-/.test(name)) return "ikiz";
  if (/^unit_V-/.test(name)) return "villa";
  if (/^unit_M-/.test(name)) return "malikane";
  return null;
}

function classify(mat, isSite) {
  const n = (mat.name || "").toLowerCase();
  if (/glass|translucent|cam(?:\b|_)|window|pencere/.test(n) || (mat.transparent && mat.opacity < 0.9)) return isSite ? C.HARD : C.GLASS;
  if (/water|pool|havuz/.test(n)) return C.WATER;
  if (/vegetation|grass|juniper|moss|tree|çim|草|leaf|bush|hedge|plant|groundcover/.test(n)) return C.GREEN;
  if (isSite) {
    if (/asphalt|blacktop/.test(n)) return C.ROAD;
    return /paver|tile|concrete|beton|stone|granite|brick|road|metal|fenc|wood|sand|charcoal|black|gray|grey/.test(n) ? C.HARD : C.GROUND;
  }
  return C.BUILD;
}

/* ── Palette: a coloured architect's model. Limestone homes, graphite roads, sage felt, still water. ── */
const PAL = {
  [C.BUILD]: { day: "#f3eee4", night: "#737c8f", rough: 0.86 },
  [C.GLASS]: { day: "#56666b", night: "#1b2430", rough: 0.3, metal: 0.2 },
  [C.ROAD]: { day: "#8b8f8b", night: "#2e3742", rough: 0.92 },
  [C.HARD]: { day: "#ddd6c8", night: "#4a5262", rough: 0.95 },
  [C.GREEN]: { day: "#a8b98f", night: "#33443f", rough: 1.0 },
  [C.WATER]: { day: "#8fc2c4", night: "#1d4a58", rough: 0.12, metal: 0.05 },
  [C.GROUND]: { day: "#c9d0b6", night: "#323c40", rough: 1.0 },
};

/* ── Light: day, a lavender dusk on the way through, and night ── */
const LIGHT = {
  day: { top: "#eef0ea", bot: "#d3d9cb", sun: "#fff3e4", sunI: 2.9, hs: "#f5f4ef", hg: "#8a8676", hI: 1.08, dir: [-0.52, 0.74, 0.43], exp: 1.02 },
  dusk: { top: "#cfc9da", bot: "#a7a4b8", sun: "#f1d9e2", sunI: 1.15, hs: "#c8c3d6", hg: "#4d4856", hI: 0.72, dir: [-0.85, 0.32, 0.4], exp: 1.0 },
  night: { top: "#17222d", bot: "#090e12", sun: "#b4c6ee", sunI: 0.95, hs: "#3d5478", hg: "#0b0f14", hI: 0.95, dir: [-0.42, 0.8, -0.36], exp: 1.12 },
};
const lerpC = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
function lightAt(n) {
  const [a, b, t] = n < 0.5 ? [LIGHT.day, LIGHT.dusk, n * 2] : [LIGHT.dusk, LIGHT.night, (n - 0.5) * 2];
  const s = t * t * (3 - 2 * t);
  return {
    top: lerpC(a.top, b.top, s), bot: lerpC(a.bot, b.bot, s), sun: lerpC(a.sun, b.sun, s), sunI: a.sunI + (b.sunI - a.sunI) * s,
    hs: lerpC(a.hs, b.hs, s), hg: lerpC(a.hg, b.hg, s), hI: a.hI + (b.hI - a.hI) * s, exp: a.exp + (b.exp - a.exp) * s,
    dir: new THREE.Vector3(...a.dir).lerp(new THREE.Vector3(...b.dir), s).normalize(),
  };
}

/* ── Shader patch shared by every material that draws the model ── */
export const shared = {
  uState: { value: null },
  uBoard: { value: new THREE.Vector4(BOARD.cx, BOARD.cz, BOARD.hx, BOARD.hz) },
  uBoardR: { value: BOARD.r },
  uNight: { value: 0 },
  uTime: { value: 0 },
  uHiTint: { value: new THREE.Color("#cfeee0") },
  // light that spills onto the ground after dark (set by the drive once the ground is known)
  uGlow: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) },
  uGlowBox: { value: new THREE.Vector4(0, 0, 1, 1) },
};
shared.uGlow.value.needsUpdate = true;

const VERT_HEAD = /* glsl */ `
attribute float aId;
uniform sampler2D uState;
varying vec3 vWorld;
varying float vId;
varying float vBase;
varying float vHi;
varying float vFade;
`;
const VERT_BODY = /* glsl */ `
{
  int id = int(aId + 0.5);
  vec4 st = texelFetch(uState, ivec2(id, 0), 0);
  vWorld = position;
  vId = aId;
  vHi = st.x;
  vBase = st.y;
  vFade = st.z;
}
`;
const FRAG_HEAD = /* glsl */ `
uniform vec4 uBoard;
uniform float uBoardR;
uniform float uNight;
uniform float uTime;
uniform vec3 uHiTint;
uniform sampler2D uGlow;
uniform vec4 uGlowBox;
varying vec3 vWorld;
varying float vId;
varying float vBase;
varying float vHi;
varying float vFade;
vec3 anGlow() { return texture(uGlow, (vWorld.xz - uGlowBox.xy) * uGlowBox.zw).rgb; }
float anHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float anHash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float anNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(anHash(i), anHash(i + vec2(1, 0)), f.x), mix(anHash(i + vec2(0, 1)), anHash(i + vec2(1, 1)), f.x), f.y);
}
float anBoard(vec2 p) {
  vec2 q = abs(p - uBoard.xy) - uBoard.zw + uBoardR;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uBoardR;
}
`;
const CLIP = /* glsl */ `if (anBoard(vWorld.xz) > 0.0) discard;\n`;
// a home standing between the camera and the cart thins to a fine screen, so the cart is never lost behind it
const FADE = /* glsl */ `if (vFade > 0.01 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < vFade * 0.8) discard;\n`;

function patch(material, { kind = "color", cls = C.BUILD } = {}) {
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + VERT_BODY);
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader;
    if (kind !== "color") {
      sh.fragmentShader = sh.fragmentShader.replace("void main() {", "void main() {\n" + CLIP);
      return;
    }
    let col = "";
    if (cls === C.BUILD || cls === C.GLASS) {
      // grounded: the foot of every home darkens a little, as light does where a wall meets the ground
      col += /* glsl */ `
        float anFoot = smoothstep(0.0, 2.6, vWorld.y - vBase);
        diffuseColor.rgb *= mix(0.74, 1.0, anFoot);
        diffuseColor.rgb = mix(diffuseColor.rgb, uHiTint, vHi * 0.55);
      `;
    }
    if (cls === C.GREEN || cls === C.GROUND) {
      // flocked felt: a fine grain and a slow drift of tone, so the lawns read as material, not paint
      col += /* glsl */ `
        float anG = anHash(floor(vWorld.xz * 5.0)) - 0.5;
        float anL = anNoise(vWorld.xz * 0.035) - 0.5;
        diffuseColor.rgb *= 1.0 + anG * 0.07 + anL * 0.12;
      `;
    }
    if (cls === C.ROAD) {
      col += /* glsl */ `
        float anA = anHash(floor(vWorld.xz * 9.0)) - 0.5;
        diffuseColor.rgb *= 1.0 + anA * 0.05;
      `;
    }
    sh.fragmentShader = sh.fragmentShader
      .replace("void main() {", "void main() {\n" + CLIP + FADE)
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + col);
    let emit = "";
    if (cls === C.BUILD || cls === C.GLASS) emit += /* glsl */ `totalEmissiveRadiance += uHiTint * vHi * (0.05 + 0.06 * uNight);`;
    if (cls === C.GLASS) {
      // after dark most windows light up, each its own warmth; a few stay dark
      emit += /* glsl */ `
        vec3 anCell = floor(vWorld * vec3(0.42, 0.34, 0.42));
        float anR = anHash3(anCell + vId * 3.1);
        float anOn = step(0.3, anR) * uNight;
        vec3 anWarm = mix(vec3(1.0, 0.86, 0.68), vec3(1.0, 0.94, 0.84), anHash3(anCell * 1.7));
        totalEmissiveRadiance += anWarm * anOn * (1.3 + 0.9 * anHash3(anCell * 2.3));
      `;
    }
    if (cls === C.HARD || cls === C.ROAD || cls === C.GREEN || cls === C.GROUND) emit += /* glsl */ `totalEmissiveRadiance += anGlow() * uNight * mix(diffuseColor.rgb, vec3(0.6), 0.6) * 2.2;`;
    if (cls === C.BUILD) emit += /* glsl */ `totalEmissiveRadiance += anGlow() * uNight * diffuseColor.rgb * 1.6 * (1.0 - smoothstep(0.0, 4.0, vWorld.y - vBase));`;
    if (cls === C.WATER) emit += /* glsl */ `totalEmissiveRadiance += vec3(0.3, 0.7, 0.8) * uNight * 0.4;`;
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + emit);
    // SketchUp leaves some zero-area triangles: their flat normal is NaN. Give them a harmless one; never output NaN.
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nif (any(isnan(normal)) || dot(normal, normal) < 0.25) normal = vec3(0.0, 0.0, 1.0);")
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\nif (any(isnan(gl_FragColor)) || any(isinf(gl_FragColor))) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);");
  };
  material.customProgramCacheKey = () => `anahtar-${kind}-${cls}`;
  return material;
}

/* ── Loading with progress ── */
async function fetchModel(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`model ${res.status}`);
  const total = +res.headers.get("content-length") || 13334176;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress?.(Math.min(0.9, (got / total) * 0.9));
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return new Promise((res2, rej) => loader.parse(buf.buffer, "", res2, rej));
}

/* ── Reduce: one mesh per material class, every vertex tagged with its node ── */
function reduce(root) {
  root.updateMatrixWorld(true);
  const nodes = [];
  const order = [...root.children].sort((a, b) => (kindOf(a.name) ? 1 : 0) - (kindOf(b.name) ? 1 : 0));
  const buckets = KEYS.map(() => ({ pos: [], id: [], idx: [], count: 0 }));
  const v = new THREE.Vector3();
  let firstBuilding = -1;
  order.forEach((top, id) => {
    const kind = kindOf(top.name);
    if (kind && firstBuilding < 0) firstBuilding = id;
    const isSite = !kind;
    const box = new THREE.Box3();
    top.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry, P = g.attributes.position, I = g.index;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const groups = g.groups.length ? g.groups : [{ start: 0, count: I ? I.count : P.count, materialIndex: 0 }];
      const world = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
        world[i * 3] = v.x; world[i * 3 + 1] = v.y; world[i * 3 + 2] = v.z;
        if (kind) box.expandByPoint(v);
      }
      for (const gr of groups) {
        const cls = classify(mats[gr.materialIndex] || mats[0], isSite);
        const b = buckets[KEYS.indexOf(cls)];
        const remap = new Map();
        for (let k = gr.start; k < gr.start + gr.count; k++) {
          const src = I ? I.getX(k) : k;
          let dst = remap.get(src);
          if (dst === undefined) {
            dst = b.count++;
            remap.set(src, dst);
            b.pos.push(world[src * 3], world[src * 3 + 1], world[src * 3 + 2]);
            b.id.push(id);
          }
          b.idx.push(dst);
        }
      }
    });
    nodes.push({ id, name: top.name, kind, box, center: box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3()), size: box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3()) });
  });
  const meshes = buckets.map((b, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute("aId", new THREE.Float32BufferAttribute(b.id, 1));
    g.setIndex(b.count > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
    g.computeBoundingSphere();
    return { cls: KEYS[i], geometry: g, tris: b.idx.length / 3 };
  });
  return { nodes, meshes, firstBuilding };
}

/* ── Tilt-shift: a separable blur whose radius grows with the distance from the focus band ── */
const TiltShift = (dir) => ({
  uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2(...dir) }, uRes: { value: new THREE.Vector2(1, 1) }, uFocus: { value: 0.5 }, uBand: { value: 0.14 }, uAmount: { value: 1 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uDir; uniform vec2 uRes; uniform float uFocus; uniform float uBand; uniform float uAmount;
    varying vec2 vUv;
    void main() {
      float d = max(0.0, abs(vUv.y - uFocus) - uBand);
      float r = smoothstep(0.0, 0.42, d) * uAmount * 3.2;
      if (r < 0.05) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
      vec2 st = uDir / uRes * r;
      vec4 c = texture2D(tDiffuse, vUv) * 0.2270270270;
      c += texture2D(tDiffuse, vUv + st * 1.3846153846) * 0.3162162162;
      c += texture2D(tDiffuse, vUv - st * 1.3846153846) * 0.3162162162;
      c += texture2D(tDiffuse, vUv + st * 3.2307692308) * 0.0702702703;
      c += texture2D(tDiffuse, vUv - st * 3.2307692308) * 0.0702702703;
      gl_FragColor = c;
    }`,
});

export class Engine {
  static async create(host, opts = {}) {
    const e = new Engine(host, opts);
    await e._load(opts.url || new URL("../../../assets/model/levan.glb", import.meta.url).href, opts.onProgress);
    return e;
  }

  constructor(host, opts) {
    this.host = host;
    const coarse = matchMedia("(pointer: coarse)").matches;
    this.low = opts.low ?? (coarse || Math.min(screen.width, screen.height) < 700 || /[?&]lite\b/.test(location.search));
    this.noAdapt = /[?&]hq\b/.test(location.search);
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", alpha: false, stencil: false }));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.02;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    // the model never moves: its shadows are redrawn only when the light does
    r.shadowMap.autoUpdate = false;
    r.domElement.setAttribute("aria-hidden", "true");
    r.domElement.className = "stage-canvas";
    host.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 1, 4000);
    this.camera.position.set(BOARD.cx, 600, BOARD.cz + 600);
    this.camera.lookAt(BOARD.cx, 0, BOARD.cz);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888070, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    const size = this.low ? 2048 : 4096;
    s.mapSize.set(size, size);
    const ext = Math.max(BOARD.hx, BOARD.hz) + 40;
    Object.assign(s.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 10, far: 2400 });
    s.bias = -0.0003;
    s.normalBias = 0.45;
    s.radius = 2;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.sun.target.position.set(BOARD.cx, 0, BOARD.cz);

    // the studio sweep behind the model
    this.bgCanvas = document.createElement("canvas");
    this.bgCanvas.width = 4; this.bgCanvas.height = 256;
    this.bgTex = new THREE.CanvasTexture(this.bgCanvas);
    this.bgTex.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = this.bgTex;
    this.scene.fog = new THREE.Fog(0xd3d9cb, 700, 1900);

    this.night = 0;
    this.focusY = 0.5;
    this.tilt = 1;
    this._resize = this._resize.bind(this);
    addEventListener("resize", this._resize);
    new ResizeObserver(this._resize).observe(host);
  }

  async _load(url, onProgress) {
    const gltf = await fetchModel(url, onProgress);
    onProgress?.(0.93);
    await new Promise((r) => setTimeout(r, 0));
    const { nodes, meshes, firstBuilding } = reduce(gltf.scene);
    this.nodes = nodes;
    this.firstBuilding = firstBuilding;
    this.byName = new Map(nodes.map((n) => [n.name, n]));
    this.tris = meshes.reduce((a, m) => a + m.tris, 0);
    gltf.scene.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });

    // state texture: per node, highlight and base height
    const N = nodes.length;
    this.state = new Float32Array(N * 4);
    nodes.forEach((n, i) => { this.state[i * 4 + 1] = n.kind ? n.box.min.y : -1e4; });
    this.stateTex = new THREE.DataTexture(this.state, N, 1, THREE.RGBAFormat, THREE.FloatType);
    this.stateTex.needsUpdate = true;
    shared.uState.value = this.stateTex;
    this.hi = new Float32Array(N);
    this.hiTarget = new Float32Array(N);
    this.fade = new Float32Array(N);
    this.fadeTarget = new Float32Array(N);

    this.materials = KEYS.map((k) => {
      const p = PAL[k];
      const m = new THREE.MeshStandardMaterial({ color: p.day, roughness: p.rough, metalness: p.metal || 0, flatShading: true, side: k === C.BUILD || k === C.GLASS ? THREE.DoubleSide : THREE.FrontSide });
      return patch(m, { kind: "color", cls: k });
    });
    this.depthMat = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), { kind: "depth" });
    this.meshes = meshes.map(({ cls, geometry }, i) => {
      const mesh = new THREE.Mesh(geometry, this.materials[i]);
      mesh.castShadow = cls !== C.WATER;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = this.depthMat;
      mesh.frustumCulled = false;
      mesh.userData.cls = cls;
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
      return mesh;
    });
    this._buildPost();
    this._resize();
    this.setNight(0);
    onProgress?.(0.96);
  }

  /* The board's edge: built once the ground's heights are known (see ground.mjs). */
  buildBoard(heightAt) {
    const B = BOARD, pts = [];
    const seg = (x, z) => pts.push([x, z]);
    // walk the rounded rectangle, corners as quarter circles
    const arc = (cx, cz, a0, a1) => { for (let i = 0; i <= 10; i++) { const a = a0 + ((a1 - a0) * i) / 10; seg(cx + Math.cos(a) * B.r, cz + Math.sin(a) * B.r); } };
    const step = 3;
    for (let x = B.x0 + B.r; x < B.x1 - B.r; x += step) seg(x, B.z0);
    arc(B.x1 - B.r, B.z0 + B.r, -Math.PI / 2, 0);
    for (let z = B.z0 + B.r; z < B.z1 - B.r; z += step) seg(B.x1, z);
    arc(B.x1 - B.r, B.z1 - B.r, 0, Math.PI / 2);
    for (let x = B.x1 - B.r; x > B.x0 + B.r; x -= step) seg(x, B.z1);
    arc(B.x0 + B.r, B.z1 - B.r, Math.PI / 2, Math.PI);
    for (let z = B.z1 - B.r; z > B.z0 + B.r; z -= step) seg(B.x0, z);
    arc(B.x0 + B.r, B.z0 + B.r, Math.PI, Math.PI * 1.5);
    pts.push(pts[0]);
    const rim = pts.map(([x, z]) => {
      // just inside the cut, so the wall meets the land
      const dx = B.cx - x, dz = B.cz - z, l = Math.hypot(dx, dz) || 1;
      let h = -1e9;
      for (let k = 0.6; k <= 2.2; k += 0.8) h = Math.max(h, heightAt(x + (dx / l) * k, z + (dz / l) * k));
      return h;
    });
    const base = Math.min(...rim) - 7;
    this.boardBase = base;
    const pos = new Float32Array(pts.length * 2 * 3), idx = [];
    pts.forEach(([x, z], i) => {
      pos.set([x, rim[i], z, x, base, z], i * 6);
      if (i < pts.length - 1) { const j = i * 2; idx.push(j, j + 2, j + 1, j + 1, j + 2, j + 3); }
    });
    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    wg.setIndex(idx);
    wg.computeVertexNormals();
    // lacquered base board, a thin ivory line where the land is cut
    const wall = new THREE.MeshStandardMaterial({ color: "#16241e", roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });
    wall.userData.top = { value: 0 };
    wall.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = shared.uNight;
      sh.vertexShader = "varying float vYw;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvYw = position.y;");
      sh.fragmentShader = "varying float vYw;\nuniform float uNight;\n" + sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
        float strata = abs(fract(vYw / 1.6) - 0.5) / max(fwidth(vYw / 1.6), 1e-4);
        diffuseColor.rgb *= mix(0.86, 1.0, min(strata, 1.0));`);
    };
    wall.customProgramCacheKey = () => "anahtar-wall";
    this.wall = new THREE.Mesh(wg, wall);
    this.wall.receiveShadow = true;
    this.wall.castShadow = true;
    // the table under the model: only a soft shadow shows
    const cv = document.createElement("canvas");
    cv.width = cv.height = 256;
    const g2 = cv.getContext("2d"), grd = g2.createRadialGradient(128, 128, 60, 128, 128, 128);
    grd.addColorStop(0, "rgba(20,28,24,0.55)"); grd.addColorStop(1, "rgba(20,28,24,0)");
    g2.fillStyle = grd; g2.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(cv);
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(B.hx * 2.9, B.hz * 2.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    this.blob.position.set(B.cx + 30, base - 0.5, B.cz + 30);
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(B.hx * 2, B.hz * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#16241e", roughness: 0.8 }));
    cap.position.set(B.cx, base + 0.01, B.cz);
    this.scene.add(this.wall, this.blob, cap);
    this.shadowsDirty = true;
  }

  _buildPost() {
    const r = this.renderer;
    const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: this.low ? 0 : 4 });
    this.composer = new EffectComposer(r, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.3, 0.35, 0.92);
    this.composer.addPass(this.bloom);
    this.tsH = new ShaderPass(TiltShift([1, 0]));
    this.tsV = new ShaderPass(TiltShift([0, 1]));
    this.composer.addPass(this.tsH);
    this.composer.addPass(this.tsV);
    this.composer.addPass(new OutputPass());
  }

  /** 0 = afternoon, 1 = night; anything between passes through a lavender dusk. */
  setNight(n) {
    this.night = n;
    const L = lightAt(n);
    this.light = L;
    const g = this.bgCanvas.getContext("2d"), grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, "#" + L.top.getHexString()); grd.addColorStop(1, "#" + L.bot.getHexString());
    g.fillStyle = grd; g.fillRect(0, 0, 4, 256);
    this.bgTex.needsUpdate = true;
    this.scene.fog.color.copy(L.bot);
    this.hemi.color.copy(L.hs); this.hemi.groundColor.copy(L.hg); this.hemi.intensity = L.hI;
    this.sun.color.copy(L.sun); this.sun.intensity = L.sunI;
    this.sun.position.copy(this.sun.target.position).addScaledVector(L.dir, 1200);
    this.renderer.toneMappingExposure = L.exp;
    shared.uNight.value = Math.max(0, (n - 0.35) / 0.65);
    this.materials?.forEach((m, i) => m.color.set(PAL[KEYS[i]].day).lerp(new THREE.Color(PAL[KEYS[i]].night), n));
    if (this.wall) this.wall.material.color.set("#16241e").lerp(new THREE.Color("#0b1210"), n);
    if (this.blob) this.blob.material.opacity = 1 - n * 0.6;
    if (this.bloom) { this.bloom.enabled = n > 0.3; this.bloom.strength = 0.12 + n * 0.28; }
    this.shadowsDirty = true;
  }

  /** Mark the homes of one kind (or none): they take on a soft mint glow. */
  setHighlight(kind) {
    this.nodes.forEach((nd, i) => (this.hiTarget[i] = kind && nd.kind === kind ? 1 : 0));
  }

  /** Thin out these nodes (ids of homes), restore every other one. */
  setFade(ids) {
    this.fadeTarget.fill(0);
    for (const id of ids) if (id >= this.firstBuilding && id < this.fadeTarget.length) this.fadeTarget[id] = 1;
  }

  ofKind(kind) { return this.nodes.filter((n) => (kind ? n.kind === kind : !!n.kind)); }

  _resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this._w = w; this._h = h;
    const dpr = Math.min(this.low ? 1.25 : 1.6, devicePixelRatio || 1) * (this.quality || 1);
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      for (const p of [this.tsH, this.tsV]) p.uniforms.uRes.value.set(w * dpr, h * dpr);
    }
  }

  project(v3) {
    const p = v3.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this._w, y: (-p.y * 0.5 + 0.5) * this._h, visible: p.z < 1 && p.z > -1 };
  }

  render(dt, now) {
    // highlights ease in and out
    let changed = false;
    const k = 1 - Math.exp(-dt * 5);
    for (let i = 0; i < this.hi.length; i++) {
      const d = this.hiTarget[i] - this.hi[i];
      if (Math.abs(d) > 1e-3) { this.hi[i] += d * k; changed = true; this.state[i * 4] = this.hi[i]; }
      else if (this.hi[i] !== this.hiTarget[i]) { this.hi[i] = this.hiTarget[i]; this.state[i * 4] = this.hi[i]; changed = true; }
    }
    const kf = 1 - Math.exp(-dt * 7);
    for (let i = 0; i < this.fade.length; i++) {
      const d = this.fadeTarget[i] - this.fade[i];
      if (d === 0) continue;
      this.fade[i] = Math.abs(d) < 0.01 ? this.fadeTarget[i] : this.fade[i] + d * kf;
      this.state[i * 4 + 2] = this.fade[i];
      changed = true;
    }
    if (changed) this.stateTex.needsUpdate = true;
    shared.uTime.value = now / 1000;
    for (const p of [this.tsH, this.tsV]) { p.uniforms.uFocus.value = this.focusY; p.uniforms.uAmount.value = this.tilt; }
    if (this.shadowsDirty) { this.renderer.shadowMap.needsUpdate = true; this.shadowsDirty = false; }
    const t0 = performance.now();
    this.composer.render(dt);
    this._adapt(performance.now() - t0, dt);
  }

  /* Lower the pixel ratio if frames run long, so driving stays smooth on modest machines. */
  get fps() { return 1000 / (this._acc || 16); }

  _adapt(ms, dt) {
    this._acc = (this._acc ?? 16) * 0.92 + dt * 1000 * 0.08;
    this._n = (this._n || 0) + 1;
    if (this._n < 90 || this._n % 45 || this.noAdapt) return;
    if (this._acc > 30 && (this.quality || 1) > 0.55) {
      this.quality = (this.quality || 1) * 0.85;
      this._resize();
    }
    void ms;
  }
}

export { THREE };
