/**
 * Main — composition root: boot, menus and run flow, commands, the frame loop, event routing.
 *
 * Purpose
 *   Wires the pure Game to the View, HUD, menus, input and audio. Owns the flow:
 *   boot → main menu (over a live attract farm) → run → pause / game over → menu.
 *
 * Operations
 *   - startup(): the boot sequence behind the splash, one STEPS stage at a time: detect the tier
 *     (or explain a missing WebGL2), build the View, build the attract farm, pre-compile the
 *     shaders (view.warmup), wait for fonts (capped at 1.5 s), then show the main menu. step()
 *     fills the splash's gauge, names the stage, and yields two frames so it paints even on
 *     slow devices, where each stage can take a noticeable moment.
 *   - showMenu() / startRun(n, mode): switch between the splash menu and a run. Continue starts at
 *     the deepest level reached; Level select lists every one reached so far; Random farm
 *     plays endless seeded generated farms (a fresh seed each time).
 *   - highScores() / hallOfFame() / offerScore(g): two top-ten tables: High scores on this device
 *     (core/save.ts) and the online Hall of Fame (db/scores.ts, schema clucky_egg; a note when the
 *     build has no Supabase settings). A game over that makes either asks for a name once and
 *     signs each it qualifies for.
 *   - onEvent(e): Game events → sfx, sparks, HUD messages, progress saves, game over.
 *   - frame(): rAF loop — update the run (unless paused) or the attract game, drive the HUD
 *     and music intensity (from the bonus clock), and view.sync().
 *   - Idle (battery and heat on phones and tablets): when nothing moves (paused, game over, a
 *     sheet over the menu, or the menu under prefers-reduced-motion) the loop draws SETTLE_MS
 *     more, then stops and suspends audio; wake() restarts it on any input, resize, tab return
 *     or restored GPU context, and a slow interval polls gamepads so they can wake it too. The
 *     menu's attract farm drops to the tier's idleFps after IDLE_AFTER without input.
 *   - Commands: Esc / Start pause, M mute, R restart (paused), arrows / d-pad in menus.
 *
 * Usage
 *   index.html loads this module; nothing imports it.
 *
 * Highlights
 *   - The attract game cycles through the hand-built farms every 6 s behind the menu.
 *   - A hidden tab or lost focus pauses a run, and releases held keys.
 *   - window.__game exposes the live Game read-only for browser smoke tests.
 *
 * See also: core/game.ts, render/view.ts, ui/menu.ts, ui/hud.ts, player/input.ts, fx/audio.ts;
 * CONTRIBUTING.md "3. Architecture" and "10. UI, menus and progress".
 */
import "./styles.css";
import {CLEAR_TIME, Game, type GameEvent, type Mode} from "./core/game";
import {applyUiColors, COLORS} from "./render/palette";
import {addLocalScore, bestFor, localQualifies, markHelpSeen, record, save, setName, toggleAssist} from "./core/save";
import {NAME_MAX, scoreboard, type ScoreRow} from "./db/scores";
import {isMuted, resumeAudio, setMusicIntensity, sfx, suspendAudio, toggleMute, unlock} from "./fx/audio";
import {clearInput, HELP, isTouch, pollPads, readInput, setPadHandler, setupInput} from "./player/input";
import {detectTier, Governor, TIER_SETTINGS, type TierSettings} from "./render/tier";
import {animatePreviews} from "./render/preview";
import {View} from "./render/view";
import {drawHud, message} from "./ui/hud";
import {
    closeSheet,
    esc,
    farmSelectBody,
    hideIntro,
    howToBody,
    menuBack,
    menuNav,
    menuSelect,
    renderButtons,
    renderMainMenu,
    sheetOpen,
    showIntro,
    showSheet,
    wireHowTo,
} from "./ui/menu";

