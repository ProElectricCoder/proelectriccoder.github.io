import assert from 'node:assert/strict';
import { pickOwned } from '../App/modules/owned.js';
const recs = [{ id: 'a', owner: 'u1' }, { id: 'b', owner: 'u2' }, { id: 'c', owner: 'guest' }, { id: 'd' }, { id: 'e', owner: null }];
const ids = r => r.map(x => x.id).join('');
let r = pickOwned(recs, 'u1'); assert.equal(ids(r.keep), 'ade'); assert.equal(ids(r.adopt), 'de');
r = pickOwned(recs, 'u2'); assert.equal(ids(r.keep), 'bde');
r = pickOwned(recs, 'guest'); assert.equal(ids(r.keep), 'cde'); assert.equal(r.adopt.length, 0);
console.log('All passed');
