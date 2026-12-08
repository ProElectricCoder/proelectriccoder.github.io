// The relay host stamps forwarded objects with the sender's connection id and drops any `_src` a member sent itself.
import assert from 'node:assert/strict';
const { ChatEngine } = await import('../engine.js');
const e = new ChatEngine({ relay: true });
const mk = () => ({ readyState: 'open', sent: [], send(x) { this.sent.push(x); } });
const a = mk(), b = mk(), c = mk();
e.peers.set('a', { channel: a }); e.peers.set('b', { channel: b }); e.peers.set('c', { channel: c });
const got = []; e.onMessage((d, id) => got.push([d, id]));
e._bindChannel(a, 'a');
a.onmessage({ data: JSON.stringify({ type: 'gc-invite', from: 'alice', _src: 'forged' }) });
assert.equal(JSON.parse(b.sent[0])._src, 'a');   // stamped with the real sender, the forged value is gone
assert.equal(JSON.parse(c.sent[0])._src, 'a');
assert.equal(a.sent.length, 0);                    // not echoed back
assert.equal(got[0][0]._src, undefined);           // the host itself never sees a forged _src
assert.equal(got[0][1], 'a');
// non-objects are forwarded untouched
a.onmessage({ data: '"hello"' }); assert.equal(b.sent[1], '"hello"');
console.log('All passed');
