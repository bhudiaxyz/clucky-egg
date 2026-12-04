/**
 * Voxel — the shared voxel grid: its unit, and the builder behind every voxel model.
 *
 * Purpose
 *   One place for what "a voxel" is, so characters, effects and the view agree on the grid.
 *
 * Operations
 *   - VOX: one voxel in world units. One world unit is one farm cell, so a voxel is one game px.
 *   - toVoxel(v): a world coordinate snapped to the voxel grid.
 *   - voxelFaces(boxes): fills a voxel grid from boxes (later boxes paint over earlier ones)
 *     and returns only the faces exposed to air, split into lit and glowing sets. Each voxel
 *     gets a small brightness jitter so the cubes read individually. No DOM.
 *   - voxelPart(boxes, offset, at, extra): a voxel part hung from a joint, at most two meshes
 *     (lit and glow), however many voxels it has.
 *
 * Usage
 *   render/characters.ts builds every model from voxelPart; fx/effects.ts snaps halos with toVoxel.
 *
 * See also: render/characters.ts; CONTRIBUTING.md "9.1 Characters".
 */
import * as THREE from "three";
import {CELL} from "../world/levels";

export const VOX = 1 / CELL;
export const toVoxel = (v: number) => Math.round(v / VOX) * VOX;

/** [x, y, z, w, h, d, colour, glow?] in voxels. glow > 0 makes the voxels emit at that HDR strength. */
export type Box = [number, number, number, number, number, number, number, number?];

export interface FaceSet {
    pos: number[];
    nrm: number[];
    col: number[];
}

/** Unit-cube faces as [normal, 4 corners], wound counter-clockwise seen from outside. */
const FACES = [0, 1, 2].flatMap((ax) =>
    [1, -1].map((s) => {
        const u = (ax + 1) % 3,
            v = (ax + 2) % 3;
        const corner = (a: number, b: number) => {
            const p = [0, 0, 0];
            p[ax] = s > 0 ? 1 : 0;
            p[u] = a;
            p[v] = b;
            return p;
        };
        const quad = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
        const n = [0, 0, 0];
        n[ax] = s;
        return {n, quad: s > 0 ? quad : quad.reverse()};
    })
);

/** Per-voxel brightness: JITTER_BASE plus up to JITTER_RANGE, hashed from the position. */
const JITTER_BASE = 0.9,
    JITTER_RANGE = 0.16;

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

export function voxelFaces(boxes: Box[]): { solid: FaceSet; glow: FaceSet } {
    const grid = new Map<string, { x: number; y: number; z: number; c: number; g: number }>();
    for (const [x0, y0, z0, w, h, d, c, g = 0] of boxes)
        for (let x = x0; x < x0 + w; x++)
            for (let y = y0; y < y0 + h; y++)
                for (let z = z0; z < z0 + d; z++) grid.set(key(x, y, z), {x, y, z, c, g});
    const solid: FaceSet = {pos: [], nrm: [], col: []};
    const glow: FaceSet = {pos: [], nrm: [], col: []};
    const rgb = new THREE.Color();
    for (const {x, y, z, c, g} of grid.values()) {
        const j = JITTER_BASE + JITTER_RANGE * hash(x, y, z);
        rgb.setHex(c).multiplyScalar(g > 0 ? g : j);
        const set = g > 0 ? glow : solid;
        for (const {n, quad} of FACES) {
            if (grid.has(key(x + n[0], y + n[1], z + n[2]))) continue;
            for (const i of [0, 1, 2, 0, 2, 3]) {
                const q = quad[i];
                set.pos.push(x + q[0], y + q[1], z + q[2]);
                set.nrm.push(n[0], n[1], n[2]);
                set.col.push(rgb.r, rgb.g, rgb.b);
            }
        }
    }
    return {solid, glow};
}

function hash(x: number, y: number, z: number) {
    const h = Math.imul(x + 101, 73856093) ^ Math.imul(y + 211, 19349663) ^ Math.imul(z + 307, 83492791);
    return ((h >>> 0) % 997) / 997;
}

function mesh(f: FaceSet, mat: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(f.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(f.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(f.col, 3));
    g.scale(VOX, VOX, VOX);
    return new THREE.Mesh(g, mat);
}

/**
 * A voxel part hung from a joint: the joint sits at `at` (voxels, parent space) and the boxes
 * are shifted by `offset` (voxels) so the joint lands where the part should pivot.
 */
export function voxelPart(boxes: Box[], offset: number[], at: number[], extra: THREE.MeshStandardMaterialParameters = {}) {
    const joint = new THREE.Group();
    joint.position.set(at[0] * VOX, at[1] * VOX, at[2] * VOX);
    const {solid, glow} = voxelFaces(boxes);
    for (const [f, mat] of [
        [solid, new THREE.MeshStandardMaterial({vertexColors: true, roughness: 0.75, ...extra})],
        [glow, new THREE.MeshBasicMaterial({vertexColors: true, toneMapped: false})],
    ] as const) {
        if (!f.pos.length) continue;
        const m = mesh(f, mat);
        m.position.set(offset[0] * VOX, offset[1] * VOX, offset[2] * VOX);
        joint.add(m);
    }
    return joint;
}
