import { maskProfanity, screen, isBadName } from '../modules/filter.js';
import { onRequest } from '../../../../functions/api/moderate.js';

// Offensive samples are stored scrambled, like the lists they test.
const unpack = b => Buffer.from(b, 'base64').toString().split('|');
const pack = t => Buffer.from(t).toString('base64');
let failed = 0;
const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) failed++; };

for (const t of unpack('ZnVjayB5b3V8U0hJVHxmKmNrfHNoMXQgaGFwcGVuc3xiIXRjaHx5b3UgYSQkaG9sZXxreXM=')) check('masks sample ' + pack(t), maskProfanity(t).includes('*') && maskProfanity(t) !== t);
for (const t of ['Scunthorpe', 'shiitake', 'class assignment', 'Dickens', 'I passed the ace', 'good game 👍', 'cocktail', '5 * 5']) check('leaves ' + t, maskProfanity(t) === t);

const json = body => ({ ok: true, json: async () => body });
for (const n of unpack('RnVja1lvdXx4WHNoaXRYeHxCaWdfRGlja3xCaWdEaWNrfGIxdGNofGYgdSBjIGt8c2gxdHxuMWdnZXJ8c2V4MTIz')) check('name refused: sample ' + pack(n), isBadName(n));
for (const n of ['ProElectricCoder', 'Cassandra', 'Dickens', 'Takeshita', 'Scunthorpe', 'Sussex', 'Grape', 'Hancock', 'Niger', 'Player3C9D', 'Lina', 'محمد']) check('name allowed: ' + n, !isBadName(n));
check('screen blocks a flagged message', (await screen('x', { fetchFn: async () => json({ flagged: true }) })).ok === false);
check('screen passes a clean message', (await screen('hello', { fetchFn: async () => json({ flagged: false }) })).text === 'hello');
check('screen still masks when the service is down', (await screen(unpack('c2hpdA==')[0], { fetchFn: async () => { throw new Error('down'); } })).text === 's***');

const req = (text, headers = {}) => new Request('https://site.test/api/moderate', { method: 'POST', headers, body: JSON.stringify({ text }) });
const call = async (text, env, categories, headers) => (await onRequest({ request: req(text, headers), env, fetchFn: async () => json({ results: [{ categories }] }) })).json();
check('no key: not checked', (await call('hi', {}, {})).checked === false);
check('harassment is flagged', (await call('hi', { OPENAI_API_KEY: 'k' }, { harassment: true })).flagged === true);
check('plain violence is allowed', (await call('hi', { OPENAI_API_KEY: 'k' }, { violence: true })).flagged === false);
check('other sites are refused', (await call('hi', {}, {}, { Origin: 'https://evil.test' })).error === 'Not allowed');
check('long text is refused', !!(await call('a'.repeat(600), {}, {})).error);
check('the itch.io copy is allowed', (await onRequest({ request: req('hi', { Origin: 'https://html-classic.itch.zone' }), env: {} })).headers.get('Access-Control-Allow-Origin') === 'https://html-classic.itch.zone');
check('a look-alike of itch is refused', (await call('hi', {}, {}, { Origin: 'https://evil-itch.zone.test' })).error === 'Not allowed');
process.exit(failed ? 1 : 0);
