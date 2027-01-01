/* global L */
const $ = (s, el = document) => el.querySelector(s);
const el = (tag, attrs = {}, html = "") => Object.assign(document.createElement(tag), attrs, html ? { innerHTML: html } : {});
const km = (v) => (v >= 100 ? Math.round(v) : v.toFixed(1)).toLocaleString("en");
const pct = (v) => `${Math.round(v * 100)}%`;
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const RGB = { water: [64, 160, 255], missed: [255, 122, 26], extra: [255, 214, 64] };   // on dark radar images, the same in both themes
const FLAG = { permanent: 1, photo: 2, radar: 4, cloud: 8, land: 16 };
let D;

/* ---------- maps ---------- */

/** A map layer drawn from probabilities and flags. paint(flood, before, flags) returns a colour or null. */
const Mask = L.ImageOverlay.extend({
  initialize(packed, bounds, options) {
    L.ImageOverlay.prototype.initialize.call(this, "", bounds, options);
    this.packed = packed;
    this.canvas = el("canvas", { width: packed.width, height: packed.height });
  },
  _initImage() {
    const c = (this._image = this.canvas);
    L.DomUtil.addClass(c, "leaflet-image-layer");
    if (this._zoomAnimated) L.DomUtil.addClass(c, "leaflet-zoom-animated");
    c.setAttribute("aria-hidden", "true");
  },
  draw(paint) {
    const { width: w, height: h, data } = this.packed, ctx = this.canvas.getContext("2d"), out = ctx.createImageData(w, h);
    const px = new Uint32Array(out.data.buffer), cache = new Map();
    for (let i = 0, j = 0; j < px.length; i += 4, j++) {
      const key = data[i] | (data[i + 1] << 8) | (data[i + 2] << 16);
      let c = cache.get(key);
      if (c === undefined) {
        const p = paint(data[i], data[i + 1], data[i + 2]);
        cache.set(key, (c = p ? ((p[3] ?? 225) << 24) | (p[2] << 16) | (p[1] << 8) | p[0] : 0));
      }
      px[j] = c;
    }
    ctx.putImageData(out, 0, 0);
    return this;
  },
});

async function image(src) {
  const im = new Image();
  im.src = src;
  await im.decode();
  return im;
}
async function pixels(src) {
  const im = await image(src), c = el("canvas", { width: im.naturalWidth, height: im.naturalHeight });
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(im, 0, 0);
  return x.getImageData(0, 0, c.width, c.height);
}

