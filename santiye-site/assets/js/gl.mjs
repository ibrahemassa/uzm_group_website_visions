/* Şantiye · one WebGL context for the whole page. The demolition borrows it first, then the time-lapse keeps it. */
import * as THREE from "three";

let R = null;

export function glSupported() {
  try {
    const c = document.createElement("canvas");
    const g = c.getContext("webgl2");
    if (!g) return false;
    g.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch (_) {
    return false;
  }
}

export function renderer() {
  if (R) return R;
  R = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", alpha: false, stencil: false });
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.domElement.setAttribute("aria-hidden", "true");
  R.domElement.className = "gl";
  return R;
}

/** Move the shared canvas into a host element (the opening's overlay, then the time-lapse stage). */
export function mount(host) {
  const r = renderer();
  if (r.domElement.parentNode !== host) host.appendChild(r.domElement);
  return r;
}
