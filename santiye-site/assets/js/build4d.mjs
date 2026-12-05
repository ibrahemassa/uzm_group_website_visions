/* Şantiye · Levan builds itself. A 4D time-lapse of the architect's model (levan.glb).
 *
 * At load the model is reduced to one mesh per material class (structure, glass, hardscape, planting, water, ground);
 * every vertex keeps the index of the building it belongs to, and a small float texture carries each building's live
 * state: how high it stands (a clip that snaps to ~3 m floors), how hot the fresh pour is, where the façade crew has
 * reached and whether the slab on top is still bare rebar. Top-down renders give the terrain's heights and an id map
 * of every footprint; from those the ground digs its own pits (ray-marched in the ground shader, so the excavation has
 * real walls from any angle), a lid caps each building at its cut, and the planting grows out of the soil.
 * Procedural tower cranes climb with the blocks. The sky runs a time-lapse of its own, but no dates: the timeline is
 * phases only (see setT), and the page labels it as representative.
 *
 *   const b = await Build4D.create(host, { renderer, onProgress, low });
 *   b.setT(3.4);   // 0 bare land … 8 dusk, lights on
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

/* The working area (model units are metres; north is −z, east +x): the maps cover r, the land fades into the haze
   between fade0 and fade1. */
export const PLINTH = { cx: 241, cz: 191, r: 258, fade0: 300, fade1: 490 };
const MAP = { x: PLINTH.cx - PLINTH.r, z: PLINTH.cz - PLINTH.r, s: PLINTH.r * 2 };
const C = { BUILD: 0, GLASS: 1, HARD: 2, GREEN: 3, WATER: 4, GROUND: 5 };
const KEYS = [C.BUILD, C.GLASS, C.HARD, C.GREEN, C.WATER, C.GROUND];
const DEFINE = ["CLS_BUILD", "CLS_GLASS", "CLS_HARD", "CLS_GREEN", "CLS_WATER", "CLS_GROUND"];
const FLOOR = 3.0;
const GOLD = new THREE.Color("#dcb46a");

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const hash = (n) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };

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
  if (isSite) return /asphalt|blacktop|paver|tile|concrete|beton|stone|granite|brick|road|metal|fenc|wood|sand|charcoal|black|gray|grey/.test(n) ? C.HARD : C.GROUND;
  return C.BUILD;
}

/* The model's own colours: base colour times the average of its texture, so asphalt stays dark and lawns green. */
const avgCache = new Map();
function avgColor(mat) {
  const out = mat.color ? mat.color.clone() : new THREE.Color(1, 1, 1);
  const img = mat.map && mat.map.image;
  if (!img) return out;
  let t = avgCache.get(img);
  if (!t) {
    t = new THREE.Color(1, 1, 1);
    try {
      const cv = document.createElement("canvas");
      cv.width = cv.height = 8;
      const cx = cv.getContext("2d", { willReadFrequently: true });
      cx.drawImage(img, 0, 0, 8, 8);
      const d = cx.getImageData(0, 0, 8, 8).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 8) continue; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      if (n) t.setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
    } catch (_) { /* a texture we cannot read keeps the base colour */ }
    avgCache.set(img, t);
  }
  return out.multiply(t);
}

/* ── Loading: fetch with progress, then parse ── */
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

/* ── Reduce the model: one mesh per material class, every vertex tagged with its building and coloured ── */
function reduce(root) {
  root.updateMatrixWorld(true);
  const nodes = [];
  const order = [...root.children].sort((a, b) => (kindOf(a.name) ? 1 : 0) - (kindOf(b.name) ? 1 : 0));
  const buckets = KEYS.map(() => ({ pos: [], id: [], col: [], idx: [], count: 0 }));
  const v = new THREE.Vector3();
  let firstBuilding = -1;
  order.forEach((top, id) => {
    const kind = kindOf(top.name);
    if (kind && firstBuilding < 0) firstBuilding = id;
    const isSite = !kind;
    const box = new THREE.Box3();
    top.traverse((o) => {
      if (!o.isMesh) return;
      if (isSite) {
        // SketchUp image planes standing on edge (a road snapshot, 27 m tall) are not part of the site
        const bb = new THREE.Box3().setFromObject(o), sz = bb.getSize(new THREE.Vector3());
        if (Math.min(sz.x, sz.z) < 0.3 && sz.y > 8) return;
      }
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
        const mat = mats[gr.materialIndex] || mats[0];
        const cls = classify(mat, isSite);
        const c = avgColor(mat);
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
            b.col.push(c.r, c.g, c.b);
          }
          b.idx.push(dst);
        }
      }
    });
    if (!kind) top.traverse((o) => o.isMesh && box.expandByObject(o));
    nodes.push({ id, name: top.name, kind, box, center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()) });
  });
  const meshes = buckets.map((b, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute("aId", new THREE.Float32BufferAttribute(b.id, 1));
    g.setAttribute("color", new THREE.Float32BufferAttribute(b.col, 3));
    g.setIndex(b.count > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
    g.computeBoundingSphere();
    return { cls: KEYS[i], geometry: g, tris: b.idx.length / 3 };
  });
  return { nodes, meshes, firstBuilding };
}

/* ── Light over a day, keyed by hour: zenith, horizon, sun colour, sun intensity, hemi sky, hemi ground, hemi, night ── */
const SKY = [
  [0.0, "#050810", "#17213a", "#a9bdf0", 0.8, "#3d507c", "#15171f", 1.45, 1],
  [5.0, "#060912", "#1a243c", "#a9bdf0", 0.8, "#3f527e", "#16181f", 1.45, 1],
  [6.0, "#27303f", "#9b928c", "#ffd2b4", 0.9, "#b4b7c0", "#4b4540", 0.72, 0.4],
  [7.2, "#526a80", "#cbc9c4", "#ffe9d4", 2.6, "#dcdfe3", "#6f675c", 0.8, 0],
  [12.0, "#46627e", "#c3cbd1", "#fff4e4", 3.5, "#e1e7ee", "#7a7064", 0.8, 0],
  [17.0, "#44607c", "#cccbc6", "#ffecd6", 3.2, "#e4e5e4", "#786e62", 0.78, 0],
  [18.8, "#4a5a70", "#d4c4b2", "#ffd9b2", 2.6, "#e6ddd2", "#85776a", 0.78, 0.04],
  [19.7, "#22304a", "#8f8a93", "#ffc6a0", 1.05, "#a3a8ba", "#44434c", 0.72, 0.45],
  [20.4, "#0b1527", "#3d4b63", "#b8c8ee", 0.7, "#5b6b91", "#1d2029", 1.15, 0.82],
  [21.2, "#060912", "#18223a", "#a9bdf0", 0.78, "#3d507c", "#15171f", 1.4, 1],
  [24.0, "#050810", "#17213a", "#a9bdf0", 0.8, "#3d507c", "#15171f", 1.45, 1],
].map(([h, z, hz, sc, si, hs, hg, hi, n]) => ({ h, z: new THREE.Color(z), hz: new THREE.Color(hz), sc: new THREE.Color(sc), si, hs: new THREE.Color(hs), hg: new THREE.Color(hg), hi, n }));

