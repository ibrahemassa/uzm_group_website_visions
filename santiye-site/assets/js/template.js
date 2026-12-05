/* Şantiye · the "standard": a deliberately generic real-estate template, drawn into a canvas on first paint so the
   opening can hold it for a breath and then knock it down (the canvas becomes the texture of the shards).
   No real brand, no real render: placeholder blocks, a cliché serif, three bland tiles, a HEMEN ARA button. */
(function () {
  var d = document.documentElement;
  if (!d.classList.contains("demo")) return;
  var cv = document.querySelector(".demo-tpl");
  if (!cv) return;

  function placeholder(g, x, y, w, h, tone) {
    g.fillStyle = tone || "#d5d8db";
    g.fillRect(x, y, w, h);
    g.strokeStyle = "rgba(0,0,0,0.07)";
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + h); g.moveTo(x + w, y); g.lineTo(x, y + h); g.stroke();
    // the usual little mountain-and-sun image icon
    var s = Math.min(w, h) * 0.12, cx = x + w / 2, cy = y + h / 2;
    g.fillStyle = "rgba(255,255,255,0.55)";
    g.beginPath(); g.moveTo(cx - s, cy + s * 0.6); g.lineTo(cx - s * 0.25, cy - s * 0.35); g.lineTo(cx + s * 0.2, cy + s * 0.15); g.lineTo(cx + s * 0.5, cy - s * 0.1); g.lineTo(cx + s, cy + s * 0.6); g.closePath(); g.fill();
    g.beginPath(); g.arc(cx + s * 0.45, cy - s * 0.55, s * 0.18, 0, Math.PI * 2); g.fill();
  }
  function icon(g, kind, cx, cy, r) {
    g.strokeStyle = "#2b4a6f"; g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    var s = r * 0.45;
    if (kind === 0) { g.moveTo(cx - s, cy + s * 0.2); g.lineTo(cx, cy - s * 0.8); g.lineTo(cx + s, cy + s * 0.2); g.moveTo(cx - s * 0.7, cy); g.lineTo(cx - s * 0.7, cy + s); g.lineTo(cx + s * 0.7, cy + s); g.lineTo(cx + s * 0.7, cy); }
    else if (kind === 1) { g.arc(cx, cy - s * 0.25, s * 0.55, Math.PI, 0); g.lineTo(cx, cy + s); g.closePath(); }
    else { g.moveTo(cx, cy - s); g.lineTo(cx + s * 0.8, cy - s * 0.6); g.lineTo(cx + s * 0.7, cy + s * 0.3); g.lineTo(cx, cy + s); g.lineTo(cx - s * 0.7, cy + s * 0.3); g.lineTo(cx - s * 0.8, cy - s * 0.6); g.closePath(); }
    g.stroke();
  }
  function button(g, x, y, w, h, label, fill, fs) {
    g.fillStyle = fill; g.fillRect(x, y, w, h);
    g.fillStyle = "#fff"; g.font = "bold " + fs + "px Arial, Helvetica, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(label, x + w / 2, y + h / 2 + 1);
  }
  function draw() {
    var W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
    var g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    var phone = W < 700;
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
    // top bar
    var bar = phone ? 58 : 76;
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, bar);
    g.fillStyle = "#eef0f2"; g.fillRect(0, bar - 1, W, 1);
    var px = phone ? 18 : 48;
    g.fillStyle = "#2b4a6f"; g.fillRect(px, bar / 2 - 13, 26, 26);
    g.fillStyle = "#fff"; g.beginPath(); g.moveTo(px + 5, bar / 2 + 3); g.lineTo(px + 13, bar / 2 - 6); g.lineTo(px + 21, bar / 2 + 3); g.fill();
    g.fillStyle = "#2b4a6f"; g.font = "bold " + (phone ? 15 : 17) + "px Arial, Helvetica, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle";
    g.fillText("KONUT PROJESİ", px + 36, bar / 2 + 1);
    if (phone) {
      g.fillStyle = "#333"; for (var i = 0; i < 3; i++) g.fillRect(W - px - 24, bar / 2 - 8 + i * 7, 24, 2.5);
    } else {
      g.font = "12px Arial, Helvetica, sans-serif"; g.fillStyle = "#444"; g.textAlign = "center";
      var items = ["ANASAYFA", "HAKKIMIZDA", "PROJELER", "GALERİ", "İLETİŞİM"], nx = W * 0.5 - 220;
      for (var k = 0; k < items.length; k++) g.fillText(items[k], nx + k * 110, bar / 2 + 1);
      g.textAlign = "right"; g.fillStyle = "#2b4a6f"; g.font = "bold 14px Arial, Helvetica, sans-serif";
      g.fillText("0 (212) 000 00 00", W - px - 150, bar / 2 + 1);
      button(g, W - px - 132, bar / 2 - 18, 132, 36, "HEMEN ARA", "#c62a2a", 13);
    }
    // the hero slider
    var hy = bar, hh = Math.round(H * (phone ? 0.5 : 0.56));
    placeholder(g, 0, hy, W, hh, "#c9cdd1");
    g.fillStyle = "rgba(20,30,45,0.28)"; g.fillRect(0, hy, W, hh);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#fff"; g.shadowColor = "rgba(0,0,0,0.35)"; g.shadowBlur = 12;
    g.font = "italic " + (phone ? 30 : 58) + "px Georgia, 'Times New Roman', serif";
    if (phone) { g.fillText("Lüks Yaşamın", W / 2, hy + hh * 0.36); g.fillText("Yeni Adresi", W / 2, hy + hh * 0.36 + 38); }
    else g.fillText("Lüks Yaşamın Yeni Adresi", W / 2, hy + hh * 0.42);
    g.font = (phone ? 14 : 19) + "px Arial, Helvetica, sans-serif";
    g.fillText("Hayalinizdeki eve bir adım uzaklıktasınız", W / 2, hy + hh * (phone ? 0.62 : 0.55));
    g.shadowBlur = 0;
    var bw = phone ? 150 : 170, bh = phone ? 42 : 48;
    if (phone) button(g, W / 2 - bw / 2, hy + hh * 0.72, bw, bh, "HEMEN ARA", "#c62a2a", 13);
    else { button(g, W / 2 - bw - 8, hy + hh * 0.66, bw, bh, "HEMEN ARA", "#c62a2a", 14); g.strokeStyle = "#fff"; g.lineWidth = 2; g.strokeRect(W / 2 + 8, hy + hh * 0.66, bw, bh); g.fillStyle = "#fff"; g.font = "bold 14px Arial, Helvetica, sans-serif"; g.fillText("DETAYLI BİLGİ", W / 2 + 8 + bw / 2, hy + hh * 0.66 + bh / 2 + 1); }
    // slider arrows and dots
    if (!phone) {
      g.fillStyle = "rgba(255,255,255,0.85)";
      [[40, "‹"], [W - 40, "›"]].forEach(function (a) { g.beginPath(); g.arc(a[0], hy + hh / 2, 22, 0, Math.PI * 2); g.fill(); g.fillStyle = "#333"; g.font = "28px Arial"; g.fillText(a[1], a[0], hy + hh / 2 - 2); g.fillStyle = "rgba(255,255,255,0.85)"; });
    }
    for (var j = 0; j < 3; j++) { g.fillStyle = j === 0 ? "#fff" : "rgba(255,255,255,0.45)"; g.beginPath(); g.arc(W / 2 - 22 + j * 22, hy + hh - 22, 5, 0, Math.PI * 2); g.fill(); }
    // three bland tiles
    var ty = hy + hh + (phone ? 22 : 36), cols = phone ? 1 : 3, gap = phone ? 0 : 28, tw = (W - px * 2 - gap * (cols - 1)) / cols, th = phone ? 150 : 190;
    var titles = ["Modern Mimari", "Merkezi Konum", "Güvenli Yaşam"];
    for (var t = 0; t < cols; t++) {
      var tx = px + t * (tw + gap);
      g.fillStyle = "#fafbfc"; g.fillRect(tx, ty, tw, th); g.strokeStyle = "#e6e9ec"; g.lineWidth = 1; g.strokeRect(tx + 0.5, ty + 0.5, tw - 1, th - 1);
      icon(g, t, tx + tw / 2, ty + 42, 24);
      g.fillStyle = "#2b2f33"; g.font = "bold 17px Arial, Helvetica, sans-serif"; g.fillText(titles[t], tx + tw / 2, ty + 92);
      g.fillStyle = "#8a9096"; g.font = "13px Arial, Helvetica, sans-serif";
      g.fillText("Lorem ipsum dolor sit amet, consectetur", tx + tw / 2, ty + 120); g.fillText("adipiscing elit, sed do eiusmod.", tx + tw / 2, ty + 140);
    }
    // more placeholder blocks below the fold line
    var gy = ty + th + 30, gw = (W - px * 2 - 28 * 2) / 3;
    for (var p = 0; p < (phone ? 1 : 3); p++) placeholder(g, phone ? px : px + p * (gw + 28), gy, phone ? W - px * 2 : gw, 220, "#dde0e3");
    // whatsapp-style floating bubble, the final cliché
    g.fillStyle = "#2f9e5b"; g.beginPath(); g.arc(W - (phone ? 36 : 52), H - (phone ? 36 : 52), phone ? 24 : 28, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#fff"; g.beginPath(); g.arc(W - (phone ? 36 : 52), H - (phone ? 36 : 52), phone ? 10 : 12, 0, Math.PI * 2); g.fill();
    cv.dataset.w = W; cv.dataset.h = H;
  }
  draw();
  var hint = document.querySelector(".demo-skip");
  if (hint && matchMedia("(pointer: coarse)").matches) hint.textContent = "Geçmek için dokunun";
  window.SY_TPL = { draw: draw };
})();
