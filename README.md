# Emberfall Wardens

![make.fun bounty](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)
![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Minghixn/turn-based-tactics-game/rank.svg)
![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/Minghixn/turn-based-tactics-game/reward.svg)

A complete, original turn-based tactics game built for the make.fun bounty
[Make the best turn-based tactics game](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600).
Five Wardens — a shield-knight, a lantern archer, an ember mage, a tide medic and a
twin-dagger skirmisher — fight ash-spawn across four missions to relight the valley's
lanterns. It runs fully offline in a desktop browser: no network requests, no external
assets, every figure drawn in code and every sound synthesized with WebAudio.

## The campaign

1. **The Ashen Ford** — rout the ash-spawn holding the river crossing.
2. **Hold the Lantern** — protect the Great Lantern for 5 rounds against waves, including reinforcements.
3. **Light the Beacon** — slip a hero onto the beacon shrine, or break its guard entirely.
4. **The Pyre Tyrant** — slay Vharok, who slams the ground hard enough to stun and calls hounds from the cinders.

Win a mission to choose one of three boons for the whole squad (+damage, +movement,
standing wards, shorter cooldowns…) before pressing on.

## Systems

- **Grid + action economy** — 12×9 battlefield, 2 AP per hero per round: move, attack,
  ability or Wait in any order, even move–attack–move. Dijkstra movement over terrain costs.
- **Terrain that changes the plan** — charwood cover (−25% to be hit by ranged), Lantern
  Rises (+15% hit, +1 range, +2 damage), ruins that block line of sight, ember vents that
  burn, tide channels that douse Burning, shrines that mend, bridges over the water.
- **Attack previews that explain themselves** — hover any target to see hit %, damage band,
  crit chance, every modifier by name (cover, high ground, flanking, Flare-Marked), whether
  the shot can kill, and the counterattack you would eat. Every miss in the log says why.
- **Five classes, ten abilities** — Bulwark Oath, Sweeping Arc, Flare Mark, Piercing Shot,
  Cinderfall (3×3, friendly fire), Ember Blink, Tide Mend, Purifying Tide, Shadowstep
  (next hit always crits), Fan of Knives — all on cooldowns, built to combo.
- **Status effects** — Burning, Flare-Marked, Stunned, Hex-Slowed, Warded, Guarding.
- **Enemy AI that plays the board** — it searches every reachable tile × action, values
  expected damage, kills and target priority (medics first), ends on cover or high ground,
  avoids ember vents and melee hugs for snipers, hexes, lunges, wards itself, slams
  clustered heroes and summons reinforcements.
- **Feel** — path previews with movement cost, range overlays that never hide the board,
  projectiles, particles, screen shake, floating combat text, phase banners, a turn-order
  strip with AP pips, synthesized SFX and a slow lantern-pad soundtrack (M to mute).

## How to play

- Click a hero (or Tab to cycle). Blue tiles are reachable; the dotted line previews the path.
- Hover an enemy in range for the attack preview, click to strike. Red brackets mark targets.
- Keys: `1` Attack, `2`/`3` abilities, `4` Wait, arrows/WASD + Enter for keyboard play,
  `Space` end turn, `H` help, `M` mute, right-click / `Esc` cancels targeting.

## How to run

Open `game/index.html` in a desktop browser (or serve the `game/` folder with any static
file server). No build step and no network needed.

To produce the make.fun hand-in (copies `game/` and `screenshots/` and writes
`dossier.json` with the vendored kit library):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — page shell; loads `game/src/main.js` as an ES module.
- `game/src/data.js` — terrain, classes, abilities, missions, boons.
- `game/src/board.js` — movement ranges, paths, line of sight, range queries.
- `game/src/combat.js` — hit/damage previews with reasons, status bookkeeping.
- `game/src/ai.js` — enemy activation planning.
- `game/src/render.js` — battlefield, terrain art, unit silhouettes, effects.
- `game/src/screens.js` — title, briefing, battle HUD, help, boon and end screens.
- `game/src/audio.js` — synthesized WebAudio SFX and music.
- `game/src/main.js` — game state, input, turn flow, campaign progression.
- `main.ts` + `vendor/makefun-game.ts` — the make.fun dossier hand-in.
- `screenshots/` — four real renders of the game; the first is the cover.

MIT licensed — see `LICENSE`.
