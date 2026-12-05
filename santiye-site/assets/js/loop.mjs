/* Şantiye · the one frame loop. Subscribers return true while they still have work; the loop sleeps when nobody
   does and wakes on input (wheel, touch, keys, pointer, scroll, resize) or when a module asks. Hidden tabs never run. */
const subs = new Set();
let raf = 0, last = 0, until = 0;

function tick(t) {
  raf = 0;
  if (document.hidden) return;
  const dt = Math.min(0.064, last ? (t - last) / 1000 : 0.016);
  last = t;
  let busy = false;
  for (const f of subs) {
    try { if (f(t, dt)) busy = true; } catch (e) { console.error(e); subs.delete(f); }
  }
  if (busy || t < until) raf = requestAnimationFrame(tick);
  else last = 0;
}

/** Keep the loop running for at least `ms` more milliseconds. */
export function wake(ms = 700) {
  until = Math.max(until, performance.now() + ms);
  if (!raf && !document.hidden) raf = requestAnimationFrame(tick);
}

/** Subscribe `fn(now, dt)`; return true from it while it needs more frames. Returns an unsubscribe function. */
export function onFrame(fn) {
  subs.add(fn);
  wake();
  return () => subs.delete(fn);
}

const poke = () => wake(900);
for (const ev of ["wheel", "touchstart", "touchmove", "keydown", "pointermove", "pointerdown", "scroll", "resize"]) {
  addEventListener(ev, poke, { passive: true, capture: true });
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });
