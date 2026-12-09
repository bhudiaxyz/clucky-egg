/**
 * Local scores — the localStorage save (ce-save): this device's High scores and progress: best score and the deepest level reached.
 *
 * Purpose
 *   Lets the main menu offer Continue (from the deepest level reached, with fresh lives and
 *   score) and show the best score.
 *
 * Operations
 *   - save: the loaded state (progress, High scores, Options), merged over defaults so new fields
 *     never break an old save.
 *   - record(score, n): raises best and reached; writes only when something changed.
 *   - markHelpSeen(): the first-run How to play is shown once.
 *   - toggleAssist() / setOption(key, value): Options (assist, Graphics quality, left-handed touch).
 *   - setName(name): remembers the name last signed on a high-score table.
 *   - localQualifies(score) / addLocalScore(name, score, level): this device's High scores
 *     table (top LOCAL_MAX runs; the online Hall of Fame is store/remote_scores.ts).
 *
 * Highlights
 *   - Every read and write is try / caught (private mode, quota): progress is nice to have,
 *     never a reason to crash.
 *
 * See also: main.ts (menu, game over), ui/scores.ts (High scores), store/remote_scores.ts; CONTRIBUTING.md "10. UI, menus and progress".
 */
import type {ScoreRow} from "./remote_scores";

const KEY = "ce-save";

export interface Save {
    best: number;
    /** Deepest level index reached (0-based, counts across passes). */
    reached: number;
    seenHelp: boolean;
    /** Assist mode on (slower creatures and clock), and its own best score. Added fields: old saves load with the defaults. */
    assist: boolean;
    bestAssist: number;
    /** The last name signed on a high-score table. */
    name: string;
    /** This device's High scores, best first: the same rows as the online Hall of Fame's. */
    scores: ScoreRow[];
    /** Options: Graphics quality (read once at boot, so a change applies on reload). */
    quality: Quality;
    /** Options: left-handed touch controls (stick on the right, JUMP on the left). */
    lefty: boolean;
}

/** Options' Graphics choice: auto (render/tier.ts detects it) or a forced level. */
export type Quality = "auto" | "high" | "mid" | "low";
export const QUALITIES: Quality[] = ["auto", "high", "mid", "low"];

/** How many runs the local High scores table keeps. */
export const LOCAL_MAX = 10;

export const save: Save = load();

function load(): Save {
    const base: Save = {best: 0, reached: 0, seenHelp: false, assist: false, bestAssist: 0, name: "", scores: [], quality: "auto", lefty: false};
    try {
        return {...base, ...JSON.parse(localStorage.getItem(KEY) || "{}")};
    } catch {
        return base;
    }
}

function write() {
    try {
        localStorage.setItem(KEY, JSON.stringify(save));
    } catch {
        /* private mode or quota: play on */
    }
}

/** Best score for the mode: assisted runs never touch the unassisted best. */
export const bestFor = (assist: boolean) => (assist ? save.bestAssist : save.best);

export function record(score: number, n: number, assist = false) {
    if (score <= bestFor(assist) && n <= save.reached) return;
    if (assist) save.bestAssist = Math.max(save.bestAssist, score);
    else save.best = Math.max(save.best, score);
    save.reached = Math.max(save.reached, n);
    write();
}

export function toggleAssist() {
    save.assist = !save.assist;
    write();
}

/** Sets one of the Options fields and writes the save. */
export function setOption<K extends "quality" | "lefty">(key: K, value: Save[K]) {
    save[key] = value;
    write();
}

export function setName(name: string) {
    save.name = name;
    write();
}

/** Whether a score makes this device's High scores table. */
export const localQualifies = (score: number) =>
    score > 0 && (save.scores.length < LOCAL_MAX || score > save.scores[save.scores.length - 1].score);

/**
 * Adds a run to the local table: best first, ties to whoever got there first (like the Hall of
 * Fame), the top LOCAL_MAX kept. Returns the row (the table highlights it), or undefined if it
 * didn't make it.
 */
export function addLocalScore(username: string, score: number, level: string, at = new Date().toISOString()) {
    if (!localQualifies(score)) return undefined;
    const row: ScoreRow = {username, score, level_reached: level, played_at: at};
    save.scores = [...save.scores, row]
        .sort((a, b) => b.score - a.score || a.played_at.localeCompare(b.played_at))
        .slice(0, LOCAL_MAX);
    write();
    return row;
}

export function markHelpSeen() {
    save.seenHelp = true;
    write();
}
