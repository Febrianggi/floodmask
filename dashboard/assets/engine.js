/* Flood mapping in the browser: newest Sentinel-1 images from the Microsoft Planetary Computer, then the floodmask network. */
import { fromUrl } from "./vendor/geotiff.js";
import { utm } from "./geo.js";
const PC = "https://planetarycomputer.microsoft.com/api", DAY = 864e5;
const json = async (url, body) => {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
      if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
      return await r.json();
    } catch (e) { if (i === 2) throw e; await new Promise((s) => setTimeout(s, 800 * (i + 1))); }
  }
};

/* ---------- which images ---------- */
let token;
async function signed(href) {
  if (!token || token.until < Date.now() + 3e5) { const t = await json(`${PC}/sas/v1/token/sentinel-1-rtc`); token = { q: t.token, until: +new Date(t["msft:expiry"]) }; }
  return `${href}?${token.q}`;
}
function inside([x, y], g) {
  const ring = (r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  return (g.type === "Polygon" ? [g.coordinates] : g.coordinates).some((p) => ring(p[0]) && !p.slice(1).some(ring));
}
/** All passes that see a place, newest first. points: [lon, lat] inside the place; `seen` is the share of them in the image. */
export async function passes(box, points, from, to) {
  const d = (t) => new Date(t).toISOString().slice(0, 10), all = [];
  const r = await json(`${PC}/stac/v1/search`, { collections: ["sentinel-1-rtc"], bbox: box, datetime: `${d(from)}/${d(to)}`, limit: 400, sortby: [{ field: "datetime", direction: "desc" }] });
  for (const f of r.features) {
    if (!f.assets.vv || !f.assets.vh) continue;
    const t = +new Date(f.properties.datetime), orbit = f.properties["sat:relative_orbit"], epsg = +String(f.properties["proj:code"] ?? f.properties["proj:epsg"]).replace("EPSG:", ""), same = all.find((p) => p.orbit === orbit && p.epsg === epsg && Math.abs(p.time - t) < 12e5);
    if (same) same.frames.push(f); else all.push({ time: t, orbit, epsg, frames: [f] });
  }
  for (const p of all) p.seen = points.filter((c) => p.frames.some((f) => inside(c, f.geometry))).length / points.length;
  return all.filter((p) => p.seen > 0.2).sort((a, b) => b.time - a.time);
}
/** The image to map and up to three to compare it with: same satellite path, at least `gap` days older, so both see the land from the same side. */
export function choose(list, time, gap = 30) {
  const old = (p) => list.filter((q) => q.orbit === p.orbit && q.epsg === p.epsg && q.time < p.time - gap * DAY && q.seen >= p.seen - 0.1);
  const can = list.filter((p) => old(p).length && (!time || p.time <= time)); if (!can.length) return null;
  const best = Math.max(...can.slice(0, 12).map((p) => p.seen)), now = can.find((p) => p.seen >= best - 0.05), o = old(now);
  return { now, old: o.slice(0, 3) };
}

/* ---------- reading the radar ---------- */
const files = new Map();
async function file(f, band, signal) {
  const key = `${f.id}/${band}`;
  if (!files.has(key)) files.set(key, fromUrl(await signed(f.assets[band].href), { allowFullFile: false }, signal).catch((e) => { files.delete(key); throw e; }));
  return files.get(key);
}
/** One band of one pass on the grid {x, y, step, w, h}; linear values, NaN where the satellite saw nothing. */
async function band(pass, name, g, signal, tick) {
  const out = new Float32Array(g.w * g.h).fill(NaN), level = Math.round(Math.log2(g.step / 10));
  await Promise.all(pass.frames.map(async (f) => {
    const t = await file(f, name, signal), im = await t.getImage(level), [x0, , , y1] = (await t.getImage(0)).getBoundingBox(), W = im.getWidth(), H = im.getHeight(), c0 = Math.round((g.x - x0) / g.step), r0 = Math.round((y1 - g.y) / g.step), a = Math.max(c0, 0), b = Math.max(r0, 0), c = Math.min(c0 + g.w, W), d = Math.min(r0 + g.h, H);
    if (c <= a || d <= b) return;
    const v = (await im.readRasters({ window: [a, b, c, d], signal }))[0], w = c - a;
    for (let r = b; r < d; r++) for (let q = a; q < c; q++) { const z = v[(r - b) * w + q - a]; if (z > 0) { const i = (r - r0) * g.w + q - c0; if (!(out[i] > 0)) out[i] = z; } }
  }));
  tick?.();
  return out;
}

/** The middle one of three older images, so that an earlier flood or a wet field in one of them does not count as normal. */
function middle(a, b, c) { return a.map((x, i) => { const y = b[i], z = c[i]; return x > 0 && y > 0 && z > 0 ? Math.max(Math.min(x, y), Math.min(Math.max(x, y), z)) : x > 0 ? x : y > 0 ? y : z; }); }
/** Linear backscatter to levels of 0.17 dB, as in training. 0 is missing. */
export const level = (v) => (v > 0 ? Math.min(Math.max(Math.round((10 * Math.log10(v) + 35) / 0.17) + 1, 1), 255) : 0);

/* ---------- the network ---------- */
let session, ort;
export async function network(url, settings, note) {
  if (session) return session;
  ort = await import(`${settings.runtime}${navigator.gpu ? "ort.webgpu.min.mjs" : "ort.wasm.min.mjs"}`);
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = settings.runtime; ort.env.logLevel = "error";
  const res = await fetch(url), total = +res.headers.get("content-length") || settings.bytes, reader = res.body.getReader(), parts = []; let got = 0;
  if (!res.ok) throw new Error("The model could not be loaded");
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; note?.(Math.min(got / total, 1)); }
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  for (const ep of navigator.gpu ? ["webgpu", "wasm"] : ["wasm"]) {
    try { session = { run: await ort.InferenceSession.create(bytes, { executionProviders: [ep] }), ep }; break; } catch (e) { if (ep === "wasm") throw e; console.warn("WebGPU is not usable here, the slower way is used", e); }
  }
  return session;
}
/** Probability (0 to 250) of flood and of any water. x: six planes of levels. */
async function predict(net, x, w, h, tick, win = 448, over = 48) {
  const st = win - 2 * over, sum = [new Float32Array(w * h), new Float32Array(w * h)], wei = new Float32Array(w * h), jobs = [];
  for (let y = -over; y < h - over; y += st) for (let c = -over; c < w - over; c += st) jobs.push([c, y]);
  const ramp = Float32Array.from({ length: win }, (_, i) => Math.min(i + 1, win - i, over) / over);
  for (let k = 0; k < jobs.length; k++) {
    const [cx, cy] = jobs[k], t = new Float32Array(6 * win * win);
    for (let b = 0; b < 6; b++) for (let y = Math.max(0, -cy); y < Math.min(win, h - cy); y++) for (let c = Math.max(0, -cx); c < Math.min(win, w - cx); c++) t[(b * win + y) * win + c] = x[b][(y + cy) * w + c + cx];
    const o = (await net.run.run({ levels: new ort.Tensor("float32", t, [1, 6, win, win]) })).water, d = await (o.getData ? o.getData() : o.data);
    for (let y = Math.max(0, -cy); y < Math.min(win, h - cy); y++) for (let c = Math.max(0, -cx); c < Math.min(win, w - cx); c++) { const i = (y + cy) * w + c + cx, g = ramp[y] * ramp[c], j = y * win + c; sum[0][i] += g * d[j]; sum[1][i] += g * d[win * win + j]; wei[i] += g; }
    tick?.((k + 1) / jobs.length);
    await new Promise((r) => setTimeout(r));
  }
  return sum.map((s) => Uint8Array.from(s, (v, i) => (x[0][i] && wei[i] ? Math.round((250 * v) / wei[i]) : 255)));
}

