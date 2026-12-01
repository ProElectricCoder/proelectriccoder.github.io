"""Ampere (the New Tab extension): the short (about 24 seconds, vertical).

Story: the page itself, make it yours (background colours live), the news panel, the link.
The page is filmed as a normal web page; it does not need the extension runtime.
"""
KIND = 'short'

CAM_W = 608
PAGE = '/Projects/NewTab/NewTab.html'

SET_COLOR = """([sel, val]) => { const e = document.querySelector(sel); e.value = val;
    e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); }"""


async def scene(v):
    await v.goto(PAGE, wait='#settingsBtn')
    await v.settle(1500)

    # ── 1. the page ───────────────────────────────────────────────────────────
    await v.camera_xy(960, 540, CAM_W, dur=0)
    v.caption('A new tab that’s yours.', 3.0)
    await v.wait(3.4)

    # ── 2. make it yours ──────────────────────────────────────────────────────
    await v.click('#settingsBtn', dur=1.0)
    await v.wait_for_js("() => document.querySelector('#settingsSidebar').getBoundingClientRect().left < 1700", timeout=10)
    await v.camera_xy(1616, 540, CAM_W, dur=0.9)
    v.caption('Change anything.', 2.4)
    await v.wait(0.8)
    for colour in ('#7a00ff', '#00a86b', '#d6336c', '#0a2a66'):
        await v.js(SET_COLOR, ['#bgBottomInput', colour])
        v.sfx('swish')
        await v.wait(1.0)
    await v.wait(0.4)

    # ── 3. news ───────────────────────────────────────────────────────────────
    await v.click('#closeSidebarBtn', dur=0.9)
    await v.wait(0.6)
    await v.camera_xy(304, 540, CAM_W, dur=0.9)
    v.caption('News, right on the page.', 2.4)
    await v.click('#newsBtn', dur=0.9)
    await v.wait_for_js("() => document.querySelector('#newsList').children.length > 0", timeout=10)
    await v.settle(500)
    await v.wait(3.4)

    # ── 4. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('Ampere', 'proelectriccoder.pages.dev/Projects/NewTab', dur=2.8, fade_out=False)
