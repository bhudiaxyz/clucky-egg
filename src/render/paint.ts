/**
 * Paint — procedural canvas textures for a farm: platform tiles and the layered back wall.
 *
 * Purpose
 *   Gives every farm its own surfaces without image files. Everything is painted at
 *   runtime from a seed derived from the farm's name, so a farm always looks the same.
 *
 * Operations
 *   - seedOf(name): FNV-1a hash of a farm name, the seed for everything below.
 *   - canvasTex(size, paint, seed): a nearest-filtered, repeating canvas texture.
 *   - tileTextures(): the fixed plank, hay, chevron (lift) and cage-bar tiles (painted once).
 *   - rockTexture(style, seed): a 16 × 16 greyscale rock tile (tinted per block instance):
 *     mottled, strata, fractured, cobble or crystal.
 *   - backdropTextures(theme, seed): the back wall, 16 px per cell, in three layers:
 *       1. the theme's sky, a smooth gradient, desaturated so the wall stays calm;
 *       2. a farm wall (theme.wall): vertical barn planks, clapboard, a hayloft's loose straw,
 *          whitewashed plaster, or open (sky only), as light / dark overlays the sky tints;
 *       3. a feature (theme.back): none, rolling hills with a barn and fence, barn framing
 *          (posts, beams, X braces), loft windows, stacked hay bales, or a starry night and moon.
 *     Layers 2 and 3 are blended in faintly (BACKDROP_DETAIL) so the wall never competes with
 *     play. Returns { map, glow }: glow is an emissive map holding only what should shine
 *     (stars, the moon, window light), so it glows whatever the lighting.
 *
 * Usage
 *   render/view.ts build(): platform = rockTexture(th.rockStyle, seed); back wall material uses
 *   backdropTextures(th, seed). View disposes them when the farm changes.
 *
 * See also: core/palette.ts (Theme), render/view.ts; CONTRIBUTING.md "11. Palette and themes".
 */
import * as THREE from "three";
import { rng } from "../core/random";
import { type RockStyle, type Theme } from "../core/palette";
import { H, W } from "../world/levels";

type Ctx = CanvasRenderingContext2D;

export function seedOf(name: string) {
    let h = 0x811c9dc5;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
    return h >>> 0;
}

export function canvasTex(size: number | [number, number], paint: (g: Ctx, r: () => number) => void, seed: number) {
    const [w, h] = typeof size === "number" ? [size, size] : size;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    paint(c.getContext("2d")!, rng(seed));
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
}

const grey = (v: number, a = 1) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;
const shade = (r: () => number, k: number) => (r() < 0.5 ? `rgba(0,0,0,${r() * k})` : `rgba(255,255,255,${r() * k})`);

function speckle(g: Ctx, r: () => number, n: number, lo: number, hi: number, size = 16) {
    for (let i = 0; i < n; i++) {
        g.fillStyle = grey(lo + r() * (hi - lo));
        g.fillRect(Math.floor(r() * size), Math.floor(r() * size), 1, 1);
    }
}

function bevel(g: Ctx) {
    g.fillStyle = "rgba(255,255,255,0.35)";
    g.fillRect(0, 0, 16, 1);
    g.fillRect(0, 0, 1, 16);
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.fillRect(0, 15, 16, 1);
    g.fillRect(15, 0, 1, 16);
}

// ---- Rock tiles (16 × 16) ---------------------------------------------------------------------------

