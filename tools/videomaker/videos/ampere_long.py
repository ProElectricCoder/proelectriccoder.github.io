"""Ampere (the New Tab extension): the longer video (about 60 seconds, landscape).

Walks the page: add a shortcut, switch search engine, make it yours in Settings (theme, what shows, background),
add-ons, then the news panel.
"""
from . import _bg as bg

KIND = 'long'
PAGE = '/Projects/Ampere/NewTab.html'

SET_VAL = """([sel, val]) => { const e = document.querySelector(sel); e.value = val;
    e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); }"""
SCROLL_TO = "sel => document.querySelector(sel).scrollIntoView({block: 'center', behavior: 'instant'})"


async def scene(v):
    await bg.fake_extension_icons(v)
    await v.goto(PAGE, wait='#settingsBtn')
    await v.settle(1500)

    # ── 1. the page ───────────────────────────────────────────────────────────
    await v.camera(None, dur=0)
    v.caption('Ampere: a new tab page you control.', 3.4)
    await v.wait(3.8)

    # ── 2. shortcuts ──────────────────────────────────────────────────────────
    v.caption('Add your own shortcuts', 2.6)
    await v.camera('#shortcutsGrid', width=900, dur=1.0)
    await v.click('.add-shortcut-btn', dur=0.9)
    await v.wait_for_js("() => document.querySelector('#addShortcutModal').open", timeout=10)
    await v.camera('#addShortcutModal', width=800, dur=0.8)
    await v.click('#shortcutName', dur=0.6)
    await v.type('YouTube', cps=10, settle_ms=150)
    await v.click('#shortcutUrl', dur=0.6)
    await v.type('youtube.com', cps=10, settle_ms=150)
    await v.wait(0.5)
    await v.click('#addShortcutModal .btn-save', dur=0.7)
    await v.settle(800)
    await bg.wait_icons(v)
    v.sfx('pop')
    await v.camera('#shortcutsGrid', width=900, dur=0.8)
    await v.wait(1.6)

    # ── 3. search engines ─────────────────────────────────────────────────────
    v.caption('Search with any engine', 2.6)
    await v.camera('#searchForm', width=1000, dur=1.0)
    await v.click('#currentEngineIconWrapper', dur=0.9)
    await v.camera('#engineDropdown', width=1000, dur=0.8)
    await v.wait(3.0)
    await v.click('#currentEngineIconWrapper', dur=0.6)
    await v.wait(0.4)

    # ── 4. settings: theme and what shows ─────────────────────────────────────
    v.caption('Make it yours', 2.4)
    await v.camera(None, dur=0.9)
    await v.click('#settingsBtn', dur=1.0)
    await v.wait_for_js("() => document.querySelector('#settingsSidebar').getBoundingClientRect().left < 1700", timeout=10)
    await v.camera('#themeInput', width=760, dur=0.9)
    await v.wait(0.8)
    await v.js(SET_VAL, ['#themeInput', 'light'])
    v.sfx('swish')
    await v.camera(None, dur=0.9)
    await v.wait(2.2)
    await v.js(SET_VAL, ['#themeInput', 'dark'])
    v.sfx('swish')
    await v.camera('#visibilityBox', width=760, dur=0.9)
    await v.wait(1.4)
    v.caption('Show only what you want', 2.4)
    toggles = await v.js("() => [...document.querySelectorAll('#visibilityBox input')].length")
    for i in (0, 1, 2):
        if i < toggles:
            await v.js("i => document.querySelectorAll('#visibilityBox input')[i].click()", i)
            v.sfx('tick')
            await v.camera(None, dur=0.6) if i == 1 else None
            await v.wait(0.9)
    for i in (0, 1, 2):
        if i < toggles:
            await v.js("i => document.querySelectorAll('#visibilityBox input')[i].click()", i)
    await v.camera('#visibilityBox', width=760, dur=0.6)
    await v.wait(0.6)

    # ── 5. background ─────────────────────────────────────────────────────────
    v.caption('Any background', 2.4)
    await v.js(SCROLL_TO, '#bgModeInput')
    await v.camera(None, dur=0.9)                        # zoomed out: the pickers and the whole page together
    await v.wait(0.5)
    await bg.show(v, hold=1.0)
    await v.js(SCROLL_TO, '#bgModeInput')
    await v.js(SET_VAL, ['#bgModeInput', 'picture'])
    await v.settle(500)
    await v.camera('#bgPictureBox', width=760, dur=0.9)
    await v.wait(2.4)
    await v.js(SET_VAL, ['#bgModeInput', 'gradient'])
    await v.settle(500)

    # ── 6. add-ons ────────────────────────────────────────────────────────────
    v.caption('Optional add-ons, only when you want them', 3.0)
    await v.js(SCROLL_TO, '#addonsBox')
    await v.camera('#addonsBox', width=760, dur=1.0)
    await v.wait(3.8)

    # ── 7. news ───────────────────────────────────────────────────────────────
    await v.js(SCROLL_TO, '#closeSidebarBtn') if False else None
    await v.click('#closeSidebarBtn', dur=0.9)
    await v.wait(0.5)
    v.caption('News, right on the page', 2.6)
    await v.camera('#newsBtn', width=900, dur=0.9)
    await v.click('#newsBtn', dur=0.9)
    await v.wait_for_js("() => document.querySelector('#newsList').children.length > 0", timeout=10)
    await v.settle(500)
    await v.camera('#newsPanel', width=760, dur=0.9)
    await v.wait(3.2)
    await v.js("() => document.querySelector('#newsPanel .news-list')?.scrollBy({top: 420, behavior: 'instant'})")
    await v.wait(2.2)

    # ── 8. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('Ampere', 'proelectriccoder.pages.dev/Projects/Ampere', dur=3.0, fade_out=False)
