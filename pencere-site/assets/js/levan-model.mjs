/* Pencere · the Levan model, prepared for a vitrine.
 *
 * Adapted from the Maket engine: the architect's SketchUp export (../assets/model/levan.glb, metres, north −z) is
 * fetched with progress, decoded with meshopt and reduced to one mesh per material class (clay, glass, hardscape,
 * planting, water, ground). Every vertex keeps the index of the building it belongs to, so the shader can let the
 * homes rise out of the ground one by one. The land is cut round like a model on its plinth, and SketchUp's
 * zero-area triangles are kept from turning into NaN smears.
 *
 *   const model = await loadLevan(url, { renderer, onProgress });
 *   group.add(model.group); model.setGrow(t); model.setNight(n);
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export const PLINTH = { cx: 212, cz: 192, r: 262, base: -58 };

const C = { BUILD: 0, GLASS: 1, HARD: 2, GREEN: 3, WATER: 4, GROUND: 5 };
const KEYS = [C.BUILD, C.GLASS, C.HARD, C.GREEN, C.WATER, C.GROUND];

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

/* Stone and paper by day; the windows glow after dark. */
const PAL = {
  [C.BUILD]: { color: "#f6f3ed", rough: 0.82 },
  [C.GLASS]: { color: "#4d575c", rough: 0.3, metal: 0.2 },
  [C.HARD]: { color: "#8a877f", rough: 0.95 },
  [C.GREEN]: { color: "#545a50", rough: 1.0 },
  [C.WATER]: { color: "#7ea7ad", rough: 0.12, metal: 0.05 },
  [C.GROUND]: { color: "#5a5d56", rough: 1.0 },
};

const shared = {
  uState: { value: null },
  uPlinth: { value: new THREE.Vector3(PLINTH.cx, PLINTH.cz, PLINTH.r) },
  uGrow: { value: 1 },
  uNight: { value: 0.6 },
  uFirstBuilding: { value: 0 },
};

const VERT_HEAD = /* glsl */ `
attribute float aId;
uniform sampler2D uState;
uniform float uGrow;
uniform float uFirstBuilding;
varying vec3 vWorld;
varying float vId;
`;
const VERT_BODY = /* glsl */ `
{
  int id = int(aId + 0.5);
  vec4 geo = texelFetch(uState, ivec2(id, 0), 0);
  vWorld = position;
  vId = aId;
  float gOrder = fract(sin(aId * 12.9898) * 43758.5453) * 0.55;
  float g = clamp((uGrow - gOrder) / 0.45, 0.0, 1.0);
  g = 1.0 - pow(1.0 - g, 3.0);
  transformed.y -= (1.0 - g) * (geo.w + 4.0) * step(uFirstBuilding - 0.5, aId);
}
`;
const FRAG_HEAD = /* glsl */ `
uniform vec3 uPlinth;
uniform float uNight;
varying vec3 vWorld;
varying float vId;
float mkHash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
`;
const CLIP = `if (length(vWorld.xz - uPlinth.xy) > uPlinth.z) discard;\n`;

function patch(material, { kind = "color", cls = C.BUILD } = {}) {
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + VERT_BODY);
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader.replace("void main() {", "void main() {\n" + CLIP);
    if (kind !== "color") return;
    let col = "";
    if (cls === C.GROUND || cls === C.GREEN) {
      // laser-cut contour lines every two metres
      col += /* glsl */ `
        float mkH = vWorld.y / 2.0;
        float mkL = abs(fract(mkH - 0.5) - 0.5) / max(fwidth(mkH), 1e-4);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.45 + 0.03, (1.0 - min(mkL, 1.0)) * 0.5);
      `;
    }
    sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n" + col);
    let emit = "";
    if (cls === C.GLASS) {
      emit += /* glsl */ `
        vec3 mkCell = floor(vWorld * vec3(0.42, 0.34, 0.42));
        float mkR = mkHash3(mkCell + vId * 3.1);
        float mkOn = step(0.34, mkR) * uNight;
        vec3 mkWarm = mix(vec3(1.0, 0.80, 0.56), vec3(1.0, 0.90, 0.74), mkHash3(mkCell * 1.7));
        totalEmissiveRadiance += mkWarm * mkOn * (2.0 + 1.6 * mkHash3(mkCell * 2.3));
      `;
    }
    if (cls === C.HARD) emit += `totalEmissiveRadiance += vec3(1.0, 0.86, 0.66) * uNight * 0.05;`;
    if (cls === C.WATER) emit += `totalEmissiveRadiance += vec3(0.42, 0.78, 0.86) * uNight * 0.5;`;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + emit)
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nif (any(isnan(normal)) || dot(normal, normal) < 0.25) normal = vec3(0.0, 0.0, 1.0);")
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\nif (any(isnan(gl_FragColor)) || any(isinf(gl_FragColor))) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);");
  };
  material.customProgramCacheKey = () => `pencere-${kind}-${cls}`;
  return material;
}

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
    onProgress?.(Math.min(0.92, (got / total) * 0.9));
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return new Promise((res2, rej) => loader.parse(buf.buffer, "", res2, rej));
}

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
    if (!kind) top.traverse((o) => o.isMesh && box.expandByObject(o));
    nodes.push({ id, name: top.name, kind, box, center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()) });
  });
  const meshes = buckets.map((b, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute("aId", new THREE.Float32BufferAttribute(b.id, 1));
    g.setIndex(b.count > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return { cls: KEYS[i], geometry: g };
  });
  return { nodes, meshes, firstBuilding };
}

