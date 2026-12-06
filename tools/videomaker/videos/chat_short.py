"""P2P Chat: the short (about 30 seconds, vertical).

Story: no server and no account. Make an offer, the other browser answers it, the two connect and chat.
The other person is a second, unfilmed browser (v.peer) with its own storage.
"""
KIND = 'short'

CAM_W = 608
APP = '/Projects/Chat/App/'
NEW_CHAT = '.sidebar .nav-btn[title="New chat"], .nav-btn[title="New direct chat"]'
# the toast is hidden, and the chat column is made phone-narrow so both people's messages fit the vertical camera
HIDE = '#toast{display:none!important} #chatView,#welcomePanel{width:620px!important;max-width:620px!important;flex:none!important;align-self:stretch!important;height:100%!important;margin:0 auto!important}'
CHAT_X = 1126                            # centre of the main area (sidebar is 332 px wide)


async def _fresh(page):
    await page.evaluate("""css => { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }""", HIDE)


async def scene(v):
    # ── set-up the viewer never sees: the other person's browser answers the offer ──
    v.init_script("localStorage.setItem('pec_name', 'Sam')")
    await v.goto(APP, wait='#chatList')
    await v.js("css => { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }", HIDE)
    await v.settle(800)
    sam = await v.peer(APP, init_script="localStorage.setItem('pec_name', 'Sam')")
    await sam.wait_for_selector('#chatList')

    # ── 1. what it is ─────────────────────────────────────────────────────────
    await v.camera_xy(CHAT_X, 540, CAM_W, dur=0)
    v.caption('Chat with no server. No account.', 3.0)
    await v.wait(3.2)

    # ── 2. make an offer ──────────────────────────────────────────────────────
    await v.click('text=Direct Chat', dur=0.9)
    await v.wait_for_js("() => !!document.querySelector('#ncCallerFlow') && document.querySelector('#ncCallerFlow').offsetParent !== null", timeout=10)
    await v.camera_xy(960, 480, CAM_W, dur=0.7)
    v.caption('Make an offer…', 2.0)
    await v.click('text=Generate Offer SDP', dur=0.8)
    await v.wait_for_js("() => document.querySelector('#ncOfferSDP')?.value.length > 50", timeout=60)
    await v.wait(1.6)

    # the other browser takes the offer and answers (hidden)
    offer = await v.page.eval_on_selector('#ncOfferSDP', 'e => e.value')
    await sam.click('.nav-btn[title="New direct chat"]')
    await sam.click('#ncSubCallee')
    await sam.fill('#ncRemoteOffer', offer)
    await sam.click('text=Create Answer SDP')
    await sam.wait_for_function("() => document.querySelector('#ncAnswerSDP')?.value.length > 50")
    answer = await sam.eval_on_selector('#ncAnswerSDP', 'e => e.value')

    # ── 3. paste their answer ─────────────────────────────────────────────────
    v.caption('…they answer it.', 1.1)
    await v.wait(0.3)
    await v.click('#ncAnswerInput', dur=0.8)
    await v.js("a => { const t = document.querySelector('#ncAnswerInput'); t.value = a; t.dispatchEvent(new Event('input', {bubbles: true})); }", answer)
    v.sfx('pop')
    await v.wait(1.2)
    await v.click('#ncAnswerInputGroup button', dur=0.8)
    await v.wait_for_js("() => !document.querySelector('#ncDirect')?.offsetParent && /onnected/.test(document.querySelector('#statusText')?.textContent || '')", timeout=60)
    await v.settle(600)
    v.sfx('chime')

    # ── 4. chat ───────────────────────────────────────────────────────────────
    await v.camera_xy(CHAT_X, 540, CAM_W, dur=0.9)
    v.caption('Connected. Straight to each other.', 2.4)
    await v.wait(1.6)
    await v.click('#msgInput', dur=0.8)
    await v.type('Hey Sam! No server in between', cps=14, settle_ms=150)
    await v.press('Enter', 0.1, 'enter')
    await v.settle(500)
    await v.wait(1.0)
    await sam.click('#msgInput')
    await sam.keyboard.type('Wow, it just works!')
    await sam.keyboard.press('Enter')
    await v.wait_for_js("() => /it just works/.test(document.querySelector('#messages')?.innerText || '')", timeout=30)
    v.sfx('pop')
    await v.wait(2.4)

    # ── 5. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('P2P Chat', 'proelectriccoder.pages.dev/Projects/Chat', dur=2.8, fade_out=False)
