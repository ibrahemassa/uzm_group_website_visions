/* Pencere · the hero vitrine: the live Levan model in a deep glass case behind the screen.
 *
 * The case is as wide and tall as the window and deeper than it is wide, its walls ruled with a fine grid that runs
 * back from the glass. The model stands on a slim stand, tilted toward the viewer like a model on a drafting table,
 * with a soft contact shadow at the foot of the stand. A little dust hangs in the air, some of it in front of the
 * glass, and three hairline labels float out of the screen, their threads running back to the homes they name.
 */
import * as THREE from "three";
import { loadLevan, PLINTH } from "./levan-model.mjs";

const WALL = /* glsl */ `
uniform vec3 uBase, uLine, uFog, uGlow;
uniform vec3 uUse;          // which world axes the grid runs along on this wall
uniform float uStep;        // minor grid step (cm)
uniform vec4 uShadow;       // floor contact shadow: x, z, radius, strength
uniform vec4 uGlowAt;       // back-wall glow: x, y, radius, strength
uniform float uFogNear, uFogFar, uDepthK;
varying vec3 vW;
varying float vDist;
float gridLine(float c, float step, float w) {
  float g = c / step;
  float d = abs(fract(g - 0.5) - 0.5) / max(fwidth(g), 1e-4);
  return 1.0 - min(d / w, 1.0);
}
void main() {
  // light comes in through the glass: walls are brighter near it and fall into shadow toward the back
  float depthK = clamp(-vW.z / uDepthK, 0.0, 1.0);
  vec3 col = uBase * mix(1.9, 0.55, pow(depthK, 0.7));
  float minor = 0.0, major = 0.0;
  if (uUse.x > 0.5) { minor = max(minor, gridLine(vW.x, uStep, 1.0)); major = max(major, gridLine(vW.x, uStep * 5.0, 1.2)); }
  if (uUse.y > 0.5) { minor = max(minor, gridLine(vW.y, uStep, 1.0)); major = max(major, gridLine(vW.y, uStep * 5.0, 1.2)); }
  if (uUse.z > 0.5) { minor = max(minor, gridLine(vW.z, uStep, 1.0)); major = max(major, gridLine(vW.z, uStep * 5.0, 1.2)); }
  col = mix(col, uLine, (minor * 0.13 + major * 0.28) * mix(1.0, 0.6, depthK));
  // contact shadow under the stand
  float sd = length(vW.xz - uShadow.xy) / uShadow.z;
  col *= 1.0 - uShadow.w * exp(-sd * sd * 2.2) * step(0.5, uUse.x) * step(0.5, uUse.z) * (1.0 - step(0.5, uUse.y));
  // the backlight behind the model
  float gd = length(vW.xy - uGlowAt.xy) / uGlowAt.z;
  col += uGlow * uGlowAt.w * exp(-gd * gd) * (1.0 - step(0.5, uUse.z));
  float f = smoothstep(uFogNear, uFogFar, vDist);
  gl_FragColor = vec4(mix(col, uFog, f), 1.0);
}`;
const WALL_V = /* glsl */ `
varying vec3 vW;
varying float vDist;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vec4 mv = viewMatrix * w;
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const DUST_V = /* glsl */ `
attribute float aSeed;
uniform float uTime, uScale, uSize, uDepth, uFront;
uniform vec3 uBox;          // half width, half height, depth
varying float vA;
void main() {
  vec3 p = position;
  // drift upward slowly, each mote on its own phase, wrapping inside the case (and the air in front of it)
  float t = uTime * (0.12 + aSeed * 0.18);
  p.y = mod(p.y + t * uBox.y * 0.18 + uBox.y, uBox.y * 2.0) - uBox.y;
  p.x += sin(uTime * 0.3 + aSeed * 40.0) * uBox.x * 0.02;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = max(-mv.z, 1.0);
  float front = smoothstep(0.0, uFront, p.z);             // in front of the glass: bigger, softer, fainter
  gl_PointSize = uSize * (1.0 + front * 5.0) * (0.6 + aSeed * 0.8) * uScale / d;
  vA = mix(0.42, 0.12, front) * (0.4 + 0.6 * fract(aSeed * 7.13)) * (1.0 - smoothstep(-uDepth * 0.9, -uDepth, p.z));
  gl_Position = projectionMatrix * mv;
}`;
const DUST_F = /* glsl */ `
uniform vec3 uColor;
varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.2, r) * vA;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
}`;

function tagTexture(title, sub) {
  const S = 4, w = 300, h = 64;
  const c = document.createElement("canvas");
  c.width = w * S; c.height = h * S;
  const g = c.getContext("2d");
  g.scale(S, S);
  g.fillStyle = "rgba(18,17,15,0.58)";
  g.strokeStyle = "rgba(236,228,212,0.32)";
  g.lineWidth = 1;
  const r = 3;
  g.beginPath();
  g.roundRect(0.5, 0.5, w - 1, h - 1, r);
  g.fill();
  g.stroke();
  g.fillStyle = "#f2ede3";
  g.font = '500 19px "Fraunces", Georgia, serif';
  g.textBaseline = "alphabetic";
  g.fillText(title, 16, 29);
  g.fillStyle = "rgba(226,218,202,0.78)";
  g.font = '500 11.5px "Spline Sans Mono", ui-monospace, monospace';
  g.fillText(sub.toLocaleUpperCase("tr"), 16, 49);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { tex: t, aspect: w / h };
}

export function createVitrine({ renderer, modelUrl, low = false, onProgress, onReady }) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const BG = new THREE.Color("#100f0d");
  scene.background = BG;

  const wallUniforms = {
    uBase: { value: new THREE.Color("#1b1a17") },
    uLine: { value: new THREE.Color("#d9d0bd") },
    uFog: { value: BG },
    uGlow: { value: new THREE.Color("#5a5243") },
    uStep: { value: 2 },
    uShadow: { value: new THREE.Vector4(0, 0, 6, 0) },
    uGlowAt: { value: new THREE.Vector4(0, 0, 20, 0.9) },
    uFogNear: { value: 80 },
    uFogFar: { value: 170 },
    uDepthK: { value: 40 },
  };
  const walls = ["left", "right", "floor", "ceil", "back"].map((name) => {
    const use = name === "back" ? [1, 1, 0] : name === "left" || name === "right" ? [0, 1, 1] : [1, 0, 1];
    const m = new THREE.ShaderMaterial({ vertexShader: WALL_V, fragmentShader: WALL, uniforms: { ...wallUniforms, uUse: { value: new THREE.Vector3(...use) } }, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    mesh.name = name;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  });

  const edgeMat = new THREE.LineBasicMaterial({ color: "#efe7d6", transparent: true, opacity: 0.42, depthWrite: false });
  const edges = new THREE.LineSegments(new THREE.BufferGeometry(), edgeMat);
  edges.frustumCulled = false;
  scene.add(edges);

  // light: a soft sky over the case and a key from the upper left, as from a gallery skylight
  const hemi = new THREE.HemisphereLight("#c9cdd0", "#2a2621", 0.95);
  const key = new THREE.DirectionalLight("#fff1de", 2.7);
  key.castShadow = true;
  key.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 2;
  const fill = new THREE.DirectionalLight("#9fb9d0", 0.35);
  scene.add(hemi, key, key.target, fill, fill.target);

  // the stand: a slim dark column from the floor of the case to the underside of the plinth
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 32), new THREE.MeshStandardMaterial({ color: "#1d2326", roughness: 0.5, metalness: 0.4 }));
  stand.visible = false;
  scene.add(stand);

  // dust
  const N = low ? 110 : 190;
  const dustGeo = new THREE.BufferGeometry();
  const dpos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { dpos.set([Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random()], i * 3); seed[i] = Math.random(); }
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dpos, 3));
  dustGeo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const unitDust = dpos.slice();
  const dustMat = new THREE.ShaderMaterial({
    vertexShader: DUST_V, fragmentShader: DUST_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 400 }, uSize: { value: 0.14 }, uDepth: { value: 40 }, uFront: { value: 6 }, uBox: { value: new THREE.Vector3(17, 10, 40) }, uColor: { value: new THREE.Color("#efe4cf") } },
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  dust.renderOrder = 5;
  scene.add(dust);

  const holder = new THREE.Group(); // tilt + placement
  const spin = new THREE.Group(); // azimuth + scale + centring
  holder.add(spin);
  scene.add(holder);

  const tags = new THREE.Group();
  scene.add(tags);

  let model = null, size = { w: 0, h: 0 }, growT = 0, time = 0, built = false;
  const state = { modelReady: false };
  const anchor = new THREE.Vector3();

  const TILT = 0.64, AZ = -0.42;
  function place(w, h) {
    const portrait = h > w * 1.05;
    const D = Math.max(w, h) * 1.25;
    const dm = portrait ? Math.min(w * 0.96, h * 0.6) : Math.min(w * 0.56, h * 0.95);
    const cx = portrait ? 0 : w * 0.215, cy = portrait ? -h * 0.2 : -h * 0.05, cz = -D * (portrait ? 0.42 : 0.5);
    return { D, dm, cx, cy, cz, portrait };
  }

  function layout(w, h) {
    if (Math.abs(w - size.w) < 0.01 && Math.abs(h - size.h) < 0.01) return;
    size = { w, h };
    const P = place(w, h);
    const { D } = P;
    const [L, R, F, C, B] = walls;
    L.scale.set(D, h, 1); L.rotation.set(0, Math.PI / 2, 0); L.position.set(-w / 2, 0, -D / 2);
    R.scale.set(D, h, 1); R.rotation.set(0, -Math.PI / 2, 0); R.position.set(w / 2, 0, -D / 2);
    F.scale.set(w, D, 1); F.rotation.set(-Math.PI / 2, 0, 0); F.position.set(0, -h / 2, -D / 2);
    C.scale.set(w, D, 1); C.rotation.set(Math.PI / 2, 0, 0); C.position.set(0, h / 2, -D / 2);
    B.scale.set(w, h, 1); B.position.set(0, 0, -D);
    {
      const x = w / 2 - 0.02, y = h / 2 - 0.02, z = -D + 0.02, v = [];
      for (const [a, b] of [[-x, -y], [x, -y], [x, y], [-x, y]]) v.push(a, b, 0, a, b, z);
      v.push(-x, -y, z, x, -y, z, x, -y, z, x, y, z, x, y, z, -x, y, z, -x, y, z, -x, -y, z);
      edges.geometry.dispose();
      edges.geometry = new THREE.BufferGeometry();
      edges.geometry.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    }
    wallUniforms.uStep.value = w / 17;
    wallUniforms.uDepthK.value = D;
    wallUniforms.uFogNear.value = 60 * 1.2 * (w / 34) + 10;
    wallUniforms.uFogFar.value = wallUniforms.uFogNear.value + D * 1.7;
    wallUniforms.uGlowAt.value.set(P.cx, P.cy + h * 0.05, Math.max(w, h) * 0.42, 1.15);
    // the model: centred on its plinth, scaled to dm across, turned and tilted toward the viewer
    const s = P.dm / (2 * PLINTH.r);
    spin.scale.setScalar(s);
    spin.rotation.set(0, AZ, 0);
    spin.position.set(0, 0, 0);
    spin.children.forEach((c) => c.position.set(-PLINTH.cx, -(model ? model.base : PLINTH.base) - 9, -PLINTH.cz));
    holder.position.set(P.cx, P.cy, P.cz);
    holder.rotation.set(TILT, 0, 0);
    holder.updateMatrixWorld(true);
    // the stand runs from the floor to the plinth's underside, straight down
    const under = new THREE.Vector3(0, -P.dm * 0.035, 0).applyMatrix4(holder.matrixWorld);
    const floorY = -h / 2, len = Math.max(0.5, under.y - floorY);
    stand.scale.set(P.dm * 0.035, len, P.dm * 0.035);
    stand.position.set(under.x, floorY + len / 2, under.z);
    stand.visible = !!model;
    wallUniforms.uShadow.value.set(under.x, under.z, P.dm * 0.34, model ? 0.55 : 0);
    // key light aimed at the model
    key.target.position.set(P.cx, P.cy, P.cz);
    key.position.set(P.cx - P.dm * 1.1, P.cy + P.dm * 1.7, P.cz + P.dm * 1.4);
    const sc = key.shadow.camera, e = P.dm * 0.75;
    Object.assign(sc, { left: -e, right: e, top: e, bottom: -e, near: 1, far: P.dm * 5 });
    sc.updateProjectionMatrix();
    fill.target.position.copy(key.target.position);
    fill.position.set(P.cx + P.dm, P.cy + P.dm * 0.4, P.cz + P.dm * 2);
    renderer.shadowMap.needsUpdate = true;
    // dust fills the case and a little of the air in front of the glass
    const front = w * 0.22;
    for (let i = 0; i < N; i++) {
      const u = unitDust[i * 3], v = unitDust[i * 3 + 1], q = unitDust[i * 3 + 2];
      const z = q < 0.12 ? (q / 0.12) * front : -((q - 0.12) / 0.88) * D;
      dpos.set([u * w * 0.5, v * h * 0.5, z], i * 3);
    }
    dustGeo.attributes.position.needsUpdate = true;
    dustMat.uniforms.uBox.value.set(w / 2, h / 2, D);
    dustMat.uniforms.uDepth.value = D;
    dustMat.uniforms.uFront.value = front;
    dustMat.uniforms.uSize.value = w * 0.0042;
    if (model) buildTags(P);
  }

  function nodeWorld(kind, out) {
    const list = model.ofKind(kind);
    const c = new THREE.Vector3();
    list.forEach((n) => c.add(n.center));
    c.multiplyScalar(1 / Math.max(1, list.length));
    c.y = list.reduce((m, n) => Math.max(m, n.box.max.y), -1e9);
    return out.copy(c).applyMatrix4(spin.children[0].matrixWorld);
  }

  const TAGS = [
    { kind: "daire", title: "Apartman blokları", sub: "A1–A4 · B1 · B2 · C", at: [0.02, 0.33], pt: [-0.24, -0.06] },
    { kind: "villa", title: "Villalar", sub: "İkiz ve müstakil", at: [0.36, 0.02], pt: [0.25, -0.1] },
    { kind: "malikane", title: "Malikaneler", sub: "Geniş tahsisli bahçe", at: [0.3, -0.34], pt: [0.2, -0.41] },
  ];
  function buildTags(P) {
    tags.clear();
    if (!model) return;
    holder.updateMatrixWorld(true);
    const { w, h } = size;
    const tw = P.portrait ? w * 0.42 : Math.min(w * 0.19, 7.5 * (w / 34)), z = w * 0.06;
    const lineMat = new THREE.LineBasicMaterial({ color: "#ece4d3", transparent: true, opacity: 0.55 });
    for (const t of TAGS) {
      if (!model.ofKind(t.kind).length) continue;
      nodeWorld(t.kind, anchor);
      if (t.kind === "daire") anchor.copy(new THREE.Vector3().copy(model.nodes.find((n) => n.name === "block_B1")?.center || anchor).applyMatrix4(spin.children[0].matrixWorld));
      const { tex, aspect } = t.tex || (t.tex = tagTexture(t.title, t.sub));
      const th = tw / aspect;
      const px = P.portrait ? t.pt[0] * w : t.at[0] * w;
      const py = P.portrait ? t.pt[1] * h : t.at[1] * h;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
      plane.position.set(px, py, z);
      plane.renderOrder = 10;
      // the thread from the label's nearest edge back to the homes
      const sx = px + (anchor.x > px ? tw / 2 : -tw / 2) * 0.96, sy = py - th / 2;
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(anchor.x > px ? px + tw / 2 : px - tw / 2, sy, z), new THREE.Vector3(sx, sy, z), anchor.clone()]);
      const line = new THREE.Line(g, lineMat);
      line.renderOrder = 9;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(w * 0.0028, 12, 8), new THREE.MeshBasicMaterial({ color: "#eef5f2", toneMapped: false }));
      dot.position.copy(anchor);
      tags.add(plane, line, dot);
    }
    tags.visible = growT >= 1;
  }

  const win = {
    scene, camera, near: 1, far: 4000, ready: true, state,
    layout,
    tick(dt) {
      time += dt;
      dustMat.uniforms.uTime.value = time;
      let anim = true; // the dust always moves while the hero is on screen
      if (model && growT < 1) {
        growT = Math.min(1, (performance.now() - (this._g0 ||= performance.now())) / 2600);
        model.setGrow(1 - Math.pow(1 - growT, 2));
        renderer.shadowMap.needsUpdate = true;
        if (growT >= 1) { tags.visible = true; }
      }
      return anim;
    },
    beforeRender(vp) {
      // dust sizes are in device pixels: scale with the window's drawn height and the projection
      dustMat.uniforms.uScale.value = camera.projectionMatrix.elements[5] * vp.h * 0.5;
    },
    get dustTime() { return time; },
    get model() { return model; },
  };

  // load the model in the background; the empty case is already a window
  (async () => {
    try {
      model = await loadLevan(modelUrl, { renderer, onProgress });
      // the labels are drawn with the page's own fonts
      if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]);
      model.setNight(0.8);
      model.setGrow(0);
      model.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      spin.add(model.group);
      size = { w: 0, h: 0 };
      state.modelReady = true;
      built = true;
      onReady?.();
    } catch (err) {
      state.modelError = err;
      onReady?.(err);
    }
  })();

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  void built;
  return win;
}
