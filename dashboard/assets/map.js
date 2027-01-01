/* The map of Indonesia: pick a place, see where Copernicus reports flood, and map the newest radar image here in the browser. */
/* global L */
import { $, css, el, km, pct, ticksOn } from "./shared.js";
import { utm, onMap } from "./geo.js";

const DAY = 864e5, WMS = "https://geoserver.gfm.eodc.eu/geoserver/gfm/wms", HOME = [[-11.2, 94.7], [6.3, 141.2]];
const LIGHT = { flood: [22, 98, 232], normal: [116, 182, 226], other: [226, 84, 0] }, DARK = { flood: [66, 150, 255], normal: [150, 205, 240], other: [255, 138, 74] }, INK = {};   // blue always means water
const setInk = () => Object.assign(INK, document.documentElement.dataset.theme === "dark" ? DARK : LIGHT); setInk();
const iso = (t) => new Date(t).toISOString().slice(0, 10), esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, "");
const LEVEL = { 2: "Province", 5: "Regency or city", 8: "District" };
const date = (d, year = true) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year && { year: "numeric" }), timeZone: "UTC" });
const near = (d) => Date.now() - Date.parse(d) < 60 * DAY, range = (a, b) => `${date(a, !near(a) && a.slice(0, 4) !== b.slice(0, 4))} to ${date(b, !near(b))}`;
/** Clock time of the place: western, central or eastern Indonesia. */
const hours = (code, p = +code.slice(0, 2)) => (p > 80 ? 9 : (p > 50 && p < 54) || (p > 62 && p < 77) ? 8 : 7), there = (t, code) => iso(t + hours(code) * 36e5);
function local(t, code) {
  const h = hours(code), d = new Date(t + h * 36e5);
  return `${date(d)}, ${d.toISOString().slice(11, 16)} ${{ 7: "WIB", 8: "WITA", 9: "WIT" }[h]}`;
}
const ago = (t) => { const d = Math.floor((Date.now() - t) / DAY); return d < 1 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };

