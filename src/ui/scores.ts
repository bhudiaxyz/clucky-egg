/**
 * Scores — the High scores and Hall of Fame sheets, and the name prompt at game over.
 *
 * Purpose
 *   Two top-ten tables: High scores on this device (store/local_scores.ts) and the online Hall of Fame
 *   (store/remote_scores.ts, schema clucky_egg). A game over that makes either asks for a name once and
 *   signs each table it qualifies for.
 *
 * Operations
 *   - highScores(then?, mine?): this device's table; `mine` is highlighted, `then` runs on Back.
 *   - hallOfFame(then?, mine?): the online table, or a note when the build has no Supabase
 *     settings or the server can't be reached.
 *   - offerScore(g, current, refocus): at game over, the name prompt if the score makes either
 *     table; `current()` says the run is still the live one, `refocus` returns to the dialog.
 *
 * Usage
 *   main.ts: the main menu's High scores / Hall of fame entries, and offerScore on "over".
 *
 * See also: store/local_scores.ts (addLocalScore), store/remote_scores.ts, ui/menu.ts (showSheet);
 * CONTRIBUTING.md "10. UI".
 */
import type {Game} from "../core/game";
import {addLocalScore, bestFor, localQualifies, save, setName} from "../store/local_scores";
import {NAME_MAX, scoreboard, type ScoreRow} from "../store/remote_scores";
import {closeSheet, esc, sheetOpen, showSheet} from "./menu";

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
export function highScores(then?: () => void, mine?: ScoreRow) {
    const best = bestFor(save.assist);
    const note = `<p class="cr-note">On this device.${best ? ` Your best is ${best}${save.assist ? " (assist)" : ""}.` : ""}</p>`;
    scoresSheet("High scores", note + scoresBody(save.scores, mine, "No scores yet. Finish a game to set one."), then);
}

/** The online Hall of Fame (board); the row matching `mine` is highlighted. */
export async function hallOfFame(then?: () => void, mine?: {username: string; score: number}) {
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
export async function offerScore(g: Game, current: () => boolean, refocus: () => void) {
    const local = localQualifies(g.score);
    let fame = false;
    if (board.enabled)
        try {
            fame = board.qualifies(g.score, await board.top());
        } catch (err) {
            console.warn(err);
        }
    if (!current() || (!local && !fame) || sheetOpen()) return;
    // Assisted runs share the tables but say so, as the game-over line does.
    const level = `${g.mode === "random" ? "Random farm" : "Level"} ${g.n + 1} - ${g.level.name}${g.assist ? " · assist" : ""}`;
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
