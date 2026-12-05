/* Şantiye · the opening. The generic template (drawn by template.js) becomes the face of a wall; a wrecking ball
   swings down from above the viewer and goes through it. The wall breaks along Voronoi cells, the pieces fly and fall
   with a little rigid-body physics (gravity, spin, a floor with restitution), dust hangs, the camera shakes once.
   Then black, and "Standart değil." settles. Any key, click, wheel or touch skips. */
import * as THREE from "three";
import { mount } from "./gl.mjs";
import { onFrame } from "./loop.mjs";

const HW = 10; // wall height in world units
const mark = (k) => { const U = (window.UZM = window.UZM || {}); (U.marks = U.marks || {})[k] = Math.round(performance.now()); };
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);

/* Sutherland–Hodgman: keep the part of polygon `poly` on the side of the bisector nearer to `a` than `b` */
function clipHalf(poly, a, b) {
  const nx = b.x - a.x, ny = b.y - a.y, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const side = (p) => (p.x - mx) * nx + (p.y - my) * ny;
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
    if (sp <= 0) out.push(p);
    if ((sp < 0) !== (sq < 0) && sp !== sq) {
      const t = sp / (sp - sq);
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  return out;
}

function voronoi(seeds, rect) {
  return seeds.map((s, i) => {
    let poly = rect;
    for (let j = 0; j < seeds.length && poly.length > 2; j++) if (j !== i) poly = clipHalf(poly, s, seeds[j]);
    return poly;
  }).filter((p) => p.length > 2);
}

/* One shard: front face textured with the template, back and sides plaster. Non-indexed, flat normals. */
function shardGeometry(poly, cx, cy, ww, th) {
  const P = [], N = [], UV = [], S = [];
  const push = (x, y, z, nx, ny, nz, side) => { P.push(x - cx, y - cy, z); N.push(nx, ny, nz); UV.push(x / ww + 0.5, y / HW + 0.5); S.push(side); };
  for (let i = 1; i < poly.length - 1; i++) {
    const a = poly[0], b = poly[i], c = poly[i + 1];
    push(a.x, a.y, 0, 0, 0, 1, 0); push(b.x, b.y, 0, 0, 0, 1, 0); push(c.x, c.y, 0, 0, 0, 1, 0);
    push(a.x, a.y, -th, 0, 0, -1, 1); push(c.x, c.y, -th, 0, 0, -1, 1); push(b.x, b.y, -th, 0, 0, -1, 1);
  }
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    let nx = b.y - a.y, ny = -(b.x - a.x);
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    push(a.x, a.y, 0, nx, ny, 0, 1); push(a.x, a.y, -th, nx, ny, 0, 1); push(b.x, b.y, 0, nx, ny, 0, 1);
    push(b.x, b.y, 0, nx, ny, 0, 1); push(a.x, a.y, -th, nx, ny, 0, 1); push(b.x, b.y, -th, nx, ny, 0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute("aSide", new THREE.Float32BufferAttribute(S, 1));
  return g;
}

/* At rest a front face is drawn at exactly its texture colour (no tone mapping, no colour conversion), so the
   handover from the 2D canvas is invisible. Once a shard turns, it shades. */
function shardMaterial(map) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map } },
    vertexShader: `attribute float aSide; varying vec2 vUv; varying float vSide; varying vec3 vN; varying vec3 vP;
      void main() { vUv = uv; vSide = aSide; vN = normalize(normalMatrix * normal); vP = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vSide; varying vec3 vN; varying vec3 vP;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec3 tex = texture2D(map, vUv).rgb;
        vec3 plaster = vec3(0.70, 0.69, 0.66) * (0.86 + 0.14 * h(floor(vP.xy * 40.0 + vP.z * 13.0)));
        vec3 c = mix(tex, plaster, step(0.5, vSide));
        float l = 0.36 + 0.64 * clamp(vN.z * 0.82 + vN.y * 0.3 + 0.18, 0.0, 1.0);
        gl_FragColor = vec4(c * l, 1.0);
      }`,
  });
}

function dustTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(0.4, "rgba(255,255,255,0.45)"); grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/**
 * Run the opening inside `overlay`. Resolves when the page is revealed.
 * hooks: onSay() when "Standart değil." should settle; onReveal() when the overlay starts to lift.
 */
