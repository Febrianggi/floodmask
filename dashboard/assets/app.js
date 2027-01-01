/* The pages around the map: tabs, theme, Aceh, accuracy, how it works, package. */
import { $, el, pct, css, image, pixels, swipeMap } from "./shared.js";

const RGB = { water: [64, 160, 255], missed: [255, 122, 26], extra: [255, 214, 64] };   // on dark radar images, the same in both themes
const OLD = [150, 205, 240], FLAG = { permanent: 1, photo: 2, radar: 4, cloud: 8, land: 16, gfm: 32, gfmwater: 64 };
let D;

function legend(list, keys) {
  const all = { water: ["Flood", RGB.water], old: ["Water before the flood", OLD], missed: ["Missed", RGB.missed], extra: ["Not in the UNOSAT map", RGB.extra], dark: ["Dark radar: smooth, often water", [20, 22, 21]] };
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
const pages = {
  async map() { await (await import("./map.js")).indonesia(D.model); },

  async aceh() {
    const V = D.model.v2.aceh, packed = await layersOf("aceh"), fl = over(V.cut[0]), wa = over(V.cut[1]), land = FLAG.land | FLAG.permanent;
    const radar = { image: "data/aceh-flood.webp", packed }, check = (hit) => (q, p, f) => { if (!(f & FLAG.land)) return null; const a = hit(q, f), t = f & FLAG.radar; return a && t ? RGB.water : a ? RGB.extra : t ? RGB.missed : null; };
    const views = {
      photo: { short: "Photo, 29 Nov", label: "Photo from space, 29 Nov 2025", image: "data/aceh-photo.webp" },
      before: { short: "Radar, 4 Nov", label: "Radar, 4 Nov 2025", image: "data/aceh-before.webp" },
      flood: { short: "Radar, 28 Nov", label: "Radar, 28 Nov 2025", image: "data/aceh-flood.webp" },
      ours: { ...radar, short: "floodmask", label: "Flood found by floodmask", paint: (q, p, f) => (f & land ? (fl(q) ? RGB.water : wa(p) ? OLD : null) : null) },
      theirs: { ...radar, short: "Copernicus", label: "Flood reported by Copernicus", paint: (q, p, f) => (f & land ? (f & FLAG.gfm ? RGB.water : f & FLAG.gfmwater ? OLD : null) : null) },
      check: { ...radar, short: "Check floodmask", label: "floodmask against the UNOSAT map", paint: check((q) => fl(q)) },
      checkgfm: { ...radar, short: "Check Copernicus", label: "Copernicus against the UNOSAT map", paint: check((q, f) => f & FLAG.gfm) },
    };
    $("#aceh-title").textContent = V.title; $("#aceh-text").innerHTML = V.text;
    $("#aceh-cover").replaceChildren(el("div", { className: "bars" }, V.bars.map(([n, v]) => `<span>${n}</span><i style="width:${100 * v}%"></i><b>${v.toFixed(2)}</b>`).join("")));
    pickers("aceh", swipeMap($("#map-aceh"), V.bounds, [5.1, 97.36], views, "Move the divider between the two images"), views, ["photo", "ours"], { before: ["dark"], flood: ["dark"], ours: ["water", "old"], theirs: ["water", "old"], check: ["water", "missed", "extra"], checkgfm: ["water", "missed", "extra"] });
  },

  async accuracy() {
    const draw = () => accuracy($("input[name=test]:checked").value);
    document.querySelectorAll("input[name=test]").forEach((i) => i.addEventListener("change", draw));
    new ResizeObserver(draw).observe($("#chart-accuracy"));
    draw();                                       // some hidden windows never report a size change
  },

  async how() {
    const box = $("#chart-how"), steps = $("#how-steps"); let at = 0;
    steps.replaceChildren(...STEPS.map((s, i) => { const b = el("button", { type: "button", textContent: `${i + 1}. ${s.short}` }); b.addEventListener("click", () => { at = i; draw(); }); return b; }));
    const draw = () => { const s = STEPS[at]; [...steps.children].forEach((b, i) => b.setAttribute("aria-pressed", i === at)); $("#how-title").textContent = s.title; $("#how-text").innerHTML = s.text; if (box.clientWidth) s.draw(box); };
    new ResizeObserver(draw).observe(box); addEventListener("themechange", draw); draw();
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

};

/* ---------- charts ---------- */

const NS = "http://www.w3.org/2000/svg";
function canvas(box, label) {
  const w = box.clientWidth, h = box.clientHeight, s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", `0 0 ${w} ${h}`); s.setAttribute("role", "img"); s.setAttribute("aria-label", label);
  box.replaceChildren(s);
  return { w, h, s, add: (html) => s.insertAdjacentHTML("beforeend", html) };
}

/** Two scores per place: floodmask and what it is compared with. */
function accuracy(which) {
  const box = $("#chart-accuracy"), v = D.model.v2[which], home = which === "indonesia";
  if (!box.clientWidth) return;
  const other = home ? "Copernicus" : "Simple rule", { w, h, add } = canvas(box, `Agreement with reference flood maps, floodmask against ${other}`);
  const small = w < 560, left = small ? 112 : 210, right = small ? 40 : 64, top = small ? 62 : 84, bottom = small ? 30 : 46, x = (q) => left + q * (w - left - right), gap = (h - top - bottom) / v.rows.length, fs = small ? 12 : 15, A = css("--base"), B = css("--teal"), kx = small ? 12 : 24, ky = small ? 42 : 58;
  add(`<text x="${kx}" y="${small ? 22 : 32}" font-size="${small ? 13.5 : 17}" font-weight="700">Agreement on new flood water</text>
    <circle cx="${kx + 6}" cy="${ky - 4}" r="6" fill="${B}"/><text class="soft" x="${kx + 18}" y="${ky + 1}" font-size="${fs}">floodmask</text><circle cx="${kx + 112}" cy="${ky - 4}" r="5" fill="none" stroke="${A}" stroke-width="2.5"/><text class="soft" x="${kx + 124}" y="${ky + 1}" font-size="${fs}">${other}</text>`);
  for (const q of [0, 0.25, 0.5, 0.75, 1]) add(`<line x1="${x(q)}" x2="${x(q)}" y1="${top}" y2="${h - bottom}" stroke="${css("--line")}"/><text class="soft" x="${x(q)}" y="${h - bottom + (small ? 16 : 22)}" font-size="${small ? 11 : 13}" text-anchor="${q === 1 ? "end" : "middle"}">${q === 0 ? "0" : q === 1 ? (small ? "1" : "1, same map") : q}</text>`);
  v.rows.forEach((r, i) => {
    const y = top + gap * (i + 0.5), two = gap > 34 && r.when;
    add(`<text x="${left - 12}" y="${y + (two ? -2 : 5)}" text-anchor="end" font-size="${fs}" font-weight="600">${r.name}</text>${two ? `<text class="soft" x="${left - 12}" y="${y + fs}" text-anchor="end" font-size="${fs * 0.85}">${r.when}</text>` : ""}
      <line x1="${x(r.other)}" x2="${x(r.us)}" y1="${y}" y2="${y}" stroke="${r.us >= r.other ? B : css("--missed")}" stroke-width="3"/>
      <circle cx="${x(r.other)}" cy="${y}" r="${small ? 5 : 6}" fill="${css("--paper")}" stroke="${A}" stroke-width="2.5"/><circle cx="${x(r.us)}" cy="${y}" r="${small ? 6 : 8}" fill="${B}"/>
      <text x="${x(Math.max(r.us, r.other)) + 13}" y="${y + 5}" font-size="${fs}" font-weight="700">${r.us.toFixed(2)}</text>`);
  });
  $("#acc-title").textContent = v.title; $("#acc-text").innerHTML = v.text;
  $("#acc-table").innerHTML = `<thead><tr><th></th>${v.table.head.map((t) => `<th scope="col">${t}</th>`).join("")}</tr></thead><tbody>${v.table.rows.map((r) => `<tr><th scope="row">${r[0]}</th>${r.slice(1).map((q) => `<td>${typeof q === "number" ? q.toFixed(2) : q}</td>`).join("")}</tr>`).join("")}</tbody>`;
}

/* ---------- how it works ---------- */

const arrow = (x1, y1, x2, y2, c, w = 3) => { const a = Math.atan2(y2 - y1, x2 - x1), h = 10 + w, p = (d) => `${x2 - h * Math.cos(a + d)},${y2 - h * Math.sin(a + d)}`; return `<path d="M${x1},${y1}L${x2 - h * 0.6 * Math.cos(a)},${y2 - h * 0.6 * Math.sin(a)}" stroke="${c}" stroke-width="${w}" fill="none"/><path d="M${x2},${y2}L${p(0.45)}L${p(-0.45)}Z" fill="${c}"/>`; };
function drawRadar(box) {
  const { w, h, add } = canvas(box, "A satellite sends radar to the ground. Rough land sends part of it back. Smooth water reflects it away, so water looks dark."), fs = w < 560 ? 12.5 : 16, ground = h * 0.74, sx = w * 0.14, sy = h * 0.2, land = w * 0.4, water = w * 0.74, T = css("--teal"), B = css("--water"), ink = css("--ink"), soft = css("--base");
  let hills = `M${w * 0.02},${ground}`; for (let x = w * 0.02; x < w * 0.57; x += w * 0.018) hills += `L${x},${ground - 4 - 9 * Math.abs(Math.sin(x * 0.9))}`;
  add(`<path d="${hills}L${w * 0.57},${ground}L${w * 0.57},${h * 0.8}L${w * 0.02},${h * 0.8}Z" fill="${soft}" opacity=".55"/><rect x="${w * 0.57}" y="${ground}" width="${w * 0.41}" height="${h * 0.06}" fill="${B}"/>
    <g fill="${ink}"><rect x="${sx - 11}" y="${sy - 9}" width="22" height="18"/><rect x="${sx - 44}" y="${sy - 5}" width="28" height="10"/><rect x="${sx + 16}" y="${sy - 5}" width="28" height="10"/></g>
    ${arrow(sx + 8, sy + 14, land, ground - 12, T)}${arrow(land - 14, ground - 18, sx + 2, sy + 30, T, 2)}${arrow(land + 4, ground - 16, land + w * 0.06, ground - h * 0.17, T, 1.5)}${arrow(land - 4, ground - 18, land - w * 0.03, ground - h * 0.19, T, 1.5)}
    ${arrow(sx + 16, sy + 12, water, ground - 2, T)}${arrow(water + 3, ground - 5, Math.min(water + w * 0.22, w - 8), ground - h * 0.42, T)}
    <text x="${sx + 54}" y="${sy + 5}" font-size="${fs}" font-weight="700">Sentinel-1</text>
    <text x="${w * 0.3}" y="${h * 0.8 + fs * 1.7}" font-size="${fs}" font-weight="700" text-anchor="middle">Rough land: bright</text><text class="soft" x="${w * 0.3}" y="${h * 0.8 + fs * 3.1}" font-size="${fs * 0.9}" text-anchor="middle">some of the signal returns</text>
    <text x="${w * 0.775}" y="${h * 0.8 + fs * 1.7}" font-size="${fs}" font-weight="700" text-anchor="middle">Smooth water: dark</text><text class="soft" x="${w * 0.775}" y="${h * 0.8 + fs * 3.1}" font-size="${fs * 0.9}" text-anchor="middle">the signal bounces away</text>`);
}
/** Crops of the Aceh images next to each other, or below each other on a tall stage. */
async function drawCrops(box, list) {
  const [x0, y0, x1, y1] = [0.44, 0.3, 0.8, 0.74], w = box.clientWidth, h = box.clientHeight, row = w / h > 1.1, n = list.length, gap = 12, bar = 30, cw = Math.floor(row ? (w - gap * (n + 1)) / n : Math.min(w - 2 * gap, 560)), ch = Math.floor(row ? Math.min(h - 2 * gap - bar, cw * 1.15) : (h - gap * (n + 1)) / n - bar), wrap = el("div", { className: `crops${row ? "" : " tall-crops"}` });
  for (const [name, src, mask] of list) {
    const im = await image(src), c = el("canvas", { width: cw * 2, height: ch * 2, role: "img", ariaLabel: name }), x = c.getContext("2d"), W = im.naturalWidth, H = im.naturalHeight, r = Math.min(((x1 - x0) * W) / cw, ((y1 - y0) * H) / ch), sw = r * cw, sh = r * ch, ox = ((x0 + x1) / 2) * W - sw / 2, oy = ((y0 + y1) / 2) * H - sh / 2;
    x.drawImage(im, ox, oy, sw, sh, 0, 0, cw * 2, ch * 2);
    if (mask) { const k = await layersOf("aceh"), m = el("canvas", { width: k.width, height: k.height }), q = m.getContext("2d"), o = q.createImageData(k.width, k.height); for (let i = 0; i < k.data.length; i += 4) { const v = mask(k.data[i], k.data[i + 1], k.data[i + 2]); if (v) { o.data.set(v, i); o.data[i + 3] = 235; } } q.putImageData(o, 0, 0); const f = k.width / W; x.drawImage(m, ox * f, oy * f, sw * f, sh * f, 0, 0, cw * 2, ch * 2); }
    c.style.width = `${cw}px`; c.style.height = `${ch}px`; const fig = el("figure"); fig.append(c, el("figcaption", { textContent: name })); wrap.append(fig);
  }
  box.replaceChildren(wrap);
}
const fresh = (q, p, f) => { const [a, b] = D.model.v2.aceh.cut; return f & (FLAG.land | FLAG.permanent) ? (over(a)(q) ? RGB.water : over(b)(p) ? OLD : null) : null; };
function drawJudges(box) {
  const { w, h, add } = canvas(box, "Copernicus: three methods vote, flood needs two votes. floodmask: one network that learned from flood maps by experts."), small = w < 560, fs = small ? 11.5 : 15, T = css("--teal"), L_ = css("--line"), P = css("--margin"), pad = small ? 12 : 28, bw = (w - 2 * pad - 2 * (small ? 8 : 18)) / 3, bh = small ? h * 0.15 : h * 0.17, y = small ? 40 : 62;
  const boxy = (x, yy, ww, hh, a, b, on) => `<rect x="${x}" y="${yy}" width="${ww}" height="${hh}" rx="4" fill="${on ? T : P}" stroke="${on ? T : L_}"/>${[a, ...b].map((t, i, l) => `<text x="${x + ww / 2}" y="${yy + hh / 2 + (i - (l.length - 1) / 2) * fs * 1.3 + fs * 0.35}" text-anchor="middle" font-size="${i ? fs * 0.92 : fs}" font-weight="${i ? 400 : 700}" style="fill:${on ? css("--on-teal") : css(i ? "--soft" : "--ink")}">${t}</text>`).join("")}`;
  const X = (i) => pad + i * (bw + (small ? 8 : 18)), vy = y + bh + h * 0.09, vh = h * 0.1, y2 = h * 0.6;
  add(`<text x="${pad}" y="${y - (small ? 14 : 22)}" font-size="${small ? 13.5 : 17}" font-weight="700">Copernicus: three methods vote</text>
    ${boxy(X(0), y, bw, bh, "Is it dark?", small ? ["now"] : ["one cut-off per image"])}${boxy(X(1), y, bw, bh, "Darker than", ["the image before?"])}${boxy(X(2), y, bw, bh, "Unusual for", ["this very pixel?"])}
    ${[0, 1, 2].map((i) => arrow(X(i) + bw / 2, y + bh + 4, w / 2 + (i - 1) * bw * 0.3, vy - 3, T, 2)).join("")}${boxy(w / 2 - bw * 0.75, vy, bw * 1.5, vh, "Flood if two of three agree", [], true)}
    <text x="${pad}" y="${y2}" font-size="${small ? 13.5 : 17}" font-weight="700">floodmask: one network that learned from examples</text>
    ${boxy(X(0), y2 + h * 0.06, bw, bh, "Three images", small ? ["one now,", "two before"] : ["one now, two from before"])}${boxy(X(1), y2 + h * 0.06, bw, bh, "Network", small ? ["learned from", "45 maps"] : ["learned from 33 floods", "and 12 maps of Asia"])}${boxy(X(2), y2 + h * 0.06, bw, bh, "Flood map", small ? ["likely", "and dark"] : ["where it is likely", "and dark enough"], true)}
    ${[0, 1].map((i) => arrow(X(i) + bw + 2, y2 + h * 0.06 + bh / 2, X(i + 1) - 2, y2 + h * 0.06 + bh / 2, T, 2)).join("")}`);
}
const STEPS = [
  { short: "Radar", title: "Radar sees water as a dark patch", text: "The satellite sends its own signal, so it works at night and through cloud. Land is rough and sends part of it back. Calm water is a mirror: the signal bounces away and the image stays dark. Each place is seen every few days.", draw: drawRadar },
  { short: "Compare", title: "One image is not enough", text: "Rivers, ponds and wet rice fields are dark too. So floodmask also reads two older images taken from the same path in the sky. What was bright before and is dark now is likely flood.", draw: (b) => drawCrops(b, [["4 November 2025, before", "data/aceh-before.webp"], ["28 November 2025, flood", "data/aceh-flood.webp"]]) },
  { short: "Mark", title: "The network marks the new water", text: "It looks at every pixel together with its surroundings and gives a probability of flood. Blue is marked only where the spot is also dark in itself, which keeps the edges sharp. All of this happens in your own browser: nothing is uploaded.", draw: (b) => drawCrops(b, [["Radar, 28 November 2025", "data/aceh-flood.webp"], ["Flood in blue, older water in light blue", "data/aceh-flood.webp", fresh]]) },
  { short: "Two ways", title: "Copernicus votes, floodmask learns", text: "The European service Copernicus runs three rules and marks flood where two agree. floodmask learned its own rule from flood maps made by experts. Seeing both maps side by side is safer than trusting one.", draw: drawJudges },
];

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
const tabs = [...document.querySelectorAll("[role=tab]")], done = {}, hashes = {}, status = $("#status");
const waiting = (text) => { status.hidden = !text; if (text) status.textContent = text; };

async function open(id, focus) {
  if (!pages[id]) id = "map";
  for (const t of tabs) {
    const on = t.getAttribute("aria-controls") === id;
    t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1;
    $(`#${t.getAttribute("aria-controls")}`).hidden = !on;
    if (on && focus) t.focus();
  }
  const now = location.hash.slice(1).split("/")[0];
  if (now !== id) { hashes[now] = location.hash; history.replaceState(null, "", hashes[id] ?? `#${id}`); }          // the map keeps its place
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
addEventListener("hashchange", () => D && open(location.hash.slice(1).split("/")[0]));

const theme = $("#theme"), dark = () => (document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";
const paintTheme = () => { document.documentElement.dataset.theme = dark() ? "dark" : "light"; theme.textContent = dark() ? "Light" : "Dark"; theme.setAttribute("aria-label", `Switch to the ${dark() ? "light" : "dark"} theme`); };
theme.addEventListener("click", () => {
  document.documentElement.dataset.theme = dark() ? "light" : "dark";
  try { localStorage.setItem("floodmask-theme", document.documentElement.dataset.theme); } catch { /* storage is off */ }
  paintTheme();
  dispatchEvent(new Event("themechange"));
  if (done.accuracy) accuracy($("input[name=test]:checked").value);
  if (done.package) speed(D.model.speed);
});
paintTheme();

async function start() {
  try {
    const json = async (f) => { const r = await fetch(f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); };
    D = { model: await json("data/model.json") };
  } catch (e) { return failed(e, () => { waiting("Loading the maps"); start(); }); }
  open(location.hash.slice(1).split("/")[0]);
}
start();