const IDLE = {left: false, right: false, up: false, down: false, jump: false};
const ATTRACT_SECONDS = 6;
/** Seconds before a cleared farm gives way that the barn doors start to close (their transition is 0.4 s). */
const DOORS_LEAD = 0.5;
/** Idle: ms the loop keeps drawing once nothing moves, before it stops. */
const SETTLE_MS = 1500;
/** Idle: ms without input before the menu's attract farm drops to the tier's idleFps. */
const IDLE_AFTER = 8000;
/** Reduced motion: the menu's attract farm is a still backdrop, so the loop can stop there. */
const STILL = matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Menu focus directions (dx, dy) for arrow keys and pad d-pad / stick. */
const PAD_DIRS: Record<string, [number, number]> = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]};
const ARROWS: Record<string, [number, number]> = {
    ArrowUp: PAD_DIRS.up,
    ArrowDown: PAD_DIRS.down,
    ArrowLeft: PAD_DIRS.left,
    ArrowRight: PAD_DIRS.right,
};

let view: View;
let settings: TierSettings;
let governor: Governor;
/** Frame-rate cap bookkeeping: time owed since the last rendered frame. */
let owed = 0;
let lastRender = 0;
let attract: Game;
let game: Game | null = null;
let paused = false;
let startN = 0;
let runMode: Mode = "classic";
let runSeed = 0;
let shownN = -1;
let last = performance.now();
/** Idle loop state: is a frame scheduled, when anything last moved, when input last arrived. */
let running = false;
let movedAt = 0;
let inputAt = performance.now();

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const body = document.body;

/** Boot stages, in order. The splash gauge fills one stage at a time. */
const STEPS = [
    "Waking the rooster",
    "Mending the fences",
    "Laying out the farm",
    "Polishing the eggs",
    "Painting the barn",
];

/** Show boot stage i, then yield two frames so the gauge and tip actually paint (slow devices). */
async function step(i: number) {
    $(".ls-gauge span").style.width = `${(i / STEPS.length) * 100}%`;
    $(".ls-tip").textContent = i < STEPS.length ? `${STEPS[i]}…` : "Ready";
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}

function bootError(sub: string, tip: string) {
    $(".ls-sub").textContent = sub;
    $(".ls-sub").classList.add("error");
    $(".ls-tip").textContent = tip;
}

async function startup() {
    await step(0);
    const tier = detectTier();
    if (tier === "none")
        return bootError(
            "This game needs WebGL2, which this browser doesn't provide.",
            "Try a current Chrome, Edge, Firefox or Safari."
        );
    document.documentElement.dataset.tier = tier;
    await step(1);
    settings = TIER_SETTINGS[tier];
    view = new View($("#app"), settings);
    governor = new Governor(() => view.degrade());
    watchHud();
    view.onContextLost = () => {
        if (game && !paused && game.phase !== "over") showPause("pause");
    };
    await step(2);
    attract = new Game(0, {demo: true});
    view.sync(attract, 0);
    await step(3);
    await view.warmup();
    await step(4);
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
    await step(STEPS.length);
    showMenu();
    wake();
}

/**
 * Tell the view how much of the screen the HUD's top and bottom bars cover, so it centres the
 * farm in the space between them. The bars resize with the viewport and vanish while #hud is
 * hidden (menus: 0, the farm centres on the whole screen), and each change refires the observer.
 */
