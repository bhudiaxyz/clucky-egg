/**
 * Options — the Options sheet: Sound, Assist, Graphics quality and, on touch screens, which side the joystick is on.
 *
 * Purpose
 *   Settings that aren't part of starting a game, out of the main menu so it stays short enough
 *   for a portrait phone. Opened from the main menu and the pause dialog.
 *
 * Operations
 *   - options(then, tier, runAssist?): opens the sheet; every press redraws it with the new state,
 *     and Back (or Esc) runs `then`. `tier` is the tier this boot is running, shown beside Auto;
 *     from a paused run, `runAssist` is the run's own assist, so a change says it's for the next game.
 *   - applyLefty(): mirrors the touch controls from save.lefty (boot and on change).
 *
 * Highlights
 *   - Graphics is read once at boot (render/tier.ts detectTier), so a change offers Reload now.
 *   - Options live in ce-save (store/local_scores.ts); Sound keeps its own ce-muted key (fx/audio.ts).
 *
 * See also: main.ts (menu, pause), store/local_scores.ts, render/tier.ts; CONTRIBUTING.md "10. UI".
 */
import {isMuted, toggleMute} from "../fx/audio";
import {isTouch} from "../player/input";
import type {Tier} from "../render/tier";
import {QUALITIES, type Quality, save, setOption, toggleAssist} from "../store/local_scores";
import {closeSheet, showSheet} from "./menu";

const QUALITY_NAME: Record<Quality, string> = {auto: "Auto", high: "High", mid: "Medium", low: "Low"};
const TIER_NAME: Record<Tier, string> = {high: "high", "mobile-high": "high", mid: "medium", low: "low"};
/** The quality this page booted with: a different choice needs a reload. */
const BOOT_QUALITY = save.quality;

export function applyLefty() {
    document.body.classList.toggle("lefty", isTouch && save.lefty);
}

export function options(then: () => void, tier: Tier, runAssist?: boolean) {
    const done = () => (closeSheet(), then());
    const draw = () => {
        // A redraw keeps focus on the button just pressed (keyboard and gamepad users).
        const buttons = () => [...document.querySelectorAll<HTMLElement>("#sheet .sheet-actions button")];
        const at = buttons().indexOf(document.activeElement as HTMLElement);
        const changed = save.quality !== BOOT_QUALITY;
        const graphics = save.quality === "auto" && !changed ? `Auto (${TIER_NAME[tier]})` : QUALITY_NAME[save.quality];
        showSheet({
            title: "Options",
            body: `<p class="cr-note">Assist slows the creatures and the bonus clock, and keeps its own best score. Graphics picks a level for this device on Auto; lower it if play stutters.</p>`,
            actions: [
                {label: `Sound: ${isMuted() ? "off" : "on"}`, kbd: "M", action: () => (toggleMute(), draw())},
                {
                    // A run keeps the assist it started with; a change from the pause dialog is for the next game.
                    label: `Assist: ${save.assist ? "on" : "off"}${runAssist !== undefined && runAssist !== save.assist ? " (next game)" : ""}`,
                    action: () => (toggleAssist(), draw()),
                },
                {
                    label: `Graphics: ${graphics}${changed ? " (reload to apply)" : ""}`,
                    action: () => (setOption("quality", QUALITIES[(QUALITIES.indexOf(save.quality) + 1) % QUALITIES.length]), draw()),
                },
                ...(isTouch
                    ? [{label: `Joystick: ${save.lefty ? "right · JUMP left" : "left · JUMP right"}`, action: () => (setOption("lefty", !save.lefty), applyLefty(), draw())}]
                    : []),
                ...(changed ? [{label: "Reload now", action: () => location.reload()}] : []),
                {label: "Back", primary: true, kbd: "Esc", action: done},
            ],
            onBack: done,
        });
        if (at >= 0) buttons()[Math.min(at, buttons().length - 1)]?.focus({preventScroll: true});
    };
    draw();
}
