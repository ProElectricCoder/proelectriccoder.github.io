"""P2P Chat Engine: the longer video (about 70 seconds, landscape).

A scroll tour of the engine's documentation page: the idea, the Peer API, the three signaling engines, connection quality,
groups, the API reference and the production checklist.
"""
KIND = 'long'

PAGE = '/Projects/Chat/'
CAM = (960, 560, 1100)          # centre x, centre y, width: the 836 px text column, a little bigger


async def stop(v, selector, caption, hold, offset=120, dur=1.6, cam_y=None):
    await v.scroll_to(selector, dur=dur, offset=offset)
    await v.settle(900)
    v.caption(caption, min(hold, 3.2))
    await v.wait(hold)


async def scene(v):
    await v.goto(PAGE, wait='.hero-title')
    await v.wait_for_js("() => document.readyState === 'complete' && !!document.querySelector('#header *')")
    await v.settle(1500)
    await v.camera_xy(*CAM, dur=0)

    # ── 1. the idea ───────────────────────────────────────────────────────────
    v.caption('P2P Chat: a chat app, and the engine under it.', 3.4)
    await v.wait(4.0)
    v.caption('Messages, files and calls go straight between browsers.', 3.2)
    await v.wait(3.6)

    # ── 2. contents ───────────────────────────────────────────────────────────
    await v.scroll_to('.hero-title', dur=0.1, offset=0)
    await v.scroll_to(520, dur=1.4)
    await v.settle(700)
    v.caption('Fifteen sections, from a two-line quick start to the full API.', 3.2)
    await v.wait(3.6)

    # ── 3. the tour ───────────────────────────────────────────────────────────
    await stop(v, '#architecture', 'Architecture: signaling finds the peer, then it steps aside.', 4.2)
    await stop(v, '#quickstart pre', 'The Peer API: host a room, join a room.', 5.0, offset=140)
    await stop(v, '#quickstart svg', 'Then the browsers talk directly.', 3.8, offset=120)
    await stop(v, '#firebase-engine', 'ChatEngine: signaling through Firebase.', 3.8)
    await stop(v, '#cf-engine', 'CloudflareWSEngine: signaling through a Cloudflare Durable Object.', 3.8)
    await stop(v, '#direct-engine', 'DirectEngine: no backend at all.', 4.2)
    await stop(v, '#connection', 'STUN, TURN and route detection: direct, or relayed.', 3.8)
    await stop(v, '#groups', 'Group chats through a host relay.', 3.6)
    await stop(v, '#api', 'A full API reference.', 3.8)
    await stop(v, '#production', 'A production checklist, and known failure modes.', 3.8)
    await stop(v, '#app', 'And the chat app built on it.', 3.6)

    # ── 4. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('P2P Chat Engine', 'proelectriccoder.pages.dev/Projects/Chat', dur=3.0, fade_out=False)
