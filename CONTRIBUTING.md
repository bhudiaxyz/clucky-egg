# Clucky Egg: design notes

## 1. Goals

A faithful Chuckie Egg in the browser: single-screen platform levels, twelve eggs, grain, hens, lifts, the Mother Duck, the bonus clock, five passes over eight levels. It reuses Mayhem Miner's engineering: a pure rules core, a stateless three.js view, procedural everything (no image or audio files), four GPU tiers with a frame-time governor, and one input model for keyboard, touch and gamepad.

## 2. Tech

TypeScript (strict), Vite, three.js (+ post-processing from `examples/jsm`), nipplejs for the touch stick. No other runtime dependencies.

## 3. Architecture

```
main.ts  ──►  Game (core/, pure)   ◄── scripts/check.ts (headless)
   │             ▲
   ├──► View (render/, reads Game) ──► Effects (fx/)
   ├──► HUD / menus (ui/, DOM)
   ├──► input (player/)   audio (fx/)
```

`Game.update(dt, input)` is the only way state changes. The View reads positions and flags and never writes back, so a paused game (dt = 0) freezes everything, and the title screen runs a real `Game` in `demo` mode behind the menu.

## 4. Levels (`world/levels.ts`)

26 × 30 tiles of 8 game pixels. Five platform tiers on rows 5, 11, 17, 23, 29: five clear rows (40 px) between a floor and the one above, and above the top floor under the top of the screen, so a full jump (Harry's 14 px plus 24 px) never touches the ceiling and always clears a creature (13 px). A `LevelSpec` lists platform spans per tier, ladders (`[column, upper tier]`), eggs, grain, hens, start and lifts; `parse()` turns it into tiles `# H T .` plus pixel positions. `T` is a ladder cell on a platform row: climbable *and* standable, so ladders can chain through floors. The top-left 5 × 5 is the cage.

## 5. Movement (`core/physics.ts`)

Fixed 120 Hz, pixels. Harry is a 6 × 14 box. Walk 44 px/s, climb 34, jump 185 px/s up under 710 px/s²: a 24 px hop lasting 0.52 s and covering 22.9 px (so two-cell gaps, not three), with direction fixed at take-off. Up / Down held at take-off, or pressed mid-air, catches any ladder within 5 px of Harry's centre: a jump onto a ladder. On the ground, Up / Down takes a ladder within 3 px (`GROUND_REACH`), and Left / Right steps off a ladder whenever the feet are within 3 px of a floor it passes through or stands on (`STEP_OFF`). Coyote time: for 80 ms after walking off a ledge, Jump still takes off (`COYOTE`); with the 100 ms input buffer, late and early presses both count. Platforms are solid from every side. Ladder cells and lifts are one-way to land on. Falling any distance is safe; the bottom edge and lift crushes kill.

## 6. The solver (`world/solver.ts`)

A conservative tile graph: walk, drop, jump a gap of up to two cells, ladders both ways, lifts. `solves(spec)` proves every egg and pile of grain reachable. `check.ts` asserts it for all eight levels and the generator keeps a candidate only if it passes.

## 7. Generation and difficulty

`core/difficulty.ts`: bands of eight levels (one pass), `t` creeping 20% inside a band and stepping at each new one, saturating at level 40. `world/generate.ts` lays tiers from the difficulty (platform length, gaps, pits), cuts a lift shaft when lifts are due, adds ladders, scatters items and hens, then tests with the solver (60 tries, never needed). Seeds: `n * 7919 + seed * 104729 + attempt`. *Random farm* generates every level from a fresh seed.

## 8. Game rules (`core/game.ts`, `core/creatures.ts`)

Egg 100, grain 50 (and freezes the clock 2.5 s), clear bonus = remaining clock, extra life per 10,000, five lives. Death keeps eggs and eaten grain; Harry, creatures and the duck return to their starts, and for 1.5 s (`GRACE`) creatures pass through Harry while he blinks. Assist mode (main menu, saved): creatures at 75% speed and the clock at 70%; assisted runs keep their own best score (`bestAssist`) and never touch the normal one. A timeout costs a life and refills the clock to 50 s.

Walkers patrol, turn at platform ends, usually climb towards Harry's floor at a ladder, and eat grain they reach. `core/creatures.ts` lists them with `from` (first level), `speed` and blurb; `walkerFor(n, slot)` keeps a hen in every other slot. Fliers (pass 3+) sweep a lane of air 16 px below a platform's top, hitting only a jumping or climbing Harry. The Mother Duck homes in on Harry through walls from pass 2.

## 9. Rendering (`render/`)

2.5D: a flat play plane with depth for blocks, a perspective camera that drifts slightly with Harry, hemisphere + key light, a warm fill light that follows Harry. The clock reads in the sky: the back wall tints from dawn toward dusk and the ambient light dims as the bonus drains (`DUSK`). Platforms are instanced rounded blocks, all wood and hay (boards, beam, bale, crate or bark, `paint.ts`), under plank caps with a pale straw lip (lit, never blooming). A lift's underside flashes red when it is about a second from carrying a rider into something solid. A voxel ▲ / ▼ over Harry shows a ladder in reach (`physics.ladderAt`). Harry stretches on take-off and squashes on landing; hens peck sharply when eating and flap hard on a climb. Sparks, shell chips, grain and feathers are square points, so bursts read as voxels; ambient motes are farm ones (dust, pollen, chaff, fireflies). Back wall (`paint.ts`), sized from the grid (16 px a cell): a smooth farm-sky gradient, then a farm wall (barn planks, clapboard, hayloft straw, whitewash, or open sky) and a feature (hills with a barn and fence, barn framing, loft windows, hay bales, or stars and a moon), both blended in faintly (`BACKDROP_DETAIL`) so the wall never competes with play. Nothing on it is cave-like. Post: optional GTAO, bloom, output; per-tier MSAA, shadows, DPR and particle budgets (`tier.ts`), with the Governor stepping quality down on sustained slow frames (AO, then resolution, bloom, shadows). Phones and mid laptops redraw the shadow map every other frame (`shadowEvery`). Boot's `warmup()` compiles every shader the game can need (one of every creature and a lift, kept hidden in the scene so three.js never frees their programs), so a farm change never stalls on a compile; Harry and the duck are built once.

Idle (battery and heat on phones and tablets, `main.ts`): when nothing moves (paused, game over, a sheet over the menu, or the menu under reduced motion) the frame loop draws 1.5 s more (`SETTLE_MS`), then stops and suspends audio, costing nothing until `wake()`. Any key, pointer, wheel, touch or resize wakes it, as do a tab returning and a restored GPU context; gamepads can't fire events, so they are polled every 120 ms while it is stopped. An untouched menu (8 s, `IDLE_AFTER`) drops the attract farm to the tier's `idleFps` (30 / 24 / 20 on mobile-high / mid / low; desktop high is unthrottled).

### 9.1 Characters (`characters.ts`)

Voxel parts hung from joints (`voxel.ts` `voxelPart`; one voxel `VOX` = 1/8 unit, one game pixel), at most two meshes per part (lit and glow), faces culled to those exposed to air. Poses are eased toward targets, so idle → walk → climb → jump → fall blend. Harry is a farmer, built to look nothing like Mayhem Miner's miner: a wide floppy straw hat, ginger beard and moustache with a straw in his teeth, red-and-cream flannel with rolled sleeves, a blue neckerchief, faded denim dungarees (bib pocket, brass buttons, knee patches) and green wellies. `fowl()` builds hen, rooster and goose; the rest are individual rigs. Small creatures are drawn up to 1.5× larger than life so their reach reads. Every character (play, the attract farm, How to play's previews) is a voxel model; there are no sprites. In play, creatures, eggs and grain carry a subtle idle 3D sway (`view.ts` `SWAY`: yaw, tilt and lean; off with reduced motion) so they read as solid. Eggs spin slowly under a precessing two-axis wobble, rocking on their base as they turn.

