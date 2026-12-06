"""ProElectricCoder channel trailer (about 50 seconds, landscape).

A quick tour in the order of the channel: the IDE, SEP, ChatRooms, Ampere, the P2P Chat Engine and Getaway.
Each clip is a few seconds of the real page. ChatRooms is a real chat between two browsers (the second is not filmed).
"""
KIND = 'long'

PAGE_HTML = """<h1>Hello</h1>
<style>
body{margin:0;height:100vh;display:grid;place-items:center;
background:#0a2a66;color:#fff;font:800 40px system-ui}
h1{text-shadow:0 0 30px #00e5ff}
</style>
"""
MY_TURN = "() => document.querySelectorAll('#humanHand .card-playable').length > 0"
SET_VAL = """([sel, val]) => { const e = document.querySelector(sel); e.value = val;
    e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); }"""


async def cut(v, title, tagline):
    v.sfx('whoosh', 0.5)
    v.caption(f'{title}: {tagline}', 3.0)


async def scene(v):
    # ── opening card ──────────────────────────────────────────────────────────
    await v.goto('/', wait='body')
    await v.settle(1200)
    await v.card('ProElectricCoder', 'Tools, chat and games. Built in the browser.', dur=3.0)

    # ── 1. IDE ────────────────────────────────────────────────────────────────
    v.init_script("localStorage.setItem('deepBlue_tour_completed', 'true')")
    await v.goto('/Projects/IDE/', wait='.cm-content')
    await v.js("""() => { const s = document.createElement('style');
        s.textContent = '#toast-host{display:none!important} .save-warning{display:none!important} .cm-tooltip-autocomplete{display:none!important}';
        document.head.appendChild(s); }""")
    await v.js("""async (html) => { const { S } = await import('/Projects/IDE/js/state.js'); S.autoRun = true;
        window.ide.write('page.html', html); await window.ide.open('page.html'); }""", PAGE_HTML)
    await v.settle(600)
    await v.page.click('[data-action="runCode"]')
    await v.wait_for_js("""() => { const f = document.querySelector('iframe[id^="iframe-"]'); return !!f && (f.srcdoc || f.src || '').length > 0; }""")
    await v.settle(1200)
    await cut(v, 'DeepBlue IDE', 'a full code editor in a tab')
    await v.click('.cm-content', dur=0.8)
    await v.press('Control+Home', 0.1, None)
    await v.press('End', 0.1, None)
    for _ in range(5):
        await v.press('ArrowLeft', 0.05, None)
    await v.type(', YouTube!', cps=11, settle_ms=450)
    await v.settle(900)
    await v.wait(2.2)

    # ── 2. SEP ────────────────────────────────────────────────────────────────
    await v.goto('/Projects/SEP/', wait='#dzInput')
    await v.wait_for_js("() => document.readyState === 'complete' && !!document.querySelector('#header *')")
    await v.js("() => { const s = document.createElement('style'); s.textContent = '.dz-input{pointer-events:none}'; document.head.appendChild(s); }")
    await v.settle(1200)
    await cut(v, 'SEP Encryptor', 'lock files in your browser')
    await v.page.set_input_files('#dzInput', [
        {'name': 'passwords.txt', 'mimeType': 'text/plain', 'buffer': b'hunter2\n' * 40},
        {'name': 'holiday.jpg', 'mimeType': 'image/jpeg', 'buffer': bytes(range(256)) * 400},
    ])
    v.sfx('pop')
    await v.settle(600)
    await v.wait(1.0)
    await v.click('#stratBtn', dur=0.7)
    await v.click('#stratMenu [data-value="aes_pwd"]', dur=0.7)
    await v.wait_for_js("() => getComputedStyle(document.querySelector('#pwdBlock')).display !== 'none'", timeout=10)
    await v.click('#pwdInput', dur=0.6)
    await v.type('correct-horse-battery', cps=16, settle_ms=150)
    await v.click('#encryptBtn', dur=0.7)
    await v.wait_for_js("() => /encrypted/.test(document.querySelector('#toastMsg')?.textContent || '')", timeout=60)
    await v.settle(400)
    v.sfx('chime')
    await v.wait(1.6)

    # ── 3. ChatRooms (a real two-browser chat; the pairing is done off camera) ──
    APP = '/Projects/Chat/App/'
    HIDE = '#toast{display:none!important} #chatView,#welcomePanel{width:900px!important;max-width:900px!important;flex:none!important;align-self:stretch!important;height:100%!important;margin:0 auto!important}'
    v.init_script("localStorage.setItem('pec_name', 'Sam')")
    await v.goto(APP, wait='#chatList')
    await v.js("css => { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }", HIDE)
    sam = await v.peer(APP, init_script="localStorage.setItem('pec_name', 'Sam')")
    await sam.wait_for_selector('#chatList')
    pg = v.page
    await pg.click('text=Direct Chat')
    await pg.click('text=Generate Offer SDP')
    await pg.wait_for_function("() => document.querySelector('#ncOfferSDP')?.value.length > 50", timeout=60000)
    offer = await pg.eval_on_selector('#ncOfferSDP', 'e => e.value')
    await sam.click('.nav-btn[title="New direct chat"]')
    await sam.click('#ncSubCallee')
    await sam.fill('#ncRemoteOffer', offer)
    await sam.click('text=Create Answer SDP')
    await sam.wait_for_function("() => document.querySelector('#ncAnswerSDP')?.value.length > 50")
    answer = await sam.eval_on_selector('#ncAnswerSDP', 'e => e.value')
    await pg.evaluate("a => { const t = document.querySelector('#ncAnswerInput'); t.value = a; t.dispatchEvent(new Event('input', {bubbles: true})); }", answer)
    await pg.click('#ncAnswerInputGroup button')
    await pg.wait_for_function("() => !document.querySelector('#ncDirect')?.offsetParent && /onnected/.test(document.querySelector('#statusText')?.textContent || '')", timeout=60000)
    await v.camera(None, dur=0)
    await v.settle(800)
    await cut(v, 'ChatRooms', 'peer-to-peer chat, no server')
    await v.wait(0.8)
    await v.click('#msgInput', dur=0.7)
    await v.type('Hey Sam! No server in between', cps=14, settle_ms=150)
    await v.press('Enter', 0.1, 'enter')
    await v.settle(500)
    await v.wait(0.8)
    await sam.click('#msgInput')
    await sam.keyboard.type('Wow, it just works!')
    await sam.keyboard.press('Enter')
    await v.wait_for_js("() => /it just works/.test(document.querySelector('#messages')?.innerText || '')", timeout=30)
    v.sfx('pop')
    await v.wait(1.8)
    await v.camera(None, dur=0)

    # ── 4. Ampere ─────────────────────────────────────────────────────────────
    await v.goto('/Projects/Ampere/NewTab.html', wait='#settingsBtn')
    await v.settle(1200)
    await cut(v, 'Ampere', 'a new tab page you control')
    await v.click('#settingsBtn', dur=0.9)
    await v.wait(0.6)
    for colour in ('#7a00ff', '#00a86b', '#d6336c', '#0a2a66'):
        await v.js(SET_VAL, ['#bgBottomInput', colour])
        v.sfx('swish')
        await v.wait(0.8)

    # ── 5. Chat Engine ────────────────────────────────────────────────────────
    await v.goto('/Projects/Chat/', wait='.hero-title')
    await v.wait_for_js("() => document.readyState === 'complete' && !!document.querySelector('#header *')")
    await v.settle(1200)
    await cut(v, 'P2P Chat Engine', 'host a room, join a room')
    await v.scroll_to('#quickstart pre', dur=1.6, offset=120)
    await v.settle(900)
    await v.wait(3.0)

    # ── 6. Getaway ────────────────────────────────────────────────────────────
    await v.goto('/Projects/Games/Cards/', wait='#startGameBtn')
    await v.wait_for_js("() => document.readyState === 'complete' && document.querySelectorAll('#playerCountGrid .pc-btn').length > 0")
    await v.settle(800)
    await v.use_clock()
    await cut(v, 'Getaway', 'a card game with bots')
    await v.click('#startGameBtn', dur=0.9)
    v.sfx('swish')
    await v.wait(1.0)
    end = v.t + 7.0
    while v.t < end:
        if await v.js(MY_TURN):
            await v.wait(0.4)
            await v.click('#humanHand .card-playable', dur=0.5)
            v.sfx('pop')
            await v.wait(0.3)
        else:
            await v.wait(0.1)

    # ── closing card ──────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('ProElectricCoder', 'proelectriccoder.pages.dev', dur=3.2, fade_out=False)
