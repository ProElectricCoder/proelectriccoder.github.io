// Regression tests for message handling bugs. Run: node Projects/Chat/tests/hardening.test.mjs
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
const mod = p => import('../App/modules/' + p);

// ── text-format: a peer cannot crash the renderer with the link placeholder character
const { formatText } = await mod('text-format.js');
let out; try { out = formatText('hi \u00009\u0000 and \u00000\u0000'); } catch (e) { out = 'THREW ' + e.message; }
ok(typeof out === 'string' && !out.startsWith('THREW'), 'text with the link placeholder character does not throw');
ok(!out.includes('\u0000'), 'the placeholder character is removed from the output');
ok(formatText('see https://a.example/x_y_z now').includes('href="https://a.example/x_y_z"'), 'links still work, and _ inside a link is not italic');
ok(!formatText('<img src=x onerror=alert(1)>').includes('<img'), 'HTML in text is escaped');

// ── file-limits: transfer details from a peer are cleaned
const { acceptFileMeta, cleanFileMeta } = await mod('file-limits.js');
const e = acceptFileMeta(new Map(), { id: 'a', chunks: 1, name: 5, mime: { x: 1 }, origSize: 'big', encrypted: 'yes' });
ok(e && typeof e.meta.name === 'string' && e.meta.mime === 'application/octet-stream' && e.meta.origSize === 0 && e.meta.encrypted === false, 'a number as file name, an object as mime and text as size become safe values');
ok(cleanFileMeta({ id: 'a', chunks: 1, name: '../../etc/pass\u0000wd' }).name === 'passwd', 'path parts and control characters are stripped from a file name');
ok(cleanFileMeta({ id: 'a', chunks: 1, name: 'x', mime: 'text/html; charset=x' }).mime === 'application/octet-stream' && cleanFileMeta({ id: 'a', chunks: 1, name: 'x', mime: 'image/png' }).mime === 'image/png', 'only a plain type/subtype mime is kept');
ok(cleanFileMeta({ id: 'a', chunks: 1, name: 'x'.repeat(500) }).name.length === 200, 'file names are limited to 200 characters');

// ── file-preview: an HTML file named .pdf must not get the same-origin PDF frame
const { previewType, buildFileCard } = await mod('file-preview.js');
ok(previewType('text/html', 'invoice.pdf') === 'html', 'text/html named .pdf is previewed as sandboxed HTML, not as a PDF');
ok(previewType('application/pdf', 'a.pdf') === 'pdf' && previewType('Application/PDF', 'a') === 'pdf', 'a real PDF mime still gets the PDF frame');
ok(previewType('application/octet-stream', 'a.pdf') === 'generic', 'a .pdf name alone gets no preview');
let card; try { card = buildFileCard({ name: 5, mime: 7, size: 'x' }, 'blob:x'); } catch (e2) { card = 'THREW ' + e2.message; }
ok(!String(card).startsWith('THREW'), 'a file card with a non-string name and mime renders');
ok(!buildFileCard({ name: 'a.pdf', mime: 'text/html', size: 1 }, 'blob:x').includes('allow-same-origin'), 'no frame with allow-same-origin is built for peer HTML');

// ── theme: a bad saved value must not stop the background
const { S } = await mod('state.js');
const { computeGrad, fireSettings, fireOptions, isFire } = await mod('theme.js');
S.cubicGradFn = (await import('../../../ElectronCSS/CubicGradient.js')).cubicGradient;
let g; try { g = computeGrad('#102030', NaN, 20, 'to bottom', '#000000'); } catch (e3) { g = 'THREW'; }
ok(g !== 'THREW' && g.startsWith('linear-gradient('), 'a NaN curve power falls back to a plain gradient instead of throwing');
ok(computeGrad('oklch(1 0 0)', 2, 10).startsWith('linear-gradient('), 'a color the gradient module rejects also falls back');
ok(computeGrad('#102030', 2.5, 12).split(',').length > 4, 'normal values still use the eased gradient');
ok(fireSettings({ fire: { preset: '__proto__', intensity: 'x' } }).preset === 'theme' && fireSettings({ fire: { intensity: 9 } }).intensity === 1 && fireSettings({ fire: { intensity: -1 } }).intensity === 0.2, 'damaged FireStorm settings fall back to defaults and are clamped');
ok(!isFire(null) && isFire({ type: 'firestorm' }) && !isFire({ type: 'gradient' }), 'only type firestorm switches the background');
const fo = fireOptions({ type: 'firestorm', fire: { preset: 'theme' } }, 'amethyst', 'sess_1');
ok(fo.to === '#a855f7' && fo.from === '#1a0033' && fo.seed === 'sess_1', 'Match theme takes the chat theme colors and a per-chat seed');
ok(fireOptions({ type: 'firestorm', fire: { preset: 'plasma', seed: 'abc' } }, 'void', 'x').seed === 'abc', 'a saved seed wins over the chat id');

