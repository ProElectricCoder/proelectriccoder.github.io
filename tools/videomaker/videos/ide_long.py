"""DeepBlue IDE: the longer video (about 100 seconds, landscape).

The hardest of the four, so it goes last: a three-file project, live preview, tabs, quick open, search in every
file, undo for file changes, phone preview, Python, and the keyboard cheat sheet.
"""
KIND = 'long'

FILES = {
    'index.html': """<link rel="stylesheet" href="style.css">
<h1>Hello</h1>
<p>Edit me. The preview updates as you type.</p>
<script src="script.js"></script>
""",
    'style.css': """body{margin:0;height:100vh;
display:grid;place-items:center;
background:#0a2a66;color:#fff;
font:600 22px system-ui}
h1{text-shadow:0 0 30px #00e5ff}
""",
    'script.js': """document.title = 'My page'
""",
}
BTN_RUN = '[data-action="runCode"]'
BTN_PHONE = '[data-action="setPresetSize"][data-arg="mobile"]'
BTN_DESKTOP = '[data-action="setPresetSize"][data-arg="desktop"]'
SCROLL0 = "document.querySelectorAll('.cm-scroller').forEach(e => e.scrollLeft = 0)"


async def scene(v):
    # ── set-up the viewer never sees ──────────────────────────────────────────
    v.init_script("localStorage.setItem('deepBlue_tour_completed', 'true')")
    await v.goto('/Projects/IDE/', wait='.cm-content')
    await v.js("""() => { const s = document.createElement('style');
        s.textContent = '#toast-host{display:none!important} .save-warning{display:none!important} .cm-tooltip-autocomplete{display:none!important}';
        document.head.appendChild(s); }""")
    await v.js("""async (files) => {
        const { S } = await import('/Projects/IDE/js/state.js');
        S.autoRun = true;
        for (const [name, text] of Object.entries(files)) window.ide.write(name, text);
        window.ide.write('hello.py', 'print("Hello from Python")\\n');
        await window.ide.open('style.css');
        await window.ide.open('script.js');
        await window.ide.open('index.html');
    }""", FILES)
    await v.settle(600)
    await v.page.click(BTN_RUN)
    await v.wait_for_js("""() => { const f = document.querySelector('iframe[id^="iframe-"]'); return !!f && (f.srcdoc || f.src || '').length > 0; }""")
    await v.settle(1500)

    # ── 1. what it is ─────────────────────────────────────────────────────────
    await v.camera(None, dur=0)
    v.caption('DeepBlue IDE: a full code editor in a browser tab.', 3.8)
    await v.wait(4.2)

    # ── 2. edit, and the preview follows ──────────────────────────────────────
    v.caption('Type, and the preview follows', 2.8)
    await v.camera_xy(900, 400, 1300, dur=1.0)
    await v.click('.cm-content', dur=0.8)
    await v.press('Control+Home', 0.1, None)
    await v.press('ArrowDown', 0.1, None)
    await v.press('End', 0.1, None)
    for _ in range(5):
        await v.press('ArrowLeft', 0.05, None)
    await v.type(', YouTube!', cps=10, settle_ms=450)
    await v.js(SCROLL0)
    await v.settle(900)
    await v.wait(2.4)

    # ── 3. several files, tabs ────────────────────────────────────────────────
    v.caption('Work on a whole project', 2.6)
    await v.camera(None, dur=0.9)
    await v.wait(1.0)
    await v.js("async () => { await window.ide.open('style.css'); }")
    await v.settle(500)
    await v.camera_xy(900, 400, 1300, dur=0.8)
    await v.click('.cm-content', dur=0.7)
    await v.press('Control+End', 0.1, None)
    await v.type('h1{color:#00e5ff}', cps=12, settle_ms=120)
    await v.js(SCROLL0)
    await v.settle(900)
    await v.wait(1.8)
    await v.js("async () => { await window.ide.open('script.js'); }")
    await v.settle(500)
    await v.click('.cm-content', dur=0.7)
    await v.press('Control+End', 0.1, None)
    await v.type("document.querySelector('h1').textContent += '!!'", cps=18, settle_ms=120)
    await v.js(SCROLL0)
    await v.settle(1200)
    await v.camera(None, dur=0.9)
    await v.wait(2.0)

    # ── 4. quick open ─────────────────────────────────────────────────────────
    v.caption('Ctrl+P: jump to any file', 2.8)
    await v.press('Control+p', 0.1, None)
    await v.wait_for_js("() => !!document.querySelector('#kb-overlay input')", timeout=10)
    await v.type('sty', cps=5, settle_ms=200)
    await v.wait(1.6)
    await v.press('Enter', 0.1, 'enter')
    await v.settle(600)
    await v.wait(1.0)

    # ── 5. search every file ──────────────────────────────────────────────────
    v.caption('Search every file', 2.6)
    await v.press('Control+Shift+f', 0.1, None)
    await v.wait_for_js("() => document.querySelector('#search-toolbar')?.classList.contains('visible')", timeout=10)
    await v.type('h1', cps=4, settle_ms=200)
    await v.press('Enter', 0.1, 'enter')
    await v.settle(700)
    await v.camera('#search-results', width=1100, dur=1.0) if await v.js("() => !!document.querySelector('#search-results.visible')") else None
    await v.wait(3.0)
    await v.camera(None, dur=0.9)
    await v.press('Escape', 0.1, None)
    await v.settle(400)

    # ── 6. undo ───────────────────────────────────────────────────────────────
    v.caption('Deleted something? Alt+Z brings it back', 3.0)
    await v.js("() => window.ide.delete('hello.py')")
    v.sfx('swish')
    await v.settle(600)
    await v.wait(1.8)
    await v.press('Alt+z', 0.1, None)
    await v.settle(600)
    v.sfx('chime')
    await v.wait(2.0)

    # ── 7. any screen size ────────────────────────────────────────────────────
    await v.js("async () => { await window.ide.open('index.html'); }")
    v.caption('Test any screen size', 2.6)
    await v.camera(BTN_PHONE, width=900, dur=0.9)
    await v.click(BTN_PHONE, dur=0.8)
    await v.settle(900)
    await v.camera(None, dur=0.9)
    await v.wait(2.4)
    await v.click(BTN_DESKTOP, dur=0.8)
    await v.settle(700)

    # ── 8. Python ─────────────────────────────────────────────────────────────
    v.caption('It runs Python too', 2.6)
    await v.js("async () => { await window.ide.open('hello.py'); }")
    await v.settle(600)
    await v.click('.cm-content', dur=0.7)
    await v.press('Control+End', 0.1, None)
    await v.type('for i in range(3):\nprint("Hello", i)', cps=18, settle_ms=60)
    await v.js(SCROLL0)
    await v.wait(0.4)
    await v.click(BTN_RUN, dur=0.9)
    await v.wait_for_js("""() => [...document.querySelectorAll('iframe')].some(f => { try { return f.contentDocument.body.innerText.includes('Hello 2'); } catch (e) { return false; } })""", timeout=120)
    await v.wait(3.0)

    # ── 9. shortcuts ──────────────────────────────────────────────────────────
    v.caption('F1 shows every shortcut', 2.8)
    await v.press('F1', 0.1, None)
    await v.wait_for_js("() => !!document.querySelector('#kb-overlay .kb-box')", timeout=10)
    await v.camera('.kb-box', width=1000, dur=1.0)
    await v.wait(3.4)
    await v.press('Escape', 0.1, None)
    await v.camera(None, dur=0.8)

    # ── 10. the link ──────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('DeepBlue IDE', 'proelectriccoder.pages.dev/Projects/IDE', dur=3.0, fade_out=False)
