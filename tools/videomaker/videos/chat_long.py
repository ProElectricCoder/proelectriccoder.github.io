"""P2P Chat (ChatRooms): the longer video (about 80 seconds, landscape).

Connect two browsers directly, chat, then use the message menu (pin, react) and search inside the chat.
The other person is a second, unfilmed browser (v.peer) with its own storage.
"""
KIND = 'long'

APP = '/Projects/Chat/App/'
HIDE = ('#toast{display:none!important} '
        '#chatView,#welcomePanel{width:900px!important;max-width:900px!important;flex:none!important;'
        'align-self:stretch!important;height:100%!important;margin:0 auto!important}')
CHAT_X = 1126                                   # centre of the main area (the sidebar is 332 px wide)
SAM = "localStorage.setItem('pec_name', 'Sam')"


async def _right_click(v, sel):
    await v.move(sel, dur=0.8)
    await v.page.click(sel, button='right')
    v.sfx('click')


async def scene(v):
    # ── set-up the viewer never sees ──────────────────────────────────────────
    v.init_script(SAM)
    await v.goto(APP, wait='#chatList')
    await v.js("css => { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }", HIDE)
    await v.settle(800)
    sam = await v.peer(APP, init_script=SAM)
    await sam.wait_for_selector('#chatList')

    async def sam_says(text):
        await sam.click('#msgInput')
        await sam.keyboard.type(text)
        await sam.keyboard.press('Enter')

    # ── 1. what it is ─────────────────────────────────────────────────────────
    await v.camera_xy(CHAT_X, 540, 1100, dur=0)
    v.caption('ChatRooms: peer-to-peer messaging. No servers, no tracking.', 3.8)
    await v.wait(4.2)

    # ── 2. connect two browsers ───────────────────────────────────────────────
    v.caption('Start a direct chat', 2.2)
    await v.click('text=Direct Chat', dur=0.9)
    await v.wait_for_js("() => !!document.querySelector('#ncCallerFlow') && document.querySelector('#ncCallerFlow').offsetParent !== null", timeout=10)
    await v.camera('#newChatModal .modal', width=900, dur=0.8) if await v.js("() => !!document.querySelector('#newChatModal .modal')") else await v.camera_xy(960, 540, 900, dur=0.8)
    v.caption('Make an offer. It is only text.', 2.8)
    await v.click('text=Generate Offer SDP', dur=0.8)
    await v.wait_for_js("() => document.querySelector('#ncOfferSDP')?.value.length > 50", timeout=60)
    await v.wait(2.0)
    offer = await v.page.eval_on_selector('#ncOfferSDP', 'e => e.value')
    await sam.click('.nav-btn[title="New direct chat"]')
    await sam.click('#ncSubCallee')
    await sam.fill('#ncRemoteOffer', offer)
    await sam.click('text=Create Answer SDP')
    await sam.wait_for_function("() => document.querySelector('#ncAnswerSDP')?.value.length > 50")
    answer = await sam.eval_on_selector('#ncAnswerSDP', 'e => e.value')

    v.caption('The other person sends an answer back.', 2.8)
    await v.wait(0.3)
    await v.click('#ncAnswerInput', dur=0.8)
    await v.js("a => { const t = document.querySelector('#ncAnswerInput'); t.value = a; t.dispatchEvent(new Event('input', {bubbles: true})); }", answer)
    v.sfx('pop')
    await v.wait(2.2)
    await v.click('#ncAnswerInputGroup button', dur=0.8)
    await v.wait_for_js("() => !document.querySelector('#ncDirect')?.offsetParent && /onnected/.test(document.querySelector('#statusText')?.textContent || '')", timeout=60)
    await v.settle(600)
    v.sfx('chime')

    # ── 3. chat ───────────────────────────────────────────────────────────────
    await v.camera_xy(CHAT_X, 540, 1100, dur=0.9)
    v.caption('Connected, straight to each other.', 2.6)
    await v.wait(2.0)
    await v.click('#msgInput', dur=0.8)
    await v.type('Hey Sam! No server in between.', cps=14, settle_ms=150)
    await v.press('Enter', 0.1, 'enter')
    await v.settle(500)
    await v.wait(1.2)
    await sam_says('Wow, it just works!')
    await v.wait_for_js("() => /it just works/.test(document.querySelector('#messages')?.innerText || '')", timeout=30)
    v.sfx('pop')
    await v.wait(1.6)
    await v.click('#msgInput', dur=0.6)
    await v.type('Messages are encrypted end to end.', cps=14, settle_ms=150)
    await v.press('Enter', 0.1, 'enter')
    await v.settle(500)
    await v.wait(1.0)
    await sam_says('Can you pin the first one?')
    await v.wait_for_js("() => /pin the first/.test(document.querySelector('#messages')?.innerText || '')", timeout=30)
    v.sfx('pop')
    await v.wait(1.4)

    # ── 4. message menu: pin and react ────────────────────────────────────────
    v.caption('Right-click a message for more', 2.8)
    await _right_click(v, '.msg:has-text("Hey Sam") .msg-bubble')
    await v.wait_for_js("() => !!document.querySelector('.msg-menu')", timeout=10)
    await v.camera('.msg-menu', width=900, dur=0.8)
    await v.wait(2.6)
    await v.click('.msg-menu [data-mm="pin"]', dur=0.9)
    await v.settle(500)
    v.sfx('chime')
    await v.camera_xy(CHAT_X, 540, 1100, dur=0.8)
    await v.wait(1.6)

    v.caption('React to what they say', 2.4)
    await _right_click(v, '.msg:has-text("it just works") .msg-bubble')
    await v.wait_for_js("() => !!document.querySelector('.msg-menu')", timeout=10)
    await v.camera('.msg-menu', width=900, dur=0.8)
    await v.wait(1.4)
    await v.click('.msg-menu .mm-react', dur=0.9)
    await v.settle(500)
    v.sfx('pop')
    await v.camera_xy(CHAT_X, 540, 1100, dur=0.8)
    await v.wait(1.8)

    # ── 5. search inside the chat ─────────────────────────────────────────────
    v.caption('Search inside the chat', 2.6)
    await v.camera_xy(CHAT_X, 330, 1100, dur=0.9)          # higher up, so the search bar in the top bar is in shot
    await v.click('#btnSearch', dur=0.9)
    await v.click('#searchInput', dur=0.6)
    await v.type('server', cps=8, settle_ms=300)
    await v.wait(3.0)

    # ── 6. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('ChatRooms', 'proelectriccoder.pages.dev/Projects/Chat', dur=3.0, fade_out=False)
