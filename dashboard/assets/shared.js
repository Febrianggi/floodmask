/* Small helpers and the maps that every page uses. */
/* global L */
export const $ = (s, el = document) => el.querySelector(s);
export const el = (tag, attrs = {}, html = "") => Object.assign(document.createElement(tag), attrs, html ? { innerHTML: html } : {});
export const km = (v) => (v >= 100 ? Math.round(v).toLocaleString("en") : v.toFixed(1));
export const pct = (v) => `${Math.round(v * 100)}%`;
export const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Degree marks around a map, like a printed sheet. Returns the function that draws them. */
export function ticksOn(map, box) {
  const frame = box.parentElement;
  const ticks = () => {
    frame.querySelectorAll(".tick").forEach((t) => t.remove());
    const v = map.getBounds(), size = map.getSize(), r = box.getBoundingClientRect(), f = frame.getBoundingClientRect(), ox = r.left - f.left, oy = r.top - f.top;
    const step = (span, room) => [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].map((m) => m / 60).find((d) => (room * d) / span > 78) ?? 10;
    const name = (d, pos, neg) => { const m = Math.round(Math.abs(d) * 60); return `${Math.floor(m / 60)}\u00b0${String(m % 60).padStart(2, "0")}\u2032 ${d < 0 ? neg : pos}`; };
    const sx = step(v.getEast() - v.getWest(), size.x), sy = step(v.getNorth() - v.getSouth(), size.y);
    for (let d = Math.ceil(v.getWest() / sx) * sx; d < v.getEast(); d += sx) { const x = map.latLngToContainerPoint([v.getNorth(), d]).x; if (x > 30 && x < size.x - 30) frame.append(el("span", { className: "tick x", textContent: name(d, "E", "W"), style: `left:${ox + x}px` })); }
    for (let d = Math.ceil(v.getSouth() / sy) * sy; d < v.getNorth(); d += sy) { const y = map.latLngToContainerPoint([d, v.getWest()]).y; if (y > 30 && y < size.y - 30) frame.append(el("span", { className: "tick y", textContent: name(d, "N", "S"), style: `top:${oy + y}px` })); }
  };
  map.on("move zoomend resize", ticks);
  return ticks;
}

/** A map layer drawn from probabilities and flags. paint(flood, before, flags) returns a colour or null. */
export const Mask = L.ImageOverlay.extend({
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

const loaded = {};
export const image = (src) => (loaded[src] ??= load(src).catch((e) => { delete loaded[src]; throw e; }));
async function load(src) {
  const im = new Image();
  im.src = src;
  await im.decode();
  return im;
}
export async function pixels(src) {
  const im = await image(src), c = el("canvas", { width: im.naturalWidth, height: im.naturalHeight });
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(im, 0, 0);
  return x.getImageData(0, 0, c.width, c.height);
}

export function baseMap(box, bounds, home) {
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
  const ticks = ticksOn(map, box);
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
export function swipeMap(box, bounds, home, views, label) {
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

