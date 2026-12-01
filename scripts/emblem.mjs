// Usage: node scripts/emblem.mjs public/icons  (writes emblem.svg and icon.svg; rasterise icon.svg to the PNGs in manifest.webmanifest).
// Voxel egg-in-a-nest, drawn isometrically as SVG. node emblem.mjs <outdir>
import { writeFileSync } from "node:fs";
const out = process.argv[2];
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const vox = new Map(); // "x,y,z" -> [r,g,b]
const put = (x, y, z, c) => vox.set(`${x},${y},${z}`, c);
const hex = (h) => [h >> 16, (h >> 8) & 255, h & 255];

// Egg: 10 wide, 13 tall, widest a third of the way up.
const C = 4.5, EH = 13, WIDE = 4.6;
for (let y = 0; y < EH; y++) {
    const yy = y + 0.5;
    const k = yy < 5 ? (yy - 5) / 5 : (yy - 5) / 8;
    const R = WIDE * Math.sqrt(Math.max(0, 1 - k * k));
    for (let x = 0; x < 10; x++)
        for (let z = 0; z < 10; z++) {
            if ((x + 0.5 - 5) ** 2 + (z + 0.5 - 5) ** 2 <= R * R) {
                const speck = rnd() < 0.05;
                put(x, y + 2, z, hex(speck ? 0xe8cf9c : 0xfff1c9));
            }
        }
}
// Nest: a straw ring around the base, two voxels high, ragged.
const STRAW = [0xe8c860, 0xd9a93e, 0xc08a2c, 0xf2d878];
for (let y = 0; y < 3; y++)
    for (let x = -2; x < 12; x++)
        for (let z = -2; z < 12; z++) {
            const d = Math.hypot(x + 0.5 - 5, z + 0.5 - 5);
            const outer = 6.6 - y * 0.3 + (rnd() - 0.5) * 0.8;
            const inner = y === 0 ? 0 : 3.6 + y * 0.6;
            if (d <= outer && d >= inner && !(y === 2 && rnd() < 0.35)) put(x, y, z, hex(STRAW[Math.floor(rnd() * 4)]));
        }

const S = 10, CX = Math.cos(Math.PI / 6) * S, SY = Math.sin(Math.PI / 6) * S;
const P = (x, y, z) => [(x - z) * CX, (x + z) * SY - y * S];
const shade = ([r, g, b], k, j) => `#${[r, g, b].map((v) => Math.round(Math.min(255, v * k * j)).toString(16).padStart(2, "0")).join("")}`;
const has = (x, y, z) => vox.has(`${x},${y},${z}`);
const polys = [];
const keys = [...vox.keys()].map((k) => k.split(",").map(Number)).sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]) || a[1] - b[1]);
for (const [x, y, z] of keys) {
    const c = vox.get(`${x},${y},${z}`);
    const j = (c[0] > 250 ? 0.985 : 0.95) + rnd() * (c[0] > 250 ? 0.03 : 0.1); // per-voxel jitter, as the in-game models do
    const face = (pts, k) => polys.push(`<path d="M${pts.map((p) => P(...p).map((v) => v.toFixed(1)).join(" ")).join("L")}z" fill="${shade(c, k, j)}"/>`);
    if (!has(x, y + 1, z)) face([[x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], 1);
    if (!has(x, y, z + 1)) face([[x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], 0.9);
    if (!has(x + 1, y, z)) face([[x + 1, y, z], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x + 1, y + 1, z]], 0.76);
}
// Bounds of the drawing.
const pts = keys.flatMap(([x, y, z]) => [P(x, y, z), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1), P(x + 1, y + 1, z), P(x + 1, y, z + 1)]);
const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0]));
const minY = Math.min(...pts.map((p) => p[1])), maxY = Math.max(...pts.map((p) => p[1]));
const w = maxX - minX, h = maxY - minY;
const body = polys.join("");
const vb = `${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
writeFileSync(`${out}/emblem.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" shape-rendering="crispEdges">${body}</svg>\n`);

// App icon: dawn sky, a hill, the four-stripe era band, the egg in its nest.
const fit = 330 / Math.max(w, h);
const ox = 256 - (minX + w / 2) * fit, oy = 300 - (minY + h / 2) * fit;
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c1626"/><stop offset=".55" stop-color="#1d3a5f"/><stop offset=".8" stop-color="#e3954a"/></linearGradient></defs>
<rect width="512" height="512" fill="url(#sky)"/>
<g fill="#fff6e4"><rect x="70" y="80" width="6" height="6"/><rect x="150" y="46" width="4" height="4"/><rect x="420" y="70" width="6" height="6"/><rect x="380" y="140" width="4" height="4"/><rect x="96" y="170" width="4" height="4"/></g>
<ellipse cx="120" cy="560" rx="330" ry="190" fill="#2d6a36"/><ellipse cx="430" cy="580" rx="300" ry="190" fill="#3c8a42"/>
<g transform="translate(0 0)"><rect x="0" y="456" width="512" height="14" fill="#ef4b36"/><rect x="0" y="470" width="512" height="14" fill="#ffc22e"/><rect x="0" y="484" width="512" height="14" fill="#78d64b"/><rect x="0" y="498" width="512" height="14" fill="#4fb4e8"/></g>
<g transform="translate(${ox.toFixed(1)} ${oy.toFixed(1)}) scale(${fit.toFixed(3)})" shape-rendering="crispEdges">${body}</g>
</svg>\n`;
writeFileSync(`${out}/icon.svg`, icon);
console.log("polys", polys.length, "emblem bytes", body.length);
