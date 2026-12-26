// Run: node Projects/Games/Cards/tests/ranks.test.mjs
import { RANKS, rankFor, progressText } from '../modules/ranks.js';
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
ok(RANKS.length === 52 && RANKS[0].name === 'Club 2' && RANKS[51].name === 'Spade A', 'a full deck, Club 2 up to Spade A');
ok(RANKS.every((r, i) => !i || r.from > RANKS[i - 1].from), 'each rank needs more points than the one before');
ok(rankFor(0).name === 'Club 2' && rankFor(9).name === 'Club 2' && rankFor(10).name === 'Club 3', 'a rank is reached exactly at its points');
ok(rankFor(129).name === 'Club A' && rankFor(130).name === 'Diamond 2', 'the next suit follows the ace');
ok(rankFor(390).name === 'Heart 2' && rankFor(910).name === 'Spade 2' && rankFor(1870).name === 'Spade A', 'the points quoted in the rules');
ok(progressText(129) === 'Club A, 1 point to Diamond 2' && progressText(99999) === 'Spade A, the top rank', 'progress is worded');
if (bad) process.exit(1);
