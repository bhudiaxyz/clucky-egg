/**
 * Palette — every colour: a theme per farm, fixed character and prop colours, and UI colours.
 *
 * Purpose
 *   Keeps colour out of the rendering and UI code, so a farm's whole look (platforms, plank
 *   tops, ladders, the sky behind the farm, the lamp) can be retuned in one place.
 *
 * Operations
 *   - THEMES / themeFor(n): each hand-built farmyard has its own theme (THEMES[n]); every other
 *     level (the later passes, generated farms) gets a seeded one (golden-ratio hue steps,
 *     random styles), so the same layout looks new on each pass. A theme sets the platform,
 *     plank, ladder and lift colours, the backdrop gradient (top to bottom), a glow accent
 *     (edge strips, lift lights), the platform texture, the back wall's rock and feature
 *     layer (barn planks, hay, hills, rafters, windows, bales, stars: farm-like, never a cave),
 *     ambient motes, and the hemisphere light's sky / ground tints.
 *   - COLORS: fixed colours for Harry, eggs, grain, the cage and the duck.
 *   - hdr(hex, k): a colour scaled above 1, for materials that should bloom.
 *   - applyUiColors(): writes COLORS.ui into CSS custom properties at start-up.
 *
 * Usage
 *   render/view.ts reads themeFor(game.n) on every build; styles.css reads the CSS vars.
 *
 * Highlights
 *   - Backdrops are farm skies, top to bottom: night, dawn, harvest dusk and the like, kept dark
 *     so the play stands out. They match the UI's night-navy, yolk and barn-red (COLORS.ui).
 *   - Egg colours cycle through EGG_CYCLE, which is what makes them glint.
 *
 * See also: render/view.ts, render/paint.ts, styles.css; CONTRIBUTING.md "11. Palette and themes".
 */
import * as THREE from "three";
import {rng} from "../core/random";

/** Platform body texture: wood and hay (render/paint.ts). */
export type RockStyle = "boards" | "beam" | "bale" | "crate" | "bark";
export type BackStyle = "none" | "hills" | "beams" | "windows" | "bales" | "stars";
/** Ambient particles: dust drifting, pollen rising, chaff falling, fireflies blinking (fx/effects.ts). */
export type MoteKind = "dust" | "pollen" | "chaff" | "fireflies";
/** Back-wall surface, painted procedurally (seeded per farm) over the sky; "open" is sky alone. */
export type WallStyle = "planks" | "clapboard" | "hay" | "plaster" | "open";

export interface Theme {
    name: string;
    rock: number;
    ledge: number;
    crumble: number;
    belt: number;
    /** Edge strips, portal and portal light. */
    glow: number;
    /** Backdrop gradient stops, top to bottom. */
    bars: string[];
    /** Rock block texture pattern. */
    rockStyle: RockStyle;
    /** What is painted on the back wall over the gradient. */
    back: BackStyle;
    /** The back wall's natural rock. */
    wall: WallStyle;
    /** Ambient particles drifting through the farm, and their colour. */
    motes: MoteKind;
    mote: number;
    /** Hemisphere light: sky (from above) and ground (from below) tints. */
    sky: number;
    ground: number;
}

/** Compact theme rows: [name, rock, ledge, crumble, belt, glow, bars, rockStyle, back, motes, mote, sky, ground]. */
type Row = [
    string,
    number,
    number,
    number,
    number,
    number,
    string[],
    RockStyle,
    BackStyle,
    MoteKind,
    number,
    number,
    number,
];

/** Back-wall rock per hand-built farm, in level order. */
const WALLS: WallStyle[] = ["planks", "hay", "open", "open", "clapboard", "plaster", "open", "planks"];

