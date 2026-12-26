// Run: node Projects/Games/Cards/tests/ranks.test.mjs
import { RANKS, rankFor, progressText } from '../modules/ranks.js';
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
ok(RANKS.length === 52 && RANKS[0].name === '♣\uFE0E2' && RANKS[51].name === '♠\uFE0EA', 'a full deck, Club 2 up to ♠\uFE0EA');
ok(RANKS.every((r, i) => !i || r.from > RANKS[i - 1].from), 'each rank needs more points than the one before');
ok(rankFor(0).name === '♣\uFE0E2' && rankFor(9).name === '♣\uFE0E2' && rankFor(10).name === '♣\uFE0E3', 'a rank is reached exactly at its points');
ok(rankFor(129).name === '♣\uFE0EA' && rankFor(130).name === '♦\uFE0E2', 'the next suit follows the ace');
ok(rankFor(390).name === '♥\uFE0E2' && rankFor(910).name === '♠\uFE0E2' && rankFor(1870).name === '♠\uFE0EA', 'the points quoted in the rules');
ok(progressText(129) === '♣\uFE0EA, 1 point to ♦\uFE0E2' && progressText(99999) === '♠\uFE0EA, the top rank', 'progress is worded');
if (bad) process.exit(1);
