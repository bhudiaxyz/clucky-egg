# AGENTS

Instructions for coding agents working in this repository. Explicit user instructions take priority.

## Project facts

- Single-screen farmyard platformer (eggs, grain, hens, ladders, lifts, a bonus clock): TypeScript, Vite, three.js, nipplejs; package manager npm. `CONTRIBUTING.md` is the design document; source file headers cite its sections (`CONTRIBUTING.md "5. Movement"`).
- Commands:
  - `npm run dev`: dev server on port 5201 (`/clucky-egg/`).
  - `npm run typecheck`.
  - `npm run check`: headless asserts in `scripts/check.ts` (every farm solvable, physics, headroom, jumping hens and onto ladders, game rules, generator, GPU tiers). This is the test suite; there is no test framework.
  - `npm run build`.
  - `python scripts/smoke.py [out_dir]`: Playwright browser smoke test (desktop, portrait and landscape phone) with screenshots; needs `npm run preview` running on 5201.
  - `npm run format`: Prettier (run it on the files you touch only).
- `src/core/` is pure (no DOM, no three.js) so it runs headless in `scripts/check.ts`. `src/render/` reads game state and never writes it.
- Movement lives in `core/physics.stepHarry`; `world/solver.ts` is a conservative tile graph of the moves it allows (walk, drop, jump a two-cell gap, ladders, lifts). Any movement change must keep `npm run check` passing: it proves every hand-built and generated farm is still completable.
- Geometry is coupled; change it together. Farms are 26 × 30 cells of 8 px, five platform tiers on `TIER_ROWS` (rows 5, 11, 17, 23, 29) in `world/levels.ts`, so there are 40 px between floors and above the top one. Harry is 14 px tall and jumps 24 px (`JUMP_V` 185, `GRAVITY` 710), so a full jump never touches the ceiling and clears a 13 px creature. Mid-air Up / Down catches a ladder within `AIR_REACH` px. Keep these margins: check.ts asserts full-height jumps under a floor and under the top of the screen, clearing a hen, jumping onto a ladder, and coyote time (`COYOTE`).
- Fairness rules are asserted too: respawn grace (`GRACE`) and assist mode (`ASSIST_SPEED`, `ASSIST_CLOCK`; its own `bestAssist`) in `core/game.ts`.
- Levels are data (`LevelSpec` in `world/levels.ts`: spans per tier, ladders, eggs, grain, hens); `world/generate.ts` makes the endless ones and keeps only what the solver proves.
- Every character is a voxel model (`render/characters.ts`, built with `render/voxel.ts`), in play, the attract farm and How to play's previews. Don't add sprites or 2D character art. Splash and icon art is voxel too, generated as isometric SVG by `scripts/emblem.mjs` and `scripts/hen.mjs` into `public/icons/`.
- The look is an early-80s farmyard at dawn, and must stay distinct from Mayhem Miner (no plum glass, copper bars, Press Start 2P, neon strips, rock platforms, a dimming head lamp, caves or miner). Platforms are wood and hay; the bonus clock shows as dawn turning to dusk. UI colours are `COLORS.ui` in `render/palette.ts`, written to CSS variables; `src/styles.css` holds the chrome (Lilita One over Baloo 2, solid cream-edged panels with hard drop shadows, the four-stripe band). Farm backdrops (`render/paint.ts`) are farm skies with faint barn or field detail; keep them subtle so they never compete with play.
- The frame loop stops when nothing moves (`main.ts` idle: `wake()`, `SETTLE_MS`, `IDLE_AFTER`, the tier's `idleFps`). Anything new that must animate or respond while paused or in a dialog has to call `wake()` (a new input source, a timer that changes the screen), or the loop will sleep through it.
- Rendering quality is tiered (`render/tier.ts`); test with `?tier=high|mobile-high|mid|low`. The touch layout comes from `pointer: coarse` CSS in `src/styles.css`.
- Keep the `ce-save` localStorage format backward-compatible (`store/local_scores.ts`). Don't invalidate players' progress.
- All farms, names, art, sound and music are original. Don't copy layouts, names or assets from existing games.

## Working

- Read the files the user names first, then expand only as far as needed (callers, consumers, the related check). Use `rg` and targeted globs; skip `node_modules`, `dist` and lockfiles.
- Make the smallest change that fully solves the task. No unrelated refactors, cleanup, dependency changes or formatting.
- Follow existing conventions and reuse existing helpers before adding new ones. Avoid abstractions for a single use.
- No `any`, `@ts-ignore` or loosened compiler settings to make code compile. Use assertions only where the invariant is real.
- Browser code: no Node-only APIs. Clean up listeners, observers, timers and GPU resources when their lifecycle ends. Avoid allocation and DOM queries in the frame loop.
- Keep accessibility: focus indicators, labels, keyboard and gamepad navigation (menus are plain buttons, `ui/menu.ts`), and `prefers-reduced-motion` (splash animations and the idle `SWAY` in `render/view.ts` stop).
- Insert names and labels with `textContent` or the existing escaper, never raw HTML.
- Don't add, remove or upgrade dependencies unless the task needs it.

## Comments and docs

- Substantive source files start with a structured header: Purpose, Operations, Usage, Highlights, See also. Keep it accurate when the file changes; don't add one to config or trivial files.
- Inline comments explain non-obvious constraints, invariants and browser or GPU quirks, never what the code plainly does. No diary notes or instructions to agents in source.
- When a change invalidates documentation, update it in the same change. Technical detail goes in `CONTRIBUTING.md`. `README.md` stays player-facing. Controls shown in-game come from `HELP` in `player/input.ts`.

## Testing and verification

- New rules, physics, geometry or level changes get an assert in `scripts/check.ts`. Keep checks deterministic. Never weaken an assert to make it pass; when a tuning value changes on purpose, update the expected value and say so.
- After a change, run the narrowest relevant check: usually `npm run typecheck` and `npm run check`. Add `npm run build` and the smoke test for UI, entry-point or build changes.
- Visual changes: look at the running app (Playwright screenshots work with `--use-angle=swiftshader`) on a desktop viewport, an ultra-wide one for the splash, and a touch phone in both orientations.
- If something can't be verified, say exactly what and why. Don't claim it works.

## Safety

- Preserve user changes unrelated to the task. Don't revert code because it differs from what you expected.
- Never commit, push, change branches, rewrite history or delete files unless asked.
- Don't bypass hooks or checks (`--no-verify`, disabled asserts).
- Never expose secrets. Browser-exposed env values are public.

## Reporting

- Be concise. Give the root cause first on failures, and state what was verified and what wasn't.
- Keep post-change summaries short (about five bullets). Reviews, plans and explanations the user asks for can be as long as they need.