/* ---------- places ---------- */
const shape = (polys) => polys.map((q) => q.map((r) => { const o = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; o.push([y / 1e4, x / 1e4]); } return o; }));
const json = async (f) => { const r = await fetch(f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); };
const within = (shp, lat, lon) => shp.some((q) => q.reduce((c, r) => { for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][0] > lat !== r[j][0] > lat && lon < ((r[j][1] - r[i][1]) * (lat - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; return c; }, false));
/** A grid of points inside a place, to ask how much of it an image covers. */
function sample([w, s, e, n], shp, k = 12) {
  const out = []; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { const x = w + ((i + 0.5) / k) * (e - w), y = s + ((j + 0.5) / k) * (n - s); if (within(shp, y, x)) out.push([x, y]); }
  return out.length ? out : [[(w + e) / 2, (s + n) / 2]];
}
/** Draws a place on a canvas; project turns [lat, lon] into canvas pixels. */
function trace(ctx, shp, project) { ctx.beginPath(); for (const q of shp) for (const r of q) { r.forEach((c, i) => ctx[i ? "lineTo" : "moveTo"](...project(c))); ctx.closePath(); } }

/* ---------- Copernicus ---------- */
const wms = (layer, time, box, w, h, srs = "EPSG:4326") => `${WMS}?${new URLSearchParams({ service: "WMS", version: "1.1.1", request: "GetMap", layers: layer, styles: "", srs, bbox: box.join(","), width: w, height: h, format: "image/png", transparent: "true", time })}`;
async function picture(url, signal) {
  const r = await fetch(url, { signal }), type = r.headers.get("content-type") ?? "";
  if (!r.ok || !type.startsWith("image")) throw new Error("Copernicus did not answer");
  return createImageBitmap(await r.blob());
}
/** Every tile in one colour, whatever style the server uses. */
const Tiles = L.GridLayer.extend({
  initialize(layer, time, color, o) { L.GridLayer.prototype.initialize.call(this, o); Object.assign(this, { layer, time, color }); },
  createTile(c, done) {
    const s = this.getTileSize().x, t = el("canvas", { width: s, height: s }), b = this._tileCoordsToBounds(c), P = (p) => L.CRS.EPSG3857.project(p), a = P(b.getSouthWest()), d = P(b.getNorthEast());
    picture(wms(this.layer, this.time, [a.x, a.y, d.x, d.y], s, s, "EPSG:3857")).then((im) => { const x = t.getContext("2d"); x.drawImage(im, 0, 0); x.globalCompositeOperation = "source-in"; x.fillStyle = `rgb(${this.color})`; x.fillRect(0, 0, s, s); done(null, t); }, (e) => done(e, t));
    return t;
  },
});
/** Square kilometres of a Copernicus layer inside a place. */
async function measure(layer, time, [w, s, e, n], shp, signal) {
  const W = Math.round(Math.min(1400, Math.max(300, ((e - w) * 111320) / 20))), H = Math.max(1, Math.round((W * (n - s)) / (e - w))), c = el("canvas", { width: W, height: H }), x = c.getContext("2d", { willReadFrequently: true });
  trace(x, shp, ([la, lo]) => [((lo - w) / (e - w)) * W, ((n - la) / (n - s)) * H]); x.fill("evenodd");
  const count = () => { const d = x.getImageData(0, 0, W, H).data; let k = 0; for (let i = 3; i < d.length; i += 4) k += d[i] > 127; return k; }, all = count();
  x.globalCompositeOperation = "source-in"; x.drawImage(await picture(wms(layer, time, [w, s, e, n], W, H), signal), 0, 0);
  const k = count(); return { km2: (k * (e - w) * (n - s) * 111.32 * 110.57 * Math.cos(((s + n) * Math.PI) / 360)) / (W * H), share: k / Math.max(all, 1) };
}

/* ---------- an image on the map ---------- */
const Raster = L.ImageOverlay.extend({
  initialize(w, h, bounds, o) { L.ImageOverlay.prototype.initialize.call(this, "", bounds, o); this.canvas = el("canvas", { width: w, height: h }); },
  _initImage() { const c = (this._image = this.canvas); L.DomUtil.addClass(c, "leaflet-image-layer"); if (this._zoomAnimated) L.DomUtil.addClass(c, "leaflet-zoom-animated"); c.setAttribute("aria-hidden", "true"); },
});

export async function indonesia(settings) {
  const box = $("#map-id"), side = $("#place"), [names, land, latest] = await Promise.all([json("data/places/names.json"), json("data/places/indonesia.json"), json("data/latest.json").catch(() => null)]);
  const P = new Map(names.map(([code, name, ...b]) => [code, { code, name, box: b }])), up = (c) => [2, 5].filter((n) => n < c.length).map((n) => P.get(c.slice(0, n)));
  const today = iso(Date.now()), S = { place: null, until: today, view: "flood", run: 0 };
  const from = () => iso(Date.parse(S.until) - 11 * DAY), window_ = () => `${from()}/${S.until}`;

  /* the map */
  const map = L.map(box, { attributionControl: false, zoomSnap: 0.25, zoomDelta: 1, wheelPxPerZoomLevel: 90, maxZoom: 17, maxBounds: [[-18, 84], [13, 152]], maxBoundsViscosity: 0.8, zoomControl: false, preferCanvas: true });
  L.control.attribution({ prefix: false, position: "bottomright" }).addTo(map); L.control.zoom({ position: "topright", zoomInText: "+", zoomOutText: "\u2212" }).addTo(map); L.control.scale({ imperial: false, position: "bottomleft", maxWidth: 90 }).addTo(map);
  for (const [n, z] of [["cop", 410], ["result", 420], ["lines", 430]]) { map.createPane(n).style.zIndex = z; if (n !== "lines") map.getPane(n).style.pointerEvents = "none"; }
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { minZoom: 7, maxZoom: 19, className: "ground", attribution: '\u00a9 <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  addEventListener("themechange", () => { setInk(); paintLines(); paintCopernicus(); if (S.show) S.show(); else if (!S.place || S.place.code.length === 2) margin(); });
  const lines = L.canvas({ pane: "lines", padding: 0.3 }); let shapes = [], cop, over;
  const draw = ticksOn(map, box), padding = () => ({ paddingTopLeft: [16, 64], paddingBottomRight: [16, 24] });
  const look = (b, fly) => map[fly && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "flyToBounds" : "fitBounds"](b, { ...(b === HOME ? { padding: [4, 4] } : padding()), duration: 0.9 });
  const bounds = (p) => [[p.box[1], p.box[0]], [p.box[3], p.box[2]]];
  let size = ""; new ResizeObserver(() => { const s = `${box.clientWidth}x${box.clientHeight}`; if (!box.clientWidth || s === size) return; const first = !size; size = s; map.stop(); map.invalidateSize({ animate: false }); map.setMinZoom(0); map.setMinZoom(Math.min(map.getBoundsZoom(HOME, false, L.point(8, 8)), 5)); if (first || !S.touched) look(S.place ? bounds(S.place) : HOME); draw(); }).observe(box);
  map.on("dragstart zoomstart", (e) => { if (e.originalEvent) S.touched = true; });

  /* borders, coloured by flooded area when that is known */
  const ink = () => css("--ink"), shade = (c) => { const v = latest?.regencies[c]?.[0] ?? 0; return v < 1 ? 0 : v < 10 ? 0.22 : v < 50 ? 0.42 : v < 200 ? 0.62 : 0.82; };
  const details = {}, detail = (p) => (details[p] ??= json(`data/places/${p}.json`).catch((e) => { delete details[p]; throw e; }));
  const current = () => S.until >= (latest?.to ?? "9");
  async function paintLines() {
    const p = S.place, code = p?.code ?? "", d = p ? await detail(code.slice(0, 2)) : null; if (S.place !== p) return;
    shapes.forEach((s) => s.remove()); shapes = [];
    const add = (polys, o, c) => { const s = L.polygon(shape(polys), { renderer: lines, color: ink(), weight: 1, opacity: 0.45, fillOpacity: 0, fillColor: `rgb(${INK.flood})`, ...o }); if (c) { s.on("click", () => select(c)); if (matchMedia("(hover: hover)").matches) s.bindTooltip(label(c), { sticky: true, direction: "top", className: "tip" }); s.on("mouseover", () => s.setStyle({ weight: 2.5, opacity: 0.9 })).on("mouseout", () => s.setStyle({ weight: o.weight ?? 1, opacity: o.opacity ?? 0.45 })); } shapes.push(s.addTo(map)); return s; };
    // far away the land is drawn here, close up the street map shows through
    const far = map.getZoom() < 7, paper = css("--land").match(/[\da-f]{2}/gi).map((v) => parseInt(v, 16)), fill = (c) => { const a = current() ? shade(c) : 0; return far ? { fillOpacity: 1, fillColor: `rgb(${paper.map((v, i) => Math.round(v + (INK.flood[i] - v) * a))})` } : { fillOpacity: a * 0.8 }; }; S.far = far;
    if (code.length < 5) for (const [c, g] of Object.entries(code ? d.regencies : land.regencies)) add(g, { weight: code ? 1 : 0.5, opacity: code ? 0.5 : 0.3, ...fill(c) }, c);
    else for (const [c, g] of Object.entries(d.districts)) if (c.startsWith(code.slice(0, 5))) add(g, { weight: 0.75, opacity: 0.4 }, c);
    for (const [c, g] of Object.entries(land.provinces)) if (!code || c === code) add(g, { weight: code ? 2.5 : 1, opacity: code ? 0.9 : 0.55, interactive: false });
    if (code.length > 2) add(code.length === 5 ? d.regencies[code] : d.districts[code], { weight: 3, opacity: 0.95, interactive: false });
    S.shape = p && shape(code.length === 2 ? land.provinces[code] : code.length === 5 ? d.regencies[code] : d.districts[code]);
  }
  map.on("zoomend", () => { if (!S.place && S.far !== undefined && S.far !== map.getZoom() < 7) paintLines(); });
  const label = (c) => { const p = P.get(c), v = latest?.regencies[c]; return `<b>${esc(p.name)}</b>${v && current() && c.length === 5 ? `<br>${v[0] >= 0.05 ? `${km(v[0])} km\u00b2 of flood` : "No flood reported"}` : ""}`; };

  /* Copernicus flood of the last 12 days, once the map is close enough to see single pixels */
  function paintCopernicus() {
    cop?.remove(); cop = null;
    const show = !over || S.view === "copernicus"; if (show) cop = new Tiles("observed_flood_extent", over ? iso(S.pick.now.time) : window_(), INK.flood, { pane: "cop", minZoom: 8, maxZoom: 20, maxNativeZoom: 13, opacity: 0.9, attribution: "Flood: Copernicus GFM" }).addTo(map);
  }

  /* the worker that reads the radar and runs the model */
  let worker, jobs = new Map(), last = 0;
  function work(job, m, note) {
    worker ??= Object.assign(new Worker("assets/worker.js", { type: "module" }), { onmessage: ({ data: d }) => { const j = jobs.get(d.id); if (!j) return; if (d.note) return j.note?.(d.note, d.share); jobs.delete(d.id); if (d.error) j.no(new Error(d.error)); else j.yes(d.done); }, onerror: () => { jobs.forEach((j) => j.no(new Error("This browser cannot run the model"))); jobs.clear(); worker = null; } });
    const id = ++last; return Object.assign(new Promise((yes, no) => { jobs.set(id, { yes, no, note }); worker.postMessage({ id, job, ...m }); }), { stop: () => worker?.postMessage({ job: "stop", which: id }) });
  }

  /* ---------- the margin ---------- */
  const legend = (...k) => `<ul class="legend">${k.map(([n, c, o = 1]) => `<li><i style="background:rgb(${c.join(" ")} / ${o})"></i>${n}</li>`).join("")}</ul>`;
  const crumbs = (p) => `<nav class="crumbs" aria-label="Where you are"><button type="button" data-go="">Indonesia</button>${up(p.code).map((q) => `<button type="button" data-go="${q.code}">${esc(q.name)}</button>`).join("")}</nav>`;
  const rows = (list) => `<ol class="rank">${list.map(([c, v]) => `<li><button type="button" data-go="${c}"><span>${esc(P.get(c).name)}<small>${esc(P.get(c.slice(0, 2)).name)}</small></span><b>${km(v[0])} km\u00b2</b></button></li>`).join("")}</ol>`;
  const top = (prefix) => Object.entries(latest?.regencies ?? {}).filter(([c, v]) => c.startsWith(prefix) && v[0] >= 1).sort((a, b) => b[1][0] - a[1][0]);
  const SAFE = "A place without blue can still be flooded: radar misses water between houses and under trees.";
  function margin() {
    side.dataset.state = "";
    const p = S.place, list = top(p?.code ?? ""), n = box.clientHeight > 620 ? 6 : 4;
    if (!p || p.code.length === 2) {
      side.innerHTML = `${p ? crumbs(p) : ""}<h2>${p ? esc(p.name) : "Where is the flood water now?"}</h2>
        <p>${p ? "Choose a regency or city to map its newest radar image." : "Choose a place on the map or search for it. Then map its newest radar image."}</p>
        ${latest ? `<div><h3>${list.length ? `Most flood water, ${range(latest.from, latest.to)}` : `No flood reported, ${range(latest.from, latest.to)}`}</h3>${rows(list.slice(0, n))}</div>${legend(["from 1 km\u00b2", INK.flood, 0.22], ["10", INK.flood, 0.42], ["50", INK.flood, 0.62], ["200", INK.flood, 0.82])}` : ""}
        <p class="note">Flooded area per regency, reported by Copernicus. ${SAFE}</p>`;
      return;
    }
    side.innerHTML = `${crumbs(p)}<h2>${esc(p.name)}</h2>
      <p id="seen" aria-live="polite">Looking for the newest radar image</p>
      <p id="cop" aria-live="polite"></p>
      <div class="row"><label>Images up to <input type="date" id="until" min="2015-06-01" max="${today}" value="${S.until}"></label></div>
      <div id="act"></div>
      <p class="note">${SAFE}</p>`;
    $("#until").addEventListener("change", (e) => { const v = e.target.value; if (v && v >= "2015-06-01" && v <= today) { S.until = v; select(p.code, { stay: true }); } });
  }

  async function facts(p, run) {
    const seen = $("#seen"), copText = $("#cop"), shp = S.shape, ok = () => run === S.run, end = Date.parse(S.until) + DAY - 1;
    const c = Promise.allSettled([measure("observed_flood_extent", window_(), p.box, shp), measure("exclusion_mask", window_(), p.box, shp)]).then(([a, b]) => { if (!ok()) return; copText.innerHTML = a.value ? `Copernicus reports <b>${km(a.value.km2)} km\u00b2</b> of flood here, ${range(from(), S.until)}.${b.value?.share > 0.05 ? ` It does not judge ${pct(b.value.share)} of this place.` : ""}` : "The Copernicus map does not answer right now."; });
    try {
      const { pick, newest } = await work("passes", { box: p.box, points: sample(p.box, shp), from: end - 150 * DAY, to: end, time: end });
      if (!ok()) return; S.pick = pick;
      if (!pick) { seen.textContent = newest ? "There is an image, but none from the same path to compare it with." : "No radar image of this place in the last months."; return; }
      seen.innerHTML = `Newest radar image: <b>${local(pick.now.time, p.code)}</b>${S.until === today ? `, ${ago(pick.now.time)}` : ""}.${pick.now.seen < 0.95 ? ` It covers ${pct(pick.now.seen)} of this place.` : ""}`;
      action();
    } catch (e) { if (ok()) { seen.textContent = "The image archive does not answer."; const b = el("button", { type: "button", textContent: "Try again" }); b.addEventListener("click", () => select(p.code, { stay: true })); $("#act").replaceChildren(b); } console.error(e); }
    await c;
  }

  function action(message) {
    const act = $("#act"), b = el("button", { type: "button", className: "main", textContent: "Map the flood in this image" });
    b.addEventListener("click", start); act.replaceChildren(b); if (message) act.append(el("p", { className: "small", textContent: message }));
  }
  async function start() {
    const p = S.place, run = S.run, act = $("#act"), ok = () => run === S.run, gpu = Boolean(navigator.gpu), width = Math.max((p.box[2] - p.box[0]) * 111320 * Math.cos((p.box[1] * Math.PI) / 180), (p.box[3] - p.box[1]) * 110570), step = [20, 40, 80].find((s) => width / s <= (gpu ? 2000 : 1100)) ?? 80;
    act.innerHTML = `<div class="busy"><p id="busy">Starting</p><progress max="1" value="0" aria-labelledby="busy"></progress><button type="button">Stop</button></div>`;
    const text = $("#busy"), bar = $("progress", act), t0 = performance.now();
    const job = work("map", { box: p.box, pick: S.pick, step, ...settings.live, model: new URL(settings.live.model, document.baseURI).href }, (t, s) => { if (!ok()) return; text.textContent = t; bar.value = s; }); S.job = job; $("button", act).addEventListener("click", () => job.stop()); $("button", act).focus();
    try {
      const r = await job; if (!ok()) return;
      text.textContent = "Asking Copernicus for its map"; const g = r.grid, day = iso(S.pick.now.time), gfm = await picture(wms("observed_flood_extent", day, [g.x, g.y - g.h * g.step, g.x + g.w * g.step, g.y], g.w, g.h, `EPSG:${g.epsg}`), AbortSignal.timeout(45000)).catch(() => null); if (!ok()) return;
      finish(p, r, gfm, performance.now() - t0);
    } catch (e) { if (!ok()) return; if (e.message !== "stopped") console.error(e); action(e.message === "stopped" ? "" : `It did not work: ${e.message}. Try again.`); $("button", act).focus(); }
  }
  function finish(p, r, gfm, ms) {
    const g = r.grid, n = g.w * g.h, c = el("canvas", { width: g.w, height: g.h }), x = c.getContext("2d", { willReadFrequently: true });
    trace(x, S.shape, ([la, lo]) => { const [e, q] = utm(lo, la, g.epsg); return [(e - g.x) / g.step, (g.y - q) / g.step]; }); x.fill("evenodd"); const inside = x.getImageData(0, 0, g.w, g.h).data; let cp = null;
    if (gfm) { x.clearRect(0, 0, g.w, g.h); x.globalCompositeOperation = "source-over"; x.drawImage(gfm, 0, 0); cp = x.getImageData(0, 0, g.w, g.h).data; }
    const cut = settings.live.cut.map((v) => v * 250), k = new Uint8Array(n), sum = { land: 0, flood: 0, cop: 0, both: 0, any: 0 };          // k: 1 flood, 2 normal water, 4 Copernicus, 8 inside and seen
    for (let i = 0; i < n; i++) { if (inside[4 * i + 3] < 128 || r.flood[i] === 255) continue; const f = r.flood[i] > cut[0], w = !f && r.water[i] > cut[1], q = cp && cp[4 * i + 3] > 127; k[i] = 8 | (f && 1) | (w && 2) | (q && 4); sum.land++; sum.flood += f; sum.any += f || q; if (q) { sum.cop++; sum.both += f; } }
    const a = (v) => (v * g.step * g.step) / 1e6, m = onMap(g, p.box); over?.remove(); over = new Raster(m.w, m.h, bounds(p), { pane: "result" }).addTo(map); S.pick.done = true;
    const grey = (v) => Math.min(255, Math.max(0, (v * 0.17 - 35 + 24) * 13)), paint = { any: (v) => (v & 5 ? [...INK.flood, 235] : v & 2 ? [...INK.normal, 235] : null), flood: (v) => (v & 1 ? [...INK.flood, 235] : v & 2 ? [...INK.normal, 235] : null), both: (v) => ((v & 5) === 5 ? [...INK.flood, 235] : v & 1 ? [...INK.normal, 235] : v & 4 ? [...INK.other, 235] : null), copernicus: () => null };
    const show = () => {
      const o = new ImageData(m.w, m.h), px = new Uint32Array(o.data.buffer), img = S.view === "now" ? r.now : S.view === "before" ? r.before : null, table = paint[S.view] && Array.from({ length: 16 }, (_, v) => { const q = v & 8 ? paint[S.view](v) : null; return q ? ((q[3] << 24) | (q[2] << 16) | (q[1] << 8) | q[0]) >>> 0 : 0; });
      for (let i = 0; i < px.length; i++) { const j = m.index[i]; if (j < 0) continue; if (img) { const v = grey(img[j]); px[i] = k[j] && img[j] ? ((255 << 24) | (v << 16) | (v << 8) | v) >>> 0 : 0; } else px[i] = table[k[j]]; }
      over.canvas.getContext("2d").putImageData(o, 0, 0); paintCopernicus();
      $("#key").innerHTML = { any: legend(["Flood: new water", INK.flood], ["Water that was there before", INK.normal]), flood: legend(["Flood: new water", INK.flood], ["Water that was there before", INK.normal]), copernicus: legend(["Flood reported by Copernicus", INK.flood]), both: legend(["Both", INK.flood], ["Only floodmask", INK.normal], ["Only Copernicus", INK.other]), now: legend(["Dark: smooth, often water", [20, 22, 21]]), before: legend(["Dark: smooth, often water", [20, 22, 21]]) }[S.view];
    };
    S.view = cp ? "any" : "flood"; const old = S.pick.old[0].time, first = S.pick.old.at(-1).time;
    $("#cop").innerHTML = cp ? `floodmask finds <b>${km(a(sum.flood))} km\u00b2</b> and Copernicus <b>${km(a(sum.cop))} km\u00b2</b>. They agree on ${km(a(sum.both))} km\u00b2.` : "Copernicus has no map of this image, so this is floodmask alone.";
    side.dataset.state = "result"; $("#act").innerHTML = `<p class="result"><b>${km(a(sum.any))} km\u00b2</b> of flood water, ${sum.any / sum.land < 0.001 ? "less than 0.1" : ((100 * sum.any) / sum.land).toFixed(1)}% of the land seen.</p><label>Show <select id="view">${cp ? '<option value="any">Flood, both methods together</option><option value="both">Which method found what</option>' : ""}<option value="flood">Flood found by floodmask</option>${cp ? '<option value="copernicus">Flood reported by Copernicus</option>' : ""}<option value="now">Radar image, ${date(there(S.pick.now.time, p.code))}</option><option value="before">Radar before the flood</option></select></label><div id="key"></div><p class="small">Compared with images from ${old === first ? date(there(old, p.code)) : range(there(first, p.code), there(old, p.code))}. One pixel is ${g.step} m. Done in ${Math.max(1, Math.round(ms / 1000))} s on your device.</p>`;
    $("#view").addEventListener("change", (e) => { S.view = e.target.value; show(); }); S.show = show; show(); $("#view").focus({ preventScroll: true });
  }

  async function select(code, { stay = false, quiet = false } = {}) {
    const p = P.get(code) ?? null, run = ++S.run; S.job?.stop(); S.job = null; over?.remove(); over = null; S.place = p; S.pick = null; S.show = null; if (!stay) S.touched = false;
    if (!quiet) history.replaceState(null, "", `#map${p ? `/${code}` : ""}${p && S.until !== today ? `/${S.until}` : ""}`);
    margin(); paintCopernicus(); if (!stay) look(p ? bounds(p) : HOME, !quiet);
    try { await paintLines(); } catch (e) { console.error(e); }
    if (run === S.run && p && code.length > 2 && S.shape) facts(p, run);
  }
  side.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) { select(b.dataset.go); $("h2", side).tabIndex = -1; $("h2", side).focus({ preventScroll: true }); } });

  /* ---------- search ---------- */
  const input = $("#find"), list = $("#found"), index = names.map(([code, name]) => ({ code, name, key: plain(name.replace(/^(Kabupaten Administrasi|Kota Administrasi|Kabupaten|Kota) /, "")), full: plain(name) })); let hits = [], at = -1;
  const shut = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); at = -1; };
  const mark = (i) => { at = i; [...list.children].forEach((o, j) => o.setAttribute("aria-selected", j === i)); if (i >= 0) { input.setAttribute("aria-activedescendant", `hit-${i}`); list.children[i].scrollIntoView({ block: "nearest" }); } };
  const suggest = () => {
    const q = plain(input.value.trim()); if (!q) return shut();
    hits = index.map((o) => [o.key === q ? 0 : o.key.startsWith(q) ? 1 : o.full.startsWith(q) ? 2 : o.key.includes(` ${q}`) ? 3 : o.key.includes(q) ? 4 : 9, o]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || a[1].code.length - b[1].code.length || a[1].key.length - b[1].key.length).slice(0, 7).map(([, o]) => o);
    list.innerHTML = hits.length ? hits.map((o, i) => `<li role="option" id="hit-${i}" aria-selected="false">${esc(o.name)}<small>${[LEVEL[o.code.length], ...up(o.code).reverse().map((u) => esc(u.name))].join(", ")}</small></li>`).join("") : `<li class="none">No place with this name. Try the district, regency or province.</li>`;
    list.hidden = false; input.setAttribute("aria-expanded", "true"); mark(hits.length ? 0 : -1);
  };
  const take = (i) => { if (!hits[i]) return; const o = hits[i]; input.value = ""; shut(); input.blur(); select(o.code); };
  input.addEventListener("input", suggest); input.addEventListener("focus", () => input.value && suggest()); input.addEventListener("blur", () => setTimeout(shut, 150));
  input.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (list.hidden) suggest(); else if (hits.length) mark((at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length); } else if (e.key === "Enter") { e.preventDefault(); take(Math.max(at, 0)); } else if (e.key === "Escape") { if (list.hidden) input.value = ""; shut(); } });
  list.addEventListener("pointerdown", (e) => { const o = e.target.closest("[role=option]"); if (o) { e.preventDefault(); take(+o.id.slice(4)); } });
  const here = $("#here"); here.hidden = !navigator.geolocation;
  here.addEventListener("click", () => { here.disabled = true; navigator.geolocation.getCurrentPosition(({ coords: c }) => { here.disabled = false; const hit = Object.entries(land.regencies).find(([, g]) => within(shape(g), c.latitude, c.longitude)); if (hit) select(hit[0]); else { input.placeholder = "You are outside Indonesia"; } }, () => { here.disabled = false; input.placeholder = "Your location is not available"; }, { timeout: 15000, maximumAge: 6e5 }); });

  const route = () => { const [, code = "", day] = location.hash.slice(1).split("/"); if (/^\d{4}-\d\d-\d\d$/.test(day ?? "") && day <= today) S.until = day; return select(P.has(code) ? code : "", { quiet: true }); };
  addEventListener("hashchange", () => { if (location.hash.startsWith("#map")) route(); });
  await route();
}
