# Tiny Ecosystem

An idle game about a pond food chain: algae, water fleas, minnows, frogs, herons and eagles.
Upgrade the lower tiers so the predators above them can survive.
Two side branches: pond snails (once frogs arrive), and pike (after the second evolution), which raise
income but hunt minnows and frogs. Hiding places shelter them, and two pike need plenty.
After the first evolution, challenges pay extra evolution points. The menu has a pond journal.
New players get an arrow to the first upgrade and the water fleas. Once the fleas arrive there is a
daily gift that grows over seven days in a row, and one goal per day.

- Play: open `index.html` (single self-contained file, fonts included).
- Fonts: Fredoka, DM Mono and Lilita One under the SIL Open Font License (`source/src/fonts/LICENSE.txt`).
- Edit: change files in `source/src/`, then run `node source/build.js` to rebuild `index.html`.
- CrazyGames Full Launch: `node source/build.js --crazygames` writes `source/crazygames.html`, which loads
  their SDK and offers a free upgrade for watching a reward ad. Upload it as `index.html`. Basic Launch uses the normal build.

## Controls
- Tap the water to stir it. Hold a price button to keep buying.
- Tap the goal or the starving warning to jump to the right upgrade.
- Keys: Space stirs, 1–6 species, P pond, E evolve, C chart, Esc closes.

## Play time
On itch.io and proelectriccoder.pages.dev the game reports seconds played, with a random number per browser, to
`/api/playtime`. The Reviewer page lists it. Nothing is sent from other hosts, including CrazyGames.
