# TIDELANDS

**A tiny 4X · the sea takes a turn.**

A 30-turn, single-player 4X strategy game for the browser. Explore a 25×25 archipelago, capture
villages, spend stars on units and technology — and remember that every three turns the ocean
inhales: sand flats flood, whatever stands on them is swept away, and the map you planned around
is suddenly a different map.

Play: `index.html` / `tidelands.html` (single file, no build step, no server, no network).

---

## The hook

Most 4X games give you a static board. TIDELANDS makes the board itself a clock.

* **The tide is the clock.** Three turns out (`LOW TIDE`), three turns in (`HIGH TIDE`), then
  repeat. The HUD always shows the six-step timeline: how many turns of dry sand are left, or
  how many turns until the sea drops again.
* At high tide every **sand flat becomes ocean** and any unit standing there drowns. The flooded
  shallows stay visibly turquoise, so you can see exactly what the sea took.
* At low tide those flats re-open as **land bridges** — and tide pools on them pay **+2 stars**
  the first time a unit steps in.
* The turn before the flood, every flat you can see is outlined in amber and units standing on
  sand pulse red with a warning marker. You get exactly one warning, and then the water arrives.
* High tide is not only a threat: units resting **inside a city heal +2 extra HP** while the sea
  is in. The flood is a phase to dig in; the ebb is the phase to raid.

So expansion is a timing problem, not just a space problem: the shortcut you took this turn may
be underwater before your reinforcements can follow.

## Rules in one screen

| | |
|---|---|
| Map | 25×25 iso tiles, 4 tribes, one shared island group |
| Turn limit | 30 turns, then score decides |
| Income | Each city pays 2 stars a turn (3 with Trade) |
| Units | Warrior 2★ · Archer 3★ · Defender 3★ · Rider 5★ · Catapult 8★ |
| Moves | Warrior/Archer/Defender/Catapult 2 tiles, Rider 3; a unit may still attack after moving (catapults may not) |
| Combat | `damage = round(4.5 · atk² / (atk + def))`; melee defenders hit back |
| Tech | Archery 5 · Fortify 5 · Riding 7 · Trade 7 · Siegecraft 11 (needs Archery) |
| Capture | Walk a unit into a village: +2 stars, +1 city, +2 income |
| Vision | Units see 5, cities see 6, mountains +1 |
| Victory | Eliminate all rivals, or lead the score when turn 30 ends |

Score = cities × 100 + units × 20 + stars + techs × 30.

## Controls

* **Tap / click** a unit to select it, tap a lit tile to move, tap a red tile to attack.
* **Drag** the map to pan · **wheel / pinch** to zoom · **Space** ends the turn · **Esc** closes panels · **T** opens technology.
* **Minimap** (bottom right) shows the whole board, cities, units and your current view — tap it to jump.
* Everything is thumb-sized: the game is designed to be played one-handed on a phone.

## Art

Terrain, fog, unit and building art are AI-generated images (Doubao image generation), processed
into inlined sprites by `tools/_tex.py`: photos are crushed into the palette, units get a tribe
tint, fog is drawn as drifting cloud sprites. Everything ships as base64 inside the HTML — no
external requests, no image files to load.

## Build

```bash
python tools/build.py     # src/index.html + src/js/*.js -> tidelands.html and index.html
python tools/_tex.py      # assets/tex/*.png -> src/js/15-tex.js (only when art changes)
```

`src/js/*.js` are loaded in filename order as plain scripts (no ES modules, no bundler), so the
source also runs straight from the folder if you prefer. `tools/build.py` only inlines them into
one file so the whole game can be one attachment.

```
src/index.html      DOM + all CSS (HUD, panels, title, help, results)
src/js/00-core.js   maths, noise, camera, WebAudio synth, save store
src/js/10-data.js   terrain / unit / tech / tribe tables, city-name generator
src/js/15-tex.js    generated: AI art as base64 data URIs
src/js/20-world.js  map generation, tide, vision, pathing, attack legality
src/js/40-game.js   rules: move, capture, combat, AI, round advance, scoring
src/js/50-render.js isometric renderer (terrain, sprites, fog, minimap, overlays, fx)
src/js/60-ui.js     HUD, city sheet, tech sheet, title, help, results
src/js/70-main.js   boot, input, camera fit, turn flow
assets/tex/         AI source art (kept so the sprites can be regenerated)
tools/build.py      inliner
tools/_tex.py       art pipeline
tools/_smoke_*.js   node smoke tests (map distribution, 20 AI-vs-AI games)
```

## Testing

```bash
node tools/_smoke_world.js   # terrain mix, capital spacing, village placement over 40 seeds
node tools/_smoke_game.js    # 20 full AI-vs-AI games: no exceptions, every game reaches a result
```

## Status

v0.2 — 25×25, four tribes, tide timeline in the HUD, AI art pass, minimap, flood/ebb screen beat,
~340 KB single file. Save/resume in `localStorage`, no dependencies.
