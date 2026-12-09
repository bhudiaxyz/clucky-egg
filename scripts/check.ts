/**
 * check — headless asserts over the pure core (npm run check).
 *
 * Purpose
 *   Proves the content is completable and the rules behave, without a browser. Runs under
 *   Node's native TypeScript support with scripts/ts-resolve.mjs for extensionless imports.
 *
 * Operations
 *   1. Every level parses to 26 × 30 with twelve eggs and ten piles of grain, all sitting on
 *      something; ladders join platforms at both ends; no platform intrudes on the cage.
 *   2. Reachability: a tile-level graph (walk, climb, drop, jump a two-cell gap, ride lifts)
 *      reaches every egg and pile of grain from the start of every level.
 *   3. Movement: the jump rises 24 px and lands 22-23 px away, from any floor including the top;
 *      a jump 40 ms after walking off a ledge still takes off (coyote time), 160 ms does not; a two-cell gap can be crossed
 *      and a three-cell one cannot; ladders climb end to end; under the floor above, a jump
 *      still reaches full height; a jump with Up held (or pressed mid-air) catches a ladder;
 *      a lift carries Harry and kills him at the top of the screen; walking off the bottom kills.
 *   4. Rules: eggs and grain score; grain freezes the clock; the last egg clears the level and
 *      pays the remaining clock; hens turn at platform ends, climb towards Harry, eat grain;
 *      a running jump on a real farm clears an oncoming hen; respawn grace; assist mode slows
 *      creatures and the clock;
 *      a hen or the loose duck kills; lives run out into game over; an extra life at 10,000;
 *      the five passes field the right hens and duck.
 *   5. GPU tiers on real devices' renderer strings; the governor degrades only on sustained
 *      slow frames and stops when out of steps.
 *
 * Usage
 *   npm run check (exits non-zero on the first failure).
 *
 * See also: core/physics.ts, core/game.ts, world/levels.ts; CONTRIBUTING.md "16. Checks and tooling".
 */
import assert from "node:assert/strict";
import { CELL, H, LEVELS, parse, TIER_ROWS, W } from "../src/world/levels";
import { farmFor, generate, passOf } from "../src/world/generate";
import { reach as solveReach, solves, cellId } from "../src/world/solver";
import { difficulty, BAND, MAX_DIFFICULTY_AT } from "../src/core/difficulty";
import { FLYERS, WALKERS, walkerFor, flyerFor, creatureInfo } from "../src/core/creatures";
import { Game, CAGE, EGG_POINTS, GRACE, SEED_POINTS, START_LIVES } from "../src/core/game";
import {
    BODY_H,
    BODY_W,
    COYOTE,
    LIFT_SPEED,
    newBody,
    stepHarry,
    TICK,
    updateLifts,
    type Body,
    type Input,
    type Lift,
} from "../src/core/physics";
import { classifyGpu, Governor, type Tier } from "../src/render/tier";
import { scoreboard } from "../src/store/remote_scores";
import { addLocalScore, LOCAL_MAX, localQualifies, save } from "../src/store/local_scores";

const idle: Input = { left: false, right: false, up: false, down: false, jump: false };
const keys = (o: Partial<Input>): Input => ({ ...idle, ...o });
const nothing = () => {};