/** One theme per hand-built farm, in level order, each chosen to suit its name. */
const ROWS: Row[] = [
    [
        "Hen House",
        0x8a5a32,
        0xd9a05b,
        0xe0b878,
        0x5d6b78,
        0xffb35c,
        ["#0c1626", "#1d3557", "#4a4a6a", "#c97a3e", "#1a120a"],
        "boards",
        "beams",
        "dust",
        0xffd0a0,
        0xffd8b0,
        0x40302a,
    ],
    [
        "Barn Loft",
        0x9a6a3a,
        0xe0c07a,
        0xe8d090,
        0x5a5a7a,
        0xffe07a,
        ["#140c04", "#3d2a0a", "#8a5a1a", "#e0a040", "#1a1206"],
        "bale",
        "bales",
        "chaff",
        0xfff0c0,
        0xfff0d0,
        0x4a3a20,
    ],
    [
        "Lift Off",
        0x6a5444,
        0x7a9ad0,
        0xa0b8e0,
        0x6a5a48,
        0x7ad7ff,
        ["#030814", "#0b1d3d", "#1f4a7a", "#5a8fc0", "#06101e"],
        "crate",
        "stars",
        "fireflies",
        0xffe2a0,
        0xc8d4ff,
        0x2a3040,
    ],
    [
        "Crossroads",
        0x7a6a3a,
        0x8cbf5a,
        0xb8dc88,
        0x5a4d6b,
        0xb6ff6a,
        ["#030d06", "#0d2a14", "#24552a", "#6a9a3a", "#081208"],
        "beam",
        "hills",
        "pollen",
        0xe0ff90,
        0xd0ffc0,
        0x203020,
    ],
    [
        "Ladder Maze",
        0x5e4a38,
        0x8ac0a0,
        0xb8e0c8,
        0x4a6b5a,
        0x7affd0,
        ["#06141a", "#0e2e3a", "#1f5a5e", "#5a9a8a", "#08161a"],
        "boards",
        "beams",
        "pollen",
        0xc0ff6a,
        0xc8f0e0,
        0x182a28,
    ],
    [
        "Pit Stop",
        0x6a4428,
        0x9a6a4a,
        0xc89a70,
        0x5a6a6a,
        0xff9a5a,
        ["#080404", "#1e100c", "#3a2018", "#6a3a22", "#0c0606"],
        "bark",
        "bales",
        "chaff",
        0xa0d0ff,
        0xf0c8b0,
        0x2a1a14,
    ],
    [
        "Skyway",
        0x8a8478,
        0xd0dcf0,
        0xe8f0ff,
        0x6a5a48,
        0xd0e8ff,
        ["#04060c", "#10203a", "#2a4a6a", "#d0905a", "#080a14"],
        "crate",
        "stars",
        "fireflies",
        0xe8f0ff,
        0xe0e8ff,
        0x202838,
    ],
    [
        "Coop de Grace",
        0x7a2e22,
        0xe0b040,
        0xf0d070,
        0x3a3a52,
        0xffd040,
        ["#0a0818", "#1c1840", "#3e2f5a", "#c08a3a", "#120c08"],
        "beam",
        "windows",
        "fireflies",
        0xffd060,
        0xffd0a0,
        0x400a14,
    ],
];

export const THEMES: Theme[] = ROWS.map(
    ([name, rock, ledge, crumble, belt, glow, bars, rockStyle, back, motes, mote, sky, ground], i) => ({
        wall: WALLS[i],
        name,
        rock,
        ledge,
        crumble,
        belt,
        glow,
        bars,
        rockStyle,
        back,
        motes,
        mote,
        sky,
        ground,
    })
);

const ROCK_STYLES: RockStyle[] = ["boards", "beam", "bale", "crate", "bark"];
const BACK_STYLES: BackStyle[] = ["none", "hills", "beams", "windows", "bales", "stars"];
const MOTES: MoteKind[] = ["dust", "pollen", "chaff", "fireflies"];
const WALL_STYLES: WallStyle[] = ["planks", "clapboard", "hay", "plaster", "open"];