export function skyAt(hour) {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < SKY.length - 2 && SKY[i + 1].h <= h) i++;
  const a = SKY[i], b = SKY[i + 1], t = (h - a.h) / (b.h - a.h || 1), s = t * t * (3 - 2 * t);
  const L = (x, y) => x.clone().lerp(y, s);
  const out = { zenith: L(a.z, b.z), horizon: L(a.hz, b.hz), sunColor: L(a.sc, b.sc), sunI: lerp(a.si, b.si, s), hemiSky: L(a.hs, b.hs), hemiGround: L(a.hg, b.hg), hemiI: lerp(a.hi, b.hi, s), night: lerp(a.n, b.n, s) };
  // the sun's path at 41° N: up at 6.3, down at 20.0; φ = 0 east (+x), π/2 south (+z), π west (−x)
  const rise = 6.3, set = 20.0;
  const sp = (h - rise) / (set - rise), phi = Math.PI * sp;
  const elev = Math.sin(clamp(sp, -0.1, 1.1) * Math.PI) * 1.05;
  out.sun = new THREE.Vector3(Math.cos(phi) * Math.cos(elev), Math.sin(elev), Math.sin(phi) * Math.cos(elev) * 0.85 + 0.22).normalize();
  // the moon keeps the night's hours, a lower arc
  const mh = h < 12 ? h + 24 : h;
  const mp = (mh - 19.6) / (31.0 - 19.6), mphi = Math.PI * mp;
  const melev = Math.sin(clamp(mp, -0.1, 1.1) * Math.PI) * 0.8;
  out.moon = new THREE.Vector3(Math.cos(mphi) * Math.cos(melev), Math.sin(melev), Math.sin(mphi) * Math.cos(melev) * 0.8 + 0.3).normalize();
  out.light = out.sun.y > 0.03 || out.night < 0.6 ? out.sun.clone().setY(Math.max(out.sun.y, 0.06)).normalize() : out.moon.clone().setY(Math.max(out.moon.y, 0.25)).normalize();
  return out;
}

/* ── Shader patch shared by every material that draws the model ── */
const U = {
  uState: { value: null },
  uPit: { value: null },
  uIdMap: { value: null },
  uHeightLo: { value: null },
  uNormMap: { value: null },
  uMapBox: { value: new THREE.Vector4(MAP.x, MAP.z, MAP.s, MAP.s) },
  uPlinth: { value: new THREE.Vector4(PLINTH.cx, PLINTH.cz, PLINTH.fade0, PLINTH.fade1) },
  uHaze: { value: new THREE.Color() },
  uProj: { value: new THREE.Matrix4() },
  uNight: { value: 0 },
  uLights: { value: 0 },
  uExcav: { value: 0 },
  uPitDepth: { value: 7.5 },
  uDigFrom: { value: new THREE.Vector2(150, 160) },
  uDigSpan: { value: 420 },
  uClear: { value: 0 },
  uGrade: { value: 0 },
  uPave: { value: 0 },
  uGreen: { value: 0 },
  uWater: { value: 0 },
  uGhostA: { value: 1 },
  uGhostCol: { value: new THREE.Color("#ffffff") },
  uGold: { value: GOLD.clone() },
};

const GLSL_COMMON = /* glsl */ `
uniform sampler2D uState;
uniform sampler2D uPit;
uniform sampler2D uIdMap;
uniform sampler2D uHeightLo;
uniform sampler2D uNormMap;
uniform vec4 uMapBox;
uniform vec4 uPlinth;
uniform float uGreen;
uniform float uWater;
varying vec3 vWorld;
varying float vId;
varying float vGrow;
vec2 mapUV(vec2 xz) { return vec2((xz.x - uMapBox.x) / uMapBox.z, 1.0 - (xz.y - uMapBox.y) / uMapBox.w); }
float syH1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float syH2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float syH3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float syNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(syH2(i), syH2(i + vec2(1, 0)), f.x), mix(syH2(i + vec2(0, 1)), syH2(i + vec2(1, 1)), f.x), f.y); }
`;
const VERT_HEAD = /* glsl */ `attribute float aId;\n` + GLSL_COMMON;
const VERT_BODY = /* glsl */ `
vId = aId;
vGrow = 1.0;
#ifdef CLS_GREEN
{
  vec2 uvh = mapUV(transformed.xz);
  float hb = (uvh.x > 0.0 && uvh.y > 0.0 && uvh.x < 1.0 && uvh.y < 1.0) ? texture(uHeightLo, uvh).r : -1e4;
  float n = syNoise(transformed.xz / 38.0) * 0.7 + syH2(floor(transformed.xz / 6.0)) * 0.3;
  float g = clamp(uGreen * 1.7 - n * 0.7, 0.0, 1.0);
  g = g * g * (3.0 - 2.0 * g);
  vGrow = g;
  if (hb > -9000.0 && transformed.y > hb + 0.4) transformed.y = hb + 0.2 + (transformed.y - hb - 0.2) * max(g, 0.03);
}
#endif
#ifdef CLS_WATER
transformed.y -= (1.0 - uWater) * 2.4;
#endif
#ifdef IS_CAP
{
  vec4 stc = texelFetch(uState, ivec2(int(aId + 0.5), 0), 0);
  transformed.y = stc.x - 0.04;
}
#endif
vWorld = transformed;
`;

const FRAG_HEAD = /* glsl */ GLSL_COMMON + `
uniform float uNight;
uniform float uLights;
uniform float uExcav;
uniform float uPitDepth;
uniform vec2 uDigFrom;
uniform float uDigSpan;
uniform float uClear;
uniform float uGrade;
uniform float uPave;
uniform float uGhostA;
uniform vec3 uGhostCol;
uniform vec3 uGold;
uniform vec3 uHaze;
uniform mat4 uProj;
vec3 sySoil(vec2 xz) {
  float n = syNoise(xz / 7.0) * 0.6 + syNoise(xz / 1.7) * 0.4;
  vec3 c = mix(vec3(0.19, 0.178, 0.16), vec3(0.28, 0.265, 0.24), n);
  float ruts = smoothstep(0.55, 0.8, syNoise(xz / vec2(2.5, 14.0)));
  return c * (1.0 - ruts * 0.12);
}
vec3 syNatural(vec2 xz) {
  float n = syNoise(xz / 23.0) * 0.55 + syNoise(xz / 5.0) * 0.3 + syNoise(xz / 1.3) * 0.15;
  vec3 c = mix(vec3(0.15, 0.158, 0.125), vec3(0.235, 0.24, 0.19), n);
  float scrub = smoothstep(0.62, 0.8, syNoise(xz / 3.1) * 0.7 + syH2(floor(xz / 1.5)) * 0.3);
  return mix(c, c * vec3(0.62, 0.68, 0.58), scrub * 0.8);
}
vec3 syStrata(float d, vec2 xz) {
  float wob = syNoise(xz / 4.0) * 0.5;
  float b = d + wob;
  vec3 c = mix(vec3(0.1, 0.095, 0.085), vec3(0.25, 0.225, 0.195), smoothstep(0.4, 1.2, b));
  c = mix(c, vec3(0.32, 0.3, 0.27), smoothstep(2.4, 3.2, b) * (1.0 - smoothstep(4.0, 4.6, b)));
  c = mix(c, vec3(0.2, 0.19, 0.175), smoothstep(5.0, 5.6, b));
  float fine = abs(fract(b * 1.7) - 0.5);
  return c * (0.88 + 0.14 * smoothstep(0.1, 0.4, fine));
}
`;