/** New flood water must also be dark in itself: VV below `limit` dB, averaged over about 60 m. What is brighter keeps only its share of normal water. */
function dark(flood, water, vv, { w, h, step }, limit) {
  const r = step < 30 ? 1 : 0, top = 10 ** (limit / 10);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (flood[i] === 255) continue; let n = 0, s = 0;
    for (let b = Math.max(y - r, 0); b <= Math.min(y + r, h - 1); b++) for (let a = Math.max(x - r, 0); a <= Math.min(x + r, w - 1); a++) { const v = vv[b * w + a]; if (v > 0) { n++; s += v; } }
    if (!(s / n < top)) { water[i] = Math.max(water[i] - flood[i], 0); flood[i] = 0; }
  }
}

/** Everything together. note(text, share) reports progress. */
export async function mapArea({ box, pick, step, net, limit, signal, note }) {
  const c = [[box[0], box[1]], [box[0], box[3]], [box[2], box[1]], [box[2], box[3]]].map((p) => utm(...p, pick.now.epsg)), x = Math.floor(Math.min(...c.map((p) => p[0])) / step) * step, y = Math.ceil(Math.max(...c.map((p) => p[1])) / step) * step, g = { x, y, step, w: Math.ceil((Math.max(...c.map((p) => p[0])) - x) / step), h: Math.ceil((y - Math.min(...c.map((p) => p[1]))) / step), epsg: pick.now.epsg };
  const todo = [pick.now, ...pick.old].flatMap((p) => ["vv", "vh"].map((b) => [p, b])); let n = 0;
  note("Reading radar images", 0);
  const raw = await Promise.all(todo.map(([p, b]) => band(p, b, g, signal, () => note("Reading radar images", ++n / todo.length))));
  const older = pick.old.length === 3 ? [middle(raw[2], raw[4], raw[6]), middle(raw[3], raw[5], raw[7])] : raw.slice(2, 4), planes = [...raw.slice(0, 2), ...older, ...(pick.old.length === 2 ? raw.slice(4, 6) : older)];
  signal?.throwIfAborted();
  note("Looking for water", 0);
  const x6 = planes.map((v) => Float32Array.from(v, level));
  const [flood, water] = await predict(net, x6, g.w, g.h, (s) => { signal?.throwIfAborted(); note("Looking for water", s); });
  dark(flood, water, raw[0], g, limit);
  return { grid: g, flood, water, now: Uint8Array.from(x6[0]), before: Uint8Array.from(x6[2]) };
}
