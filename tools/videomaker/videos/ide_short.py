"""DeepBlue IDE: the short (about 35 seconds, vertical).

Story: the finished result first, then edit it live, check it on a phone size, run Python, end with the link.
The page is 1920x1080; the vertical camera looks at one column at a time.
"""
KIND = 'short'

PAGE_HTML = """<h1>Hello</h1>
<style>
body{margin:0;height:100vh;
display:grid;place-items:center;
background:#0a2a66;color:#fff;
font:800 28px system-ui}
h1{text-shadow:0 0 30px #00e5ff}
</style>"""

EDITOR_COL = [255, 70, 825, 1000]       # the code editor column, in page pixels
PREVIEW_X = 1497                         # centre of the preview column
BTN_RUN = '[data-action="runCode"]'
BTN_PHONE = '[data-action="setPresetSize"][data-arg="mobile"]'
CAM_W = 608                              # vertical camera: 608 page pixels wide (1080 / 1920 * 1080)


async def scene(v):
    # ── set-up the viewer never sees (it costs real time, not video time) ────
    v.init_script("localStorage.setItem('deepBlue_tour_completed', 'true')")
    await v.goto('/Projects/IDE/', wait='.cm-content')
    await v.js("""() => { const s = document.createElement('style');
        s.textContent = '#toast-host{display:none!important} .save-warning{display:none!important} .cm-tooltip-autocomplete{display:none!important}';
        document.head.appendChild(s); }""")
    await v.js("""async (html) => {
        const { S } = await import('/Projects/IDE/js/state.js');
        S.autoRun = true;
        window.ide.write('page.html', html);
        await window.ide.open('page.html');
    }""", PAGE_HTML)
    await v.settle(600)
    await v.page.click(BTN_RUN)                       # first run creates the preview tab
    await v.wait_for_js("""() => { const f = document.querySelector('iframe[id^="iframe-"]'); return !!f && (f.srcdoc || f.src || '').length > 0; }""")
    await v.settle(1500)

    # ── 1. the result, first ──────────────────────────────────────────────────
    await v.camera_xy(PREVIEW_X, 540, CAM_W, dur=0)
    v.caption('A full code editor. In a browser tab.', 3.2)
    await v.wait(3.4)

    # ── 2. edit the text, live ────────────────────────────────────────────────
    await v.camera_xy(EDITOR_COL[0] + CAM_W / 2 - 20, 300, CAM_W, dur=0.9)
    v.caption('Edit the code…', 2.2)
    await v.click('.cm-content', dur=0.7)
    await v.press('Control+Home', 0.1, None)
    await v.press('End', 0.1, None)
    for _ in range(5):
        await v.press('ArrowLeft', 0.05, None)
    await v.type(', YouTube!', cps=11, settle_ms=450)
    await v.js("document.querySelectorAll('.cm-scroller').forEach(e => e.scrollLeft = 0)")
    await v.wait(0.4)

    await v.camera_xy(PREVIEW_X + 40, 540, CAM_W, dur=0.9)
    v.caption('…and it updates live.', 2.2)
    await v.settle(900)
    await v.wait(2.0)

    # ── 3. edit the style ─────────────────────────────────────────────────────
    await v.camera_xy(EDITOR_COL[0] + CAM_W / 2 - 20, 300, CAM_W, dur=0.9)
    await v.press('Control+End', 0.1, None)
    await v.press('ArrowUp', 0.1, None)
    await v.press('End', 0.1, None)
    await v.press('Enter', 0.1, None)
    await v.type('h1{color:#00e5ff}', cps=14, settle_ms=120)
    await v.js("document.querySelectorAll('.cm-scroller').forEach(e => e.scrollLeft = 0)")
    await v.settle(900)
    await v.wait(0.4)

    await v.camera_xy(PREVIEW_X + 40, 540, CAM_W, dur=0.9)
    await v.wait(1.3)

    # ── 4. any screen size ────────────────────────────────────────────────────
    await v.camera_xy(1560, 300, CAM_W, dur=0.7)
    v.caption('Test any screen size.', 2.4)
    await v.click(BTN_PHONE, dur=0.8)
    await v.settle(900)
    await v.camera_xy(1560, 420, CAM_W, dur=0.7)
    await v.wait(1.9)

    # ── 5. Python ─────────────────────────────────────────────────────────────
    await v.js("""async () => { window.ide.write('hello.py', ''); await window.ide.open('hello.py'); }""")
    await v.camera_xy(EDITOR_COL[0] + CAM_W / 2 - 20, 300, CAM_W, dur=0.9)
    v.caption('Run Python too.', 2.2)
    await v.click('.cm-content', dur=0.6)
    await v.type('for i in range(3):\nprint("Hello from Python", i)', cps=20, settle_ms=60)
    await v.wait(0.3)
    await v.camera_xy(1600, 300, CAM_W, dur=0.8)
    await v.click(BTN_RUN, dur=0.8)
    await v.wait_for_js("""() => [...document.querySelectorAll('iframe')].some(f => { try { return f.contentDocument.body.innerText.includes('Hello from Python 2'); } catch (e) { return false; } })""", timeout=120)
    await v.camera_xy(1400, 300, CAM_W, dur=0.9)         # the terminal text starts at the left of the preview column
    await v.wait(2.2)

    # ── 6. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('DeepBlue IDE', 'proelectriccoder.pages.dev/Projects/IDE', dur=2.8, fade_out=False)
