/* Sales map: Başakşehir's mahalleler shaded by how many homes changed hands in the chosen year. MapLibre GL (the copy in
   concepts/assets/vendor) over OpenFreeMap tiles, recoloured to the house palette. It loads only when the Harita tab is
   opened; without WebGL or the tile service, the table in the Sıralama tab carries the same numbers. */

const SCALE = ["#1b211d", "#4a4a3a", "#8f8460", "#c9b98e", "#f6e7bd"];
const TR = {
  "CooperativeGesturesHandler.WindowsHelpText": "Haritayı yakınlaştırmak için Ctrl tuşuna basılı tutarak kaydırın",
  "CooperativeGesturesHandler.MacHelpText": "Haritayı yakınlaştırmak için ⌘ tuşuna basılı tutarak kaydırın",
  "CooperativeGesturesHandler.MobileHelpText": "Haritayı hareket ettirmek için iki parmağınızı kullanın",
  "NavigationControl.ZoomIn": "Yakınlaştır",
  "NavigationControl.ZoomOut": "Uzaklaştır",
  "AttributionControl.ToggleAttribution": "Harita kaynakları",
};
const fmt = new Intl.NumberFormat("tr-TR");

function restyle(style) {
  for (const l of style.layers) {
    const id = l.id;
    l.paint = l.paint || {};
    if (l.type === "background") l.paint["background-color"] = "#0b0e0c";
    else if (id === "water") l.paint["fill-color"] = "#060807";
    else if (id === "waterway") l.paint["line-color"] = "#0f1512";
    else if (/park|landcover|landuse/.test(id) && l.type === "fill") { l.paint["fill-color"] = "#0e120f"; l.paint["fill-opacity"] = 1; }
    else if (id === "building") l.layout = { ...(l.layout || {}), visibility: "none" };
    else if (/aeroway/.test(id)) { if (l.type === "line") l.paint["line-color"] = "#1c211d"; else l.paint["fill-color"] = "#141915"; }
    else if (l.type === "line" && /casing/.test(id)) l.paint["line-color"] = "#0b0e0c";
    else if (l.type === "line" && /motorway/.test(id)) l.paint["line-color"] = "#5a5444";
    else if (l.type === "line" && /highway/.test(id)) l.paint["line-color"] = "#232823";
    else if (l.type === "line" && /railway|boundary/.test(id)) l.paint["line-color"] = "#2b302c";
    else if (l.type === "fill" && /road_area/.test(id)) l.paint["fill-color"] = "#1b201c";
    else if (l.type === "symbol") {
      if (/shield|poi/.test(id)) { l.layout = { ...(l.layout || {}), visibility: "none" }; continue; }
      l.paint["text-color"] = "#5f5b52";
      l.paint["text-halo-color"] = "#0b0e0c";
      l.paint["text-halo-width"] = 1.2;
    }
  }
  return style;
}

function bbox(fc) {
  let w = 180, s = 90, e = -180, n = -90;
  const walk = (c) => (typeof c[0] === "number" ? ((w = Math.min(w, c[0])), (e = Math.max(e, c[0])), (s = Math.min(s, c[1])), (n = Math.max(n, c[1]))) : c.forEach(walk));
  fc.features.forEach((f) => walk(f.geometry.coordinates));
  return [[w, s], [e, n]];
}

/* Five quantile-free steps from 0 to the year's maximum: the darkest band is "few", the lightest "the most". */
function fillFor(year, max) {
  const k = "y" + year;
  return ["interpolate", ["linear"], ["coalesce", ["get", k], 0], 0, SCALE[0], max * 0.25, SCALE[1], max * 0.5, SCALE[2], max * 0.75, SCALE[3], max, SCALE[4]];
}