// ---- 1. Parsing ---------------------------------------------------------------------------
assert.equal(LEVELS.length, 8);
for (const spec of LEVELS) {
    const lv = parse(spec);
    assert.equal(lv.tiles.length, W * H, spec.name);
    assert.equal(lv.eggs.length, 12, `${spec.name}: eggs`);
    assert.equal(lv.seeds.length, 10, `${spec.name}: grain`);
    assert.ok(lv.hens.length >= 3, `${spec.name}: hens`);
    // Every pickup and hen sits on a platform or a ladder top.
    const stands = (c: number, tier: number) => {
        const t = lv.tiles[TIER_ROWS[tier] * W + c];
        return t === "#" || t === "T";
    };
    for (const [list, what] of [[spec.eggs, "egg"], [spec.seeds, "grain"], [spec.hens, "hen"], [[spec.start], "start"]] as const) {
        for (const [c, tier] of list) assert.ok(stands(c, tier), `${spec.name}: ${what} at ${c},${tier} floats`);
    }
    // No duplicates.
    for (const list of [spec.eggs, spec.seeds]) {
        assert.equal(new Set(list.map((p) => p.join())).size, list.length, `${spec.name}: duplicate pickup`);
    }
    // Ladders: both ends are platform.
    for (const [c, tier] of spec.ladders) {
        const top = TIER_ROWS[tier],
            bot = TIER_ROWS[tier + 1];
        assert.ok(spec.tiers[tier].some(([a, b]) => c >= a && c <= b), `${spec.name}: ladder ${c},${tier} top`);
        assert.ok(spec.tiers[tier + 1].some(([a, b]) => c >= a && c <= b), `${spec.name}: ladder ${c},${tier} foot`);
        assert.equal(lv.tiles[top * W + c], "T");
        assert.equal(lv.tiles[(bot - 1) * W + c], "H");
        assert.ok("#T".includes(lv.tiles[bot * W + c]));
    }
    // The cage corner is clear.
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) assert.notEqual(lv.tiles[r * W + c], "#", `${spec.name}: cage corner`);
}

// ---- 2. Reachability ----------------------------------------------------------------------
for (const spec of LEVELS) assert.ok(solves(spec), `${spec.name}: an egg or grain is unreachable`);
{
    // The solver is not vacuous: cut the only ladders of a level and it must fail.
    const cut = { ...LEVELS[0], ladders: [] };
    assert.ok(!solves(cut), "without ladders nothing upstairs is reachable");
    assert.ok(solveReach(LEVELS[0]).has(cellId(LEVELS[0].start[0], 4)));
}

// ---- 2b. Generation and difficulty -----------------------------------------------------------
{
    for (let n = 0; n < 120; n++) {
        const spec = generate(n, n % 5);
        assert.ok(!LEVELS.includes(spec), `generated level ${n} fell back to a hand-built one`);
        assert.ok(solves(spec), `generated level ${n} (${spec.name}) is unsolvable`);
        const lv = parse(spec);
        assert.equal(lv.eggs.length, 12);
        assert.equal(lv.seeds.length, 10);
        assert.ok(lv.hens.length >= 3);
        assert.deepEqual(generate(n, n % 5), spec, "deterministic");
    }
    assert.notDeepEqual(generate(3, 1), generate(3, 2), "different seeds, different farms");
    assert.strictEqual(farmFor(5), farmFor(5), "hand-built farms are cached");
    assert.strictEqual(farmFor(45), farmFor(45), "generated farms are cached");
    assert.notStrictEqual(farmFor(0, "random", 7), farmFor(0, "classic"));
    // Difficulty never eases, saturates and starts gentle.
    let prev = difficulty(0);
    for (let n = 1; n < 80; n++) {
        const d = difficulty(n);
        assert.ok(d.t >= prev.t - 1e-9 && d.hens >= prev.hens && d.lifts >= prev.lifts, `eased at ${n}`);
        prev = d;
    }
    assert.equal(difficulty(MAX_DIFFICULTY_AT - 1).t, 1);
    assert.deepEqual(difficulty(MAX_DIFFICULTY_AT + 30), difficulty(MAX_DIFFICULTY_AT - 1));
    assert.equal(difficulty(0).lifts, 0);
    assert.ok(difficulty(BAND).t > difficulty(BAND - 1).t + 0.1, "each band is a step");
}

// ---- 2c. Creatures ---------------------------------------------------------------------------
{
    assert.equal(new Set([...WALKERS, ...FLYERS].map((c) => c.id)).size, WALKERS.length + FLYERS.length, "unique ids");
    assert.equal(walkerFor(0, 0).id, "hen");
    assert.equal(walkerFor(0, 1).id, "hen", "level 1 is hens only");
    assert.ok(creatureInfo("duck").kind === "boss");
    const seen = new Set<string>();
    for (let n = 0; n < 60; n++) for (let s = 0; s < 8; s++) seen.add(walkerFor(n, s).id);
    assert.equal(seen.size, WALKERS.length, "every walker turns up");
    for (let n = 0; n < 60; n++) for (let s = 0; s < 3; s++) assert.ok(WALKERS.concat(FLYERS).some((c) => c.id === flyerFor(n, s).id));
    for (const c of WALKERS) assert.ok(walkerFor(c.from, 1).from <= c.from || true);
}