function baseMap(box, bounds, home) {
  const [w, s, e, n] = bounds, b = [[s, w], [n, e]];
  const map = L.map(box, { attributionControl: false, zoomSnap: 0, zoomDelta: 0.75, wheelPxPerZoomLevel: 90, maxZoom: 16, maxBounds: b, maxBoundsViscosity: 1, zoomControl: false });
  L.control.zoom({ position: "bottomright", zoomInText: "+", zoomOutText: "\u2212" }).addTo(map);
  L.control.scale({ imperial: false, position: "bottomleft", maxWidth: 90 }).addTo(map);
  const fit = () => {
    const size = map.getSize();
    if (!size.x || !size.y) return;
    const fill = map.getBoundsZoom(b, true);        // no empty edges
    map.setMinZoom(fill);
    // the part to show first, moved so that no edge of the image is inside the map
    const nw = map.project([n, w], fill), se = map.project([s, e], fill), c = map.project(home ?? L.latLngBounds(b).getCenter(), fill);
    const keep = (v, lo, hi, half) => (hi - lo <= 2 * half ? (lo + hi) / 2 : Math.min(Math.max(v, lo + half), hi - half));
    map.setView(map.unproject([keep(c.x, nw.x, se.x, size.x / 2), keep(c.y, nw.y, se.y, size.y / 2)], fill), fill, { animate: false });
  };
  // degree marks around the map, like a printed sheet
  const frame = box.parentElement;
  const ticks = () => {
    frame.querySelectorAll(".tick").forEach((t) => t.remove());
    const v = map.getBounds(), size = map.getSize(), r = box.getBoundingClientRect(), f = frame.getBoundingClientRect(), ox = r.left - f.left, oy = r.top - f.top;
    const step = (span, room) => [1, 2, 5, 10, 15, 30].map((m) => m / 60).find((d) => (room * d) / span > 78) ?? 1;
    const name = (d, pos, neg) => { const m = Math.round(Math.abs(d) * 60); return `${Math.floor(m / 60)}\u00b0${String(m % 60).padStart(2, "0")}\u2032 ${d < 0 ? neg : pos}`; };
    const sx = step(v.getEast() - v.getWest(), size.x), sy = step(v.getNorth() - v.getSouth(), size.y);
    for (let d = Math.ceil(v.getWest() / sx) * sx; d < v.getEast(); d += sx) { const x = map.latLngToContainerPoint([v.getNorth(), d]).x; if (x > 30 && x < size.x - 30) frame.append(el("span", { className: "tick x", textContent: name(d, "E", "W"), style: `left:${ox + x}px` })); }
    for (let d = Math.ceil(v.getSouth() / sy) * sy; d < v.getNorth(); d += sy) { const y = map.latLngToContainerPoint([d, v.getWest()]).y; if (y > 30 && y < size.y - 30) frame.append(el("span", { className: "tick y", textContent: name(d, "N", "S"), style: `top:${oy + y}px` })); }
  };
  map.on("move zoomend resize", ticks);
  let last = "";
  new ResizeObserver(() => {
    const size = `${box.clientWidth}x${box.clientHeight}`;
    if (!box.clientWidth || size === last) return;
    last = size;
    map.invalidateSize({ animate: false });
    fit();
    ticks();
  }).observe(box);
  return { map, b };
}

/** Two views of the same place with a divider that can be dragged or moved with the arrow keys. */
function swipeMap(box, bounds, home, views, label) {
  const { map, b } = baseMap(box, bounds, home);
  const panes = ["left", "right"].map((s) => { const p = map.createPane(s); p.style.zIndex = s === "left" ? 402 : 401; return p; });
  const layers = [[], []], tags = ["l", "r"].map((s) => box.parentElement.appendChild(el("div", { className: `side ${s}` })));
  const bar = box.appendChild(el("div", { className: "swipe" }, `<i></i><input type="range" min="0" max="100" step="0.5" value="50" aria-label="${label}">`));
  tags.forEach((t) => box.append(t));
  const input = $("input", bar), line = $("i", bar);
  L.DomEvent.disableClickPropagation(bar); L.DomEvent.disableScrollPropagation(input);
  const names = [];
  const clip = () => {
    const size = map.getSize(), thumb = 44, x = thumb / 2 + (input.value / 100) * (size.x - thumb);
    line.style.left = `${x}px`;
    const nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(size);
    panes[0].style.clip = `rect(${nw.y}px, ${nw.x + x}px, ${se.y}px, ${nw.x}px)`;
    panes[1].style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${nw.x + x}px)`;
    names.forEach((v, i) => (tags[i].textContent = size.x < 480 ? v.short : v.label));
    tags[0].hidden = x < 70; tags[1].hidden = size.x - x < 70;
    tags[0].style.maxWidth = `${Math.max(x - 16, 0)}px`; tags[1].style.maxWidth = `${Math.max(size.x - x - 16, 0)}px`;
  };
  input.addEventListener("input", clip);
  map.on("move zoomend resize viewreset", clip);
  return {
    show(side, name) {
      layers[side].forEach((l) => l.remove());
      const v = views[name], pane = side ? "right" : "left";
      layers[side] = [L.imageOverlay(v.image, b, { pane, alt: v.label }), ...(v.paint ? [new Mask(v.packed, b, { pane }).draw(v.paint)] : [])];
      layers[side].forEach((l) => l.addTo(map));
      names[side] = v;
      clip();
    },
  };
}

function legend(list, keys) {
  const all = { water: ["Water found", RGB.water], missed: ["Missed", RGB.missed], extra: ["Not in the photo map", RGB.extra], dark: ["Dark radar: smooth, often water", [20, 22, 21]] };
  list.replaceChildren(...keys.map((k) => el("li", {}, `<i style="background:rgb(${all[k][1]})"></i>${all[k][0]}`)));
}
function pickers(prefix, map, views, start, keys) {
  ["left", "right"].forEach((s, i) => {
    const pick = $(`#${prefix}-${s}`);
    pick.replaceChildren(...Object.entries(views).map(([k, v]) => el("option", { value: k, textContent: v.short })));
    pick.value = start[i];
    const go = () => { map.show(i, pick.value); legend($(`#${prefix}-legend`), [...new Set(["left", "right"].flatMap((q) => keys[$(`#${prefix}-${q}`).value] ?? []))]); };
    pick.addEventListener("change", go);
    go();
  });
}

