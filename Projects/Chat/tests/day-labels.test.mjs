import assert from 'node:assert/strict';
const { dayLabel, dayKey } = await import('../App/modules/day-labels.js');
const noon = (y, m, d) => new Date(y, m, d, 12, 0).getTime();
const now = noon(2026, 11, 20);
assert.equal(dayLabel(noon(2026, 11, 20), now), 'Today');
assert.equal(dayLabel(now - 3600e3 * 2, now), 'Today');
assert.equal(dayLabel(noon(2026, 11, 19), now), 'Yesterday');
assert.ok(!['Today', 'Yesterday'].includes(dayLabel(noon(2026, 11, 16), now)));          // weekday name within a week
assert.ok(!dayLabel(noon(2026, 5, 3), now).includes('2026'));                             // same year: no year
assert.ok(dayLabel(noon(2024, 5, 3), now).includes('2024'));                              // other year: with year
assert.notEqual(dayKey(noon(2026, 11, 20)), dayKey(noon(2026, 11, 19)));
assert.equal(dayKey(new Date(2026, 11, 20, 0, 1).getTime()), dayKey(new Date(2026, 11, 20, 23, 59).getTime()));
console.log('day-labels ok');
