// Walkable map: collision that slides along walls, and shortest routes between rooms.
export class Nav {
  constructor(d) {
    Object.assign(this, d); const bin = atob(d.occ), N = this.w * this.h; this.dist = new Float32Array(N);
    const INF = 1e6; for (let i = 0; i < N; i++) this.dist[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1 ? 0 : INF;
    const D = this.dist, W = this.w, H = this.h, a = 1, b = Math.SQRT2; // two-pass distance to the nearest obstacle
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; let v = D[i]; if (x) v = Math.min(v, D[i - 1] + a); if (y) { v = Math.min(v, D[i - W] + a); if (x) v = Math.min(v, D[i - W - 1] + b); if (x < W - 1) v = Math.min(v, D[i - W + 1] + b); } D[i] = v; }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; let v = D[i]; if (x < W - 1) v = Math.min(v, D[i + 1] + a); if (y < H - 1) { v = Math.min(v, D[i + W] + a); if (x < W - 1) v = Math.min(v, D[i + W + 1] + b); if (x) v = Math.min(v, D[i + W - 1] + b); } D[i] = v; }
    for (let i = 0; i < N; i++) D[i] *= this.cell;
    this.tall = atob(d.wall);
  }
  blocks(x, y) { const i = Math.floor((y - this.y0) / this.cell) * this.w + Math.floor((x - this.x0) / this.cell); return (this.tall.charCodeAt(i >> 3) >> (i & 7)) & 1; } // blocks the view at eye level
  // clearance in metres-of-model at plan position (x, y)
  at(x, y) {
    const fx = (x - this.x0) / this.cell - .5, fy = (y - this.y0) / this.cell - .5, i = Math.floor(fx), j = Math.floor(fy);
    if (i < 0 || j < 0 || i >= this.w - 1 || j >= this.h - 1) return 0;
    const u = fx - i, v = fy - j, D = this.dist, k = j * this.w + i;
    return (D[k] * (1 - u) + D[k + 1] * u) * (1 - v) + (D[k + this.w] * (1 - u) + D[k + this.w + 1] * u) * v;
  }
  move(p, dx, dy) { // p is changed in place
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (this.cell * .5))), r = this.radius;
    for (let s = 0; s < n; s++) {
      let x = p.x + dx / n, y = p.y + dy / n;
      for (let k = 0; k < 4; k++) { const d = this.at(x, y); if (d >= r) break; const e = this.cell, gx = this.at(x + e, y) - this.at(x - e, y), gy = this.at(x, y + e) - this.at(x, y - e), l = Math.hypot(gx, gy); if (l < 1e-5) break; x += gx / l * (r - d + .002); y += gy / l * (r - d + .002); }
      if (this.at(x, y) > r * .82 || this.at(x, y) > this.at(p.x, p.y)) { p.x = x; p.y = y; }
    }
  }
  snap(x, y) { let b = null, bd = 1e9; for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) if (this.dist[j * this.w + i] > this.radius * 1.1) { const X = this.x0 + (i + .5) * this.cell, Y = this.y0 + (j + .5) * this.cell, d = (X - x) ** 2 + (Y - y) ** 2; if (d < bd) { bd = d; b = { x: X, y: Y }; } } return b; }
  clear(a, b, r = this.radius) { const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (this.cell * .7)); for (let i = 0; i <= n; i++) if (this.at(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n) < r * .97) return false; return true; }
  route(a, b) { // A* that prefers the middle of rooms and doorways
    a = this.snap(a.x, a.y); b = this.snap(b.x, b.y); const W = this.w, N = W * this.h, ix = p => Math.floor((p.y - this.y0) / this.cell) * W + Math.floor((p.x - this.x0) / this.cell), s = ix(a), t = ix(b);
    const g = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1), done = new Uint8Array(N), q = []; // binary heap
    const push = (f, i) => { let k = q.push([f, i]) - 1; while (k) { const p = (k - 1) >> 1; if (q[p][0] <= q[k][0]) break; [q[p], q[k]] = [q[k], q[p]]; k = p; } }, pop = () => { const r = q[0], l = q.pop(); if (q.length) { q[0] = l; let k = 0; for (; ;) { let c = 2 * k + 1; if (c >= q.length) break; if (c + 1 < q.length && q[c + 1][0] < q[c][0]) c++; if (q[k][0] <= q[c][0]) break; [q[c], q[k]] = [q[k], q[c]]; k = c; } } return r; };
    const h = i => Math.hypot(i % W - t % W, (i / W | 0) - (t / W | 0)); g[s] = 0; push(h(s), s);
    while (q.length) { const i = pop()[1]; if (done[i]) continue; done[i] = 1; if (i === t) break; for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { if (!dx && !dy) continue; const k = i + dx + dy * W, d = this.dist[k]; if (!(d > this.radius) || done[k]) continue; const c = g[i] + Math.hypot(dx, dy) * (1 + .5 * Math.max(0, .75 - d)); if (c < g[k]) { g[k] = c; from[k] = i; push(c + h(k), k); } } }
    if (from[t] < 0 && s !== t) return null;
    let P = []; for (let i = t; i >= 0; i = from[i]) P.push({ x: this.x0 + (i % W + .5) * this.cell, y: this.y0 + ((i / W | 0) + .5) * this.cell }); P.reverse();
    const O = [P[0]]; let i = 0; while (i < P.length - 1) { let j = P.length - 1; while (j > i + 1 && !this.clear(P[i], P[j], this.radius * 1.15)) j--; O.push(P[j]); i = j; }
    return O;
  }
}