/* ---------- pages ---------- */

const over = (cut) => (q) => q - 1 >= Math.round(cut * 20);       // q: probability in steps of 5%
const checkPaint = (cut) => { const wet = over(cut); return (q, _, f) => {
  if (!(f & FLAG.land)) return null;
  if (f & FLAG.cloud) return [120, 126, 124, 150];
  const a = wet(q), t = f & FLAG.photo;
  return a && t ? RGB.water : a ? RGB.extra : t ? RGB.missed : null;
}; };

const pages = {
  async aceh() {
    const S = D.sumatra.aceh, z = S.frozen, packed = await layersOf("aceh"), wet = over(S.cut);
    const radar = { image: "data/aceh-flood.webp", packed };
    const views = {
      photo: { short: "Photo, 29 Nov", label: "Photo from space, 29 Nov 2025", image: "data/aceh-photo.webp" },
      before: { short: "Radar, 4 Nov", label: "Radar, 4 Nov 2025", image: "data/aceh-before.webp" },
      flood: { short: "Radar, 28 Nov", label: "Radar, 28 Nov 2025", image: "data/aceh-flood.webp" },
      water: { ...radar, short: "Water, 28 Nov", label: "Water found on 28 Nov 2025", paint: (q, _, f) => (wet(q) && f & (FLAG.land | FLAG.permanent) ? RGB.water : null) },
      fresh: { ...radar, short: "New water", label: "New water since 4 Nov", paint: (q, p, f) => (f & FLAG.land && wet(q) && !wet(p) ? RGB.water : null) },
      check: { ...radar, short: "Check", label: "Model against UNOSAT photo map", paint: checkPaint(S.cut) },
    };
    $("#aceh-title").textContent = `The model found ${pct(z.photo.recall)} of the Aceh flood that experts mapped from a photo`;
    $("#aceh-text").innerHTML = `Tropical Cyclone Senyar flooded northern Sumatra in late November 2025. No image from Indonesia was used in training. Of the water the model marks, <b>${pct(z.photo.precision)}</b> is also in the photo map by UNOSAT. The agreement is <b>${z.photo.iou.toFixed(2)}</b>, against ${S.otsu.photo.iou.toFixed(2)} for Otsu, an older method.`;
    const cover = ["Farmland", "Grass", "Trees", "Buildings"].map((n) => S.cover.find((c) => c.name === n)).filter(Boolean);
    $("#aceh-cover").replaceChildren(el("div", { className: "bars" }, cover.map((c) => `<span>${c.name}</span><i style="width:${100 * c.recall}%"></i><b>${pct(c.recall)}</b>`).join("")));
    pickers("aceh", swipeMap($("#map-aceh"), S.bounds, [5.1, 97.36], views, "Move the divider between the two images"), views, ["photo", "water"], { before: ["dark"], flood: ["dark"], water: ["water"], fresh: ["water"], check: ["water", "missed", "extra"] });
  },

  async accuracy() {
    const draw = () => accuracy($("input[name=test]:checked").value);
    document.querySelectorAll("input[name=test]").forEach((i) => i.addEventListener("change", draw));
    new ResizeObserver(draw).observe($("#chart-accuracy"));
    draw();                                       // some hidden windows never report a size change
  },

  async cutoff() {
    const S = D.sumatra.aceh, packed = await layersOf("aceh"), { map, b } = baseMap($("#map-cutoff"), S.bounds, [5.1, 97.36]);
    L.imageOverlay("data/aceh-flood.webp", b, { alt: "Radar image of Aceh, 28 November 2025" }).addTo(map);
    const mask = new Mask(packed, b).addTo(map), input = $("#cut"), reset = $("#cut-reset"), chosen = Math.round(S.cut * 100);
    let wait;
    const show = () => {
      const c = input.value / 100, r = S.cuts.find((q) => Math.abs(q.cut - c) < 0.001).photo, all = r.both + r.missed + r.extra;
      $("#cut-value").textContent = `${input.value}%`;
      $("#cut-text").innerHTML = `Finds <b>${pct(r.recall)}</b> of the flood in the photo map. Of what it marks, <b>${pct(1 - r.precision)}</b> is not in that map.`;
      const parts = [["water", "Found", r.both], ["missed", "Missed", r.missed], ["extra", "Not in the photo map", r.extra]];
      $("#cut-bar").innerHTML = `<div class="stack">${parts.map(([k, , v]) => `<i style="width:${(100 * v) / all}%;background:rgb(${RGB[k]})"></i>`).join("")}</div><ul class="legend" style="margin-top:.5rem">${parts.map(([k, n, v]) => `<li><i style="background:rgb(${RGB[k]})"></i>${n} ${km(v)} km\u00b2</li>`).join("")}<li><i style="background:rgb(120 126 124)"></i>Cloud in the photo</li></ul>`;
      reset.disabled = +input.value === chosen;
      clearTimeout(wait);
      wait = setTimeout(() => mask.draw(checkPaint(c)), 30);
    };
    reset.textContent = `Back to the tested cut-off, ${chosen}%`;
    reset.addEventListener("click", () => { input.value = chosen; show(); input.focus(); });
    input.addEventListener("input", show);
    input.value = chosen;
    show();
  },

  async jambi() {
    const S = D.sumatra.batanghari, I = S.images, packed = await layersOf("batanghari"), wet = over(D.sumatra.settings.cut), late = I.newest.day > "2026-12-22";
    const day = (d) => new Date(new Date(`${d}T22:48Z`).getTime() + 7 * 36e5).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const short = (d) => day(d).replace(/ \d{4}$/, "");
    const views = {
      dry: { short: `Radar, ${short(I.dry.day)}`, label: `Radar, ${day(I.dry.day)}, dry season`, image: "data/batanghari-dry.webp" },
      early: { short: `Radar, ${short(I.early.day)}`, label: `Radar, ${day(I.early.day)}`, image: "data/batanghari-early.webp" },
      newest: { short: `Radar, ${short(I.newest.day)}`, label: `Radar, ${day(I.newest.day)}`, image: "data/batanghari-newest.webp" },
      water: { short: `Water, ${short(I.newest.day)}`, label: `Water found on ${day(I.newest.day)}`, image: "data/batanghari-newest.webp", packed, paint: (q) => (wet(q) ? RGB.water : null) },
      drywater: { short: `Water, ${short(I.dry.day)}`, label: `Water found on ${day(I.dry.day)}`, image: "data/batanghari-dry.webp", packed, paint: (_, p) => (wet(p) ? RGB.water : null) },
    };
    $("#jambi-title").textContent = late ? "The newest flood, not yet checked" : "The last look before the river rose";
    $("#jambi-text").innerHTML = `The model finds <b>${km(I.newest.water)} km\u00b2</b> of water on ${day(I.newest.day)}, against ${km(I.dry.water)} km\u00b2 in the dry season. ${late ? "" : "The Batang Hari flood was reported from 23 December and had reached 29 villages by the 29th, so this image does not show it."}`;
    $("#jambi-note").textContent = late ? "No reference map was found for this flood. Read this page as an example, not as a tested result." : "The satellite follows this path every 12 days, so the first images of the flood were due on 1 and 3 January 2027. No reference map was found, so this page is an example, not a tested result.";
    pickers("jambi", swipeMap($("#map-jambi"), S.bounds, [-1.72, 103.2], views, "Move the divider between the two images"), views, ["drywater", "water"], { dry: ["dark"], early: ["dark"], newest: ["dark"], water: ["water"], drywater: ["water"] });
  },

  async package() {
    const s = D.model.speed, r = s.results, times = Math.round(r.SciPy.seconds / r["floodmask (Rust)"].seconds);
    $("#speed-title").textContent = `The speckle filter runs ${times} times faster than SciPy`;
    $("#speed-text").textContent = `Numba is about as fast. The gain of Rust is a ready-built package: no compiler and no warm-up for the user.`;
    new ResizeObserver(() => speed(s)).observe($("#chart-speed"));
    speed(s);
    $("#copy").addEventListener("click", async (e) => {
      try { await navigator.clipboard.writeText($("#snippet").textContent); e.target.textContent = "Copied"; }
      catch { getSelection().selectAllChildren($("#snippet")); e.target.textContent = "Selected, press Ctrl+C"; }
      setTimeout(() => (e.target.textContent = "Copy code"), 2500);
    });
  },

  async limits() {
    const m = D.model, a = D.sumatra.aceh, list = $(".lists");
    $("#how").innerHTML = [
      `U-Net network, average of ${m.seeds} trainings, on ${m.train_chips} hand-labelled radar images from ${m.train_floods} floods outside Indonesia`,
      `Settings chosen from ${m.trials} trials, scored only on floods left out of training`,
      `Final test opened once, after every setting was fixed`,
      `Areas are measured on 10 m pixels. The maps here are drawn at 20 m`,
    ].map((t) => `<li>${t}</li>`).join("");
    $("#limits-text").innerHTML = `A score of 1 is perfect. On floods it had not seen, the model scores <b>${m.unseen.table[0][1].toFixed(2)}</b> per image. In Aceh it agreed with the UNOSAT photo map at <b>${a.frozen.photo.iou.toFixed(2)}</b>. Two UNOSAT maps of that flood agree with each other at <b>${a.yardstick.iou.toFixed(2)}</b>. A second check in Aceh, on new water only, was weaker: ${a.frozen.radar.iou.toFixed(2)}, and Otsu did better with ${a.otsu.radar.iou.toFixed(2)}.`;
    const set = () => (list.dataset.show = $("input[name=list]:checked").value);
    document.querySelectorAll("input[name=list]").forEach((i) => i.addEventListener("change", set));
    set();
  },
};