// What every site surface does first: the plinth cut, then the pits (ray-marched into the ground under the footprints)
const FRAG_SITE_PRE = /* glsl */ `
  float syR = length(vWorld.xz - uPlinth.xy);
  if (syR > uPlinth.w) discard;
  float pitOn = 0.0, pitWall = 0.0;
  vec3 pitHit = vWorld, pitN = vec3(0.0, 1.0, 0.0);
  #ifndef CLS_WATER
  {
    vec2 pm = texture(uPit, mapUV(vWorld.xz)).rg;
    float order = clamp(length(vWorld.xz - uDigFrom) / uDigSpan, 0.0, 1.0);
    float reveal = clamp(uExcav * 1.6 - order * 0.6, 0.0, 1.0);
    float D = uPitDepth * pm.g * reveal;
    if (pm.r > 0.5 && D > 0.06) {
      pitOn = 1.0;
      vec3 dir = normalize(vWorld - cameraPosition);
      float dy = max(-dir.y, 0.06);
      float lo = 0.0, hi = 1.0;
      for (int i = 1; i <= 12; i++) {
        float kk = float(i) / 12.0;
        vec3 p = vWorld + dir * (D * kk / dy);
        if (texture(uPit, mapUV(p.xz)).r < 0.5) { pitWall = 1.0; hi = kk; break; }
        lo = kk;
      }
      if (pitWall > 0.5) {
        for (int j = 0; j < 4; j++) {
          float m = 0.5 * (lo + hi);
          vec3 p = vWorld + dir * (D * m / dy);
          if (texture(uPit, mapUV(p.xz)).r < 0.5) hi = m; else lo = m;
        }
      }
      pitHit = vWorld + dir * (D * (pitWall > 0.5 ? hi : 1.0) / dy);
      if (pitWall > 0.5) {
        vec2 e = vec2(0.6, 0.0);
        float gx = texture(uPit, mapUV(pitHit.xz + e.xy)).r - texture(uPit, mapUV(pitHit.xz - e.xy)).r;
        float gz = texture(uPit, mapUV(pitHit.xz + e.yx)).r - texture(uPit, mapUV(pitHit.xz - e.yx)).r;
        vec2 gn = vec2(gx, gz);
        pitN = length(gn) > 1e-4 ? normalize(vec3(gn.x, 0.0, gn.y)) : normalize(vec3(-dir.x, 0.0, -dir.z));
      }
    }
  }
  #endif
`;
const FRAG_SITE_COLOR = /* glsl */ `
  {
    vec3 model = diffuseColor.rgb;
    float lum = dot(model, vec3(0.299, 0.587, 0.114));
    model = mix(vec3(lum), model, 0.55);
    float zone = texture(uPit, mapUV(vWorld.xz)).b;
    float cord = clamp(length(vWorld.xz - uDigFrom) / uDigSpan, 0.0, 1.0) * 0.7 + syNoise(vWorld.xz / 17.0) * 0.3;
    float cleared = smoothstep(cord - 0.05, cord + 0.05, uClear * 1.12);
    vec3 soil = mix(syNatural(vWorld.xz), sySoil(vWorld.xz), cleared);
    float done = 1.0;
    #ifdef CLS_GROUND
      soil = mix(syNatural(vWorld.xz), soil, zone);
      done = uGrade;
      model = mix(syNatural(vWorld.xz) * 1.05, model * vec3(0.8, 0.86, 0.74), 0.5);
    #endif
    #ifdef CLS_HARD
      float ord = syNoise(vWorld.xz / 26.0) * 0.45 + clamp(length(vWorld.xz - uDigFrom) / uDigSpan, 0.0, 1.0) * 0.55;
      done = smoothstep(ord - 0.04, ord + 0.04, uPave * 1.1);
    #endif
    #ifdef CLS_GREEN
      done = vGrow * uGrade;
      model *= vec3(0.86, 0.9, 0.8);
    #endif
    #ifdef CLS_WATER
      if (uWater < 0.02) discard;
      model = mix(vec3(0.05, 0.08, 0.09), model * vec3(0.8, 0.95, 1.0), uWater);
    #endif
    diffuseColor.rgb = mix(soil, model, done);
    if (pitOn > 0.5) {
      float d = vWorld.y - pitHit.y;
      vec3 fl = sySoil(pitHit.xz * 1.3) * 0.78;
      diffuseColor.rgb = pitWall > 0.5 ? syStrata(d, pitHit.xz) : fl;
    }
  }
`;
const FRAG_SITE_NORMAL = /* glsl */ `
  if (pitOn > 0.5) normal = normalize((viewMatrix * vec4(pitN, 0.0)).xyz);
`;
const FRAG_SITE_LIGHT = /* glsl */ `
  #ifdef CLS_HARD
    totalEmissiveRadiance += vec3(1.0, 0.8, 0.55) * uNight * uLights * 0.05;
  #endif
`;
const FRAG_SITE_END = /* glsl */ `
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, smoothstep(uPlinth.z, uPlinth.w, syR));
  if (pitOn > 0.5) {
    vec4 pc = uProj * viewMatrix * vec4(pitHit, 1.0);
    gl_FragDepth = clamp((pc.z / pc.w) * 0.5 + 0.5, 0.0, 1.0);
    gl_FragColor.rgb *= mix(1.0, 0.72, pitWall);
  } else {
    gl_FragDepth = gl_FragCoord.z;
  }
`;

// Buildings: clipped at their cut; raw concrete until the façade front passes; a gold line where the concrete is fresh
const FRAG_BLD_PRE = /* glsl */ `
  int syId = int(vId + 0.5);
  vec4 st = texelFetch(uState, ivec2(syId, 0), 0);
  vec4 geo = texelFetch(uState, ivec2(syId, 1), 0);
  if (vWorld.y > st.x) discard;
`;
const FRAG_BLD_COLOR = /* glsl */ `
  {
    float fin = smoothstep(st.z - 0.08, st.z + 0.08, vWorld.y);
    float lv = floor((vWorld.y - geo.z) / 3.0);
    vec3 raw = vec3(0.42, 0.42, 0.405) * (0.88 + 0.16 * syH1(lv * 7.0 + vId * 3.0));
    #ifdef CLS_GLASS
      raw = vec3(0.035, 0.038, 0.042);
    #endif
    float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    diffuseColor.rgb = mix(raw, mix(vec3(lum), diffuseColor.rgb, 0.72), fin);
  }
`;
const FRAG_BLD_EMIT = /* glsl */ `
  {
    float below = max(st.x - vWorld.y, 0.0);
    totalEmissiveRadiance += uGold * exp(-below * 1.5) * st.y * 2.6;
    #ifdef CLS_GLASS
      float fin = smoothstep(st.z - 0.08, st.z + 0.08, vWorld.y);
      vec3 cell = floor(vWorld * vec3(0.42, 0.34, 0.42));
      float r = syH3(cell + vId * 3.1);
      float on = step(r, uLights * 0.6) * fin;
      vec3 warm = mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.87, 0.66), syH3(cell * 1.7));
      totalEmissiveRadiance += warm * on * (0.75 + 0.75 * syH3(cell * 2.3));
    #endif
  }
`;
const FRAG_CAP_PRE = /* glsl */ `
  int syId = int(vId + 0.5);
  vec4 st = texelFetch(uState, ivec2(syId, 0), 0);
  vec4 geo = texelFetch(uState, ivec2(syId, 1), 0);
  float idv = texture(uIdMap, mapUV(vWorld.xz)).r * 255.0 - 1.0;
  if (abs(idv - vId) > 0.5) discard;
  if (st.x >= geo.z + geo.w - 0.05 || st.x <= geo.z + 0.05) discard;
`;
const FRAG_CAP_COLOR = /* glsl */ `
  {
    vec2 q = vWorld.xz / 1.4;
    vec2 g = abs(fract(q + 0.5) - 0.5) / max(fwidth(q), vec2(1e-4));
    float line = 1.0 - min(min(g.x, g.y), 1.0);
    vec3 slab = vec3(0.3, 0.3, 0.29) * (0.95 + 0.1 * syNoise(vWorld.xz / 3.0));
    vec3 wet = vec3(0.14, 0.14, 0.135);
    slab = mix(slab, wet, st.y * 0.8);
    vec3 bars = vec3(0.09, 0.07, 0.055);
    diffuseColor.rgb = mix(slab, mix(vec3(0.2, 0.19, 0.17), bars, line), st.w);
  }
`;
const FRAG_CAP_EMIT = /* glsl */ `
  totalEmissiveRadiance += uGold * st.y * 0.12;
`;
const FRAG_NAN = /* glsl */ `if (any(isnan(gl_FragColor)) || any(isinf(gl_FragColor))) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);`;

