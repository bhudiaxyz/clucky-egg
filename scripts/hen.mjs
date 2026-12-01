// Usage: node scripts/hen.mjs public/icons  (writes hen.svg for the splash).
// Voxel hen (iso SVG), same projection and shading as emblem.mjs. node hen.mjs <outdir>
import { writeFileSync } from "node:fs";
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const vox = new Map();
const box = (x0, y0, z0, w, h, d, c) => { for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) for (let z = z0; z < z0 + d; z++) vox.set(`${x},${y},${z}`, c); };
const W_ = [250, 246, 236], R_ = [222, 60, 44], Y_ = [242, 178, 52], K_ = [30, 24, 20];
box(3, 0, 1, 1, 3, 1, Y_); box(3, 0, 3, 1, 3, 1, Y_); box(4, 0, 1, 1, 1, 1, Y_); box(4, 0, 3, 1, 1, 1, Y_); // legs, toes
box(1, 3, 1, 6, 4, 3, W_); box(2, 2, 1, 4, 1, 3, W_); box(2, 7, 1, 4, 1, 3, W_);  // rounded body
box(0, 5, 1, 1, 3, 3, W_); box(-1, 7, 1, 1, 3, 3, W_); box(0, 8, 2, 1, 1, 1, W_);  // tail sweeping up
box(6, 7, 1, 3, 3, 3, W_);                                                         // head
box(7, 10, 2, 2, 1, 1, R_); box(6, 10, 2, 1, 1, 1, R_); box(7, 11, 2, 1, 1, 1, R_); // comb
box(9, 8, 2, 1, 1, 1, Y_); box(9, 7, 2, 1, 1, 1, R_);                              // beak, wattle
box(8, 9, 4, 1, 1, 1, K_);                                                         // eye (near side)
box(2, 4, 4, 4, 2, 1, [236, 230, 218]); box(3, 6, 4, 2, 1, 1, [236, 230, 218]);    // wing
for (const k of ["1,3,1", "1,3,3", "6,3,1", "6,3,3", "1,6,1", "1,6,3", "6,6,1", "6,6,3"]) vox.delete(k);
const S = 10, CX = Math.cos(Math.PI / 6) * S, SY = Math.sin(Math.PI / 6) * S;
const P = (x, y, z) => [(x - z) * CX, (x + z) * SY - y * S];
const shade = (c, k, j) => `#${c.map((v) => Math.round(Math.min(255, v * k * j)).toString(16).padStart(2, "0")).join("")}`;
const has = (x, y, z) => vox.has(`${x},${y},${z}`);
const keys = [...vox.keys()].map((k) => k.split(",").map(Number)).sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]) || a[1] - b[1]);
const polys = [];
for (const [x, y, z] of keys) {
    const c = vox.get(`${x},${y},${z}`), j = 0.97 + rnd() * 0.06;
    const face = (pts, k) => polys.push(`<path d="M${pts.map((p) => P(...p).map((v) => v.toFixed(1)).join(" ")).join("L")}z" fill="${shade(c, k, j)}"/>`);
    if (!has(x, y + 1, z)) face([[x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], 1);
    if (!has(x, y, z + 1)) face([[x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], 0.9);
    if (!has(x + 1, y, z)) face([[x + 1, y, z], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x + 1, y + 1, z]], 0.76);
}
const pts = keys.flatMap(([x, y, z]) => [P(x, y, z), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1), P(x + 1, y + 1, z), P(x + 1, y, z + 1), P(x, y, z + 1), P(x + 1, y, z)]);
const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
const [x0, y0] = [Math.min(...xs), Math.min(...ys)], [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
writeFileSync(`${process.argv[2]}/hen.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0.toFixed(1)} ${y0.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" shape-rendering="crispEdges">${polys.join("")}</svg>\n`);
console.log(w.toFixed(0), h.toFixed(0), polys.length);