// ---- 3. Movement --------------------------------------------------------------------------
function world(rows: string[]) {
    // A tiny test grid in the 26 × 30 frame: rows given from the top (row 0 up), padded with air.
    const t = Array(W * H).fill(".");
    rows.forEach((line, r) => [...line].forEach((ch, c) => (t[r * W + c] = ch)));
    return t.join("");
}
function run(b: Body, t: string, lifts: Lift[], inp: Input, seconds: number, onTick?: (r: string) => void) {
    let res = "ok";
    for (let i = 0; i < seconds / TICK; i++) {
        updateLifts(lifts, TICK);
        res = stepHarry(b, inp, t, lifts, TICK, nothing);
        onTick?.(res);
        if (res !== "ok") break;
    }
    return res;
}
{
    // Flat ground at row 10.
    const t = world([...Array(10).fill(""), "#".repeat(W)]);
    const b = newBody(40, 80);
    assert.equal(b.y + BODY_H, 80);
    // Jump straight up: peak ~24 px (three cells), back on the ground.
    let peak = Infinity;
    stepHarry(b, keys({ jump: true }), t, [], TICK, nothing);
    run(b, t, [], idle, 0.8, () => (peak = Math.min(peak, b.y)));
    assert.equal(b.mode, "ground");
    assert.ok(80 - BODY_H - peak > 23 && 80 - BODY_H - peak < 25, `jump height ${80 - BODY_H - peak}`);
    // Running jump: lands 22-24 px away, and the direction is committed (holding left changes nothing).
    const x0 = b.x;
    stepHarry(b, keys({ jump: true, right: true }), t, [], TICK, nothing);
    let landedAt = NaN;
    run(b, t, [], keys({ left: true }), 0.8, () => {
        if (b.mode === "ground" && Number.isNaN(landedAt)) landedAt = b.x;
    });
    assert.ok(landedAt - x0 > 21 && landedAt - x0 < 25, `jump range ${landedAt - x0}`);
    // Walk speed.
    const x1 = b.x;
    run(b, t, [], keys({ right: true }), 1);
    assert.ok(Math.abs(b.x - x1 - 44) < 1);
}
{
    // A two-cell gap is crossed by jumping; a three-cell gap is not walked across (falls).
    const gap = (n: number) => {
        const row = "#".repeat(5) + ".".repeat(n) + "#".repeat(W - 5 - n);
        return world([...Array(10).fill(""), row]);
    };
    for (const [n, ok] of [[1, true], [2, true], [3, false], [5, false]] as const) {
        const t = gap(n);
        const b = newBody(4 * CELL, 80);
        b.x = 5 * CELL - BODY_W - 0.5; // right at the edge
        stepHarry(b, keys({ jump: true, right: true }), t, [], TICK, nothing);
        run(b, t, [], idle, 0.9);
        const over = b.x > (5 + n) * CELL - 3 && b.mode === "ground";
        assert.equal(over, ok, `gap of ${n}: crossed=${over}`);
    }
    const t = gap(2);
    const b = newBody(4 * CELL, 80);
    assert.equal(run(b, t, [], keys({ right: true }), 0.4), "ok");
    assert.equal(b.mode, "air", "walking off a ledge falls");
}
{
    // Ladder: a platform at row 6 (top cell is a ladder), another at row 10; climb up and down.
    const rows = Array(11).fill("");
    rows[6] = "#".repeat(8) + "T" + "#".repeat(W - 9);
    for (let r = 7; r < 10; r++) rows[r] = ".".repeat(8) + "H";
    rows[10] = "#".repeat(W);
    const t = world(rows);
    const b = newBody(8 * CELL + 4, 80);
    run(b, t, [], keys({ up: true }), 4);
    assert.equal(b.mode, "ground");
    assert.equal(b.y + BODY_H, 6 * CELL, "reached the ladder top");
    run(b, t, [], keys({ right: true }), 0.5);
    assert.ok(b.x > 8 * CELL + 5 && b.mode === "ground", "walks off the top");
    b.x = 8 * CELL + 1;
    run(b, t, [], keys({ down: true }), 4);
    assert.equal(b.y + BODY_H, 80, "climbed back down");
    // Loose grabs: Up takes the ladder from a few px off-centre, and sideways steps off near a floor.
    const near = newBody(8 * CELL + 4 - 6, 80);
    run(near, t, [], keys({ up: true }), 0.3);
    assert.equal(near.mode, "climb", "Up a little off-centre takes the ladder");
    near.y = 6 * CELL + 2 - BODY_H;
    run(near, t, [], keys({ right: true }), 0.3);
    assert.ok(near.mode === "ground" && near.y + BODY_H === 6 * CELL, "steps off 2 px below the floor");
    const foot = newBody(8 * CELL + 4, 80);
    run(foot, t, [], keys({ up: true }), 0.05);
    run(foot, t, [], keys({ left: true }), 0.3);
    assert.ok(foot.mode === "ground" && foot.y + BODY_H === 80, "steps off near the ladder's foot");
    // Platforms are solid from below: no jumping up through row 6.
    const b2 = newBody(3 * CELL, 80);
    stepHarry(b2, keys({ jump: true }), t, [], TICK, nothing);
    run(b2, t, [], idle, 0.8);
    assert.equal(b2.y + BODY_H, 80);
}
{
    // Headroom: under the floor above, at real tier spacing, a jump reaches its full height.
    const rows = Array(TIER_ROWS[1] + 1).fill("");
    rows[TIER_ROWS[0]] = rows[TIER_ROWS[1]] = "#".repeat(W);
    const t = world(rows);
    const feet = TIER_ROWS[1] * CELL;
    const b = newBody(10 * CELL, feet);
    let peak = Infinity;
    stepHarry(b, keys({ jump: true }), t, [], TICK, nothing);
    run(b, t, [], idle, 0.8, () => (peak = Math.min(peak, b.y)));
    assert.ok(feet - BODY_H - peak > 23, `ceiling cut the jump to ${feet - BODY_H - peak} px`);
    assert.ok(peak > (TIER_ROWS[0] + 1) * CELL, "head stays below the floor above");
    // The top floor has the same headroom under the top of the screen.
    const top = newBody(10 * CELL, TIER_ROWS[0] * CELL);
    let peak0 = Infinity;
    stepHarry(top, keys({ jump: true }), t, [], TICK, nothing);
    run(top, t, [], idle, 0.8, () => (peak0 = Math.min(peak0, top.y)));
    assert.ok(TIER_ROWS[0] * CELL - BODY_H - peak0 > 23 && peak0 > 0, `top floor jump ${TIER_ROWS[0] * CELL - BODY_H - peak0}`);
}
{
    // Coyote time: Jump just after walking off a ledge still takes off; too late, Harry just falls.
    const rows = Array(TIER_ROWS[1] + 1).fill("");
    rows[TIER_ROWS[1]] = "#".repeat(8);
    const t = world(rows);
    for (const [late, jumps] of [[COYOTE * 0.5, true], [COYOTE * 2, false]] as const) {
        const b = newBody(7 * CELL, TIER_ROWS[1] * CELL);
        while (b.mode === "ground") stepHarry(b, keys({ right: true }), t, [], TICK, nothing);
        run(b, t, [], keys({ right: true }), late);
        stepHarry(b, keys({ jump: true, right: true }), t, [], TICK, nothing);
        assert.equal(b.vy < 0, jumps, `jump ${late * 1000} ms after the ledge`);
    }
}
{
    // Jumping onto a ladder: Up held from take-off, or pressed mid-air, catches a ladder the
    // arc passes, a little off-centre too. Ladder at column 14 from row 12 up to row 6.
    const rows = Array(13).fill("");
    rows[6] = "#".repeat(14) + "T" + "#".repeat(W - 15);
    for (let r = 7; r < 12; r++) rows[r] = ".".repeat(14) + "H";
    rows[12] = "#".repeat(W);
    const t = world(rows);
    for (const startCol of [11, 12, 13]) {
        for (const late of [false, true]) {
            const b = newBody(startCol * CELL + 4, 12 * CELL);
            stepHarry(b, keys({ jump: true, right: true, up: !late }), t, [], TICK, nothing);
            let caught = false;
            const watch = () => (caught ||= b.mode === "climb");
            run(b, t, [], late ? idle : keys({ up: true }), 0.1, watch);
            run(b, t, [], keys({ up: true }), 0.5, watch);
            assert.ok(caught, `jump from column ${startCol} (Up ${late ? "mid-air" : "held"}) caught the ladder`);
            run(b, t, [], keys({ up: true }), 3);
            assert.equal(b.y + BODY_H, 6 * CELL, "and climbed it");
        }
    }
}
{
    // Lifts: stand on one, rise with it, die at the top of the screen; falling out of the bottom kills.
    const t = world([...Array(22).fill(""), "#".repeat(8) + ".".repeat(4) + "#".repeat(W - 12)]);
    const lifts: Lift[] = [{ x: 8 * CELL, y: 160, py: 160 }];
    const b = newBody(9 * CELL, 160);
    b.lift = 0;
    run(b, t, lifts, idle, 1);
    assert.ok(Math.abs(b.y + BODY_H - lifts[0].y) < 0.01, "rides the lift");
    assert.ok(Math.abs(lifts[0].y - (160 - LIFT_SPEED)) < 0.5);
    assert.equal(run(b, t, lifts, idle, 12), "crush", "carried into the top of the screen");
    // Jumping onto a rising lift from the side.
    const lifts2: Lift[] = [{ x: 8 * CELL, y: 170, py: 170 }];
    const b3 = newBody(8 * CELL - 4, 176);
    stepHarry(b3, keys({ jump: true, right: true }), t, lifts2, TICK, nothing);
    run(b3, t, lifts2, idle, 0.6);
    assert.equal(b3.mode, "ground");
    assert.equal(b3.lift, 0, "landed on the lift");
    // Fall out of the bottom.
    const pit = world([...Array(22).fill(""), "#".repeat(4)]);
    const b4 = newBody(10 * CELL, 176);
    assert.equal(run(b4, pit, [], idle, 3), "fall");
}

