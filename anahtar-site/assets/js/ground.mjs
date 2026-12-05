/* Anahtar · the ground. Once, at load, the model is drawn from straight above into a float target: every texel keeps
 * the height of the topmost surface, its material class and the node it belongs to. From that the cart learns where it
 * can drive (no buildings, no water, nothing steeper than a kerb), a distance field gives smooth collisions against
 * whatever it cannot, and a coarse grid lets the autopilot find its way along the roads.
 *
 *   const g = bakeGround(engine); g.height(x, z); g.dist(x, z); g.snap(x, z, 3); g.route(a, b);
 */
import * as THREE from "three";
import { BOARD, C, shared } from "./engine.mjs";

export function bakeGround(engine, { size = 1024, inset = 2.5, step = 0.42, passages = [] } = {}) {
  const N = size, B = BOARD;
  const W = B.x1 - B.x0, D = B.z1 - B.z0, cell = Math.max(W, D) / N;
  const x0 = B.cx - (cell * N) / 2, z0 = B.cz - (cell * N) / 2;
  const r = engine.renderer;
  const rt = new THREE.WebGLRenderTarget(N, N, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  const cam = new THREE.OrthographicCamera(-(cell * N) / 2, (cell * N) / 2, (cell * N) / 2, -(cell * N) / 2, 1, 4000);
  cam.position.set(B.cx, 1500, B.cz);
  cam.up.set(0, 0, -1);
  cam.lookAt(B.cx, 0, B.cz);
  cam.updateMatrixWorld();
  const mats = engine.meshes.map((m) => new THREE.ShaderMaterial({
    uniforms: { uCls: { value: m.userData.cls } },
    vertexShader: "attribute float aId; varying float vY; varying float vId; void main(){ vY = position.y; vId = aId; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float uCls; varying float vY; varying float vId; void main(){ gl_FragColor = vec4(vY, uCls, vId, 1.0); }",
    side: THREE.DoubleSide,
  }));
  const keep = engine.meshes.map((m) => m.material);
  const hidden = [];
  engine.scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine) && !engine.meshes.includes(o) && o.visible) { o.visible = false; hidden.push(o); } });
  engine.meshes.forEach((m, i) => (m.material = mats[i]));
  const bg = engine.scene.background, fog = engine.scene.fog;
  engine.scene.background = null; engine.scene.fog = null;
  r.setRenderTarget(rt);
  r.setClearColor(0x000000, 0);
  r.clear();
  r.render(engine.scene, cam);
  const px = new Float32Array(N * N * 4);
  r.readRenderTargetPixels(rt, 0, 0, N, N, px);
  r.setRenderTarget(null);
  r.setClearColor(0x000000, 1);
  engine.scene.background = bg; engine.scene.fog = fog;
  engine.meshes.forEach((m, i) => (m.material = keep[i]));
  hidden.forEach((o) => (o.visible = true));
  mats.forEach((m) => m.dispose());
  rt.dispose();

  // row 0 of the read-back is the bottom of the view (south); store rows north → south
  const H = new Float32Array(N * N), CLS = new Int8Array(N * N), ID = new Int16Array(N * N);
  const blocked = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) {
    const row = N - 1 - j;
    for (let i = 0; i < N; i++) {
      const s = (j * N + i) * 4, d = row * N + i;
      const has = px[s + 3] > 0.5;
      H[d] = has ? px[s] : -50;
      CLS[d] = has ? Math.round(px[s + 1]) : -1;
      ID[d] = has ? Math.round(px[s + 2]) : -1;
    }
  }
  // SketchUp seams: hairline gaps between meshes show as narrow pits in the height map. Bridge any cell that sits
  // well below both neighbours across it (one or two cells away), so the cart rolls over a seam instead of stopping.
  for (let pass = 0; pass < 2; pass++) {
    for (const r2 of [1, 2]) {
      for (let row = r2; row < N - r2; row++) for (let i = r2; i < N - r2; i++) {
        const d = row * N + i, h = H[d];
        const pairs = [[d - r2, d + r2], [d - r2 * N, d + r2 * N], [d - r2 * N - r2, d + r2 * N + r2], [d - r2 * N + r2, d + r2 * N - r2]];
        for (const [a, b] of pairs) {
          if (CLS[a] < 0 || CLS[b] < 0 || Math.abs(H[a] - H[b]) > 0.3) continue;
          const lo = Math.min(H[a], H[b]);
          if (h < lo - 0.25) { H[d] = (H[a] + H[b]) / 2; CLS[d] = CLS[a]; ID[d] = ID[a]; break; }
        }
      }
    }
  }
  // Gates: the model roofs its gatehouses over the drive, which reads from above as a wall. Open a lane under each.
  for (const { a, b, w } of passages) {
    const ia = Math.round((a[0] - x0) / cell - 0.5), ja = Math.round((a[1] - z0) / cell - 0.5);
    const ib = Math.round((b[0] - x0) / cell - 0.5), jb = Math.round((b[1] - z0) / cell - 0.5);
    const ha = H[ja * N + ia], hb = H[jb * N + ib];
    const dx = b[0] - a[0], dz = b[1] - a[1], len2 = dx * dx + dz * dz;
    const R = Math.ceil((w / 2 + Math.sqrt(len2)) / cell);
    for (let row = Math.max(0, Math.min(ja, jb) - R); row < Math.min(N, Math.max(ja, jb) + R); row++) for (let i = Math.max(0, Math.min(ia, ib) - R); i < Math.min(N, Math.max(ia, ib) + R); i++) {
      const x = x0 + (i + 0.5) * cell, z = z0 + (row + 0.5) * cell;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len2));
      const px = a[0] + dx * t, pz = a[1] + dz * t;
      if (Math.hypot(x - px, z - pz) > w / 2) continue;
      const d = row * N + i;
      H[d] = ha + (hb - ha) * t; CLS[d] = C.ROAD; ID[d] = 0;
    }
  }
  const sdBoard = (x, z) => {
    const qx = Math.abs(x - B.cx) - B.hx + B.r, qz = Math.abs(z - B.cz) - B.hz + B.r;
    return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - B.r;
  };
  const fb = engine.firstBuilding;
  for (let row = 0; row < N; row++) {
    for (let i = 0; i < N; i++) {
      const d = row * N + i, x = x0 + (i + 0.5) * cell, z = z0 + (row + 0.5) * cell;
      let b = CLS[d] < 0 || CLS[d] === C.WATER || CLS[d] === C.BUILD || CLS[d] === C.GLASS || (ID[d] >= fb && fb >= 0) || sdBoard(x, z) > -inset;
      if (!b) {
        const h = H[d];
        if (i > 0 && Math.abs(H[d - 1] - h) > step) b = true;
        else if (i < N - 1 && Math.abs(H[d + 1] - h) > step) b = true;
        else if (row > 0 && Math.abs(H[d - N] - h) > step) b = true;
        else if (row < N - 1 && Math.abs(H[d + N] - h) > step) b = true;
      }
      blocked[d] = b ? 1 : 0;
    }
  }
  const DIST = edt(blocked, N, cell);

  /* ── sampling ── */
  const fx = (x) => (x - x0) / cell - 0.5, fz = (z) => (z - z0) / cell - 0.5;
  function bilinear(A, x, z, outside) {
    const u = fx(x), v = fz(z);
    const i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= N - 1 || j >= N - 1) return outside;
    const a = u - i, b = v - j, k = j * N + i;
    return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + N] * (1 - a) + A[k + N + 1] * a) * b;
  }
  const idx = (x, z) => {
    const i = Math.round(fx(x)), j = Math.round(fz(z));
    return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
  };
  const height = (x, z) => bilinear(H, x, z, 0);
  const dist = (x, z) => bilinear(DIST, x, z, -5);
  const classAt = (x, z) => { const k = idx(x, z); return k < 0 ? -1 : CLS[k]; };
  const grad = (x, z, out = { x: 0, z: 0 }) => {
    const e = cell;
    out.x = (dist(x + e, z) - dist(x - e, z)) / (2 * e);
    out.z = (dist(x, z + e) - dist(x, z - e)) / (2 * e);
    const l = Math.hypot(out.x, out.z) || 1;
    out.x /= l; out.z /= l;
    return out;
  };

  /* ── reachability: everything the cart can get to from a start point ── */
  let reach = null;
  function flood(x, z, clear) {
    reach = new Uint8Array(N * N);
    const start = idx(x, z);
    if (start < 0) return;
    const q = new Int32Array(N * N);
    let h = 0, t = 0;
    q[t++] = start; reach[start] = 1;
    while (h < t) {
      const k = q[h++], i = k % N;
      const nb = [i > 0 ? k - 1 : -1, i < N - 1 ? k + 1 : -1, k - N, k + N];
      for (const n of nb) {
        if (n < 0 || n >= N * N || reach[n] || DIST[n] < clear) continue;
        reach[n] = 1; q[t++] = n;
      }
    }
  }

  /** The nearest reachable point with at least `clear` metres of room. */
  function snap(x, z, clear = 3) {
    const ci = Math.round(fx(x)), cj = Math.round(fz(z));
    let best = null, bd = Infinity;
    const R = Math.ceil(60 / cell);
    for (let j = Math.max(0, cj - R); j < Math.min(N, cj + R); j++) {
      for (let i = Math.max(0, ci - R); i < Math.min(N, ci + R); i++) {
        const k = j * N + i;
        if (DIST[k] < clear || (reach && !reach[k])) continue;
        const d = (i - ci) ** 2 + (j - cj) ** 2;
        if (d < bd) { bd = d; best = k; }
      }
    }
    if (best === null) return { x, z };
    return { x: x0 + ((best % N) + 0.5) * cell, z: z0 + (Math.floor(best / N) + 0.5) * cell };
  }

  /* ── routes for the autopilot: A* on a coarse grid that prefers roads and the middle of the way ── */
  const M = 512, f = N / M, ccell = cell * f;
  const cFree = new Uint8Array(M * M), cCost = new Float32Array(M * M);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    let dd = 0, kk = 0;
    for (let b = 0; b < f; b++) for (let a = 0; a < f; a++) { const k = (j * f + b) * N + i * f + a; if (DIST[k] > dd) { dd = DIST[k]; kk = k; } }
    cFree[j * M + i] = dd >= 1.2 ? 1 : 0;
    const cls = CLS[kk];
    cCost[j * M + i] = 1 + 2.4 / Math.max(dd, 0.8) + (cls === C.ROAD ? 0 : cls === C.HARD ? 0.8 : 4);
  }
  function route(a, b) {
    const ci = (p) => Math.min(M - 1, Math.max(0, Math.floor((p.x - x0) / ccell))) + Math.min(M - 1, Math.max(0, Math.floor((p.z - z0) / ccell))) * M;
    const nearestFree = (k) => {
      if (cFree[k]) return k;
      const i0 = k % M, j0 = Math.floor(k / M);
      for (let r2 = 1; r2 < 24; r2++) for (let dj = -r2; dj <= r2; dj++) for (let di = -r2; di <= r2; di++) {
        const i = i0 + di, j = j0 + dj;
        if (i >= 0 && j >= 0 && i < M && j < M && cFree[j * M + i]) return j * M + i;
      }
      return k;
    };
    const s = nearestFree(ci(a)), e = nearestFree(ci(b));
    const g = new Float32Array(M * M).fill(Infinity), from = new Int32Array(M * M).fill(-1), closed = new Uint8Array(M * M);
    const heap = [];
    const push = (k, pr) => { heap.push([pr, k]); let n = heap.length - 1; while (n > 0) { const p = (n - 1) >> 1; if (heap[p][0] <= heap[n][0]) break; [heap[p], heap[n]] = [heap[n], heap[p]]; n = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let n = 0; for (;;) { const l = 2 * n + 1, r2 = l + 1; let m = n; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r2 < heap.length && heap[r2][0] < heap[m][0]) m = r2; if (m === n) break; [heap[m], heap[n]] = [heap[n], heap[m]]; n = m; } } return top; };
    const ei = e % M, ej = Math.floor(e / M);
    const hfn = (k) => Math.hypot((k % M) - ei, Math.floor(k / M) - ej);
    g[s] = 0; push(s, hfn(s));
    const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
    while (heap.length) {
      const [, k] = pop();
      if (closed[k]) continue;
      closed[k] = 1;
      if (k === e) break;
      const i = k % M, j = Math.floor(k / M);
      for (const [di, dj, w] of dirs) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= M || jj >= M) continue;
        const n = jj * M + ii;
        if (!cFree[n] || closed[n]) continue;
        const ng = g[k] + w * (cCost[n] + cCost[k]) * 0.5;
        if (ng < g[n]) { g[n] = ng; from[n] = k; push(n, ng + hfn(n)); }
      }
    }
    const cells = [];
    for (let k = e; k !== -1; k = from[k]) { cells.push(k); if (k === s) break; }
    cells.reverse();
    let pts = cells.map((k) => ({ x: x0 + ((k % M) + 0.5) * ccell, z: z0 + (Math.floor(k / M) + 0.5) * ccell }));
    if (!pts.length || cells[0] !== s) pts = [{ x: a.x, z: a.z }, { x: b.x, z: b.z }];
    pts[0] = { x: a.x, z: a.z };
    pts[pts.length - 1] = { x: b.x, z: b.z };
    // relax: a few passes of neighbour averaging, never into a wall
    for (let pass = 0; pass < 6; pass++) {
      const next = pts.map((p) => ({ ...p }));
      for (let i = 2; i < pts.length - 2; i++) {
        const nx = (pts[i - 2].x + pts[i - 1].x * 2 + pts[i].x * 2 + pts[i + 1].x * 2 + pts[i + 2].x) / 8;
        const nz = (pts[i - 2].z + pts[i - 1].z * 2 + pts[i].z * 2 + pts[i + 1].z * 2 + pts[i + 2].z) / 8;
        if (dist(nx, nz) > Math.min(1.5, dist(pts[i].x, pts[i].z))) { next[i].x = nx; next[i].z = nz; }
      }
      pts = next;
    }
    // resample at an even spacing
    const out = [pts[0]];
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], l = Math.hypot(q.x - p.x, q.z - p.z);
      acc += l;
      if (acc >= 3.2 || i === pts.length - 1) { out.push(q); acc = 0; }
    }
    return out;
  }

  /* ── minimap: the plan drawn from the classes and heights, hill-shaded ── */
  function drawMap(canvas, night = false) {
    const S = canvas.width, ctx = canvas.getContext("2d"), img = ctx.createImageData(S, S);
    const pal = night
      ? { [C.ROAD]: [52, 60, 70], [C.HARD]: [70, 78, 90], [C.GREEN]: [36, 52, 50], [C.GROUND]: [44, 54, 56], [C.WATER]: [40, 92, 110], b: [150, 162, 180], none: [0, 0, 0, 0] }
      : { [C.ROAD]: [128, 132, 128], [C.HARD]: [222, 215, 200], [C.GREEN]: [162, 180, 138], [C.GROUND]: [196, 204, 178], [C.WATER]: [120, 182, 186], b: [252, 249, 242], none: [0, 0, 0, 0] };
    const st = N / S;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = Math.floor((x + 0.5) * st), j = Math.floor((y + 0.5) * st), k = j * N + i;
      const o = (y * S + x) * 4;
      const wx = x0 + (i + 0.5) * cell, wz = z0 + (j + 0.5) * cell;
      if (CLS[k] < 0 || sdBoard(wx, wz) > 0) { img.data[o + 3] = 0; continue; }
      const isB = CLS[k] === C.BUILD || CLS[k] === C.GLASS || (ID[k] >= fb && fb >= 0);
      let c = isB ? pal.b : pal[CLS[k]] || pal[C.GROUND];
      // light from the north-west
      const ii = Math.min(N - 2, Math.max(1, i)), jj = Math.min(N - 2, Math.max(1, j));
      const dx = H[jj * N + ii + 1] - H[jj * N + ii - 1], dz = H[(jj + 1) * N + ii] - H[(jj - 1) * N + ii];
      const shade = Math.max(0.72, Math.min(1.12, 1 - (dx + dz) * (isB ? 0.02 : 0.25)));
      img.data[o] = c[0] * shade; img.data[o + 1] = c[1] * shade; img.data[o + 2] = c[2] * shade; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const toMap = (x, z, S) => ({ x: ((x - x0) / (cell * N)) * S, y: ((z - z0) / (cell * N)) * S });

  return { N, cell, x0, z0, H, CLS, ID, DIST, blocked, height, dist, grad, classAt, flood, snap, route, drawMap, toMap, sdBoard, get reach() { return reach; } };
}

/* Exact Euclidean distance transform (Felzenszwalb & Huttenlocher), in metres to the nearest blocked cell. */
function edt(blocked, N, cell) {
  const INF = 1e12;
  const f = new Float64Array(N * N);
  for (let k = 0; k < N * N; k++) f[k] = blocked[k] ? 0 : INF;
  const d = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1), line = new Float64Array(N);
  const pass = (get, set) => {
    for (let a = 0; a < N; a++) {
      for (let q = 0; q < N; q++) line[q] = get(a, q);
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < N; q++) {
        let s;
        for (;;) {
          s = (line[q] + q * q - (line[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
          if (s <= z[k]) { k--; if (k < 0) { k = 0; break; } } else break;
        }
        k++; v[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (let q = 0; q < N; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + line[v[k]]; }
      for (let q = 0; q < N; q++) set(a, q, d[q]);
    }
  };
  pass((col, row) => f[row * N + col], (col, row, val) => (f[row * N + col] = val));
  pass((row, col) => f[row * N + col], (row, col, val) => (f[row * N + col] = val));
  const out = new Float32Array(N * N);
  for (let k = 0; k < N * N; k++) out[k] = Math.sqrt(f[k]) * cell;
  return out;
}

export { shared };
