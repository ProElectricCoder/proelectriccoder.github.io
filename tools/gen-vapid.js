#!/usr/bin/env node
// Makes the key pair the push server signs with. Run once, then store the three values as Cloudflare Pages secrets:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_JWK, and VAPID_SUBJECT (a mailto: or https: address, e.g. mailto:you@example.com).
// Keep the private value secret. Changing keys later makes every saved subscription stop working.
'use strict';
const { webcrypto: c } = require('crypto');
(async () => {
	const pair = await c.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
	const raw = Buffer.from(await c.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
	const jwk = JSON.stringify(await c.subtle.exportKey('jwk', pair.privateKey));
	console.log('VAPID_PUBLIC_KEY=' + raw + '\n\nVAPID_PRIVATE_JWK=' + jwk + '\n\nVAPID_SUBJECT=mailto:you@example.com');
})();
