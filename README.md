# Cinder Regent

An original bullet-hell boss fight that runs in the browser. No build step, no dependencies, no external assets.
All art is drawn in code and all music and sound effects are synthesized live with Web Audio.

## Run

Open `index.html` in a browser, or serve the folder (`python3 -m http.server`) and visit `localhost:8000`.

## Controls

| Action | Keyboard | Touch |
|---|---|---|
| Move soul | Arrows / WASD | Left joystick |
| Confirm | Z / Enter / Space | A button, or tap a menu item |
| Cancel | X / Esc | B button |
| Precision (slow) movement | Hold Shift or X | Hold B |

Touch controls appear automatically on touch devices. You can force them on or off in Settings.

## How a fight works

Each round you pick a command, then survive the Regent's attack inside the arena box.

- **STRIKE**: stop the cursor near the centre of the bar. The centre strip is a PERFECT hit (x1.5).
- **BURST**: spend 50 FOCUS for a heavy hit. Graze bullets (pass near without touching) to build FOCUS.
- **MEND**: heal 35 HP, 3 charges.

Attack patterns: Ember Rain, Cinder Ring, Ash Blades, Spiral Bloom, Ember Wheel, and the Cinder Storm, which appears when the Regent is below 35% HP.

## Tuning

Everything balance-related is in the `TUNE` object at the top of `game.js`. Attack definitions are in the `ATK` table.

## Status

Smoke-tested headless in Chromium (no console errors, all six attacks spawn and run). Not yet playtested for balance or on real touch hardware.