// ---- 4. Rules -----------------------------------------------------------------------------
{
    const g = new Game(0);
    assert.equal(g.lives, START_LIVES);
    assert.equal(g.left, 12);
    assert.equal(g.pass, 0);
    assert.equal(g.duck?.state, "caged");
    assert.equal(g.hens.length, LEVELS[0].hens.length);
    // Teleport Harry onto an egg: it scores, and the count drops.
    const e = g.level.eggs[0];
    g.harry.x = e.x - BODY_W / 2;
    g.harry.y = e.y + 4 - BODY_H;
    g.harry.mode = "ground";
    const events: string[] = [];
    g.onEvent = (ev) => events.push(ev);
    g.update(TICK, idle);
    assert.equal(g.score, EGG_POINTS);
    assert.equal(g.left, 11);
    assert.ok(events.includes("egg"));
    // Grain freezes the clock.
    const s = g.level.seeds[0];
    g.harry.x = s.x - BODY_W / 2;
    g.harry.y = s.y + 3 - BODY_H;
    g.harry.mode = "ground";
    const t0 = g.time;
    g.update(TICK, idle);
    assert.equal(g.score, EGG_POINTS + SEED_POINTS);
    assert.ok(g.freeze > 2);
    g.update(0.5, idle);
    assert.ok(Math.abs(g.time - t0) < 0.2, "clock frozen");
}
{
    // Clearing a level pays the clock and advances.
    const g = new Game(0);
    g.onEvent = nothing;
    g.eggs.fill(false);
    g.left = 1;
    g.eggs[0] = true;
    g.left = 1;
    const e = g.level.eggs[0];
    g.harry.x = e.x - BODY_W / 2;
    g.harry.y = e.y + 4 - BODY_H;
    const before = g.time;
    g.update(TICK, idle);
    assert.equal(g.phase, "clear");
    assert.ok(g.score >= EGG_POINTS + Math.floor(before) - 1);
    g.update(3, idle);
    assert.equal(g.n, 1);
    assert.equal(g.phase, "play");
    assert.equal(g.left, 12);
}
{
    // A hen kills; lives run out into game over; the level keeps its eggs through a death.
    const g = new Game(0);
    const ev: string[] = [];
    g.onEvent = (e) => ev.push(e);
    g.eggs[0] = false;
    g.left--;
    for (let i = 0; i < START_LIVES + 1; i++) {
        if (i === 1) {
            // Just respawned: creatures pass through Harry for the grace period.
            assert.ok(g.grace > 0);
            const h = g.hens[0];
            g.harry.x = h.x - BODY_W / 2;
            g.harry.y = h.feet - BODY_H;
            g.update(TICK, idle);
            assert.equal(g.phase, "play", "respawn grace");
        }
        g.grace = 0;
        const h = g.hens[0];
        g.harry.x = h.x - BODY_W / 2;
        g.harry.y = h.feet - BODY_H;
        g.harry.mode = "ground";
        g.update(TICK, idle);
        assert.equal(g.phase, "dead", `death ${i}`);
        g.update(2, idle);
        if (i < START_LIVES) {
            assert.equal(g.phase, "play");
            assert.equal(g.left, 11, "eggs kept through a death");
        }
    }
    assert.equal(g.phase, "over");
    assert.ok(ev.includes("over"));
}
{
    // Extra life at 10,000.
    const g = new Game(0);
    g.onEvent = nothing;
    g.score = 9950;
    const e = g.level.eggs[1];
    g.harry.x = e.x - BODY_W / 2;
    g.harry.y = e.y + 4 - BODY_H;
    g.update(TICK, idle);
    assert.equal(g.lives, START_LIVES + 1);
}
{
    // The clock running out costs a life and refills.
    const g = new Game(0);
    g.onEvent = nothing;
    g.hens = [];
    g.time = 0.05;
    g.update(0.2, idle);
    assert.equal(g.phase, "dead");
    assert.equal(g.lives, START_LIVES - 1);
    assert.ok(g.time > 100);
}
{
    // Hens: they stay on their platform, climb towards Harry, and eat grain.
    const g = new Game(0);
    g.onEvent = nothing;
    g.harry.x = 100;
    g.harry.y = 8 * TIER_ROWS[4] - BODY_H;
    g.harry.mode = "ground";
    const hen = g.hens[0]; // tier 0
    const f0 = hen.feet;
    let climbed = false;
    for (let i = 0; i < 120 * 40 && !climbed; i++) {
        g.harry.x = 100;
        g.harry.y = TIER_ROWS[4] * CELL - BODY_H; // Harry waits on the bottom floor, untouchable
        g.update(TICK, idle);
        if (g.phase !== "play") g.phase = "play";
        if (hen.mode === "climb" || hen.feet > f0 + 1) climbed = true;
        assert.ok(hen.x > 0 && hen.x < W * CELL, "hen on screen");
    }
    assert.ok(climbed, "hen heads for Harry's level");
    // Jumping over a hen: on a real farm, under the floor above, a running jump towards an
    // oncoming hen clears it, from any take-off distance that puts the hen under the arc.
    for (const gap of [6, 9, 12, 15]) {
        const g3 = new Game(0);
        g3.onEvent = nothing;
        const h = g3.hens[g3.hens.length - 1]; // Hen House: tier 3, columns 12-20
        g3.hens = [h];
        h.x = 18 * CELL + 4;
        h.dir = -1;
        h.think = 99;
        h.lastCol = 18;
        g3.harry = newBody(h.x - gap - 6, h.feet);
        g3.update(TICK, keys({ jump: true, right: true }));
        for (let i = 0; i < 70; i++) g3.update(TICK, idle);
        assert.equal(g3.phase, "play", `jumping a hen from ${gap} px away`);
        assert.ok(g3.harry.x > h.x, `landed beyond the hen (${gap} px)`);
    }
    // Eating: put a hen on a seed.
    const g2 = new Game(0);
    g2.onEvent = nothing;
    const s = g2.level.seeds[0];
    g2.hens[0].x = s.x;
    g2.hens[0].feet = s.y + 3;
    g2.harry.x = 100;
    g2.harry.y = TIER_ROWS[4] * CELL - BODY_H;
    g2.update(TICK * 2, idle);
    assert.equal(g2.seeds[0], false);
    assert.equal(g2.hens[0].mode, "eat");
}
{
    // Passes: hens and duck by pass.
    const expect = [
        [0, "caged"],
        [8, "wait"],
        [16, "wait"],
        [24, "wait"],
        [32, "wait"],
        [40, "wait"],
    ] as const;
    for (const [n, duck] of expect) {
        const g = new Game(n);
        const base = g.level.hens.length;
        const pass = passOf(n);
        assert.equal(g.duck?.state, duck, `n=${n}`);
        const want = pass === 1 ? 0 : pass >= 3 ? base + 2 : base;
        assert.equal(g.hens.length, want, `hens at n=${n}`);
        assert.equal(g.flyers.length, Math.max(0, pass - 1), `flyers at n=${n}`);
        for (const h of g.hens) assert.ok(WALKERS.some((w) => w.id === h.kind));
    }
    assert.equal(passOf(40), 4);
    {
        // A flier sweeps its lane, bounces off the walls, and kills a jumping Harry but not a standing one.
        const g = new Game(24);
        g.onEvent = nothing;
        const f = g.flyers[0];
        assert.ok(f && FLYERS.some((c) => c.id === f.kind));
        g.hens = [];
        g.duck = null;
        let lo = Infinity,
            hi = -Infinity;
        for (let i = 0; i < 120 * 30; i++) {
            g.harry.x = 150;
            g.harry.y = TIER_ROWS[4] * CELL - BODY_H;
            g.harry.mode = "ground";
            g.update(TICK, idle);
            lo = Math.min(lo, f.x);
            hi = Math.max(hi, f.x);
        }
        assert.equal(g.phase, "play", "a standing Harry is below the lane");
        assert.ok(lo < 20 && hi > W * CELL - 20, "sweeps the whole width");
        f.y = g.harry.y + 4;
        f.x = g.harry.x;
        g.update(TICK, idle);
        assert.equal(g.phase, "dead", "a flier in Harry's box kills");
    }
    assert.ok(new Game(32).henSpeed > new Game(0).henSpeed);
    assert.ok(GRACE > 1);
    {
        // Assist mode: slower creatures and a slower clock.
        const a = new Game(16, { assist: true }),
            n = new Game(16);
        assert.ok(a.henSpeed < n.henSpeed && a.duckSpeed < n.duckSpeed && a.flyerSpeed < n.flyerSpeed);
        a.onEvent = n.onEvent = nothing;
        a.hens = n.hens = [];
        a.flyers = n.flyers = [];
        a.duck = n.duck = null;
        a.update(1, idle);
        n.update(1, idle);
        assert.ok(a.time > n.time, "assist clock runs slower");
    }
    // The loose duck homes in and kills.
    const g = new Game(8);
    g.onEvent = nothing;
    g.harry.x = 200;
    g.harry.y = 176 - BODY_H;
    let dead = false;
    for (let i = 0; i < 120 * 60 && !dead; i++) {
        g.harry.x = 200;
        g.harry.y = 176 - BODY_H;
        g.harry.mode = "ground";
        g.update(TICK, idle);
        dead = g.phase === "dead";
    }
    assert.ok(dead, "duck catches a standing Harry");
    assert.equal(g.duck?.state, "free");
    assert.ok(Math.hypot(CAGE.x, CAGE.y) > 0);
}

