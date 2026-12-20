import assert from 'node:assert/strict';
const { visibleChats, listTime, previewText, displayName, archivedCount, archivedUnread, pinnedCount, MAX_PINNED } = await import('../App/modules/chat-list-logic.js');

const c = (id, o = {}) => ({ id, name: id, isGroup: false, unread: 0, lastActivity: 0, ...o });
const all = [
	c('old', { lastActivity: 1 }),
	c('new', { lastActivity: 9 }),
	c('pin', { lastActivity: 2, pinned: true }),
	c('grp', { lastActivity: 5, isGroup: true, unread: 2 }),
	c('arc', { lastActivity: 8, archived: true, markedUnread: true }),
];
const ids = l => l.map(s => s.id).join(',');

// order: pinned first, then newest; archived hidden
assert.equal(ids(visibleChats(all)), 'pin,new,grp,old');
// archived view
assert.equal(ids(visibleChats(all, { archived: true })), 'arc');
// filters
assert.equal(ids(visibleChats(all, { filter: 'unread' })), 'grp');
assert.equal(ids(visibleChats(all, { filter: 'groups' })), 'grp');
assert.equal(ids(visibleChats(all, { filter: 'unread', archived: true })), 'arc');   // "marked unread" counts
// search looks through archived chats too and ignores case
assert.equal(ids(visibleChats(all, { q: ' AR' })), 'arc');
assert.equal(ids(visibleChats([c('x', { peerName: 'Sam', name: 'room-1' })], { q: 'sam' })), 'x');
// the input list is not reordered in place
assert.equal(all[0].id, 'old');

assert.equal(archivedCount(all), 1); assert.equal(archivedUnread(all), 1); assert.equal(pinnedCount(all), 1); assert.equal(MAX_PINNED, 3);
assert.equal(displayName({ isGroup: false, peerName: 'Sam', name: 'room-1' }), 'Sam');
assert.equal(displayName({ isGroup: true, peerName: 'Sam', name: 'Team' }), 'Team');

// previews
assert.equal(previewText(c('a')), 'Not connected');
assert.equal(previewText(c('a', { connected: true })), 'Connected');
assert.equal(previewText(c('a', { lastMessage: 'hi', lastMine: true })), 'You: hi');
assert.equal(previewText(c('a', { lastMessage: 'hi', isGroup: true, lastSender: 'Sam' })), 'Sam: hi');
assert.equal(previewText(c('a', { lastMessage: 'hi', lastSender: 'Sam' })), 'hi');   // 1:1 chats show no name

// times: use local-noon timestamps so the test does not depend on the time zone
const noon = (y, m, d) => new Date(y, m, d, 12, 0).getTime();
const now = noon(2026, 11, 20);
assert.equal(listTime(0, now), '');
assert.match(listTime(noon(2026, 11, 20), now), /\d/);                 // clock time today
assert.equal(listTime(noon(2026, 11, 19), now), 'Yesterday');
assert.ok(/[a-z]/i.test(listTime(noon(2026, 11, 16), now)) && listTime(noon(2026, 11, 16), now) !== 'Yesterday');   // weekday name
assert.ok(!listTime(noon(2026, 5, 3), now).includes('26'));            // same year: no year
assert.ok(listTime(noon(2024, 5, 3), now).includes('24'));             // other year: short year

console.log('chat-list ok');