async function start(box) {
  const vendor = new URL(box.dataset.vendor, location.href).href;
  const [ml, style, fc] = await Promise.all([
    import(vendor + "maplibre-gl.mjs"),
    fetch("https://tiles.openfreemap.org/styles/positron").then((r) => { if (!r.ok) throw new Error("style " + r.status); return r.json(); }),
    fetch(box.dataset.map).then((r) => { if (!r.ok) throw new Error("data " + r.status); return r.json(); }),
  ]);
  ml.setWorkerUrl(vendor + "maplibre-gl-worker.mjs");
  restyle(style);
  const maxOf = (y) => Math.max(1, ...fc.features.map((f) => f.properties["y" + y] || 0));
  let year = box.dataset.year;

  style.sources.mah = { type: "geojson", data: fc, promoteId: "name" };
  style.layers.push(
    { id: "mah-fill", type: "fill", source: "mah", paint: { "fill-color": fillFor(year, maxOf(year)), "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.92, 0.72] } },
    { id: "mah-line", type: "line", source: "mah", paint: { "line-color": "#c9b98e", "line-opacity": 0.45, "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 2, 0.8] } },
    { id: "mah-label", type: "symbol", source: "mah", layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 11.5, "text-letter-spacing": 0.04 }, paint: { "text-color": "#ece6d8", "text-halo-color": "#0b0e0c", "text-halo-width": 1.4 } },
  );

  box.textContent = "";
  const map = new ml.Map({ container: box, style, bounds: bbox(fc), fitBoundsOptions: { padding: 36 }, cooperativeGestures: true, attributionControl: { compact: true, customAttribution: "TKGM" }, locale: TR });
  map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");

  if (fc.levan && fc.levan.lng) {
    const pin = document.createElement("div");
    pin.className = "map-pin";
    pin.innerHTML = '<span aria-hidden="true"></span><b>Levan Bahçeşehir</b>';
    new ml.Marker({ element: pin, anchor: "bottom" }).setLngLat([fc.levan.lng, fc.levan.lat]).addTo(map);
  }

  const pop = new ml.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
  let hovered = null;
  const tip = (f) => {
    const p = f.properties, i = fc.years.indexOf(+year), prev = i > 0 ? p["y" + fc.years[i - 1]] : null, cur = p["y" + year];
    const ch = prev ? ((cur / prev - 1) * 100) : null;
    return `<strong style="display:block;font:400 1.05rem/1.2 var(--serif);color:var(--fg)">${p.name}</strong>`
      + `<span style="font:400 12.5px/1.6 var(--sans);color:var(--fg2)">${year}: <b style="color:var(--fg)">${fmt.format(cur || 0)}</b> adet`
      + (ch === null ? "" : ` · ${ch >= 0 ? "+" : "−"}%${Math.abs(ch).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`) + "</span>";
  };
  map.on("mousemove", "mah-fill", (e) => {
    const f = e.features[0];
    if (hovered !== null && hovered !== f.id) map.setFeatureState({ source: "mah", id: hovered }, { hover: false });
    hovered = f.id;
    map.setFeatureState({ source: "mah", id: hovered }, { hover: true });
    map.getCanvas().style.cursor = "pointer";
    pop.setLngLat(e.lngLat).setHTML(tip(f)).addTo(map);
  });
  map.on("mouseleave", "mah-fill", () => {
    if (hovered !== null) map.setFeatureState({ source: "mah", id: hovered }, { hover: false });
    hovered = null;
    map.getCanvas().style.cursor = "";
    pop.remove();
  });

  document.querySelectorAll("[data-map-years] [data-year]").forEach((b, _, all) => {
    b.addEventListener("click", () => {
      year = b.dataset.year;
      all.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      if (map.isStyleLoaded()) map.setPaintProperty("mah-fill", "fill-color", fillFor(year, maxOf(year)));
      pop.remove();
    });
  });
  /* The map is built inside a hidden tab panel the first time; size it once it is visible. */
  new ResizeObserver(() => map.resize()).observe(box);
}

function init() {
  const box = document.querySelector("[data-map]");
  if (!box) return;
  const panel = box.closest("[role=tabpanel]");
  let begun = false;
  const go = () => {
    if (begun || (panel && panel.hidden)) return;
    begun = true;
    start(box).catch((err) => {
      box.innerHTML = '<p class="empty">Harita şu an yüklenemedi. Aynı rakamlar <a class="link-u" href="#t-rank">Sıralama</a> sekmesindeki tabloda.</p>';
      console.warn("Satış haritası yüklenemedi.", err);
    });
  };
  if (panel) new MutationObserver(go).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  go();
}

init();
