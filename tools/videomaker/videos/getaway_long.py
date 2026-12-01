"""Getaway: the longer video (about 85 seconds, landscape).

The hardest of the scenes, so it goes last: the setup screen, the rules drawer, a six-player game against bots with the game's
own timers on the video clock, and the log. The scene plays the first legal card whenever it is the player's turn.
"""
KIND = 'long'

PAGE = '/Projects/Games/Cards/'
MY_TURN = "() => document.querySelectorAll('#humanHand .card-playable').length > 0"


OVER = "() => /Play Again/.test(document.body.innerText)"


async def play(v, seconds):
    """Plays for `seconds` of video time. Returns True when the game has ended (the results modal is up)."""
    end = v.t + seconds
    while v.t < end:
        if await v.js(OVER):
            return True
        if await v.js(MY_TURN):
            await v.wait(0.6)
            await v.click('#humanHand .card-playable', dur=0.7)
            v.sfx('pop')
            await v.wait(0.4)
        else:
            await v.wait(0.1)
    return False


async def scene(v):
    await v.goto(PAGE, wait='#startGameBtn')
    await v.wait_for_js("() => document.readyState === 'complete' && document.querySelectorAll('#playerCountGrid .pc-btn').length > 0")
    await v.settle(800)
    await v.use_clock()
    await v.js("""() => { const s = document.createElement('style'); s.textContent = '.seat{zoom:1.5} .trick-pile{zoom:1.5}'; document.head.appendChild(s); }""")

    # ── 1. what it is ─────────────────────────────────────────────────────────
    v.cap_y = 0.96                     # below the card, clear of the buttons
    await v.camera_xy(960, 540, 900, dur=0)
    v.caption('Getaway: a card game where nobody wants to be last.', 3.6)
    await v.wait(4.2)

    # ── 2. the rules ──────────────────────────────────────────────────────────
    v.caption('First, how to play', 2.2)
    await v.click('text=How to play', dur=1.0)
    await v.wait(0.8)
    await v.camera_xy(1740, 540, 700, dur=0.9)
    await v.wait(2.0)
    for y in (360, 720, 1080):
        await v.js("y => document.querySelector('#rulesDrawer .drawer-body').scrollTo({top: y, behavior: 'instant'})", y)
        await v.wait(2.4)
    await v.js("() => document.querySelector('#rulesDrawer .drawer-body').scrollTo({top: 0, behavior: 'instant'})")
    await v.click('#rulesDrawer .drawer-close', dur=0.9)
    await v.camera(None, dur=0.8)
    await v.wait(0.8)

    # ── 3. set up a game ──────────────────────────────────────────────────────
    v.cap_y = 0.96                     # below the card, clear of the buttons
    v.caption('Pick how many play', 2.4)
    await v.camera_xy(960, 540, 900, dur=0.9)
    await v.click('#playerCountGrid .pc-btn:nth-child(4)', dur=0.9)          # 6 players
    await v.wait(1.0)
    await v.click('#startGameBtn', dur=0.9)
    v.sfx('swish')
    await v.wait(1.2)
    v.cap_y = 0.8                      # captions sit above the hand row
    await v.camera_xy(960, 650, 1497, dur=0.9)

    # ── 4. play (the game is random, so the scene stops as soon as the results modal is up) ──
    steps = [
        ('Whoever holds the Ace of Spades opens', 6.0, (960, 650, 1497)),
        ('Follow suit when you can', 8.0, (960, 650, 1497)),
        ('Every move lands in the game log', 6.0, (330, 230, 720)),          # the game log is at the top left
        ('Bots play their own hands', 8.0, (960, 650, 1497)),
        ('Empty your hand first to get away', 9.0, (960, 650, 1497)),
    ]
    for text, secs, (cx, cy, cw) in steps:
        await v.camera_xy(cx, cy, cw, dur=0.9)
        v.caption(text, min(3.0, secs))
        if await play(v, secs):
            break
    await v.camera_xy(960, 540, 1100, dur=0.8)
    if await v.js(OVER):
        v.caption('Last one holding the pile loses', 2.6)
        await v.wait(2.8)

    # ── 5. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('Getaway', 'proelectriccoder.pages.dev/Projects/Games/Cards', dur=3.0, fade_out=False)
