// node functions/tests/turn.test.mjs
import assert from 'node:assert/strict';
import { makeHandler } from '../api/turn.js';

const get = (handler, env, method = 'GET') => handler({ request: new Request('https://x/api/turn', { method }), env });
const env = { TURN_USERNAME: 'u', TURN_CREDENTIAL: 'p' };
assert.equal((await get(makeHandler(async () => false), env)).status, 401);
const signedIn = makeHandler(async () => true);
assert.equal((await get(signedIn, env, 'POST')).status, 405);
assert.deepEqual(await (await get(signedIn, {})).json(), { iceServers: [] });
const [server] = (await (await get(signedIn, env)).json()).iceServers;
assert.equal(server.urls[0], 'turn:free.expressturn.com:3478');
assert.equal(server.credential, 'p');
console.log('turn: ok');