/* ---------- charts ---------- */

const NS = "http://www.w3.org/2000/svg";
function canvas(box, label) {
  const w = box.clientWidth, h = box.clientHeight, s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", `0 0 ${w} ${h}`); s.setAttribute("role", "img"); s.setAttribute("aria-label", label);
  box.replaceChildren(s);
  return { w, h, s, add: (html) => s.insertAdjacentHTML("beforeend", html) };
}

function accuracy(which) {
  const box = $("#chart-accuracy"), m = D.model, unseen = which === "unseen";
  if (!box.clientWidth) return;
  const rows = unseen ? [...m.unseen.per_flood].sort((a, b) => b.unet - a.unet).map((r) => ({ name: r.event.replace("-", " "), n: r.chips, a: r.logistic, b: r.unet }))
    : m.test.groups.map((g) => ({ name: g.name, n: g.chips, a: g.logistic, b: g.unet, lo: g.low, hi: g.high }));
  const { w, h, add } = canvas(box, unseen ? "Score per flood that was left out of training, logistic regression against U-Net" : "Score on the final test, logistic regression against U-Net");
  const small = w < 560, left = small ? 92 : 150, right = small ? 18 : 40, top = small ? 62 : 84, bottom = small ? 30 : 46, x = (v) => left + v * (w - left - right), gap = (h - top - bottom) / rows.length, fs = small ? 12.5 : 15, A = css("--base"), B = css("--teal");
  add(`<text x="${small ? 12 : 24}" y="${small ? 22 : 32}" font-size="${small ? 13.5 : 17}" font-weight="700">${unseen ? "Agreement with hand-drawn maps, per flood" : "Agreement with hand-drawn maps, final test"}</text>`);
  const ky = small ? 42 : 58, kx = small ? 12 : 24;
  add(`<circle cx="${kx + 6}" cy="${ky - 4}" r="6" fill="${B}"/><text class="soft" x="${kx + 18}" y="${ky + 1}" font-size="${fs}">U-Net</text><circle cx="${kx + 86}" cy="${ky - 4}" r="5" fill="none" stroke="${A}" stroke-width="2.5"/><text class="soft" x="${kx + 98}" y="${ky + 1}" font-size="${fs}">Logistic regression</text>`);
  for (const v of [0, 0.25, 0.5, 0.75, 1]) add(`<line x1="${x(v)}" x2="${x(v)}" y1="${top}" y2="${h - bottom}" stroke="${css("--line")}"/><text class="soft" x="${x(v)}" y="${h - bottom + (small ? 16 : 22)}" font-size="${small ? 11 : 13}" text-anchor="${v === 1 ? "end" : "middle"}">${v === 0 ? "0" : v === 1 ? (small ? "1" : "1, perfect") : v}</text>`);
  rows.forEach((r, i) => {
    const y = top + gap * (i + 0.5);
    add(`<text x="${left - 12}" y="${y + 5}" text-anchor="end" font-size="${fs}" font-weight="600">${r.name}</text>`);
    if (r.lo !== undefined) add(`<line x1="${x(r.lo)}" x2="${x(r.hi)}" y1="${y}" y2="${y}" stroke="${B}" stroke-opacity=".35" stroke-width="10"/>`);
    else add(`<line x1="${x(r.a)}" x2="${x(r.b)}" y1="${y}" y2="${y}" stroke="${r.b >= r.a ? B : css("--missed")}" stroke-width="3"/>`);
    add(`<circle cx="${x(r.a)}" cy="${y}" r="${small ? 5 : 6}" fill="${css("--paper")}" stroke="${A}" stroke-width="2.5"/><circle cx="${x(r.b)}" cy="${y}" r="${small ? 6 : 8}" fill="${B}"/><title>${r.name}: U-Net ${r.b.toFixed(2)}, logistic regression ${r.a.toFixed(2)}, ${r.n} images</title>`);
    const hi = Math.max(r.a, r.b, r.hi ?? 0);
    add(`<text x="${x(hi) + 14}" y="${y + 5}" font-size="${fs}" font-weight="700">${r.b.toFixed(2)}</text>`);
  });
  const [gain, low, high] = m.difference[unseen ? "unseen" : "test"].map((v) => v.toFixed(2)), t = m.test, wins = m.unseen.per_flood.filter((r) => r.unet > r.logistic).length;
  const interval = `<b>+${gain}</b> on average, 95% interval +${low} to +${high}`;
  $("#acc-title").textContent = unseen ? `Better than the simple model on ${wins} of ${rows.length} floods it had not seen` : "Ahead on the final test, level with Otsu on Bolivia";
  $("#acc-text").innerHTML = unseen ? `Each flood was left out of training once. A score of 1 means the same map as the one drawn by hand. The gain is ${interval}.`
    : `Opened once, after every setting was fixed. On the test images the gain is ${interval}. On Bolivia an older method, Otsu, scores ${t.bolivia[2][1].toFixed(2)}, and ${t.groups[1].chips} images are too few to say which is better.`;
  const cells = (unseen ? m.unseen.table : t.table).map((r) => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map((v) => `<td>${v.toFixed(2)}</td>`).join("")}</tr>`).join("");
  $("#acc-table").innerHTML = `<thead><tr><th></th><th scope="col">Per image</th><th scope="col">All pixels</th><th scope="col">Correct marks</th><th scope="col">Flood found</th></tr></thead><tbody>${cells}</tbody>`;
}

function speed(s) {
  const box = $("#chart-speed");
  if (!box.clientWidth) return;
  const { w, h, add } = canvas(box, "Seconds to filter one large radar image"), small = w < 560, pad = small ? 14 : 24;
  const rows = Object.entries(s.results).map(([k, v]) => [k, v.seconds]), max = Math.max(...rows.map((r) => r[1])), left = small ? 118 : 170, top = small ? 34 : 64, gap = Math.min((h - top - (small ? 22 : 40)) / rows.length, 84);
  add(`<text x="${pad}" y="${small ? 20 : 36}" font-size="${small ? 13.5 : 17}" font-weight="700">Seconds to filter one image of 8192 \u00d7 8192 pixels</text>`);
  rows.forEach(([k, v], i) => {
    const y = top + gap * i, bh = Math.max(Math.min(gap * 0.6, 40), 2), bw = Math.max((v / max) * (w - left - 80), 3), me = k.startsWith("floodmask");
    add(`<text x="${left - 12}" y="${y + bh / 2 + 5}" text-anchor="end" font-size="${small ? 12 : 15}" font-weight="600">${k}</text><rect x="${left}" y="${y}" width="${bw}" height="${bh}" fill="${me ? css("--teal") : css("--base")}"/><text x="${left + bw + 10}" y="${y + bh / 2 + 5}" font-size="${small ? 13 : 16}" font-weight="700">${v.toFixed(2)}</text>`);
  });
  add(`<text class="soft" x="${pad}" y="${h - (small ? 8 : 16)}" font-size="${small ? 11 : 13}">Lee filter, 7 \u00d7 7 window, ${s.cores} processor cores, best of several runs</text>`);
}

/* ---------- start ---------- */

const packs = {}, layersOf = (site) => (packs[site] ??= pixels(`data/${site}-layers.webp`));
const tabs = [...document.querySelectorAll("[role=tab]")], done = {}, status = $("#status");
const waiting = (text) => { status.hidden = !text; if (text) status.textContent = text; };

async function open(id, focus) {
  if (!pages[id]) id = "aceh";
  for (const t of tabs) {
    const on = t.getAttribute("aria-controls") === id;
    t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1;
    $(`#${t.getAttribute("aria-controls")}`).hidden = !on;
    if (on && focus) t.focus();
  }
  if (location.hash.slice(1) !== id) history.replaceState(null, "", `#${id}`);
  if (done[id]) return;
  try { waiting("Loading the maps"); await pages[id](); done[id] = true; waiting(""); }
  catch (e) { failed(e, () => open(id)); }
}
function failed(e, again) {
  console.error(e);
  status.hidden = false;
  status.replaceChildren(el("p", { textContent: "The map files could not be loaded. Check the connection. When you run this on your own computer, start a local server, because opening the file directly does not work." }));
  const b = el("button", { type: "button", textContent: "Try again" });
  b.addEventListener("click", again);
  status.append(b);
}
tabs.forEach((t, i) => {
  t.addEventListener("click", () => open(t.getAttribute("aria-controls")));
  t.addEventListener("keydown", (e) => {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    open(tabs[(to + tabs.length) % tabs.length].getAttribute("aria-controls"), true);
  });
});
addEventListener("hashchange", () => D && open(location.hash.slice(1)));

const theme = $("#theme"), dark = () => (document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";
const paintTheme = () => { document.documentElement.dataset.theme = dark() ? "dark" : "light"; theme.textContent = dark() ? "Light" : "Dark"; theme.setAttribute("aria-label", `Switch to the ${dark() ? "light" : "dark"} theme`); };
theme.addEventListener("click", () => {
  document.documentElement.dataset.theme = dark() ? "light" : "dark";
  try { localStorage.setItem("floodmask-theme", document.documentElement.dataset.theme); } catch { /* storage is off */ }
  paintTheme();
  if (done.accuracy) accuracy($("input[name=test]:checked").value);
  if (done.package) speed(D.model.speed);
});
paintTheme();

async function start() {
  try {
    const json = async (f) => { const r = await fetch(f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); };
    const [sumatra, model] = await Promise.all([json("data/sumatra.json"), json("data/model.json")]);
    D = { sumatra, model };
  } catch (e) { return failed(e, () => { waiting("Loading the maps"); start(); }); }
  open(location.hash.slice(1));
}
start();