## 10. UI

Theme: an early-80s farmyard at dawn, deliberately unlike Mayhem Miner's plum glass and copper bars. Night-navy sky, eggshell ink, yolk accent, grass-green bonus bar, barn-red danger, and a four-stripe band (red, yolk, green, sky) as the era motif on the splash, rules and dialogs. Type: Lilita One (display) over Baloo 2. One chrome everywhere: solid panels with a cream edge and a hard drop shadow; buttons fill yolk on hover / focus. The splash is a farm before dawn: square stars, a crescent moon, blocky clouds and the odd shooting star, and the four-stripe band at the foot. There is no land: as in Mayhem Miner, once the menu is up the sky fades back and the live attract farm shows through, playing a clip of each hand-built level in turn. In front: the voxel egg-in-a-nest emblem (`public/icons/emblem.svg`, the same art as the app icons) rocking as if about to hatch, feathers drifting, the title, a ribbon, and the EGGS gauge filling with the boot steps. The SVG art is generated by `scripts/emblem.mjs` and `scripts/hen.mjs` (isometric cubes, painter-sorted, per-voxel shade jitter like the in-game models), so the splash keeps every character voxel-built too.

Splash doubles as the main menu over a live attract farm. Options (`ui/options.ts`, from the main menu and the pause dialog) holds Sound, Assist, Graphics (`ce-save` `quality`: Auto, or a forced High / Medium / Low that `detectTier` uses after `?tier=`; read at boot, so a change offers Reload now) and, on touch screens, Joystick side (`lefty`: `body.lefty` mirrors the stick and JUMP). The splash is arranged as in Bedrock Dash: the emblem centred on top (shrinking with the screen's height; beside the title on short landscape screens), the title, ribbon and rule, the tagline, the best score (always between the tagline and the menu, with a gap above it), then the menu. The menu is a two-column grid of identical tiles (label over hint) on every screen and never more than two columns; Options is always the last item (`ui/menu.ts` `renderMainMenu`), spanning both columns when it is alone on its row. Everything fits without scrolling from 360 × 640 portrait and 640 × 360 landscape up to ultra-wide; `scripts/smoke.py` asserts the fit, the two columns and Options last. Between farms, barn doors swing shut over the last half second of a cleared farm and open on the next (`#doors`; off with reduced motion). Sheets for How to play (rules, controls, farm features and creatures as animated carousels) and Level select. Pause / game-over dialog. Touch layout: portrait gives a strip under the farm for the stick and JUMP; landscape gives mirrored gutters. The view frames the farm in the band the HUD's top and bottom bars leave free and centres it there (`main.ts` `watchHud` measures the bars, `View.setInsets` reframes), so it sits mid-screen in either orientation.

**High scores and Hall of Fame.** Two top-ten tables, as in Bedrock Dash. High scores lives on this device (`ce-save` `scores`, `store/local_scores.ts` `addLocalScore`, best first, ties to the earlier run) and works offline. The Hall of Fame is online, across every player. A game over that makes either (`ui/scores.ts`) asks for a name once (remembered in `ce-save` as `name`), signs each table it qualifies for, and shows the Hall of Fame if it made it, else High scores; Skip still keeps the run locally under the last name used. The Hall of Fame needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` at build time (the Pages workflow passes them from the `github-pages` environment's secrets); without them it says it isn't available and nothing is sent. `src/store/remote_scores.ts` is Trench Run's game-agnostic copy, unchanged: `scoreboard("clucky_egg")` gives `top()`, `qualifies()` and `submit()` over PostgREST, with the key in `apikey` only and `Accept-Profile` / `Content-Profile` picking the schema. `db/high_scores.sql` creates the `clucky_egg` schema on the shared games project: run it in the SQL editor, then add `clucky_egg` under Data API → Exposed schemas (or every request answers 406). The anon key is public, so the SQL allows read and insert only; `played_at` is stamped by the server; names are 1–16 trimmed characters. `level_reached` is `Level n - <farm name>` or `Random farm n - <farm name>` (the farm the run ended on, e.g. `Level 1 - Hen House`), plus `· assist` for assisted runs, which share both tables. Locally, put the two values in `.env.local` (git-ignored).

## 11. Palette and themes

`render/palette.ts`: `COLORS.ui` is the UI palette above (written into CSS variables at start-up); one theme per hand-built farm, its backdrop a dark farm sky (dawn, barn, night, fields, twilight, harvest moon); every other level gets a seeded theme (golden-ratio hue steps) so each pass looks different. Eggs, sparks, the ladder prompt and lift lights are HDR so only they bloom.

## 13. Input

Keyboard by `KeyboardEvent.code`; nipplejs four-way stick with dominant-axis dead zones, except while JUMP is held, when a diagonal reports both axes (jump across and onto a ladder); per-finger jump; gamepad stick / d-pad / A / B; 100 ms jump buffer.

## 14. Audio

WebAudio chiptune: square / triangle voices and noise. An original eight-bar C-major tune whose tempo (132 to 190 BPM) rises as the bonus clock runs down.

## 16. Checks and tooling

`npm run check` (Node's native TypeScript): parsing, reachability, jump range and gaps, ladders, lifts, rules, passes, fliers, generator determinism and solvability for 120 levels, difficulty monotonicity, GPU tiers and the governor. `scripts/smoke.py` drives a real browser (desktop, portrait and landscape phones) against `npm run preview`.
