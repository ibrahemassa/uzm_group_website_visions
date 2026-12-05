/* Pencere · head tracking with the webcam, only after the viewer agrees to it.
 *
 * MediaPipe Tasks Vision's FaceDetector (BlazeFace short range) runs in this tab, from files served by this site
 * (assets/vendor/mediapipe, assets/model). The camera frames never leave the device: nothing is uploaded, nothing
 * is recorded, and the vendored bundle's usage-metrics upload is switched off (see its header).
 *
 * From each detection we take the midpoint of the two eyes (x, y) and the distance between them (z): an adult's eyes
 * are about 6.3 cm apart, so the fewer pixels between them, the further away the face. A webcam at the top of the
 * screen with a ~60° horizontal field of view turns that into centimetres in the screen's frame; a One Euro filter
 * keeps it steady without lag.
 */
import { FilesetResolver, FaceDetector } from "../vendor/mediapipe/vision_bundle.mjs";
import { OneEuro } from "./eye.mjs";

const IPD = 6.3; // cm between the pupils, adult average
const HFOV = 60 * (Math.PI / 180);

export class HeadTracker {
  constructor(eye, { onStatus, onFace } = {}) {
    this.eye = eye;
    this.onStatus = onStatus || (() => {});
    this.onFace = onFace || (() => {});
    this.f = { x: new OneEuro({ minCutoff: 0.9, beta: 0.05 }), y: new OneEuro({ minCutoff: 0.9, beta: 0.05 }), z: new OneEuro({ minCutoff: 0.5, beta: 0.02 }) };
    this.running = false;
  }

  static supported() {
    if (!window.isSecureContext) return "insecure";
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return "nocamera";
    return "ok";
  }

  async start() {
    const sup = HeadTracker.supported();
    if (sup !== "ok") throw Object.assign(new Error(sup), { code: sup });
    this.onStatus("asking");
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } }, audio: false });
    } catch (err) {
      throw Object.assign(new Error("denied"), { code: err && err.name === "NotFoundError" ? "nocamera" : "denied", cause: err });
    }
    const v = (this.video = document.createElement("video"));
    v.muted = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.srcObject = this.stream;
    await v.play().catch(() => {});
    this.onStatus("loading");
    const base = new URL("../vendor/mediapipe/wasm", import.meta.url).href;
    const model = new URL("../model/blaze_face_short_range.tflite", import.meta.url).href;
    const fileset = await FilesetResolver.forVisionTasks(base);
    const opts = (delegate) => ({ baseOptions: { modelAssetPath: model, delegate }, runningMode: "VIDEO", minDetectionConfidence: 0.65 });
    try {
      this.det = await FaceDetector.createFromOptions(fileset, opts("GPU"));
    } catch (_) {
      this.det = await FaceDetector.createFromOptions(fileset, opts("CPU"));
    }
    if (!this.stream) { this.det.close(); return; } // stopped while loading
    this.running = true;
    this.lastFace = performance.now();
    this.state = "searching";
    this.onStatus("searching");
    this.eye.setMode("head");
    this._loop();
  }

  _loop() {
    // a detached <video> need not fire requestVideoFrameCallback, so poll on animation frames and skip repeats
    const v = this.video;
    let lastTime = -1;
    const step = () => {
      if (!this.running) return;
      this._h = requestAnimationFrame(step);
      if (v.readyState < 2 || !v.videoWidth) return;
      const now = performance.now();
      if (v.currentTime === lastTime || (this._lastTs && now - this._lastTs < 30)) {
        if (now - this.lastFace > 700) this._handle(null, now);
        return;
      }
      lastTime = v.currentTime;
      this._lastTs = now;
      let res;
      try { res = this.det.detectForVideo(v, now); } catch (_) { return; }
      this._handle(res, now);
    };
    this._h = requestAnimationFrame(step);
  }

  _handle(res, now) {
    const list = (res && res.detections) || [];
    if (res) this.debug = { n: list.length, frames: (this.debug?.frames || 0) + 1, last: list[0] ? { score: list[0].categories?.[0]?.score, box: list[0].boundingBox, kp: list[0].keypoints?.slice(0, 2) } : null };
    // the nearest face is the viewer
    let best = null, bestW = 0;
    for (const d of list) {
      const w = d.boundingBox ? d.boundingBox.width : 0;
      if (w > bestW && d.keypoints && d.keypoints.length >= 2) { best = d; bestW = w; }
    }
    if (!best) {
      if (now - this.lastFace > 700 && this.state !== "noface") {
        this.state = "noface";
        this.onStatus("noface");
        // ease back toward the middle until the face returns
        this.eye.target.set(0, 0, this.eye.dist);
        this.eye.raw = null;
      }
      this.onFace(null);
      return;
    }
    this.lastFace = now;
    if (this.state !== "tracking") { this.state = "tracking"; this.onStatus("tracking"); }
    const vw = this.video.videoWidth, vh = this.video.videoHeight;
    const [r, l] = best.keypoints; // subject's right eye, left eye (normalised image coordinates)
    const mx = (r.x + l.x) / 2, my = (r.y + l.y) / 2;
    const dpx = Math.hypot((l.x - r.x) * vw, (l.y - r.y) * vh);
    const f = (vw / 2) / Math.tan(HFOV / 2);
    const z = Math.max(18, Math.min(220, (IPD * f) / Math.max(dpx, 1)));
    // camera image → screen frame: the image is not mirrored, so moving right moves left in it
    const xc = -((mx * vw - vw / 2) / f) * z;
    const yc = -((my * vh - vh / 2) / f) * z;
    const cm = this.eye.cmPerPx;
    const chrome = Math.max(0, (window.outerHeight || innerHeight) - innerHeight);
    const camY = (innerHeight / 2 + chrome) * cm + 0.8; // the camera sits just above the top of the screen
    const t = now / 1000;
    const x = this.f.x.filter(xc, t), y = this.f.y.filter(camY + yc, t), zz = this.f.z.filter(z, t);
    this.eye.feedHead(x, y, zz);
    this.onFace({ x: 1 - mx, y: my, z: zz });
  }

  stop() {
    this.running = false;
    if (this._h) cancelAnimationFrame(this._h);
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) { this.video.srcObject = null; this.video = null; }
    if (this.det) { try { this.det.close(); } catch (_) {} this.det = null; }
    Object.values(this.f).forEach((o) => o.reset());
    this.eye.offset.set(0, 0);
    this.eye.raw = null;
    this.eye.setMode("pointer");
    this.onStatus("off");
  }
}
