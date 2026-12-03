/**
 * Save — localStorage progress: best score and the deepest level reached.
 *
 * Purpose
 *   Lets the main menu offer Continue (from the deepest level reached, with fresh lives and
 *   score) and show the best score.
 *
 * Operations
 *   - save: the loaded state { best, reached, seenHelp }, merged over defaults so new fields
 *     never break an old save.
 *   - record(score, n): raises best and reached; writes only when something changed.
 *   - markHelpSeen(): the first-run How to play is shown once.
 *   - setName(name): remembers the name last signed on the online high-score board.
 *
 * Highlights
 *   - Every read and write is try / caught (private mode, quota): progress is nice to have,
 *     never a reason to crash.
 *
 * See also: main.ts (menu, game over); CONTRIBUTING.md "10. UI, menus and progress".
 */
const KEY = "ce-save";

export interface Save {
    best: number;
    /** Deepest level index reached (0-based, counts across passes). */
    reached: number;
    seenHelp: boolean;
    /** Assist mode on (slower creatures and clock), and its own best score. Added fields: old saves load with the defaults. */
    assist: boolean;
    bestAssist: number;
    /** The last name signed on the online high-score board (db/scores.ts). */
    name: string;
}

export const save: Save = load();

function load(): Save {
    const base: Save = {best: 0, reached: 0, seenHelp: false, assist: false, bestAssist: 0, name: ""};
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

export function setName(name: string) {
    save.name = name;
    write();
}

export function markHelpSeen() {
    save.seenHelp = true;
    write();
}
