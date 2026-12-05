/* Pencere · the off-axis window projection.
 *
 * Kooima's generalised perspective projection ("Generalized Perspective Projection", R. Kooima, 2008): a physical
 * screen rectangle in world space, given by three corners — pa (lower left), pb (lower right), pc (upper left) — and
 * the viewer's eye pe. The camera sits at the eye with the screen's orientation, and its frustum is the asymmetric
 * pyramid from the eye through the rectangle's edges. Whatever lies behind the rectangle is then drawn exactly as it
 * would be seen through a real opening of that size, from that eye.
 *
 * World units are centimetres. The screen lies in z = 0 with +z toward the viewer.
 */
import * as THREE from "three";

const vr = new THREE.Vector3(), vu = new THREE.Vector3(), vn = new THREE.Vector3();
const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
const basis = new THREE.Matrix4();

/**
 * Points `camera` (a PerspectiveCamera whose updateProjectionMatrix is never called) from eye `pe` through the
 * screen rectangle pa/pb/pc. Returns the eye's distance to the screen plane.
 */
export function kooima(camera, pa, pb, pc, pe, near = 0.5, far = 20000) {
  // the screen's orthonormal basis
  vr.subVectors(pb, pa).normalize();
  vu.subVectors(pc, pa).normalize();
  vn.crossVectors(vr, vu).normalize();
  // corners relative to the eye
  va.subVectors(pa, pe);
  vb.subVectors(pb, pe);
  vc.subVectors(pc, pe);
  // distance from the eye to the screen plane, and the frustum extents on the near plane
  const d = Math.max(1e-3, -va.dot(vn));
  const k = near / d;
  const l = vr.dot(va) * k, r = vr.dot(vb) * k, b = vu.dot(va) * k, t = vu.dot(vc) * k;
  camera.projectionMatrix.makePerspective(l, r, t, b, near, far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  // the camera looks along −vn with the screen's own up: rotate into the screen's frame, then stand at the eye
  basis.makeBasis(vr, vu, vn);
  camera.quaternion.setFromRotationMatrix(basis);
  camera.position.copy(pe);
  camera.updateMatrixWorld(true);
  return d;
}

/** The three corners of an axis-aligned w × h rectangle centred on the origin of the z = 0 plane. */
export function rectCorners(w, h, out = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]) {
  out[0].set(-w / 2, -h / 2, 0);
  out[1].set(w / 2, -h / 2, 0);
  out[2].set(-w / 2, h / 2, 0);
  return out;
}