function patchModel(material, { cls, cap = false }) {
  const site = cls >= C.HARD;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.defines = { ...(sh.defines || {}), [DEFINE[cls]]: "" };
    if (cap) sh.defines.IS_CAP = "";
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + VERT_BODY);
    let f = FRAG_HEAD + sh.fragmentShader;
    const pre = cap ? FRAG_CAP_PRE : site ? FRAG_SITE_PRE : FRAG_BLD_PRE;
    const col = cap ? FRAG_CAP_COLOR : site ? FRAG_SITE_COLOR : FRAG_BLD_COLOR;
    f = f.replace("void main() {", "void main() {\n" + pre).replace("#include <color_fragment>", "#include <color_fragment>\n" + col);
    const ground = cls === C.GROUND ? "{ vec2 nu = mapUV(vWorld.xz); if (nu.x > 0.0 && nu.y > 0.0 && nu.x < 1.0 && nu.y < 1.0) { vec3 tn = texture(uNormMap, nu).xyz * 2.0 - 1.0; normal = normalize((viewMatrix * vec4(tn.x, tn.y, tn.z, 0.0)).xyz); } else normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); }\n" : "";
    f = f.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nif (any(isnan(normal)) || dot(normal, normal) < 0.25) normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);\n" + ground + (site ? FRAG_SITE_NORMAL : cap ? "normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);" : ""));
    const emit = cap ? FRAG_CAP_EMIT : site ? FRAG_SITE_LIGHT : FRAG_BLD_EMIT;
    if (emit) f = f.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + emit);
    f = f.replace("#include <dithering_fragment>", "#include <dithering_fragment>\n" + FRAG_NAN + (site ? FRAG_SITE_END : ""));
    sh.fragmentShader = f;
  };
  material.customProgramCacheKey = () => `sy-${cls}-${cap ? 1 : 0}`;
  return material;
}

/* Depth (shadows) and normals (AO) see the same clipped, grown model */
function patchAux(material, kind, cls) {
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.defines = { ...(sh.defines || {}), [DEFINE[cls]]: "" };
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + VERT_BODY);
    const bld = cls <= C.GLASS;
    const pre = bld
      ? `int syId = int(vId + 0.5); vec4 st = texelFetch(uState, ivec2(syId, 0), 0); if (vWorld.y > st.x) discard;`
      : `if (length(vWorld.xz - uPlinth.xy) > uPlinth.w) discard;` + (cls === C.WATER ? `if (uWater < 0.02) discard;` : "");
    sh.fragmentShader = FRAG_HEAD.replace("uniform mat4 uProj;", "") + sh.fragmentShader.replace("void main() {", "void main() {\n" + pre);
  };
  material.customProgramCacheKey = () => `sy-${kind}-${cls}`;
  return material;
}

/* The unbuilt part: a chalk drawing of the planned volume, floor lines every three metres */
function ghostMaterial(depthOnly = false) {
  const m = depthOnly
    ? new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })
    : new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + VERT_BODY);
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader
      .replace("void main() {", `void main() {
        int syId = int(vId + 0.5);
        vec4 st = texelFetch(uState, ivec2(syId, 0), 0);
        vec4 geo = texelFetch(uState, ivec2(syId, 1), 0);
        if (vWorld.y <= st.x + 0.03 || uGhostA < 0.01) discard;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float rel = (vWorld.y - geo.z) / 3.0;
        float fl = abs(fract(rel + 0.5) - 0.5) / max(fwidth(rel), 1e-4);
        vec2 q = vWorld.xz / 3.6;
        vec2 gq = abs(fract(q + 0.5) - 0.5) / max(fwidth(q), vec2(1e-4));
        vec3 fn = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        float vert = 1.0 - smoothstep(0.55, 0.9, abs(fn.y));
        float lineF = (1.0 - min(fl, 1.0)) * vert;
        float lineV = 1.0 - min(min(gq.x, gq.y), 1.0);
        float near = exp(-max(vWorld.y - st.x, 0.0) * 0.25);
        diffuseColor.rgb = uGhostCol;
        diffuseColor.a = uGhostA * (0.05 + 0.5 * max(lineF, lineV * 0.4) + 0.14 * near);`);
  };
  m.customProgramCacheKey = () => (depthOnly ? "sy-ghost-d" : "sy-ghost");
  return m;
}

/* ── Tower cranes, from struts ── */
function strut(a, b, t) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const g = new THREE.BoxGeometry(t, t, len);
  const m = new THREE.Matrix4().lookAt(a, b, Math.abs(d.y) / len > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
  m.setPosition(a.clone().add(b).multiplyScalar(0.5));
  g.applyMatrix4(m);
  return g;
}
function tint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const STEEL = "#26282b", LIGHT = "#d9d7d0", BRASS = "#c9a25a";

function mastSection(h = 3, w = 1.7) {
  const parts = [], t = 0.16, s = w / 2;
  const c = [V(-s, 0, -s), V(s, 0, -s), V(s, 0, s), V(-s, 0, s)];
  for (const p of c) parts.push(strut(p, p.clone().setY(h), t));
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4];
    parts.push(strut(a.clone(), b.clone().setY(h), t * 0.7));
    parts.push(strut(a.clone().setY(h), b.clone().setY(h), t * 0.7));
  }
  return tint(mergeGeometries(parts), STEEL);
}

function craneHead(jib = 46, counter = 15) {
  const parts = [], t = 0.18;
  // slewing ring and cab
  parts.push(tint(new THREE.CylinderGeometry(1.5, 1.5, 0.9, 16).translate(0, 0.45, 0), BRASS));
  parts.push(tint(new THREE.BoxGeometry(1.7, 2.0, 1.9).translate(1.6, 1.9, 1.3), LIGHT));
  // tower head (apex)
  const ap = V(0, 9, 0), s = 0.85;
  for (const p of [V(-s, 1, -s), V(s, 1, -s), V(s, 1, s), V(-s, 1, s)]) parts.push(tint(strut(p, ap, t), STEEL));
  // jib: triangular lattice along +x
  const w = 0.75, hgt = 1.6, bay = 2.4;
  const n = Math.round(jib / bay);
  for (let i = 0; i < n; i++) {
    const x0 = 1 + i * bay, x1 = x0 + bay;
    const A0 = V(x0, 1, -w), B0 = V(x0, 1, w), T0 = V(x0, 1 + hgt * (1 - i / n * 0.5), 0);
    const A1 = V(x1, 1, -w), B1 = V(x1, 1, w), T1 = V(x1, 1 + hgt * (1 - (i + 1) / n * 0.5), 0);
    parts.push(strut(A0, A1, t), strut(B0, B1, t), strut(T0, T1, t), strut(A0, T1, t * 0.6), strut(B0, T1, t * 0.6), strut(A0, B0, t * 0.6));
  }
  // counter-jib with its ballast
  for (const z of [-0.8, 0.8]) parts.push(strut(V(-1, 1, z), V(-counter, 1, z), t * 1.4));
  for (let i = 0; i < 5; i++) parts.push(strut(V(-1 - i * 3, 1, -0.8), V(-4 - i * 3, 1, 0.8), t * 0.6));
  const jibG = tint(mergeGeometries(parts.filter((p) => !p.attributes.color)), STEEL);
  const ballast = tint(new THREE.BoxGeometry(3.2, 2.4, 2.2).translate(-counter + 1.8, 0.2, 0), "#8d8b86");
  // pendants from the apex to the jib and counter-jib
  const pend = tint(mergeGeometries([strut(ap, V(jib * 0.62, 1 + hgt * 0.7, 0), 0.07), strut(ap, V(-counter + 0.5, 1.2, 0), 0.07)]), STEEL);
  const tipLight = tint(new THREE.BoxGeometry(0.6, 0.6, 0.6).translate(jib + 1, 1.3, 0), BRASS);
  return mergeGeometries([...parts.filter((p) => p.attributes.color), jibG, ballast, pend, tipLight]);
}