const ROCK: Record<RockStyle, (g: Ctx, r: () => number) => void> = {
    mottled: (g, r) => {
        g.fillStyle = grey(200);
        g.fillRect(0, 0, 16, 16);
        for (let i = 0; i < 14; i++) {
            g.fillStyle = grey(140 + r() * 90);
            g.fillRect(Math.floor(r() * 15), Math.floor(r() * 15), 2, 2);
        }
        speckle(g, r, 50, 150, 235);
    },
    strata: (g, r) => {
        for (let y = 0; y < 16;) {
            const h = 2 + Math.floor(r() * 3);
            g.fillStyle = grey(150 + r() * 90);
            g.fillRect(0, y, 16, h);
            // A wobble: the band edge steps up or down a pixel here and there.
            g.fillStyle = grey(130 + r() * 60);
            for (let x = 0; x < 16; x += 3 + Math.floor(r() * 4)) g.fillRect(x, y, 2, 1);
            y += h;
        }
        speckle(g, r, 25, 120, 230);
    },
    fractured: (g, r) => {
        // Angular shards: each pixel takes the shade of its nearest seed; edges between shards darken.
        const seeds = Array.from({ length: 6 }, () => [r() * 16, r() * 16, 150 + r() * 90]);
        const near = (x: number, y: number) => {
            let best = 0,
                d0 = Infinity;
            seeds.forEach(([sx, sy], i) => {
                // Wrapped distance so the tile repeats seamlessly.
                const dx = Math.min(Math.abs(x - sx), 16 - Math.abs(x - sx)),
                    dy = Math.min(Math.abs(y - sy), 16 - Math.abs(y - sy)),
                    d = dx * dx + dy * dy;
                if (d < d0) ((d0 = d), (best = i));
            });
            return best;
        };
        for (let y = 0; y < 16; y++)
            for (let x = 0; x < 16; x++) {
                const i = near(x, y);
                const edge = near(x + 1, y) !== i || near(x, y + 1) !== i;
                g.fillStyle = grey(edge ? seeds[i][2] * 0.55 : seeds[i][2]);
                g.fillRect(x, y, 1, 1);
            }
    },
    cobble: (g, r) => {
        g.fillStyle = grey(90);
        g.fillRect(0, 0, 16, 16);
        for (let i = 0; i < 7; i++) {
            const x = r() * 16,
                y = r() * 16,
                rad = 2.5 + r() * 2.5;
            g.fillStyle = grey(160 + r() * 80);
            g.beginPath();
            g.ellipse(x, y, rad, rad * (0.7 + r() * 0.3), r() * 3, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = "rgba(255,255,255,0.25)";
            g.fillRect(Math.floor(x - rad / 2), Math.floor(y - rad / 2), 2, 1);
        }
    },
    crystal: (g, r) => {
        g.fillStyle = grey(130);
        g.fillRect(0, 0, 16, 16);
        // Facets: bright diagonal streaks of varying length, then a couple of glints.
        for (let i = 0; i < 6; i++) {
            const x = Math.floor(r() * 16),
                y = Math.floor(r() * 16),
                len = 3 + Math.floor(r() * 6),
                v = 180 + r() * 75;
            for (let k = 0; k < len; k++) {
                g.fillStyle = grey(v - k * 6);
                g.fillRect((x + k) % 16, (y + k) % 16, 1, 1);
                g.fillStyle = grey(v * 0.7);
                g.fillRect((x + k + 1) % 16, (y + k) % 16, 1, 1);
            }
        }
        speckle(g, r, 4, 250, 255);
    },
};

export function rockTexture(style: RockStyle, seed: number) {
    return canvasTex(16, (g, r) => (ROCK[style](g, r), bevel(g)), seed);
}

// ---- Back wall (W × H cells at 16 px a cell) --------------------------------------------------------

const BW = W * 16,
    BH = H * 16;
/** How strongly the wall pattern and features show over the sky (1 = full strength). Kept faint: a backdrop. */
const BACKDROP_DETAIL = 0.3;
/** Saturation of the back-wall gradient (1 = the theme's colours as written). */
const BACKDROP_SATURATION = 0.6;

/** Light or dark overlay of strength k (k < 0 darkens). */
const tone = (k: number) => (k < 0 ? `rgba(0,0,0,${-k})` : `rgba(255,255,255,${k})`);

/** Short straw strands, mostly lying flat, between rows y0 and y1 (px). */
function straw(g: Ctx, r: () => number, n: number, y0: number, y1: number, k: number) {
    for (let i = 0; i < n; i++) {
        const x = r() * BW,
            y = y0 + r() * (y1 - y0),
            len = 3 + r() * 7,
            a = (r() - 0.5) * 0.9;
        g.fillStyle = tone(r() < 0.5 ? k : -k);
        for (let s = 0; s < len; s++) g.fillRect(Math.floor(x + Math.cos(a) * s), Math.floor(y + Math.sin(a) * s), 1, 1);
    }
}

function wall(g: Ctx, r: () => number, style: Theme["wall"]) {
    if (style === "planks") {
        // Vertical barn boards: a dark seam at each joint, grain streaks, knots, two battens.
        for (let x = 0; x < BW; ) {
            const w = 14 + Math.floor(r() * 10);
            g.fillStyle = tone((r() - 0.5) * 0.12);
            g.fillRect(x, 0, w, BH);
            g.fillStyle = tone(-0.35);
            g.fillRect(x, 0, 1, BH);
            g.fillStyle = tone(-0.08);
            for (let i = 0; i < 14; i++) g.fillRect(x + 2 + Math.floor(r() * (w - 3)), Math.floor(r() * BH), 1, 8 + Math.floor(r() * 30));
            if (r() < 0.4) {
                g.fillStyle = tone(-0.2);
                g.beginPath();
                g.ellipse(x + w / 2, r() * BH, 1.5, 3, 0, 0, Math.PI * 2);
                g.fill();
            }
            x += w;
        }
        for (const y of [BH * 0.3, BH * 0.72]) {
            g.fillStyle = tone(-0.18);
            g.fillRect(0, Math.floor(y), BW, 10);
            g.fillStyle = tone(0.06);
            g.fillRect(0, Math.floor(y), BW, 1);
        }
    } else if (style === "clapboard") {
        // Horizontal weatherboards, each overlapping the one below: a lit top, a shadow under.
        for (let y = 0; y < BH; y += 12) {
            g.fillStyle = tone((r() - 0.5) * 0.1);
            g.fillRect(0, y, BW, 12);
            g.fillStyle = tone(0.07);
            g.fillRect(0, y, BW, 1);
            g.fillStyle = tone(-0.28);
            g.fillRect(0, y + 10, BW, 2);
            g.fillStyle = tone(-0.3);
            for (let x = r() * 120; x < BW; x += 80 + r() * 140) g.fillRect(Math.floor(x), y, 1, 10);
        }
    } else if (style === "hay") {
        // A hayloft: loose straw everywhere, thicker toward the floor.
        straw(g, r, 1400, 0, BH, 0.07);
        straw(g, r, 1600, BH * 0.6, BH, 0.1);
    } else if (style === "plaster") {
        // Whitewashed lime plaster: soft cloudy patches and faint horizontal brush strokes.
        for (let i = 0; i < 50; i++) {
            const x = r() * BW,
                y = r() * BH,
                rad = 20 + r() * 60;
            const grad = g.createRadialGradient(x, y, 0, x, y, rad);
            grad.addColorStop(0, r() < 0.6 ? tone(0.07) : tone(-0.08));
            grad.addColorStop(1, "rgba(0,0,0,0)");
            g.fillStyle = grad;
            g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        }
        g.fillStyle = tone(0.04);
        for (let i = 0; i < 160; i++) g.fillRect(Math.floor(r() * BW), Math.floor(r() * BH), 10 + Math.floor(r() * 30), 1);
    }
    // "open": no wall, just the sky.
}

/** A rolling horizon from y (px), filled to the bottom; returns the hill line's height at x. */
function hill(g: Ctx, r: () => number, y: number, amp: number, fill: string) {
    const f1 = 0.004 + r() * 0.006,
        f2 = 0.012 + r() * 0.01,
        p1 = r() * 6,
        p2 = r() * 6;
    const at = (x: number) => y + Math.sin(x * f1 + p1) * amp + Math.sin(x * f2 + p2) * amp * 0.35;
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(0, BH);
    for (let x = 0; x <= BW; x += 4) g.lineTo(x, at(x));
    g.lineTo(BW, BH);
    g.fill();
    return at;
}

function feature(g: Ctx, glow: Ctx, r: () => number, th: Theme) {
    const accent = `#${new THREE.Color(th.mote).getHexString()}`;
    const warm = `#${new THREE.Color(th.glow).getHexString()}`;
    if (th.back === "hills") {
        // Fields to the horizon: three rolling hills, a barn on the middle one, a fence in front.
        hill(g, r, BH * 0.55, 14, "rgba(0,0,0,0.12)");
        const mid = hill(g, r, BH * 0.66, 12, "rgba(0,0,0,0.12)");
        const bx = BW * (0.25 + r() * 0.5),
            by = mid(bx);
        g.fillStyle = "rgba(0,0,0,0.2)";
        g.fillRect(bx - 20, by - 26, 40, 30);
        g.beginPath();
        g.moveTo(bx - 24, by - 26);
        g.lineTo(bx, by - 44);
        g.lineTo(bx + 24, by - 26);
        g.fill();
        const near = hill(g, r, BH * 0.8, 8, "rgba(0,0,0,0.14)");
        g.fillStyle = "rgba(0,0,0,0.18)";
        for (let x = 6; x < BW; x += 26) g.fillRect(x, near(x) - 16, 3, 16);
        for (const dy of [12, 6]) for (let x = 0; x < BW; x += 2) g.fillRect(x, Math.floor(near(x) - dy), 2, 2);
    } else if (th.back === "beams") {
        // Barn framing: posts, tie beams and X braces, as faint shadows on the wall.
        g.fillStyle = "rgba(0,0,0,0.22)";
        const posts: number[] = [];
        for (let x = 20 + r() * 40; x < BW - 20; x += 110 + r() * 60) posts.push(Math.floor(x));
        for (const x of posts) g.fillRect(x, 0, 10, BH);
        const ties = [Math.floor(BH * 0.18), Math.floor(BH * 0.58)];
        for (const y of ties) g.fillRect(0, y, BW, 9);
        g.lineWidth = 5;
        g.strokeStyle = "rgba(0,0,0,0.18)";
        for (let i = 0; i + 1 < posts.length; i++) {
            const a = posts[i] + 10,
                b = posts[i + 1];
            g.beginPath();
            g.moveTo(a, ties[0] + 9);
            g.lineTo(b, ties[1]);
            g.moveTo(b, ties[0] + 9);
            g.lineTo(a, ties[1]);
            g.stroke();
        }
    } else if (th.back === "windows") {
        // Loft windows: four-pane frames letting a faint warm light in.
        for (let i = 0; i < 4; i++) {
            const w = 30 + Math.floor(r() * 12),
                h = 38 + Math.floor(r() * 12);
            const x = Math.floor(((i + 0.3 + r() * 0.4) / 4) * BW - w / 2),
                y = Math.floor(BH * (0.12 + r() * 0.5));
            for (const ctx of [g, glow]) {
                ctx.fillStyle = warm;
                ctx.globalAlpha = ctx === g ? 0.18 : 0.12;
                ctx.fillRect(x, y, w, h);
            }
            g.globalAlpha = glow.globalAlpha = 1;
            g.fillStyle = "rgba(0,0,0,0.35)";
            g.fillRect(x - 3, y - 3, w + 6, 3);
            g.fillRect(x - 3, y + h, w + 6, 3);
            g.fillRect(x - 3, y, 3, h);
            g.fillRect(x + w, y, 3, h);
            g.fillRect(x + Math.floor(w / 2) - 1, y, 2, h);
            g.fillRect(x, y + Math.floor(h / 2) - 1, w, 2);
        }
    } else if (th.back === "bales") {
        // Hay bales stacked against the wall, one to three high, with twine bands.
        for (let x = r() * 30; x < BW - 40; x += 50 + r() * 70) {
            const high = 1 + Math.floor(r() * 3);
            for (let k = 0; k < high; k++) {
                const bx = Math.floor(x + (k % 2) * 12),
                    by = BH - 16 - (k + 1) * 22;
                g.fillStyle = "rgba(0,0,0,0.16)";
                g.fillRect(bx, by, 40, 20);
                g.fillStyle = tone(0.06);
                g.fillRect(bx, by, 40, 1);
                g.fillStyle = "rgba(0,0,0,0.2)";
                g.fillRect(bx + 10, by, 2, 20);
                g.fillRect(bx + 28, by, 2, 20);
            }
        }
    } else if (th.back === "stars") {
        // A night sky: scattered stars, denser high up, and a moon.
        for (let i = 0; i < 160; i++) {
            const x = Math.floor(r() * BW),
                y = Math.floor(r() * r() * BH * 0.7),
                s = r() < 0.15 ? 2 : 1;
            for (const ctx of [g, glow]) {
                ctx.fillStyle = accent;
                ctx.globalAlpha = 0.35 + r() * 0.5;
                ctx.fillRect(x, y, s, s);
            }
        }
        const mx = BW * (0.6 + r() * 0.3),
            my = BH * (0.08 + r() * 0.1);
        for (const ctx of [g, glow]) {
            ctx.fillStyle = "#fff6e4";
            ctx.globalAlpha = 0.4;
            ctx.beginPath();
            ctx.arc(mx, my, 12, 0, Math.PI * 2);
            ctx.fill();
        }
        g.globalAlpha = glow.globalAlpha = 1;
    }
    // "none": the wall alone.
}

export function backdropTextures(th: Theme, seed: number) {
    const glowCanvas = document.createElement("canvas");
    glowCanvas.width = BW;
    glowCanvas.height = BH;
    const glow = glowCanvas.getContext("2d")!;
    glow.fillStyle = "#000";
    glow.fillRect(0, 0, BW, BH);
    const map = canvasTex(
        [BW, BH],
        (g, r) => {
            // A smooth sky, each stop desaturated toward its own grey so the wall stays calm.
            const grad = g.createLinearGradient(0, 0, 0, BH);
            th.bars.forEach((s, i) => {
                const v = parseInt(s.slice(1), 16);
                const [R, G, B] = [v >> 16, (v >> 8) & 255, v & 255];
                const l = 0.3 * R + 0.59 * G + 0.11 * B;
                const mix = (c: number) => Math.round(l + (c - l) * BACKDROP_SATURATION);
                grad.addColorStop(i / (th.bars.length - 1), `rgb(${mix(R)},${mix(G)},${mix(B)})`);
            });
            g.fillStyle = grad;
            g.fillRect(0, 0, BW, BH);
            // Rock and features go on their own layer, blended in softly: the wall is a backdrop,
            // and the level in front of it must always stand out.
            const canvas = () => {
                const c = document.createElement("canvas");
                c.width = BW;
                c.height = BH;
                return [c, c.getContext("2d")!] as const;
            };
            const [layer, lg] = canvas();
            wall(lg, r, th.wall);
            feature(lg, glow, r, th);
            g.globalAlpha = BACKDROP_DETAIL;
            g.drawImage(layer, 0, 0);
            g.globalAlpha = 1;
        },
        seed
    );
    const glowTex = new THREE.CanvasTexture(glowCanvas);
    glowTex.magFilter = THREE.NearestFilter;
    glowTex.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    return { map, glow: glowTex };
}

// ---- Fixed tiles ------------------------------------------------------------------------------------

/**
 * The fixed 16 × 16 tiles, painted once: planked top, hay-and-grit, chevron lift and banded
 * cage tiles. (The platform tile is per farm: rockTexture.) Tinted per instance; each doubles as its bump map.
 */
export function tileTextures() {
    return {
        ledge: canvasTex(
            16,
            (g, r) => {
                g.fillStyle = "#d8d8d8";
                g.fillRect(0, 0, 16, 16);
                speckle(g, r, 30, 170, 250);
                g.fillStyle = "rgba(0,0,0,0.3)";
                for (const y of [5, 11]) g.fillRect(0, y, 16, 1);
                g.fillRect(7, 0, 1, 5);
                g.fillRect(12, 6, 1, 5);
                bevel(g);
            },
            4243
        ),
        crumble: canvasTex(
            16,
            (g, r) => {
                // Loose rubble: uneven chips of light and dark grit, split by dark cracks and pits.
                g.fillStyle = "#8a8a8a";
                g.fillRect(0, 0, 16, 16);
                for (let i = 0; i < 18; i++) {
                    const v = Math.floor(120 + r() * 120);
                    g.fillStyle = `rgb(${v},${v},${v})`;
                    g.fillRect(
                        Math.floor(r() * 15),
                        Math.floor(r() * 15),
                        2 + Math.floor(r() * 2),
                        1 + Math.floor(r() * 2)
                    );
                }
                g.fillStyle = "rgba(0,0,0,0.7)";
                for (let i = 0; i < 3; i++) {
                    let x = Math.floor(r() * 16);
                    for (let y = 0; y < 16; y++) {
                        g.fillRect(x, y, 1, 1);
                        if (r() < 0.4) x = (x + (r() < 0.5 ? 15 : 1)) % 16;
                    }
                }
                for (let i = 0; i < 6; i++) g.fillRect(Math.floor(r() * 16), Math.floor(r() * 16), 1, 1);
                speckle(g, r, 40, 40, 240);
            },
            4244
        ),
        belt: canvasTex(
            16,
            (g) => {
                g.fillStyle = "#909090";
                g.fillRect(0, 0, 16, 16);
                g.fillStyle = "#e8e8e8";
                for (let x = 0; x < 16; x += 8) for (let y = 0; y < 16; y++) g.fillRect((x + y) % 16, y, 3, 1);
                g.fillStyle = "#404040";
                g.fillRect(0, 0, 16, 1);
                g.fillRect(0, 15, 16, 1);
            },
            4245
        ),
        door: canvasTex(
            16,
            (g) => {
                g.fillStyle = "#c0c0c0";
                g.fillRect(0, 0, 16, 16);
                g.fillStyle = "#707070";
                for (const x of [3, 8, 13]) g.fillRect(x, 0, 1, 16);
                g.fillStyle = "#f0f0f0";
                g.fillRect(0, 3, 16, 2);
                g.fillRect(0, 11, 16, 2);
                bevel(g);
            },
            4246
        ),
    };
}
