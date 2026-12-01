"""Getaway: the longer video (about 85 seconds, landscape).

The hardest of the scenes, so it goes last: the setup screen, the rules drawer, a six-player game against bots with the game's
own timers on the video clock, and the log. The scene plays the first legal card whenever it is the player's turn.
"""
KIND = 'long'

PAGE = '/Projects/Games/Cards/'
MY_TURN = "() => document.querySelectorAll('#humanHand .card-playable').length > 0"


async def play(v, seconds):
    end = v.t + seconds
    while v.t < end:
        if await v.js(MY_TURN):
            await v.wait(0.6)
            await v.click('#humanHand .card-playable', dur=0.7)
            v.sfx('pop')
            await v.wait(0.4)
        else:
            await v.wait(0.1)


async def scene(v):
    await v.goto(PAGE, wait='#startGameBtn')
    await v.wait_for_js("() => document.readyState === 'complete' && document.querySelectorAll('#playerCountGrid .pc-btn').length > 0")
    await v.settle(800)
    await v.use_clock()

    # ── 1. what it is ─────────────────────────────────────────────────────────
    await v.camera(None, dur=0)
    v.caption('Getaway: a card game where nobody wants to be last.', 3.6)
    await v.wait(4.2)

    # ── 2. the rules ──────────────────────────────────────────────────────────
    v.caption('First, how to play', 2.2)
    await v.click('text=How to play', dur=1.0)
    await v.wait(0.8)
    await v.camera('#rulesDrawer', width=1000, dur=0.9)
    await v.wait(2.0)
    for y in (360, 720, 1080):
        await v.js("y => document.querySelector('#rulesDrawer .drawer-body').scrollTo({top: y, behavior: 'instant'})", y)
        await v.wait(2.4)
    await v.js("() => document.querySelector('#rulesDrawer .drawer-body').scrollTo({top: 0, behavior: 'instant'})")
    await v.click('#rulesDrawer .drawer-close', dur=0.9)
    await v.camera(None, dur=0.8)
    await v.wait(0.8)

    # ── 3. set up a game ──────────────────────────────────────────────────────
    v.caption('Pick how many play', 2.4)
    await v.camera('#localSetup', width=900, dur=0.9)
    await v.click('#playerCountGrid .pc-btn:nth-child(4)', dur=0.9)          # 6 players
    await v.wait(1.0)
    await v.click('#startGameBtn', dur=0.9)
    v.sfx('swish')
    await v.wait(1.2)
    await v.camera(None, dur=0.9)

    # ── 4. play ───────────────────────────────────────────────────────────────
    v.caption('Whoever holds the Ace of Spades opens', 3.0)
    await play(v, 6.0)
    v.caption('Follow suit when you can', 3.0)
    await play(v, 12.0)
    v.caption('Bots play their own hands', 3.0)
    await v.camera_xy(960, 520, 1100, dur=0.9)
    await play(v, 12.0)
    v.caption('Every move lands in the game log', 3.0)
    await v.camera_xy(430, 280, 860, dur=0.9)          # the game log is at the top left
    await play(v, 7.0)
    await v.camera(None, dur=0.9)
    v.caption('Empty your hand first to get away', 3.0)
    await play(v, 10.0)

    # ── 5. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('Getaway', 'proelectriccoder.pages.dev/Projects/Games/Cards', dur=3.0, fade_out=False)
