/* Zarafet · motion, declared in the markup. Slow, quiet and never in the way:
     data-reveal="lines"   a heading's lines rise out of a mask when it arrives (words stay whole for screen readers)
     data-reveal="img"     a picture is uncovered from the top and settles from a slight zoom
     data-reveal="fade"    a block rises a little and fades in;  data-reveal="rule"  a hairline draws itself
     data-parallax="0.08"  a picture drifts inside its frame (amount = share of its height)
     data-count            a number counts up to the value written in it (Turkish or English grouping kept)
     data-homes            the home index: the picture beside it follows the row you point at or focus
     data-day              the pinned day: film stills cross-fade from morning to night as the page scrolls
   Smooth scrolling (Lenis) on mouse-and-trackpad screens only. Under reduced motion none of this runs (the head script
   never adds html.moving), and nothing here is needed to read or use the page. */
import Lenis from "../vendor/lenis/lenis.mjs";

const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
window.ZF = window.ZF || {};
window.ZF.motion = true;

if (reduced) {
  root.classList.remove("moving");
  root.classList.add("still");
} else {
  root.classList.add("moving");

  /* ── Smooth scroll ── */
  let lenis = null;
  if (fine) {
    lenis = new Lenis({ lerp: 0.1, smoothWheel: true, prevent: (n) => !!(n.closest && n.closest("dialog, .rail, [data-lenis-prevent]")) });
    window.ZF.lenis = lenis;
    // dialogs hold the page still behind them
    new MutationObserver(() => { if (document.querySelector("dialog[open]")) lenis.stop(); else lenis.start(); })
      .observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
    document.addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest('a[href^="#"]');
      if (!a || e.defaultPrevented || a.getAttribute("href").length < 2) return;
      const el = document.getElementById(decodeURIComponent(a.getAttribute("href").slice(1)));
      if (!el) return;
      e.preventDefault();
      lenis.scrollTo(el, { offset: el.matches("section, [data-anchor-flush]") ? 0 : -(parseFloat(getComputedStyle(root).scrollPaddingTop) || 96), duration: 1.6 });
      history.replaceState(null, "", a.getAttribute("href"));
    });
  }

  /* ── One frame loop for everything scroll-linked ── */
  const fns = [];
  const frame = (t) => { if (lenis) lenis.raf(t); for (const f of fns) f(t); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  window.ZF.onFrame = (f) => fns.push(f);

  /* ── Lines: wrap words, group them by line, put each line in a mask ── */
  const splitLines = (el) => {
    if (!el._words) {
      const words = [];
      const walk = (node) => {
        for (const n of [...node.childNodes]) {
          if (n.nodeType === 3) {
            const frag = document.createDocumentFragment();
            n.textContent.split(/(\s+)/).forEach((p) => {
              if (!p) return;
              if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(" ")); return; }
              const w = document.createElement("span");
              w.className = "wd";
              const i = document.createElement("span");
              i.className = "wi";
              i.textContent = p;
              w.appendChild(i);
              words.push(w);
              frag.appendChild(w);
            });
            n.replaceWith(frag);
          } else if (n.nodeType === 1 && n.tagName !== "BR") walk(n);
        }
      };
      walk(el);
      el._words = words;
    }
    let top = null, line = -1;
    el._words.forEach((w) => {
      const t = w.offsetTop;
      if (top === null || t > top + 4) { line++; top = t; }
      w.style.setProperty("--ln", line);
    });
    el.classList.add("split");
  };
  const lineEls = $$('[data-reveal="lines"]');
  const relayout = () => lineEls.forEach(splitLines);
  let rt = 0;
  addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(relayout, 150); });

  /* ── Arrivals (after the fonts, so lines are measured in the real face) ── */
  const io = new IntersectionObserver((es) => {
    es.forEach((e) => {
      if (!e.isIntersecting) return;
      const el = e.target;
      el.classList.add("on");
      if (el.hasAttribute("data-count")) count(el);
      io.unobserve(el);
    });
  }, { rootMargin: "0px 0px -8% 0px" });
  const fontsReady = document.fonts ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]) : Promise.resolve();
  fontsReady.then(() => {
    relayout();
    requestAnimationFrame(() => $$("[data-reveal], [data-count]").forEach((el) => io.observe(el)));
  });

  /* ── Counting up, keeping the page's own digit grouping ── */
  function count(el) {
    const txt = el.textContent.trim();
    const trFmt = /\.\d{3}(\D|$)/.test(txt) || /,\d{1,2}$/.test(txt);
    const val = parseFloat(trFmt ? txt.replace(/\./g, "").replace(",", ".") : txt.replace(/,/g, ""));
    if (!isFinite(val)) return;
    const fmt = new Intl.NumberFormat(trFmt || root.lang.startsWith("tr") ? "tr-TR" : "en", { maximumFractionDigits: 0 });
    el.style.display = "inline-block";
    el.style.minWidth = el.getBoundingClientRect().width + "px";
    const t0 = performance.now(), dur = 2000;
    const run = (t) => {
      const k = clamp((t - t0) / dur), e = 1 - Math.pow(1 - k, 4);
      el.textContent = fmt.format(Math.round(val * e));
      if (k < 1) requestAnimationFrame(run); else { el.textContent = txt; el.style.minWidth = ""; }
    };
    requestAnimationFrame(run);
  }

  /* ── Parallax and the hero: positions from the viewport, written as CSS variables ── */
  const par = $$("[data-parallax]").map((el) => ({ el, k: +el.dataset.parallax || 0.08 }));
  const vis = new IntersectionObserver((es) => es.forEach((e) => { e.target._vis = e.isIntersecting; }), { rootMargin: "15% 0px" });
  par.forEach((p) => vis.observe(p.el));
  const heroMedia = document.querySelector("[data-hero-media]");
  fns.push(() => {
    const vh = innerHeight;
    for (const p of par) {
      if (!p.el._vis) continue;
      const r = p.el.getBoundingClientRect();
      const c = (r.top + r.height / 2 - vh / 2) / (vh / 2 + r.height / 2); // −1 … 1 across the screen
      p.el.style.setProperty("--py", (c * p.k * -100).toFixed(2) + "%");
    }
    if (heroMedia && scrollY < vh * 1.2) heroMedia.style.setProperty("--hy", (scrollY * 0.28).toFixed(1) + "px");
  });

  /* ── The home index: point at (or focus) a row and the picture beside it changes ── */
  $$("[data-homes]").forEach((box) => {
    const rows = $$(".home", box), shots = $$(".homes-shot", box);
    const set = (i) => {
      rows.forEach((r, j) => r.classList.toggle("on", i === j));
      shots.forEach((s, j) => s.classList.toggle("on", i === j));
    };
    rows.forEach((r, i) => {
      r.addEventListener("pointerenter", () => { if (fine) set(i); });
      r.addEventListener("focusin", () => set(i));
    });
  });

  /* ── The day: the page holds while six stills cross-fade from morning to night ── */
  $$("[data-day]").forEach((sec) => {
    const shots = $$(".day-shot", sec), steps = $$(".day-step", sec), ticks = $$(".day-bar i", sec);
    const n = shots.length, w = 0.22;
    let last = -1;
    sec._vis = false;
    vis.observe(sec);
    fns.push(() => {
      if (!sec._vis) return;
      const r = sec.getBoundingClientRect();
      const p = clamp(-r.top / Math.max(1, r.height - innerHeight));
      const x = p * n;
      shots.forEach((s, j) => {
        const o = j === 0 ? 1 : clamp((x - j) / w + 0.5);
        s.style.setProperty("--o", o.toFixed(3));
        s.style.setProperty("--z", clamp((x - j + 0.5) / 1.5).toFixed(3));
      });
      sec.style.setProperty("--dp", p.toFixed(4));
      const i = Math.min(n - 1, Math.floor(x));
      if (i !== last) {
        last = i;
        steps.forEach((s, j) => s.classList.toggle("on", j === i));
        ticks.forEach((t, j) => t.classList.toggle("on", j <= i));
      }
    });
  });
}