// ── utils: invite links with non-Latin room names
const { b64EncodeText, b64DecodeText, initialsOf } = await mod('utils.js');
for (const t of ['room-abc', 'غرفة الدردشة', 'cafe ☕ 😀', '']) ok(b64DecodeText(b64EncodeText(t)) === t, `invite code round-trips: ${JSON.stringify(t)}`);
ok(b64DecodeText(btoa('room-old')) === 'room-old' && b64DecodeText(btoa('caf\xe9')) === 'caf\xe9', 'old Latin-1 invite links still decode');
ok(initialsOf('<img src=x onerror=1>') === '&lt;I' && initialsOf('😀😀😀') === '😀😀' && initialsOf(undefined) === '', 'avatar initials are escaped and never split an emoji');

// ── text-limits
const { cleanText, MAX_TEXT } = await mod('text-limits.js');
ok(cleanText('a\u0000b') === 'ab' && cleanText('x'.repeat(MAX_TEXT + 5)).length === MAX_TEXT, 'text from a peer loses NUL characters and is capped');

// ── crypto: long messages
const { Crypt } = await mod('crypto.js');
await Crypt.derive('pw'); const long = 'é'.repeat(60000);
ok(await Crypt.decText(await Crypt.encText(long)) === long, 'a 60,000 character message encrypts and decrypts (no stack overflow)');

// ── group timer: only the owner or a manager, through the group settings, can change it
{
	globalThis.document = globalThis.document || { getElementById: () => null, querySelector: () => null, addEventListener() {}, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { appendChild() {} } };
	const { applyGroupTtl, onTtl } = await mod('ttl.js');
	const { S } = await mod('state.js');
	const grp = () => ({ id: 'g', isGroup: true, ttl: 0, messages: [], peers: new Map(), type: 'firebase' });
	const meta = { owner: 'own', managers: ['mgr'] };
	let s = grp(); applyGroupTtl(s, { ...meta, ttl: 300, ttlBy: 'own' });
	ok(s.ttl === 300, 'the owner can set the group timer');
	s = grp(); applyGroupTtl(s, { ...meta, ttl: 3600, ttlBy: 'mgr' });
	ok(s.ttl === 3600, 'a manager can set the group timer');
	s = grp(); applyGroupTtl(s, { ...meta, ttl: 300, ttlBy: 'someone' });
	ok(s.ttl === 0, 'a plain member cannot set the group timer');
	s = grp(); applyGroupTtl(s, { ...meta, ttl: 300 });
	ok(s.ttl === 0, 'a timer with no author is ignored');
	s = grp(); s.ttl = 300; applyGroupTtl(s, { ...meta, ttl: 0, ttlBy: 'own' });
	ok(s.ttl === 0, 'the owner can turn the timer off');
	s = grp(); applyGroupTtl(s, { ...meta, ttl: 12345, ttlBy: 'own' });
	ok(s.ttl === 0, 'a timer value that is not on the list is ignored');
	s = grp(); applyGroupTtl(s, meta);
	ok(s.ttl === 0, 'group settings without a timer leave it alone');
	s = grp(); onTtl(s, { ttl: 300, aid: 'x', name: 'Eve' }, 'p1');
	ok(s.ttl === 0, 'a timer message from a peer is ignored in a group');
	s = { ...grp(), isGroup: false }; onTtl(s, { ttl: 300, name: 'Bob' }, 'p1');
	ok(s.ttl === 300, 'a timer message still works in a 1:1 chat');
}

