"""Getaway: the short (about 28 seconds, vertical).

A real hand against bots. The game's own timers run on the video clock (v.use_clock), and the scene plays the first legal card
whenever it is the player's turn.
"""
KIND = 'short'

CAM_W = 608
PAGE = '/Projects/Games/Cards/'
MY_TURN = "() => document.querySelectorAll('#humanHand .card-playable').length > 0"


async def play(v, seconds):
    """Plays for `seconds` of video time: the first legal card each time it is the player's turn."""
    end = v.t + seconds
    while v.t < end:
        if await v.js(MY_TURN):
            await v.wait(0.5)
            await v.click('#humanHand .card-playable', dur=0.6)
            v.sfx('pop')
            await v.wait(0.4)
        else:
            await v.wait(0.1)


async def scene(v):
    await v.goto(PAGE, wait='#startGameBtn')
    await v.wait_for_js("() => document.readyState === 'complete' && document.querySelectorAll('#playerCountGrid .pc-btn').length > 0")
    await v.settle(800)
    await v.use_clock()
    # a 10 to 13 card hand is wider than the vertical camera, so the hand is drawn smaller
    await v.js("""() => { const s = document.createElement('style'); s.textContent = '#humanHand{zoom:.62} .table{width:560px;max-width:560px;height:760px;max-height:760px;aspect-ratio:auto} .seat{zoom:1.5} .trick-pile{zoom:1.5;max-width:90%}'; document.head.appendChild(s); }""")

    v.cap_y = 0.1                      # captions sit at the top, clear of the deal button and the table

    # ── 1. what it is ─────────────────────────────────────────────────────────
    await v.camera_xy(960, 540, CAM_W, dur=0)
    v.caption('Shed every card. Don’t get stuck.', 3.2)
    await v.wait(3.6)

    # ── 2. deal ───────────────────────────────────────────────────────────────
    await v.click('#playerCountGrid .pc-btn:nth-child(2)', dur=0.9)          # 4 players
    await v.wait(0.4)
    await v.click('#startGameBtn', dur=0.9)
    v.sfx('swish')
    await v.wait(1.2)

    # ── 3. play ───────────────────────────────────────────────────────────────
    await v.camera_xy(960, 540, CAM_W, dur=0.9)
    v.caption('Follow suit. Dodge the highest card.', 3.2)
    await play(v, 14.0)

    # ── 4. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('Getaway', 'proelectriccoder.pages.dev', dur=2.8, fade_out=False)
