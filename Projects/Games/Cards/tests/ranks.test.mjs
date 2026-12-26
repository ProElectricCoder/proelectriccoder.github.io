// Run: node Projects/Games/Cards/tests/ranks.test.mjs
import { RANKS, rankFor, progressText } from '../modules/ranks.js';
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
ok(RANKS.length === 25 && RANKS[0].name === 'Ace 1' && RANKS[24].name === 'Spade 5', 'five suits of five levels');
ok(RANKS.every((r, i) => !i || r.from > RANKS[i - 1].from), 'each rank needs more points than the one before');
ok(rankFor(0).name === 'Ace 1' && rankFor(9).name === 'Ace 1' && rankFor(10).name === 'Ace 2', 'a step is reached exactly at its points');
ok(rankFor(49).name === 'Ace 5' && rankFor(50).name === 'Club 1', 'the next suit follows level 5');
ok(progressText(49) === 'Ace 5, 1 point to Club 1' && progressText(99999) === 'Spade 5, the top rank', 'progress is worded');
if (bad) process.exit(1);