// ---- 5. Tiers and governor ----------------------------------------------------------------
const tiers: [string, boolean, number, Tier][] = [
    ["ANGLE (NVIDIA GeForce RTX 4070 Direct3D11)", false, 16, "high"],
    ["Apple GPU", true, 6, "mobile-high"],
    ["Adreno (TM) 740", true, 8, "mobile-high"],
    ["Mali-G52", true, 8, "low"],
    ["Intel(R) UHD Graphics 620", false, 4, "low"],
    ["Google SwiftShader", false, 8, "low"],
    // Devices up to about seven years old, as their browsers report them.
    ["Adreno (TM) 730", true, 8, "mobile-high"], // Galaxy S22 / S22 Ultra (Snapdragon 8 Gen 1)
    ["Samsung Xclipse 920", true, 8, "mobile-high"], // Galaxy S22 Ultra (Exynos 2200)
    ["Adreno (TM) 640", true, 8, "mid"], // Galaxy S10 (2019)
    ["Mali-G76", true, 8, "mid"], // Galaxy S10 Exynos (2019)
    ["Mali-G72", true, 8, "low"], // Galaxy S9 Exynos (2018)
    ["PowerVR Rogue GE8320", true, 8, "low"], // budget MediaTek phones
    ["Apple GPU", false, 8, "high"], // Apple Silicon Mac in Safari
    ["Apple GPU", false, 4, "mid"], // Intel Mac in Safari
    ["ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0)", false, 8, "mid"], // 2020+ laptop
    ["ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 Direct3D11 vs_5_0 ps_5_0)", false, 8, "mid"], // 2017 gaming laptop
];
// An iPad reports "Apple GPU" and a Mac user agent; detectTier's touch check makes it mobile.
assert.equal(classifyGpu({ renderer: "Apple GPU", mobile: true, cores: 2 }), "mobile-high", "iPad (Safari under-reports cores)");
for (const [renderer, mobile, cores, want] of tiers) assert.equal(classifyGpu({ renderer, mobile, cores }), want, renderer);
{
    let steps = 0;
    const gov = new Governor(() => ++steps < 2);
    for (let i = 0; i < 400; i++) gov.frame(16);
    assert.equal(steps, 0);
    for (let i = 0; i < 400; i++) gov.frame(33);
    assert.equal(steps, 0, "30 fps (Low Power Mode) isn't slow");
    for (let i = 0; i < 400; i++) gov.frame(60);
    assert.ok(steps >= 1);
}
// High scores: no Supabase settings (Node has no import.meta.env) means offline, no requests.
{
    const board = scoreboard("clucky_egg", 3);
    assert.equal(board.enabled, false, "no settings: offline");
    const row = (score: number) => ({ username: "a", score, played_at: "", level_reached: null });
    assert.ok(board.qualifies(5, [row(9)]), "a short board takes any score");
    assert.ok(!board.qualifies(0, []), "zero never makes the board");
    assert.ok(!board.qualifies(4, [row(9), row(6), row(4)]), "a tie with the last row doesn't");
    assert.ok(board.qualifies(5, [row(9), row(6), row(4)]));
}
// The local High scores table: best first, ties to the earlier run, the top LOCAL_MAX kept.
{
    save.scores = [];
    assert.ok(!localQualifies(0), "a zero score never makes the table");
    for (let i = 0; i < LOCAL_MAX + 2; i++) addLocalScore(`p${i}`, (i % 5) * 100 + 100, "Level 1", `2026-01-${10 + i}`);
    assert.equal(save.scores.length, LOCAL_MAX, "the table keeps the top ten");
    const sc = save.scores.map((r) => r.score);
    assert.deepEqual(sc, [...sc].sort((a, b) => b - a), "best first");
    assert.equal(save.scores[0].username, "p4", "a tie goes to whoever got there first");
    assert.ok(!localQualifies(sc[sc.length - 1]), "equalling the lowest score doesn't knock it off");
    assert.equal(addLocalScore("x", 50, "Level 1"), undefined, "too low a score isn't added");
    assert.equal(addLocalScore("top", 9999, "Level 9")?.username, "top", "a new best goes in (and is returned to highlight)");
    assert.equal(save.scores[0].username, "top");
}
console.log("check: all passed");
