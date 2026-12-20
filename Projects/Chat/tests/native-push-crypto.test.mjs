// The Android app decrypts pushes with PushCrypto.java. This compiles it with the local JDK and opens messages made by the
// web app's own encryptor (webpush-crypto.js). Skipped when no JDK is installed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encryptPush, bytesToB64u } from '../App/modules/webpush-crypto.js';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '../Android/android/app/src/main/java/io/github/proelectriccoder/chatrooms/PushCrypto.java');
const harness = resolve(here, '../Android/tests/PushCryptoCheck.java');
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, JAVA_TOOL_OPTIONS: '' } }).trim();

try { run('javac', ['-version']); } catch { console.log('skip  no JDK installed, PushCrypto.java not checked'); process.exit(0); }
const out = mkdtempSync(join(tmpdir(), 'pushcrypto-'));
run('javac', ['-d', out, src, harness]);
const java = (...args) => run('java', ['-Dfile.encoding=UTF-8', '-cp', out, 'io.github.proelectriccoder.chatrooms.PushCryptoCheck', ...args]);

const [pub, auth, priv] = java().split(' ');
assert.equal(Buffer.from(pub, 'base64url').length, 65); assert.equal(Buffer.from(auth, 'base64url').length, 16);
for (const text of [
	JSON.stringify({ k: 'msg', room: 'sess_1', name: 'Team', from: 'Sam', text: 'héllo 👋 from the web' }),
	JSON.stringify({ k: 'call', room: 'sess_2', from: 'Ana' }),
	JSON.stringify({ k: 'msg', text: 'x'.repeat(200) }),
]) {
	const body = bytesToB64u(await encryptPush(text, pub, auth));
	const lines = java(pub, auth, priv, body).split('\n');
	assert.equal(lines[0], 'TEXT:' + text);
	assert.equal(lines[1], 'TAMPER:rejected'); assert.equal(lines[2], 'WRONGKEY:rejected');
}
console.log('ok  PushCrypto.java opens messages made by webpush-crypto.js (emoji, call, 200 chars); tampering and wrong keys refused');