/* The plinth's wall follows the land: heights come from one top-down render of the ground. */
function buildPlinth(renderer, meshes) {
  const R = PLINTH.r, S = 512;
  const scene = new THREE.Scene();
  const hm = new THREE.ShaderMaterial({
    vertexShader: "varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "varying float vY; void main(){ gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }",
    side: THREE.DoubleSide,
  });
  meshes.filter((m) => m.userData.cls >= C.HARD).forEach((m) => scene.add(new THREE.Mesh(m.geometry, hm)));
  const rt = new THREE.WebGLRenderTarget(S, S, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  const cam = new THREE.OrthographicCamera(-R, R, R, -R, 1, 3000);
  cam.position.set(PLINTH.cx, 1500, PLINTH.cz);
  cam.up.set(0, 0, -1);
  cam.lookAt(PLINTH.cx, 0, PLINTH.cz);
  const prevRT = renderer.getRenderTarget(), prevScissor = renderer.getScissorTest();
  renderer.setScissorTest(false);
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 1);
  renderer.clear();
  renderer.render(scene, cam);
  const px = new Float32Array(S * S * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, S, S, px);
  renderer.setRenderTarget(prevRT);
  renderer.setScissorTest(prevScissor);
  rt.dispose(); hm.dispose();
  const heightAt = (x, z) => {
    const u = (x - (PLINTH.cx - R)) / (2 * R), w = 1 - (z - (PLINTH.cz - R)) / (2 * R);
    const ix = Math.min(S - 1, Math.max(0, Math.round(u * (S - 1)))), iy = Math.min(S - 1, Math.max(0, Math.round(w * (S - 1))));
    const h = px[(iy * S + ix) * 4];
    return Number.isFinite(h) ? h : 0;
  };
  const SEG = 540, rim = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    let h = -1e9;
    for (let k = 0; k < 3; k++) h = Math.max(h, heightAt(PLINTH.cx + Math.cos(a) * (R - 1.5 - k), PLINTH.cz + Math.sin(a) * (R - 1.5 - k)));
    rim.push(h);
  }
  const base = (PLINTH.base = Math.min(...rim) - 9);
  const pos = new Float32Array((SEG + 1) * 2 * 3), idx = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2, x = PLINTH.cx + Math.cos(a) * R, z = PLINTH.cz + Math.sin(a) * R;
    pos.set([x, rim[i], z, x, base, z], i * 6);
    if (i < SEG) { const j = i * 2; idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  wg.setIndex(idx);
  wg.computeVertexNormals();
  const wall = new THREE.MeshStandardMaterial({ color: "#3d3d38", roughness: 0.9, side: THREE.DoubleSide });
  wall.onBeforeCompile = (sh) => {
    sh.uniforms.uBase = { value: base };
    sh.vertexShader = "varying float vYw;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvYw = position.y;");
    sh.fragmentShader = "varying float vYw;\nuniform float uBase;\n" + sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      float L = abs(fract(vYw / 6.0) - 0.5) / max(fwidth(vYw / 6.0), 1e-4);
      diffuseColor.rgb *= mix(1.5, 1.0, min(L, 1.0));
      float board = 1.0 - smoothstep(uBase + 5.6, uBase + 5.9, vYw);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.12, 0.13), board);`);
  };
  wall.customProgramCacheKey = () => "pencere-plinth";
  const wallMesh = new THREE.Mesh(wg, wall);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  const cap = new THREE.Mesh(new THREE.CircleGeometry(R, 160).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#2a2d30", roughness: 1 }));
  cap.position.set(PLINTH.cx, base + 0.02, PLINTH.cz);
  return { wall: wallMesh, cap, base, heightAt };
}

/**
 * Loads and reduces the model. Returns { group, nodes, setGrow, setNight, heightAt, base, center }.
 * The group is in model metres; the caller scales and places it.
 */
export async function loadLevan(url, { renderer, onProgress } = {}) {
  const gltf = await fetchModel(url, onProgress);
  onProgress?.(0.94);
  await new Promise((r) => setTimeout(r, 0));
  const { nodes, meshes, firstBuilding } = reduce(gltf.scene);
  gltf.scene.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  shared.uFirstBuilding.value = firstBuilding;

  // state texture: per building, footprint centre x/z, base, height (only the height is read: for the rise)
  const N = nodes.length;
  const state = new Float32Array(N * 4);
  nodes.forEach((n, i) => {
    state[i * 4] = n.center.x; state[i * 4 + 1] = n.center.z; state[i * 4 + 2] = n.box.min.y; state[i * 4 + 3] = n.kind ? n.size.y : 1e4;
  });
  const tex = new THREE.DataTexture(state, N, 1, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  shared.uState.value = tex;

  const group = new THREE.Group();
  const depthMat = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), { kind: "depth" });
  const materials = KEYS.map((k) => {
    const p = PAL[k];
    const m = new THREE.MeshStandardMaterial({ color: p.color, roughness: p.rough, metalness: p.metal || 0, flatShading: true, side: k === C.BUILD || k === C.GLASS ? THREE.DoubleSide : THREE.FrontSide });
    return patch(m, { kind: "color", cls: k });
  });
  const list = meshes.map(({ cls, geometry }, i) => {
    const mesh = new THREE.Mesh(geometry, materials[i]);
    mesh.castShadow = cls !== C.WATER;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = depthMat;
    mesh.frustumCulled = false;
    mesh.userData.cls = cls;
    group.add(mesh);
    return mesh;
  });
  const plinth = buildPlinth(renderer, list);
  group.add(plinth.wall, plinth.cap);
  onProgress?.(1);
  return {
    group,
    nodes,
    base: plinth.base,
    heightAt: plinth.heightAt,
    materials,
    ofKind: (kind) => nodes.filter((n) => (kind ? n.kind === kind : !!n.kind)),
    setGrow(t) { shared.uGrow.value = t; },
    setNight(n) { shared.uNight.value = n; },
  };
}

export { C as CLASS };
