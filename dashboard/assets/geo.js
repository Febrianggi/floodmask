/* ---------- coordinates: UTM, accurate to a few centimetres ---------- */
const A = 6378137, F = 1 / 298.257223563, N3 = F / (2 - F), K = (0.9996 * A) / (1 + N3) * (1 + N3 ** 2 / 4 + N3 ** 4 / 64), AL = [N3 / 2 - (2 / 3) * N3 ** 2 + (5 / 16) * N3 ** 3, (13 / 48) * N3 ** 2 - (3 / 5) * N3 ** 3, (61 / 240) * N3 ** 3], E2 = (2 * Math.sqrt(N3)) / (1 + N3);
export function utm(lon, lat, epsg) {
  const south = epsg > 32700, zone = epsg % 100, l = ((lon - (zone * 6 - 183)) * Math.PI) / 180, p = (lat * Math.PI) / 180, s = Math.sin(p), t = Math.sinh(Math.atanh(s) - E2 * Math.atanh(E2 * s)), x = Math.atan2(t, Math.cos(l)), y = Math.atanh(Math.sin(l) / Math.hypot(1, t));
  let e = y, n = x;
  AL.forEach((a, i) => { const k = 2 * (i + 1); e += a * Math.cos(k * x) * Math.sinh(k * y); n += a * Math.sin(k * x) * Math.cosh(k * y); });
  return [5e5 + K * e, K * n + (south ? 1e7 : 0)];
}

/* ---------- from the UTM grid of the radar to the map ---------- */
const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)), back = (m) => (2 * Math.atan(Math.exp(m)) - Math.PI / 2) * (180 / Math.PI);
/** For every pixel of a web map over `box`, the number of the radar pixel that lies there (-1: none). */
export function onMap(g, [w, s, e, n]) {
  const W = Math.min(g.w, 2048), y1 = merc(n), y0 = merc(s), H = Math.min(Math.max(Math.round((W * (y1 - y0)) / (((e - w) * Math.PI) / 180)), 1), 2048), index = new Int32Array(W * H), B = 32, nx = Math.ceil(W / B) + 1, ny = Math.ceil(H / B) + 1, px = new Float64Array(nx * ny), py = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) { const lat = back(y1 - ((j * B) / H) * (y1 - y0)); for (let i = 0; i < nx; i++) { const [x, y] = utm(w + ((i * B) / W) * (e - w), lat, g.epsg); px[j * nx + i] = (x - g.x) / g.step; py[j * nx + i] = (g.y - y) / g.step; } }
  for (let j = 0; j < H; j++) {
    const v = (j + 0.5) / B, a = Math.floor(v), t = v - a, r = a * nx;
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / B, b = Math.floor(u), q = u - b, k = r + b, m = (p) => (p[k] * (1 - q) + p[k + 1] * q) * (1 - t) + (p[k + nx] * (1 - q) + p[k + nx + 1] * q) * t, c = Math.floor(m(px)), l = Math.floor(m(py));
      index[j * W + i] = c >= 0 && l >= 0 && c < g.w && l < g.h ? l * g.w + c : -1;
    }
  }
  return { w: W, h: H, index };
}