function watchHud() {
    const hud = $("#hud"),
        top = $(".h-top"),
        bottom = $(".h-bottom");
    const measure = () => {
        const r = hud.getBoundingClientRect(),
            t = top.getBoundingClientRect(),
            b = bottom.getBoundingClientRect();
        view.setInsets(t.height ? t.bottom - r.top + 4 : 0, b.height ? r.bottom - b.top + 4 : 0);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(top);
    ro.observe(bottom);
}

const doors = $("#doors");
let doorsShut = false;

/** Barn doors shut or open, touching the DOM only on a change (it runs every frame). */
function shutDoors(shut: boolean) {
    if (shut === doorsShut) return;
    doorsShut = shut;
    doors.classList.toggle("shut", shut);
}

function showMenu() {
    shutDoors(false);
    game = null;
    paused = false;
    body.classList.remove("playing");
    $("#pause").classList.remove("open");
    $("#hud").hidden = true;
    hideIntro();
    $("#boot").classList.add("ready");
    const best = bestFor(save.assist);
    $(".ls-best").textContent = best ? `Best ${best}${save.assist ? " (assist)" : ""}` : "";
    const begin = (n: number, mode: Mode = "classic") => () => (save.seenHelp ? startRun(n, mode) : howTo(() => startRun(n, mode)));
    renderMainMenu([
        ...(save.reached > 0
            ? [{label: "Continue", hint: `Level ${save.reached + 1}`, action: () => startRun(save.reached)}]
            : []),
        {label: "New game", action: begin(0)},
        {label: "Random farm", hint: "endless", action: begin(0, "random")},
        {label: "Level select", disabled: save.reached === 0, action: levelSelect},
        {label: "High scores", action: () => highScores()},
        {label: "Hall of fame", action: () => hallOfFame()},
        {label: "How to play", action: () => howTo()},
        {
            label: save.assist ? "Assist: on" : "Assist: off",
            hint: "easier",
            action: () => (toggleAssist(), showMenu()),
        },
        {label: isMuted() ? "Sound: off" : "Sound: on", action: () => (toggleMute(), showMenu())},
    ]);
}

function levelSelect() {
    showSheet({
        title: "Level select",
        body: farmSelectBody(save.reached, "classic", 0, (n) => (closeSheet(), startRun(n))),
        actions: [{label: "Back", kbd: "Esc", action: closeSheet}],
    });
}

const board = scoreboard("clucky_egg");

function scoresBody(rows: ScoreRow[], mine?: ScoreRow, empty = "No scores yet. Be the first on the board.") {
    if (!rows.length) return `<p class="cr-note">${empty}</p>`;
    const li = (r: ScoreRow) =>
        `<li${r === mine ? ` class="mine"` : ""}><span>${esc(r.username)}</span><em>${esc(r.level_reached ?? "")}</em><b>${r.score}</b></li>`;
    return `<ol class="scores">${rows.map(li).join("")}</ol>`;
}

/** A scores sheet; `then` runs on Back (the game-over dialog gets its focus back). */
function scoresSheet(title: string, body: string, then?: () => void) {
    const back = () => (closeSheet(), then?.());
    showSheet({title, body, actions: [{label: "Back", primary: true, kbd: "Esc", action: back}], onBack: back});
}

/** This device's High scores (save.scores); `mine` is highlighted. */
function highScores(then?: () => void, mine?: ScoreRow) {
    const best = bestFor(save.assist);
    const note = `<p class="cr-note">On this device.${best ? ` Your best is ${best}${save.assist ? " (assist)" : ""}.` : ""}</p>`;
    scoresSheet("High scores", note + scoresBody(save.scores, mine, "No scores yet. Finish a game to set one."), then);
}

/** The online Hall of Fame (board); the row matching `mine` is highlighted. */
async function hallOfFame(then?: () => void, mine?: {username: string; score: number}) {
    const open = (body: string) => scoresSheet("Hall of fame", body, then);
    if (!board.enabled) return open(`<p class="cr-note">The Hall of Fame isn't available in this version.</p>`);
    open(`<p class="cr-note">Loading&hellip;</p>`);
    try {
        const rows = await board.top();
        const hit = mine && rows.find((r) => r.username === mine.username && r.score === mine.score);
        if (sheetOpen()) open(scoresBody(rows, hit));
    } catch (err) {
        console.warn(err);
        if (sheetOpen()) open(`<p class="cr-note">The Hall of Fame can't be reached right now.</p>`);
    }
}

/**
 * At game over: if the score makes this device's High scores or the online Hall of Fame, one name
 * prompt signs both it qualifies for, then shows the best table it made. Skipping still keeps the
 * run on this device (under the last name used).
 */
async function offerScore(g: Game) {
    const local = localQualifies(g.score);
    let fame = false;
    if (board.enabled)
        try {
            fame = board.qualifies(g.score, await board.top());
        } catch (err) {
            console.warn(err);
        }
    if (game !== g || (!local && !fame) || sheetOpen()) return;
    // Assisted runs share the tables but say so, as the game-over line does.
    const level = `${g.mode === "random" ? "Random farm" : "Level"} ${g.n + 1} - ${g.level.name}${g.assist ? " · assist" : ""}`;
    const refocus = () => showPause("over");
    const form = document.createElement("form");
    form.className = "name-form";
    const made = fame && local ? "your High scores and the Hall of Fame" : fame ? "the Hall of Fame" : "your High scores";
    form.innerHTML = `<p class="cr-note">Score ${g.score} makes ${made}. Sign it, farmer.</p>
<label for="hs-name">Your name</label>
<input id="hs-name" name="name" maxlength="${NAME_MAX}" autocomplete="nickname" spellcheck="false" required />`;
    const input = form.querySelector("input")!;
    input.value = save.name;
    const send = async () => {
        const name = input.value.trim().slice(0, NAME_MAX);
        if (!name) return input.focus();
        setName(name);
        const row = local ? addLocalScore(name, g.score, level) : undefined;
        if (fame)
            try {
                await board.submit(name, g.score, level);
            } catch (err) {
                console.warn(err);
            }
        if (!sheetOpen()) return;
        if (fame) hallOfFame(refocus, {username: name, score: g.score});
        else highScores(refocus, row);
    };
    const skip = () => {
        if (local) addLocalScore(save.name || "Farmer", g.score, level);
        closeSheet();
        refocus();
    };
    form.addEventListener("submit", (e) => (e.preventDefault(), send()));
    showSheet({
        title: "New high score",
        body: form,
        actions: [
            {label: "Submit", kbd: "Enter", primary: true, action: send},
            {label: "Skip", kbd: "Esc", action: skip},
        ],
        onBack: skip,
    });
    input.focus({preventScroll: true});
    input.select();
}

function howTo(then?: () => void) {
    let stopPreviews = () => {
    };
    const done = () => {
        stopPreviews();
        closeSheet();
        markHelpSeen();
        then?.();
    };
    showSheet({
        title: "How to play",
        body: howToBody(bindings()),
        actions: [{label: then ? "Start" : "Back", primary: true, action: done}],
        onBack: done,
    });
    wireHowTo($("#sheet .sheet-body"));
    stopPreviews = animatePreviews($("#sheet .sheet-body"));
}

function bindings() {
    return `<dl class="bindings">${HELP.map(([k, a]) => `<dt>${k}</dt><dd>${a}</dd>`).join("")}</dl>`;
}

function startRun(n: number, mode: Mode = "classic") {
    unlock();
    startN = n;
    runMode = mode;
    // Random farm: a new seed each run, so no two runs share their farms.
    runSeed = mode === "random" ? Math.floor(Math.random() * 1e6) : 0;
    game = new Game(n, {mode, seed: runSeed, assist: save.assist});
    game.onEvent = onEvent;
    shownN = -1;
    paused = false;
    clearInput();
    $("#boot").classList.remove("ready");
    $("#pause").classList.remove("open");
    $("#hud").hidden = false;
    body.classList.add("playing");
    if (isTouch) document.documentElement.requestFullscreen?.({navigationUI: "hide"}).catch(() => {
    });
}

function onEvent(e: GameEvent) {
    const g = game!;
    sfx[e]?.();
    const h = g.harry;
    const hx = h.x + 3,
        hy = h.y + 7;
    if (e === "egg") {
        const col = COLORS.eggCycle[g.left % COLORS.eggCycle.length];
        view.burst(hx, hy, col, 26);
        view.halo(hx, hy, col);
    }
    if (e === "seed") view.burst(hx, hy + 6, COLORS.seed, 16, 3);
    if (e === "eat") navigator.vibrate?.(8);
    if (e === "duck") message("The Mother Duck is loose!");
    if (e === "die") {
        view.burst(hx, hy, COLORS.straw, 50, 6);
        view.burst(hx, hy, COLORS.shirt, 40, 5);
        view.burst(hx, hy, COLORS.feather, 30, 4);
        navigator.vibrate?.(120);
    }
    if (e === "land" || e === "jump") view.burst(hx, h.y + 14, COLORS.dust, e === "land" ? 8 : 5, 1.4, 1);
    if (e === "extra") message("Extra life!");
    if (e === "clear") {
        record(g.score, g.n + 1, g.assist);
        for (let i = 0; i < 12; i++) {
            const egg = g.level.eggs[i];
            if (egg) view.burst(egg.x, egg.y, COLORS.eggCycle[i % 5], 12, 3);
        }
        message(`Farm cleared! Bonus ${Math.floor(g.time)}`, 2200, true);
    }
    if (e === "over") {
        record(g.score, g.n, g.assist);
        showPause("over");
        offerScore(g);
    }
}

function showPause(kind: "pause" | "over") {
    const g = game!;
    paused = true;
    clearInput();
    const el = $("#pause");
    el.dataset.kind = kind;
    $("#pause-title").textContent = kind === "over" ? "Game over" : "Paused";
    $("#pause .p-score").textContent =
        kind === "over"
            ? `Score ${g.score} · best ${Math.max(bestFor(g.assist), g.score)} · reached level ${g.n + 1}${g.assist ? " · assist" : ""}`
            : `${g.n + 1}. ${g.level.name} · score ${g.score}`;
    renderButtons($("#pause nav"), [
        ...(kind === "over"
            ? [{label: "Play again", kbd: "Enter", primary: true, action: () => startRun(startN, runMode)}]
            : [
                {label: "Resume", kbd: "Esc", primary: true, action: resume},
                {label: "Restart level", kbd: "R", action: restart},
            ]),
        {label: isMuted() ? "Sound: off" : "Sound: on", kbd: "M", action: () => (toggleMute(), showPause(kind))},
        {label: "Main menu", kbd: "Q", action: showMenu},
    ]);
    $("#pause .bindings").innerHTML = bindings();
    el.classList.add("open");
    el.querySelector<HTMLElement>("nav button")?.focus({preventScroll: true});
}

function resume() {
    if (!game || game.phase === "over") return;
    paused = false;
    $("#pause").classList.remove("open");
    unlock();
}

function restart() {
    if (!game) return;
    resume();
    if (game.phase === "play") game.die();
}

function togglePause() {
    if (!game || game.phase === "over") return;
    if (paused) resume();
    else showPause("pause");
}

/** Restart an idle loop (input, resize, tab return, restored context); cheap when running. */
function wake() {
    inputAt = performance.now();
    if (running || !view) return;
    running = true;
    movedAt = last = lastRender = performance.now();
    owed = 0;
    resumeAudio();
    requestAnimationFrame(frame);
}

function frame(now: number) {
    // Idle: with nothing moving, draw SETTLE_MS more (dialogs settle, the last frame lands), then
    // stop until wake(). A stopped loop costs nothing: no simulation, no draw, no audio.
    const attracting = !game && !sheetOpen() && !STILL;
    if ((game && !paused) || attracting) movedAt = now;
    else if (now - movedAt > SETTLE_MS) {
        running = false;
        suspendAudio();
        return;
    }
    requestAnimationFrame(frame);
    // Cap the render rate (phones and tablets: 60 fps even on 90 / 120 Hz screens; the game
    // ticks at 120 Hz, so more frames only cost heat and battery). Time owed carries over, so a
    // 90 Hz screen still averages 60. An untouched menu drops to the tier's idleFps.
    const cap = !game && settings.idleFps && now - inputAt > IDLE_AFTER ? settings.idleFps : settings.maxFps;
    if (cap) {
        owed += now - lastRender;
        lastRender = now;
        const min = 1000 / cap;
        if (owed < min - 1) return;
        owed = Math.min(owed - min, min);
    }
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    // The governor watches steady play only (menus and pauses idle; level builds hitch).
    if (game && !paused && game.phase === "play") governor.frame(now - last);
    last = now;
    if (game) {
        if (!paused) game.update(dt, readInput());
        else pollPads();
        // Barn doors swing shut over a cleared farm's last moments and open on the next.
        shutDoors(game.phase === "clear" && game.phaseT > CLEAR_TIME - DOORS_LEAD);
        if (game.n !== shownN) {
            shownN = game.n;
            governor.reset();
            const lv = game.level;
            const feats = [
                `${lv.hens.length + (game.pass >= 3 ? lv.spares.length : 0)} creatures`.replace(/^0 creatures$/, "no creatures"),
                lv.lifts.length && "lifts",
                game.pass >= 1 && game.pass !== 1 && "the Mother Duck",
                game.pass === 1 && "the Mother Duck, loose",
                game.flyers.length && "bugs on the wing",
            ].filter(Boolean);
            showIntro(game.n, lv.name, [`${lv.time / 10} s bonus`, ...feats].join(" · "), game.mode);
            record(game.score, game.n, game.assist);
        }
        drawHud(game, bestFor(game.assist));
        const f = game.time / game.level.time;
        setMusicIntensity(game.phase === "play" ? (0.4 - f) / 0.4 : 0);
    } else {
        pollPads();
        attract.update(dt, IDLE);
        if (attract.clock > ATTRACT_SECONDS) attract = new Game((attract.n + 1) % 8, {demo: true});
    }
    view.sync(game ?? attract, game && paused ? 0 : dt);
}

function inMenu() {
    return !game || paused || sheetOpen();
}

function wireEvents() {
    addEventListener("keydown", (e) => {
        if (e.repeat || (e.target instanceof HTMLInputElement && e.code !== "Escape")) return;
        if (e.code === "Escape") {
            if (menuBack()) return;
            if (game && game.phase !== "over") togglePause();
            return;
        }
        if (e.code === "KeyM") {
            toggleMute();
            if (game && paused) showPause($("#pause").dataset.kind as "pause" | "over");
            else if (!game) showMenu();
        }
        if (game && paused && e.code === "KeyR" && game.phase !== "over") restart();
        if (game && paused && e.code === "KeyQ") showMenu();
        const arrow = ARROWS[e.code];
        if (inMenu() && arrow) {
            e.preventDefault();
            menuNav(...arrow);
        }
    });
    setPadHandler((b) => {
        wake();
        if (b === "pause") return togglePause();
        if (!inMenu()) return;
        if (b in PAD_DIRS) menuNav(...PAD_DIRS[b]);
        else if (b === "select") menuSelect();
        else if (b === "back" && !menuBack() && game && paused) resume();
    });
    $("#t-pause").addEventListener("pointerdown", (e) => (e.preventDefault(), togglePause()));
    addEventListener("blur", clearInput);
    document.addEventListener("visibilitychange", () => {
        governor?.reset();
        if (document.hidden && game && !paused && game.phase !== "over") showPause("pause");
        if (!document.hidden) wake();
    });
    // Idle: any input or resize wakes a stopped loop; so does a restored GPU context (the event
    // doesn't bubble, so listen in the capture phase). Gamepads can't fire events, so poll them
    // slowly while the loop is stopped.
    for (const ev of ["keydown", "pointerdown", "pointermove", "wheel", "touchstart", "resize"])
        addEventListener(ev, wake, {passive: true});
    addEventListener("webglcontextrestored", wake, {capture: true});
    setInterval(() => !running && pollPads(), 120);
    $(".ls-controls").textContent = isTouch
        ? "Tap a menu item to begin"
        : HELP.map(([k, a]) => `${k}: ${a}`).join("   ·   ");
    Object.defineProperty(window, "__game", {get: () => game});
}

applyUiColors();
setupInput();
wireEvents();
startup().catch((err) => {
    console.error(err);
    bootError(`Couldn't start: ${err?.message ?? err}`, "Try ?tier=low in the address bar.");
});