// ── Markdown rendering (text-format.js)
{
	const { formatText, hasFormatting } = await mod('text-format.js');
	const f = formatText;
	ok(f('**b** *c* _i_ ~~s~~ ~t~') === '<strong>b</strong> <strong>c</strong> <em>i</em> <s>s</s> <s>t</s>', 'bold, the older *bold*, italic and strikethrough');
	ok(f('# T').includes('fmt-h1') && f('### T').includes('fmt-h3'), 'headings');
	ok(f('- a\n- b').includes('<ul class="fmt-list"><li>a</li><li>b</li></ul>') && f('1. a\n2. b').includes('<ol'), 'bullet and numbered lists');
	ok(f('> q\n> r').includes('<div class="fmt-quote">q<br>r</div>'), 'quotes group their lines');
	ok(f('a\n---\nb').includes('<hr'), 'a divider');
	ok(f('```js\nlet a = *1*;\n```').includes('<code class="fmt-block">let a = *1*;</code>'), 'a code block keeps its text unformatted and drops the language line');
	ok(f('`a*b*c`').includes('<code class="fmt-code">a*b*c</code>'), 'inline code is not formatted');
	ok(f('snake_case_name') === 'snake_case_name', 'underscores inside a word are not italics');
	ok(f('[site](https://a.example/p?x=1)').includes('href="https://a.example/p?x=1"') && f('[site](https://a.example)').includes('>site</a>'), 'a link with its own label');
	ok(!f('[x](javascript:alert(1))').includes('<a'), 'a javascript: link is not turned into a link');
	ok(!f('[<img src=x onerror=alert(1)>](https://a.example)').includes('<img'), 'HTML in a link label is escaped');
	ok(!f('# <script>alert(1)</script>').includes('<script'), 'HTML in a heading is escaped');
	ok(!f('\u0001 and \u00010\u0001').includes('\u0001'), 'the code placeholder character from a peer is removed');
	ok(!hasFormatting('plain words') && hasFormatting('a *b*') && hasFormatting('# h') && hasFormatting('go to https://x.y'), 'the composer only previews drafts that contain formatting');
}

// ── Saved backgrounds and group settings are validated before they reach the page
{
	const { cleanBg } = await mod('theme.js');
	const { cleanMembers, cleanManagers, cleanUid } = await mod('group-clean.js');
	let b = cleanBg({ power: '2', steps: {}, startColor: '"><img src=x onerror=alert(1)>', endColor: 'red', direction: 'to bottom right; x' }, '#112233');
	ok(b.power === 2.5 && b.steps === 20 && b.startColor === '#000000' && b.endColor === '#112233' && b.direction === 'to bottom right', 'a bad saved background falls back to safe values');
	b = cleanBg({ power: 99, steps: 1000, endColor: '#AABBCC', startColor: '#010203', direction: 'to left' });
	ok(b.power === 6 && b.steps === 64 && b.endColor === '#AABBCC' && b.direction === 'to left', 'good values are kept and clamped');
	ok(cleanBg(null).power === 2.5 && cleanBg('x').steps === 20, 'no saved background gives the defaults');
	const m = cleanMembers({ good: { name: 'Ann', avatar: 'https://a.example/x.png', role: 'owner' }, "x');alert(1);('": { name: 'Evil' }, nul: null, str: 'x', num: { name: 5, avatar: 'javascript:alert(1)', role: 'god' } });
	ok(Object.keys(m).sort().join() === 'good,num' && m.good.role === 'owner', 'member ids that are not plain are dropped');
	ok(m.num.name === 'Member' && m.num.avatar === '' && m.num.role === 'member', 'a member with odd fields gets safe ones');
	ok(cleanManagers(['a', 5, "b'", 'c-d']).join() === 'a,c-d' && cleanManagers('x').length === 0 && cleanUid(5) === null, 'manager lists are cleaned');
}

// ── group screen share: the total upload stays bounded however many people watch
const { shareCaps } = await mod('share-caps.js');
ok(shareCaps(1).maxBitrate === 2_500_000 && shareCaps(1).maxFramerate === 15, 'one viewer gets the full share quality');
ok(shareCaps(7).maxBitrate * 7 <= 3_000_000 && shareCaps(7).maxFramerate === 5, 'seven viewers share a 3 Mbit/s total at a lower frame rate');
ok(shareCaps(0).maxBitrate === 2_500_000 && shareCaps(100).maxBitrate >= 250_000, 'zero viewers and huge groups stay inside the limits');

// ── call audio options
globalThis.localStorage = { _m: {}, getItem(k) { return k in this._m ? this._m[k] : null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };
const aud = await mod('call-audio.js');
ok(aud.audioConstraints().noiseSuppression === true && aud.pushToTalkOn() === false, 'noise suppression is on and push-to-talk off by default');
aud.setNoiseSuppression(false); ok(aud.audioConstraints().noiseSuppression === false && aud.audioConstraints().echoCancellation === true, 'noise suppression can be turned off; echo cancellation stays on');
const tr = { enabled: true }; localStorage.setItem('pec_ptt', 'true');
aud.applyPttToStream({ getAudioTracks: () => [tr] }); ok(tr.enabled === false, 'with push-to-talk on a new call stream starts muted');

console.log(bad ? bad + ' failed' : 'All passed'); process.exit(bad ? 1 : 0);