/** A seeded theme for every farm without a hand-built one: its own hue, styles and motes. */
function generatedTheme(n: number): Theme {
    const r = rng(n * 7919 + 13);
    const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
    const col = (h: number, s: number, l: number) =>
        new THREE.Color().setHSL(((h % 1) + 1) % 1, s, l, THREE.SRGBColorSpace);
    const hex = (h: number, s: number, l: number) => col(h, s, l).getHex();
    const css = (h: number, s: number, l: number) => `#${col(h, s, l).getHexString()}`;
    // Golden-ratio hue steps keep neighbouring farms far apart on the colour wheel.
    const h = (n * 0.618034) % 1;
    const sat = 0.3 + r() * 0.4;
    const bh = h + (r() - 0.5) * 0.15;
    return {
        name: `Farm ${n + 1}`,
        // Platforms are wood: a brown whatever the farm's hue, a little warmer or greyer per farm.
        rock: hex(0.06 + (r() - 0.5) * 0.05, 0.25 + r() * 0.25, 0.22 + r() * 0.1),
        ledge: hex(h + 0.04, sat, 0.55 + r() * 0.15),
        crumble: hex(h, sat * 0.6, 0.4),
        belt: hex(h + 0.5, 0.15, 0.4),
        glow: hex(h + (r() - 0.5) * 0.2, 1, 0.65),
        bars: [
            css(bh, 0.6, 0.03),
            css(bh, 0.6, 0.08),
            css(bh + 0.03, 0.55, 0.16),
            css(bh + 0.06, 0.6, 0.3),
            css(bh, 0.6, 0.04),
        ],
        rockStyle: pick(ROCK_STYLES),
        back: pick(BACK_STYLES),
        wall: pick(WALL_STYLES),
        motes: pick(MOTES),
        mote: hex(h + 0.1, 0.8, 0.75),
        sky: hex(h, 0.3, 0.78),
        ground: hex(h + 0.5, 0.3, 0.15),
    };
}


export const COLORS = {
    /** Harry: flannel (red with cream checks), faded denim, green wellies, ginger beard. */
    shirt: 0xc8402e,
    check: 0xf2e2c4,
    overalls: 0x5a7fb0,
    skin: 0xf0b890,
    straw: 0xe8c860,
    boots: 0x3f6b34,
    beard: 0xb4622a,
    kerchief: 0x2a5aa8,
    lamp: 0xfff2c0,
    lampLight: 0xffe0a0,
    /** Lamp blink while the clock is nearly out. */
    lampDanger: 0xff3020,
    /** Landing / jump dust (dim so the additive sparks stay under the bloom threshold). */
    dust: 0x5a5046,
    egg: 0xfff1c9,
    eggCycle: [0xfff1c9, 0xffe9a8, 0xffffff, 0xffd25a, 0x9af0ff],
    seed: 0xf2b134,
    seedDark: 0xb97a1c,
    ladder: 0xd8a860,
    ladderDark: 0x8a5a2a,
    lift: 0xff9a3a,
    liftGlow: 0xffc27a,
    cage: 0x9aa4b8,
    cageGlow: 0xffd25a,
    eye: 0xff3a5a,
    feather: 0xfff8e8,
    ui: {
        bg: "#0c1626",
        ink: "#fff6e4",
        dim: "#c9bfa6",
        accent: "#ffc22e",
        air: "#78d64b",
        danger: "#ef4b36",
    },
};

export function themeFor(n: number): Theme {
    return n < THEMES.length ? THEMES[n] : generatedTheme(n);
}

/** Linear-space colour scaled by k (k > 1 crosses the bloom threshold). */
export function hdr(hex: number, k: number) {
    return new THREE.Color(hex).multiplyScalar(k);
}

export function applyUiColors() {
    const s = document.documentElement.style;
    for (const [k, v] of Object.entries(COLORS.ui)) s.setProperty(`--${k}`, v);
}