/* ── Sky dome: gradient, sun, moon and stars; below the horizon it is the haze the floor fades into ── */
function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uMoon: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uNight: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
      uniform vec3 uZenith, uHorizon, uSun, uMoon, uSunCol; uniform float uNight; varying vec3 vDir;
      float h(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
      void main(){
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 col = mix(uHorizon, uZenith, pow(clamp(y, 0.0, 1.0), 0.38));
        // below the horizon: the haze thickens into the floor
        col = mix(col, uHorizon * 0.82, smoothstep(0.0, -0.08, y));
        float sd = max(dot(d, normalize(uSun)), 0.0);
        col += uSunCol * (pow(sd, 3.0) * 0.12 + pow(sd, 12.0) * 0.22 + pow(sd, 90.0) * 0.6) * (1.0 - uNight * 0.85) * smoothstep(-0.06, 0.02, y);
        col += uSunCol * smoothstep(0.9993, 0.9996, sd) * 3.0 * step(0.0, y);
        float md = max(dot(d, normalize(uMoon)), 0.0);
        col += vec3(0.85, 0.9, 1.0) * smoothstep(0.99955, 0.9998, md) * 1.4 * uNight * step(0.0, y);
        col += vec3(0.6, 0.7, 0.9) * pow(md, 40.0) * 0.12 * uNight;
        vec3 sc = floor(d * 380.0);
        float s = step(0.9975, h(sc)) * smoothstep(0.02, 0.25, y) * uNight;
        col += vec3(s) * 0.9;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/* Film grain and a soft vignette, last */
const FinishShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.32 }, uGrain: { value: 0.035 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uVig, uGrain; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 q = vUv - 0.5; float v = 1.0 - dot(q, q) * uVig * 2.2;
      c.rgb *= v; c.rgb += (h(vUv * 911.0 + fract(uTime) * 37.0) - 0.5) * uGrain; gl_FragColor = c; }`,
};

/* ── The engine ── */
export class Build4D {
  static async create(host, opts = {}) {
    const b = new Build4D(host, opts);
    await b._load(opts.url || new URL("../../../assets/model/levan.glb", import.meta.url).href, opts.onProgress);
    return b;
  }

  constructor(host, opts) {
    this.host = host;
    this.opts = opts;
    const coarse = matchMedia("(pointer: coarse)").matches;
    this.low = opts.low ?? (coarse || Math.min(screen.width, screen.height) < 700 || /[?&]lite\b/.test(location.search));
    const r = (this.renderer = opts.renderer);
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    if (r.domElement.parentNode !== host) host.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(26, 1, 5, 9000);
    this.view = { az: -2.2, el: 0.5, dist: 900, target: new THREE.Vector3(212, 10, 192), fov: 26, shift: 0, lift: 0 };
    U.uProj.value = this.camera.projectionMatrix;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888070, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(this.low ? 2048 : 4096, this.low ? 2048 : 4096);
    const ext = 330;
    Object.assign(s.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 10, far: 2600 });
    s.bias = -0.0005;
    s.normalBias = 1.3;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.sun.target.position.set(PLINTH.cx, 0, PLINTH.cz);
    this.scene.fog = new THREE.Fog(0x888888, 650, 2900);

    this.sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), skyMaterial());
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    this.T = -1;
    this.dirty = true;
    this.visible = true;
    this._resize = this._resize.bind(this);
    new ResizeObserver(this._resize).observe(host);
  }

  async _load(url, onProgress) {
    const gltf = await fetchModel(url, onProgress);
    onProgress?.(0.92);
    await new Promise((r) => setTimeout(r, 0));
    const { nodes, meshes, firstBuilding } = reduce(gltf.scene);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      for (const m of [].concat(o.material)) { if (m.map) { m.map.image?.close?.(); m.map.dispose(); } m.dispose(); }
    });
    this.nodes = nodes;
    this.firstBuilding = firstBuilding;
    this.buildings = nodes.filter((n) => n.kind);
    this.stats = { nodes: nodes.length, tris: meshes.map((m) => m.tris) };

    // state texture: row 0 = cut, glow, façade front, rebar; row 1 = centre x/z, base, height
    const N = nodes.length;
    this.N = N;
    this.state = new Float32Array(N * 4 * 2);
    nodes.forEach((n, i) => {
      const o = (N + i) * 4;
      this.state[o] = n.center.x; this.state[o + 1] = n.center.z; this.state[o + 2] = n.box.min.y; this.state[o + 3] = n.kind ? n.size.y : 1e4;
      this.state[i * 4] = 1e5; this.state[i * 4 + 2] = -1e5;
    });
    this.stateTex = new THREE.DataTexture(this.state, N, 2, THREE.RGBAFormat, THREE.FloatType);
    this.stateTex.needsUpdate = true;
    U.uState.value = this.stateTex;

    this.materials = KEYS.map((k) => {
      const site = k >= C.HARD;
      const m = new THREE.MeshStandardMaterial({
        vertexColors: true, flatShading: true, roughness: k === C.GLASS ? 0.28 : k === C.WATER ? 0.15 : 0.9, metalness: k === C.GLASS ? 0.35 : 0,
        side: site ? THREE.FrontSide : THREE.DoubleSide,
      });
      if (k === C.HARD || k === C.GROUND || k === C.GREEN) m.side = THREE.DoubleSide;
      return patchModel(m, { cls: k });
    });
    this.meshes = meshes.map(({ cls, geometry }, i) => {
      const mesh = new THREE.Mesh(geometry, this.materials[i]);
      mesh.castShadow = cls !== C.WATER;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = patchAux(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), "depth", cls);
      mesh.frustumCulled = false;
      mesh.userData.cls = cls;
      this.scene.add(mesh);
      return mesh;
    });
    // the ghost of the unbuilt part: the structure drawn again, only above each cut
    const gm = ghostMaterial();
    gm.depthFunc = THREE.LessEqualDepth;
    this.ghost = new THREE.Mesh(this.meshes[0].geometry, gm);
    this.ghost.frustumCulled = false;
    this.ghost.renderOrder = 101;
    // a depth-only pass first, so only the nearest face of the planned volume is drawn (no stacked layers)
    const gd = ghostMaterial(true);
    this.ghostDepth = new THREE.Mesh(this.meshes[0].geometry, gd);
    this.ghostDepth.frustumCulled = false;
    this.ghostDepth.renderOrder = 100;
    this.scene.add(this.ghostDepth, this.ghost);

    this._maps();
    this._caps();
    this._plan();
    this._cranes();
    this._post();
    this._views();
    this._resize();
    onProgress?.(1);
  }

  /* Top-down renders: terrain heights from above (for the rim and the cranes) and from below (for growing the planting),
     and an id map of every footprint, kept on the GPU for the lids and read back for the pits. */
  _maps() {
    const r = this.renderer, R = PLINTH.r;
    const cam = new THREE.OrthographicCamera(-R, R, R, -R, 1, 4000);
    cam.position.set(PLINTH.cx, 1500, PLINTH.cz);
    cam.up.set(0, 0, -1);
    cam.lookAt(PLINTH.cx, 0, PLINTH.cz);
    const vis = this.meshes.map((m) => m.visible);
    const only = (set) => this.meshes.forEach((m) => (m.visible = set.includes(m.userData.cls)));
    const ghostVis = this.ghost.visible;
    this.ghost.visible = false;
    if (this.ghostDepth) this.ghostDepth.visible = false;
    this.sky.visible = false;
    const read = (S, mat, set, type = THREE.FloatType) => {
      const rt = new THREE.WebGLRenderTarget(S, S, { type, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
      only(set);
      this.scene.overrideMaterial = mat;
      r.setRenderTarget(rt);
      r.setClearColor(0x000000, 1);
      r.clear();
      r.render(this.scene, cam);
      const px = type === THREE.FloatType ? new Float32Array(S * S * 4) : new Uint8Array(S * S * 4);
      r.readRenderTargetPixels(rt, 0, 0, S, S, px);
      r.setRenderTarget(null);
      this.scene.overrideMaterial = null;
      return { rt, px };
    };
    const hiMat = new THREE.ShaderMaterial({
      vertexShader: "varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "varying float vY; void main(){ gl_FragColor = vec4(vY, 1.0, 0.0, 1.0); }", side: THREE.DoubleSide,
    });
    // from below: mirror the model in y so the lowest surface is the nearest
    const loMat = new THREE.ShaderMaterial({
      vertexShader: "varying float vY; void main(){ vY = position.y; vec3 p = position; p.y = -p.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }",
      fragmentShader: "varying float vY; void main(){ gl_FragColor = vec4(vY, 1.0, 0.0, 1.0); }", side: THREE.DoubleSide,
    });
    const idMat = new THREE.ShaderMaterial({
      vertexShader: "attribute float aId; varying float vI; void main(){ vI = aId; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "varying float vI; void main(){ gl_FragColor = vec4((vI + 1.0) / 255.0, 0.0, 0.0, 1.0); }", side: THREE.DoubleSide,
    });
    const S = 512;
    const hi = read(S, hiMat, [C.HARD, C.WATER, C.GROUND]);
    cam.position.y = 1500; // the mirrored render looks at −y the same way
    const lo = read(S, loMat, [C.HARD, C.GREEN, C.GROUND]);
    const idLo = read(S, idMat, [C.BUILD, C.GLASS], THREE.UnsignedByteType);
    hi.rt.dispose(); lo.rt.dispose(); idLo.rt.dispose();
    // the lids sample a sharper id map straight from the GPU
    const ID = this.low ? 1024 : 2048;
    const idRT = new THREE.WebGLRenderTarget(ID, ID, { type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, generateMipmaps: false });
    only([C.BUILD, C.GLASS]);
    this.scene.overrideMaterial = idMat;
    r.setRenderTarget(idRT); r.setClearColor(0x000000, 1); r.clear(); r.render(this.scene, cam); r.setRenderTarget(null);
    this.scene.overrideMaterial = null;
    U.uIdMap.value = idRT.texture;
    this.idRT = idRT;
    this.meshes.forEach((m, i) => (m.visible = vis[i]));
    this.ghost.visible = ghostVis;
    if (this.ghostDepth) this.ghostDepth.visible = ghostVis;
    this.sky.visible = true;
    hiMat.dispose(); loMat.dispose(); idMat.dispose();

    const at = (px, x, z, ch = 0) => {
      const u = (x - MAP.x) / MAP.s, w = 1 - (z - MAP.z) / MAP.s;
      const ix = Math.min(S - 1, Math.max(0, Math.round(u * (S - 1)))), iy = Math.min(S - 1, Math.max(0, Math.round(w * (S - 1))));
      return px[(iy * S + ix) * 4 + ch];
    };
    this.heightAt = (x, z) => (at(hi.px, x, z, 1) > 0.5 ? at(hi.px, x, z) : NaN);
    this.idAt = (x, z) => at(idLo.px, x, z) - 1;
    // low heights as a texture (no data → −1e4)
    const loData = new Float32Array(S * S * 4);
    // the planting grows from the surface it stands on: the highest hard or bare ground below it (a podium lawn
    // stays on its podium, a tree rises from the soil)
    for (let i = 0; i < S * S; i++) loData[i * 4] = hi.px[i * 4 + 1] > 0.5 ? hi.px[i * 4] : lo.px[i * 4 + 1] > 0.5 ? lo.px[i * 4] : -1e4;
    const loTex = new THREE.DataTexture(loData, S, S, THREE.RGBAFormat, THREE.FloatType);
    loTex.minFilter = loTex.magFilter = THREE.NearestFilter;
    loTex.needsUpdate = true;
    U.uHeightLo.value = loTex;
    // smooth terrain normals from the heights above (the model's own terrain has long sliver triangles)
    const hgt = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) hgt[i] = hi.px[i * 4 + 1] > 0.5 ? hi.px[i * 4] : NaN;
    const nrm = new Uint8Array(S * S * 4), cell = MAP.s / S;
    const H = (x, y) => { x = Math.min(S - 1, Math.max(0, x)); y = Math.min(S - 1, Math.max(0, y)); return hgt[y * S + x]; };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const r2 = 2;
      let dx = (H(x + r2, y) - H(x - r2, y)) / (2 * r2 * cell), dz = -(H(x, y + r2) - H(x, y - r2)) / (2 * r2 * cell);
      if (!Number.isFinite(dx)) dx = 0;
      if (!Number.isFinite(dz)) dz = 0;
      const nx = -dx, ny = 1, nz = -dz, l = Math.hypot(nx, ny, nz);
      const o = (y * S + x) * 4;
      nrm[o] = Math.round((nx / l * 0.5 + 0.5) * 255); nrm[o + 1] = Math.round((ny / l * 0.5 + 0.5) * 255); nrm[o + 2] = Math.round((nz / l * 0.5 + 0.5) * 255); nrm[o + 3] = 255;
    }
    const nTex = new THREE.DataTexture(nrm, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
    nTex.minFilter = nTex.magFilter = THREE.LinearFilter;
    nTex.needsUpdate = true;
    U.uNormMap.value = nTex;

    // pits: the footprints grown by a few metres; R = inside, G = depth (blocks dig deeper than villas)
    const kindDepth = { daire: 1, ikiz: 0.55, villa: 0.55, malikane: 0.6 };
    const depth = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) {
      const id = idLo.px[i * 4] - 1;
      if (id >= 0 && this.nodes[id]?.kind) depth[i] = kindDepth[this.nodes[id].kind];
    }
    const grow = (src, rad) => {
      const out = new Float32Array(S * S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        let m = 0;
        for (let dy = -rad; dy <= rad; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= S) continue;
          for (let dx = -rad; dx <= rad; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= S || dx * dx + dy * dy > rad * rad) continue;
            const v = src[yy * S + xx]; if (v > m) m = v;
          }
        }
        out[y * S + x] = m;
      }
      return out;
    };
    const dil = grow(depth, 3);
    // the construction zone: footprints grown by ~24 m (separable max), then softened (separable box blur)
    const pass = (src, rad, op) => {
      const a = new Float32Array(S * S), b = new Float32Array(S * S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let m = 0, n = 0; for (let k = -rad; k <= rad; k++) { const xx = x + k; if (xx < 0 || xx >= S) continue; const v = src[y * S + xx]; if (op) m = Math.max(m, v); else { m += v; n++; } } a[y * S + x] = op ? m : m / n; }
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let m = 0, n = 0; for (let k = -rad; k <= rad; k++) { const yy = y + k; if (yy < 0 || yy >= S) continue; const v = a[yy * S + x]; if (op) m = Math.max(m, v); else { m += v; n++; } } b[y * S + x] = op ? m : m / n; }
      return b;
    };
    const fp = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) fp[i] = depth[i] > 0 ? 1 : 0;
    const zone = pass(pass(fp, 22, true), 9, false);
    const pit = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) { pit[i * 4] = dil[i] > 0 ? 255 : 0; pit[i * 4 + 1] = Math.round(dil[i] * 255); pit[i * 4 + 2] = Math.round(Math.min(1, zone[i] * 1.6) * 255); pit[i * 4 + 3] = 255; }
    const pitTex = new THREE.DataTexture(pit, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
    pitTex.minFilter = pitTex.magFilter = THREE.LinearFilter;
    pitTex.needsUpdate = true;
    U.uPit.value = pitTex;
  }

  /* One lid per building at its cut: the slab being poured, bare rebar first */
  _caps() {
    const pos = [], ids = [], idx = [];
    for (const n of this.buildings) {
      const b = n.box, x0 = b.min.x - 1, x1 = b.max.x + 1, z0 = b.min.z - 1, z1 = b.max.z + 1, k = pos.length / 3;
      pos.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1);
      ids.push(n.id, n.id, n.id, n.id);
      idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aId", new THREE.Float32BufferAttribute(ids, 1));
    g.setIndex(idx);
    const m = patchModel(new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true, side: THREE.DoubleSide }), { cls: C.BUILD, cap: true });
    this.caps = new THREE.Mesh(g, m);
    this.caps.frustumCulled = false;
    this.caps.receiveShadow = true;
    this.scene.add(this.caps);
  }

  /* Tower cranes beside the apartment blocks, and two over the villa band */
  _cranes() {
    const free = (x, z) => this.idAt(x, z) < 0 && !Number.isNaN(this.heightAt(x, z));
    const site = new THREE.Vector2(PLINTH.cx, PLINTH.cz);
    const spots = [];
    const blocks = this.buildings.filter((n) => n.kind === "daire");
    for (const n of blocks) {
      const b = n.box, c = n.center;
      const toSite = new THREE.Vector2(site.x - c.x, site.y - c.z).normalize();
      const cands = [
        [b.max.x + 5, c.z], [b.min.x - 5, c.z], [c.x, b.max.z + 5], [c.x, b.min.z - 5],
        [b.max.x + 5, b.max.z + 5], [b.min.x - 5, b.min.z - 5], [b.max.x + 5, b.min.z - 5], [b.min.x - 5, b.max.z + 5],
      ].map(([x, z]) => ({ x, z, score: (x - c.x) * toSite.x + (z - c.z) * toSite.y }))
        .filter((p) => free(p.x, p.z) && spots.every((s) => Math.hypot(s.x - p.x, s.z - p.z) > 30))
        .sort((a, b2) => b2.score - a.score);
      if (cands[0]) spots.push({ ...cands[0], node: n });
    }
    const villas = this.buildings.filter((n) => n.kind !== "daire").sort((a, b) => a.order - b.order);
    for (const f of [0.3, 0.72]) {
      const n = villas[Math.floor(f * (villas.length - 1))];
      if (!n) continue;
      for (let k = 0; k < 24; k++) {
        const a = k * 0.9, rr = 8 + k * 0.7, x = n.center.x + Math.cos(a) * rr, z = n.center.z + Math.sin(a) * rr;
        if (free(x, z) && spots.every((s) => Math.hypot(s.x - x, s.z - z) > 40)) { spots.push({ x, z, node: n, villa: true }); break; }
      }
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
    const sec = mastSection();
    const maxSec = 34;
    this.mast = new THREE.InstancedMesh(sec, mat, spots.length * maxSec);
    this.mast.castShadow = true;
    this.mast.frustumCulled = false;
    this.mast.count = 0;
    this.scene.add(this.mast);
    const headG = craneHead();
    const lineG = tint(new THREE.BoxGeometry(0.07, 1, 0.07).translate(0, -0.5, 0), STEEL);
    const hookG = mergeGeometries([tint(new THREE.BoxGeometry(0.9, 1.1, 0.6), BRASS), tint(new THREE.BoxGeometry(2.6, 0.5, 2.6).translate(0, -1.4, 0), "#6d6a63")]);
    this.cranes = spots.map((s, i) => {
      const head = new THREE.Mesh(headG, mat);
      head.castShadow = true;
      const line = new THREE.Mesh(lineG, mat);
      const hook = new THREE.Mesh(hookG, mat);
      hook.castShadow = true;
      const grp = new THREE.Group();
      grp.add(head, line, hook);
      grp.visible = false;
      this.scene.add(grp);
      const ground = this.heightAt(s.x, s.z);
      const aim = Math.atan2(-(s.node.center.z - s.z), s.node.center.x - s.x);
      return { ...s, i, ground, head, line, hook, grp, aim, jib: 46 };
    });
    this.craneMat = mat;
  }

  _post() {
    const r = this.renderer;
    const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: this.low ? 0 : 4 });
    this.composer = new EffectComposer(r, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.55, 0.4, 1.15);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.finish = new ShaderPass(FinishShader);
    this.composer.addPass(this.finish);
  }

  /* Who builds when: the blocks first and longest, then a wave along the villa band */
  _plan() {
    const villas = this.buildings.filter((n) => n.kind !== "daire");
    // order the villas along the band: by angle round the site's centre, from the blocks' side
    const blocks = this.buildings.filter((n) => n.kind === "daire");
    const bc = blocks.reduce((v, n) => v.add(n.center), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, blocks.length));
    U.uDigFrom.value.set(bc.x, bc.z);
    villas.forEach((n) => (n.d = Math.hypot(n.center.x - bc.x, n.center.z - bc.z)));
    const dmax = Math.max(1, ...villas.map((n) => n.d));
    villas.forEach((n) => (n.order = n.d / dmax));
    blocks.forEach((n, i) => (n.order = 0));
    for (const n of this.buildings) {
      const tall = n.kind === "daire";
      n.floors = Math.max(1, Math.round(n.size.y / FLOOR));
      n.fh = n.size.y / n.floors;
      const j = hash(n.id * 1.37);
      if (tall) { n.s = 0.0 + j * 0.06; n.e = 0.9 + j * 0.1; }
      else { n.s = 0.1 + n.order * 0.5 + j * 0.05; n.e = Math.min(1, n.s + 0.26 + j * 0.06); }
      n.fs = (tall ? 0 : n.order * 0.5) + j * 0.12; // façade start within its phase
      n.ls = j; // when its windows light
    }
    this.stats.blocks = blocks.map((n) => `${n.name}:${n.center.x.toFixed(0)},${n.center.z.toFixed(0)} h${n.size.y.toFixed(1)} base${n.box.min.y.toFixed(1)}`);
    this.stats.villaBox = villas.reduce((b, n) => b.union(n.box), new THREE.Box3());
  }

  /* Camera keyframes along the timeline (T 0–8), computed once the model is in */
  _views() {
    const ph = this.host.clientWidth < 700;
    const far = ph ? 1.6 : 1;
    const blocks = this.buildings.filter((n) => n.kind === "daire");
    const bb = blocks.reduce((b, n) => b.union(n.box), new THREE.Box3());
    const bc = bb.getCenter(new THREE.Vector3());
    const all = this.buildings.reduce((b, n) => b.union(n.box), new THREE.Box3());
    const ac = all.getCenter(new THREE.Vector3());
    const vb = this.stats.villaBox.getCenter(new THREE.Vector3());
    const sx = ph ? 0 : 0.04, ly = ph ? 0.12 : 0;
    const K = (az, el, dist, target, o = {}) => ({ az, el, dist: dist * far, target, fov: 26, shift: sx, lift: ly, ...o });
    const site = new THREE.Vector3(241, 0, 200);
    this.keys = [
      [0.0, K(0.9, 0.62, 1080, site.clone())],
      [1.0, K(0.62, 0.52, 560, bc.clone().setY(18))],
      [2.0, K(0.32, 0.4, 470, bc.clone().setY(20))],
      [3.0, K(0.05, 0.24, 450, bc.clone().setY(30))],
      [4.0, K(-0.3, 0.12, 430, bc.clone().setY(44))],
      [5.0, K(-0.85, 0.28, 600, bc.clone().lerp(ac, 0.3).setY(22))],
      [6.0, K(1.15, 0.46, 760, vb.clone().lerp(ac, 0.25).setY(2))],
      [7.0, K(1.55, 0.2, 900, ac.clone().setY(14))],
      [8.0, K(1.7, 0.15, 820, ac.clone().lerp(bc, 0.2).setY(18))],
    ];
  }

  viewAt(T) {
    const k = this.keys;
    let i = 0;
    while (i < k.length - 2 && k[i + 1][0] <= T) i++;
    const [ta, a] = k[i], [tb, b] = k[i + 1];
    const t = ease(clamp((T - ta) / (tb - ta)));
    let d = b.az - a.az;
    d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    return { az: a.az + d * t, el: lerp(a.el, b.el, t), dist: lerp(a.dist, b.dist, t), fov: lerp(a.fov, b.fov, t), shift: lerp(a.shift, b.shift, t), lift: lerp(a.lift, b.lift, t), target: a.target.clone().lerp(b.target, t) };
  }

  /** The hour the time-lapse sky shows at T: every phase opens at sunrise and closes in a short night (so wherever
   *  the reader stops mid-phase it is daylight); the last phase runs on to dusk and stays there. */
  hourAt(T) {
    const D = Math.max(0, T) + 0.06;
    const days = Math.floor(D), u = D - days;
    const h = u < 0.8 ? 6.5 + (u / 0.8) * 13 : 19.5 + ((u - 0.8) / 0.2) * 11;
    return lerp(days * 24 + h, 7 * 24 + 20.2, smooth(7.0, 7.75, T));
  }

  /** The whole site at a point of the timeline: 0 bare land, 1 digging, 2 foundations, 3 floors, 4 topping out,
   *  5 façades and glass, 6 landscape and water, 7–8 dusk and the lights. */
  setT(T, force = false) {
    if (!this.nodes || (!force && Math.abs(T - this.T) < 1e-5)) return;
    this.T = T;
    const P = (a, b) => clamp((T - a) / (b - a));
    // digging, then backfill once the basements are up
    U.uClear.value = P(0.7, 1.35);
    U.uExcav.value = P(1.0, 1.9) * (1 - smooth(3.5, 4.3, T));
    const B = P(2.0, 5.0);
    const F = P(5.0, 6.1);
    U.uGhostA.value = (0.95 - 0.5 * P(0.9, 1.6) + 0.2 * P(2.2, 3.0)) * (1 - smooth(5.0, 5.8, T));
    U.uGrade.value = P(6.0, 6.55);
    U.uPave.value = P(6.05, 6.7);
    U.uGreen.value = P(6.15, 6.95);
    U.uWater.value = smooth(6.45, 6.95, T);
    const lights = P(7.4, 7.95);
    U.uLights.value = lights;
    const N = this.N, st = this.state;
    for (const n of this.buildings) {
      const b = clamp((B - n.s) / (n.e - n.s));
      const base = n.box.min.y, top = n.box.max.y;
      let cut, glow = 0, rebar = 0;
      if (B <= n.s) cut = base - 0.5;
      else if (b >= 1) cut = top + 2;
      else {
        const f = b * n.floors, k = Math.floor(f), u = f - k;
        cut = base + n.fh * (k + smooth(0, 0.3, u));
        rebar = smooth(0.26, 0.34, u) * (1 - smooth(0.5, 0.62, u));
        glow = smooth(0.48, 0.56, u) * (1 - smooth(0.62, 0.98, u)) + 0.3 * (1 - smooth(0.0, 0.3, u));
      }
      const fl = clamp((F - n.fs * 0.55) / 0.42);
      const front = fl <= 0 ? top + 5 : fl >= 1 ? base - 5 : lerp(top + 0.5, base - 0.5, ease(fl));
      const o = n.id * 4;
      st[o] = cut; st[o + 1] = glow; st[o + 2] = front; st[o + 3] = rebar;
    }
    void N;
    this.stateTex.needsUpdate = true;

    // cranes: erected over the foundations, climbing with their block, gone once the façades are on
    const erect = P(2.0, 2.7), strike = P(5.0, 5.6);
    let count = 0;
    const m4 = new THREE.Matrix4();
    for (const c of this.cranes) {
      const n = c.node;
      const built = Math.min(st[n.id * 4], n.box.max.y + 1);
      const want = Math.max(c.ground + 24, built + (c.villa ? 16 : 11));
      const full = Math.ceil((want - c.ground) / 3);
      const shown = Math.round(full * Math.min(erect * 1.15, 1 - strike));
      const top = c.ground + shown * 3;
      for (let k = 0; k < shown && count < this.mast.instanceMatrix.count; k++) {
        m4.makeTranslation(c.x, c.ground + k * 3, c.z);
        this.mast.setMatrixAt(count++, m4);
      }
      const on = shown >= 2 && erect > 0.6 && strike < 0.85;
      c.grp.visible = on;
      if (on) {
        const slew = c.aim + Math.sin(T * 2.6 + c.i * 1.7) * 0.85 + Math.sin(T * 7.1 + c.i) * 0.18;
        c.head.position.set(c.x, top, c.z);
        c.head.rotation.y = slew;
        const r = 14 + (0.5 + 0.5 * Math.sin(T * 3.3 + c.i * 2.1)) * 26;
        const hx = c.x + Math.cos(slew) * r, hz = c.z - Math.sin(slew) * r;
        const hookY = Math.max(built + 3, c.ground + 6) + (0.5 + 0.5 * Math.sin(T * 5.2 + c.i)) * 8;
        const len = Math.max(1, top + 1 - hookY);
        c.line.position.set(hx, top + 1, hz);
        c.line.scale.set(1, len, 1);
        c.hook.position.set(hx, hookY, hz);
        c.hook.rotation.y = slew;
      }
    }
    this.mast.count = count;
    this.mast.instanceMatrix.needsUpdate = true;
    this.setHour(this.hourAt(T));
    this.renderer.shadowMap.needsUpdate = true;
    this.dirty = true;
  }

  setHour(hour) {
    const k = skyAt(hour);
    this.hour = hour;
    this.skyNow = k;
    const sm = this.sky.material.uniforms;
    sm.uZenith.value.copy(k.zenith); sm.uHorizon.value.copy(k.horizon); sm.uSun.value.copy(k.sun); sm.uMoon.value.copy(k.moon);
    sm.uSunCol.value.copy(k.sunColor); sm.uNight.value = k.night;
    this.hemi.color.copy(k.hemiSky); this.hemi.groundColor.copy(k.hemiGround); this.hemi.intensity = k.hemiI;
    this.sun.color.copy(k.sunColor); this.sun.intensity = k.sunI;
    this.sun.position.copy(this.sun.target.position).addScaledVector(k.light, 1400);
    this.scene.fog.color.copy(k.horizon).multiplyScalar(0.82);
    U.uHaze.value.copy(this.scene.fog.color);
    U.uNight.value = k.night;
    U.uGhostCol.value.set(k.night > 0.5 ? "#cfd8ff" : "#ffffff");
    if (this.bloom) this.bloom.strength = 0.42 + k.night * 0.5;
    this.craneMat.emissive?.setScalar(0);
  }

  _applyView(v) {
    const cam = this.camera, t = v.target;
    const cx = Math.cos(v.el), x = Math.cos(v.az) * cx, z = Math.sin(v.az) * cx, y = Math.sin(v.el);
    cam.position.set(t.x + x * v.dist, t.y + y * v.dist, t.z + z * v.dist);
    cam.lookAt(t);
    if (cam.fov !== v.fov) { cam.fov = v.fov; cam.updateProjectionMatrix(); }
    const w = this._w, h = this._h;
    if (w && h) {
      if (Math.abs(v.shift) > 0.001 || Math.abs(v.lift || 0) > 0.001) cam.setViewOffset(w, h, -v.shift * w, (v.lift || 0) * h, w, h);
      else cam.clearViewOffset();
    }
    cam.updateMatrixWorld();
    this.sky.position.copy(cam.position);
  }

  setView(v) { this.view = v; this.dirty = true; }
  setVisible(v) { this.visible = v; if (v) this.dirty = true; }
  invalidate() { this.dirty = true; }

  _resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h || !this.composer) return;
    this._w = w; this._h = h;
    const dpr = Math.min(this.low ? 1.25 : 1.6, devicePixelRatio || 1) * (this.quality || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    if (this.keys) this._views();
    this.dirty = true;
  }

  /** Draw if anything changed. Returns true when a frame was rendered. */
  frame(now, dt) {
    if (!this.nodes || !this.visible || document.hidden || !this.dirty) return false;
    this.dirty = false;
    this._applyView(this.view);
    this.finish.uniforms.uTime.value = now / 1000;
    const t0 = performance.now();
    this.composer.render(dt);
    this._adapt(performance.now() - t0);
    return true;
  }

  /* Drop the pixel ratio if frames run long */
  _adapt(ms) {
    this._acc = (this._acc ?? 16) * 0.9 + ms * 0.1;
    this._n = (this._n || 0) + 1;
    if (this._n < 30 || this._n % 20) return;
    if (this._acc > 30 && (this.quality || 1) > 0.6) {
      this.quality = (this.quality || 1) * 0.85;
      this._resize();
    }
  }
}

export { C as CLASS };