export function demolish(overlay, hooks = {}) {
  return new Promise((resolve) => {
    const tplCanvas = overlay.querySelector(".demo-tpl");
    const W = innerWidth, H = innerHeight, aspect = W / H, phone = W < 700;
    const WW = HW * aspect;
    const r = mount(overlay);
    r.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.5 : 1.75));
    r.setSize(W, H, false);
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = false;
    r.setClearColor(0x0c0d0e, 1);
    r.domElement.style.opacity = "0";

    const scene = new THREE.Scene();
    const fov = 35, D = HW / 2 / Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 200);
    camera.position.set(0, 0, D);
    camera.lookAt(0, 0, 0);

    const tex = new THREE.CanvasTexture(tplCanvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    const mat = shardMaterial(tex);

    // impact: on the template's headline, a little right of centre
    const bar = phone ? 58 : 76, hh = Math.round(H * (phone ? 0.5 : 0.56));
    const sx = W * (phone ? 0.56 : 0.54), sy = bar + hh * (phone ? 0.45 : 0.44);
    const I = { x: (sx / W - 0.5) * WW, y: (0.5 - sy / H) * HW };

    // seeds: dense around the impact, sparser across the rest of the wall
    const n = phone ? 42 : 74, seeds = [];
    for (let i = 0; i < n; i++) {
      if (i < n * 0.58) {
        const a = rnd(0, Math.PI * 2), d = Math.pow(Math.random(), 1.5) * HW * 0.42;
        seeds.push({ x: I.x + Math.cos(a) * d * 1.25, y: I.y + Math.sin(a) * d });
      } else seeds.push({ x: rnd(-WW / 2, WW / 2), y: rnd(-HW / 2, HW / 2) });
    }
    const rect = [{ x: -WW / 2, y: -HW / 2 }, { x: WW / 2, y: -HW / 2 }, { x: WW / 2, y: HW / 2 }, { x: -WW / 2, y: HW / 2 }];
    const th = HW * 0.022;
    const shards = voronoi(seeds, rect).map((poly) => {
      let cx = 0, cy = 0;
      for (const p of poly) { cx += p.x; cy += p.y; }
      cx /= poly.length; cy /= poly.length;
      const m = new THREE.Mesh(shardGeometry(poly, cx, cy, WW, th), mat);
      m.position.set(cx, cy, 0);
      scene.add(m);
      const dx = cx - I.x, dy = cy - I.y, d = Math.hypot(dx, dy) / HW;
      let rad = 0;
      for (const p of poly) rad = Math.max(rad, Math.hypot(p.x - cx, p.y - cy));
      const fall = 1 / (1 + Math.pow(d / 0.2, 2));
      const sp = (2.4 + rnd(0, 2.2)) * fall * HW * 0.16;
      return {
        m, rad, d,
        delay: d * 0.16 + rnd(0, 0.03),
        v: new THREE.Vector3((dx / (d * HW + 0.3)) * sp + rnd(-0.3, 0.3), (dy / (d * HW + 0.3)) * sp + rnd(0, 1.2) * fall, -(3 + rnd(0, 5)) * fall - rnd(0.2, 0.8)),
        w: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar((1.5 + 9 * fall) * rnd(0.4, 1)),
        live: false,
      };
    });

    // the ball, its shackle and the cable up to a pivot above the frame
    const R = HW * 0.105;
    const ballMat = new THREE.MeshStandardMaterial({ color: 0x2b2c2f, metalness: 0.55, roughness: 0.5 });
    const ball = new THREE.Group();
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 24), ballMat);
    const lug = new THREE.Mesh(new THREE.TorusGeometry(R * 0.2, R * 0.055, 8, 20), new THREE.MeshStandardMaterial({ color: 0xc9a25a, metalness: 0.7, roughness: 0.35 }));
    lug.position.y = R * 1.08;
    ball.add(sphere, lug);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(HW * 0.006, HW * 0.006, 1, 6), new THREE.MeshBasicMaterial({ color: 0x101112 }));
    scene.add(ball, cable);
    scene.add(new THREE.AmbientLight(0xffffff, 0.5));
    const key = new THREE.DirectionalLight(0xffffff, 3.2);
    key.position.set(-6, 9, 10);
    const rim = new THREE.DirectionalLight(0xc9d3ec, 2.2);
    rim.position.set(8, 2, -4);
    scene.add(key, rim);
    // the swing plane leans 40° so the ball comes in from the upper left, in front of the wall, and is seen coming
    const L = HW * 0.62, th0 = 1.0, lean = 0.7;
    const pivot = new THREE.Vector3(I.x, I.y + R * 0.4 + L, R + 0.02);
    const ballAt = (th) => new THREE.Vector3(pivot.x - Math.sin(th) * L * Math.sin(lean), pivot.y - Math.cos(th) * L, pivot.z + Math.sin(th) * L * Math.cos(lean));

    // dust and chips
    const ND = phone ? 160 : 300, NC = phone ? 60 : 120, NP = ND + NC;
    const pPos = new Float32Array(NP * 3), pVel = new Float32Array(NP * 3), pLife = new Float32Array(NP), pSize = new Float32Array(NP), pA = new Float32Array(NP);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
    pg.setAttribute("aSize", new THREE.BufferAttribute(pSize, 1));
    pg.setAttribute("aA", new THREE.BufferAttribute(pA, 1));
    const pm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: dustTexture() }, uScale: { value: H / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2))) * Math.min(devicePixelRatio || 1, 1.75) } },
      vertexShader: `attribute float aSize; attribute float aA; varying float vA; varying float vChip; uniform float uScale;
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uScale / -mv.z; vA = aA; vChip = step(aSize, 0.07); }`,
      fragmentShader: `uniform sampler2D map; varying float vA; varying float vChip;
        void main() { float m = texture2D(map, gl_PointCoord).a; if (vChip > 0.5) m = step(0.25, m);
          vec3 c = mix(vec3(0.74, 0.72, 0.68), vec3(0.42, 0.41, 0.39), vChip);
          gl_FragColor = vec4(c, m * vA); }`,
    });
    const points = new THREE.Points(pg, pm);
    points.frustumCulled = false;
    points.visible = false;
    scene.add(points);
    const emit = () => {
      for (let i = 0; i < NP; i++) {
        const chip = i >= ND, a = rnd(0, Math.PI * 2), s = chip ? rnd(2, 9) : rnd(1.2, 6.5), r0 = chip ? rnd(0, 0.5) : rnd(0.2, 1.4);
        pPos[i * 3] = I.x + Math.cos(a) * r0; pPos[i * 3 + 1] = I.y + Math.sin(a) * r0 * 0.8; pPos[i * 3 + 2] = rnd(0, 0.4);
        pVel[i * 3] = Math.cos(a) * s; pVel[i * 3 + 1] = Math.sin(a) * s * 0.7 + (chip ? 1.5 : 0.1); pVel[i * 3 + 2] = chip ? rnd(-3, 4) : rnd(-0.5, 2.6);
        pLife[i] = chip ? rnd(0.6, 1.3) : rnd(1.0, 2.2);
        pSize[i] = chip ? rnd(0.025, 0.06) : rnd(0.18, 0.62);
      }
      points.visible = true;
    };

    // timeline
    // a lab switch (?slow=4) stretches the clock so the break can be inspected frame by frame
    const slow = Math.max(1, +(new URLSearchParams(location.search).get("slow") || 1));
    const clock = () => performance.now() / 1000 / slow;
    const t0 = clock();
    const holdUntil = Math.max(t0 + 0.35, 1.25 / slow);
    const swing = 0.82;
    let tHit = Infinity, phase = "hold", lastT = t0, said = false, revealed = false, done = false;
    const floorY = -HW / 2;
    const g = HW * 2.6;
    const base = camera.position.clone();

    const finish = () => {
      if (done) return;
      done = true;
      mark("done");
      off();
      removeEventListener("keydown", skip, true);
      removeEventListener("pointerdown", skip, true);
      removeEventListener("wheel", skip, true);
      removeEventListener("touchstart", skip, true);
      scene.traverse((o) => { o.geometry?.dispose?.(); });
      for (const m of [mat, ballMat, pm, cable.material, lug.material]) m.dispose();
      tex.dispose(); pm.uniforms.map.value.dispose();
      r.domElement.style.opacity = "";
      r.domElement.style.transition = "";
      r.domElement.remove();
      resolve();
    };
    const say = () => { if (said) return; said = true; mark("say"); overlay.classList.add("is-black", "is-hit"); r.domElement.style.transition = "opacity .45s ease"; r.domElement.style.opacity = "0"; hooks.onSay?.(); };
    const reveal = (fast) => {
      if (revealed) return;
      revealed = true;
      mark("reveal");
      hooks.onReveal?.();
      overlay.classList.add("is-out");
      setTimeout(finish, fast ? 450 : 750);
    };
    function skip(e) {
      if (e.type === "keydown" && (e.key === "Tab" || e.key === "Shift")) return;
      say();
      setTimeout(() => reveal(true), 380);
    }
    addEventListener("keydown", skip, true);
    addEventListener("pointerdown", skip, true);
    addEventListener("wheel", skip, { capture: true, passive: true });
    addEventListener("touchstart", skip, { capture: true, passive: true });

    const q = new THREE.Quaternion(), e3 = new THREE.Euler();
    const off = onFrame((now) => {
      if (done) return false;
      const t = Math.max(t0, clock());
      const dt = Math.min(0.033, t - lastT);
      lastT = t;
      if (phase === "hold") {
        ball.visible = cable.visible = false;
        if (t >= holdUntil) { phase = "swing"; r.domElement.style.opacity = "1"; overlay.classList.add("is-gl"); mark("swing"); }
      }
      if (phase === "swing") {
        const u = Math.min(1, (t - holdUntil) / swing);
        const th = th0 * Math.cos(u * Math.PI / 2);
        ball.visible = cable.visible = true;
        ball.position.copy(ballAt(th));
        if (u >= 1) { phase = "break"; tHit = t; emit(); overlay.classList.add("is-hit"); mark("hit"); }
      }
      if (phase === "break") {
        const s = t - tHit;
        // the ball follows through, slowing
        const th = -1.15 * (1 - Math.exp(-s * 1.6));
        ball.position.copy(ballAt(th));
        for (const sh of shards) {
          if (!sh.live) { if (s >= sh.delay) sh.live = true; else continue; }
          const p = sh.m.position;
          sh.v.y -= g * dt;
          sh.v.multiplyScalar(1 - 0.25 * dt);
          p.addScaledVector(sh.v, dt);
          if (p.y - sh.rad * 0.5 < floorY && sh.v.y < 0) {
            p.y = floorY + sh.rad * 0.5;
            sh.v.y *= -0.3; sh.v.x *= 0.6; sh.v.z *= 0.6; sh.w.multiplyScalar(0.55);
          }
          e3.set(sh.w.x * dt, sh.w.y * dt, sh.w.z * dt);
          q.setFromEuler(e3);
          sh.m.quaternion.premultiply(q);
        }
        for (let i = 0; i < NP; i++) {
          const chip = i >= ND, k = i * 3;
          const drag = chip ? 0.4 : 2.6;
          pVel[k] *= 1 - drag * dt; pVel[k + 1] = pVel[k + 1] * (1 - drag * dt) - (chip ? g * 0.9 : 0.25) * dt; pVel[k + 2] *= 1 - drag * dt;
          pPos[k] += pVel[k] * dt; pPos[k + 1] += pVel[k + 1] * dt; pPos[k + 2] += pVel[k + 2] * dt;
          const life = s / pLife[i];
          if (!chip) pSize[i] *= 1 + 0.9 * dt;
          pA[i] = life >= 1 ? 0 : chip ? 1 : 0.2 * Math.sin(Math.min(1, life * 5) * Math.PI / 2) * (1 - life);
        }
        pg.attributes.position.needsUpdate = pg.attributes.aSize.needsUpdate = pg.attributes.aA.needsUpdate = true;
        // one short shake, and a slight push in
        const a = HW * 0.016 * Math.exp(-s * 7);
        camera.position.set(base.x + a * (Math.sin(s * 83) + 0.5 * Math.sin(s * 131)), base.y + a * (Math.cos(s * 97) + 0.5 * Math.sin(s * 59)), base.z - HW * 0.05 * (1 - Math.exp(-s * 5)));
        camera.lookAt(0, 0, 0);
        if (s > 1.05) say();
        if (s > 2.15) reveal(false);
      }
      if (cable.visible) {
        const top = ball.position.clone().add(new THREE.Vector3(0, R * 1.2, 0));
        const mid = top.clone().add(pivot).multiplyScalar(0.5);
        cable.position.copy(mid);
        cable.scale.set(1, top.distanceTo(pivot), 1);
        cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pivot.clone().sub(top).normalize());
        ball.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pivot.clone().sub(ball.position).normalize());
      }
      if (phase !== "hold" && !said) r.render(scene, camera);
      return true;
    });
  });
}

/** Reduced motion: no ball, no shards. The template simply gives way to black and the line. */
export function crossfade(overlay, hooks = {}) {
  return new Promise((resolve) => {
    const wait = Math.max(300, 1200 - performance.now());
    let gone = false;
    const go = () => {
      if (gone) return;
      gone = true;
      overlay.classList.add("is-black", "is-hit");
      hooks.onSay?.();
      setTimeout(() => { hooks.onReveal?.(); overlay.classList.add("is-out"); setTimeout(resolve, 750); }, 1300);
    };
    setTimeout(go, wait);
    addEventListener("keydown", go, { once: true, capture: true });
    addEventListener("pointerdown", go, { once: true, capture: true });
  });
}
