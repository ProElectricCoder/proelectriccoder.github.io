"""How to download and install Ampere: the long video (landscape).

Filmed on the real Ampere page: the Download section (the ZIP really is downloaded), then the four installation steps.
Chrome's own extensions page cannot be filmed this way, so the steps are shown on the Ampere page and described in captions.
"""
from . import _bg as bg

KIND = 'long'

PAGE = '/Projects/Ampere/'


async def scene(v):
    await bg.local_jszip(v)
    await v.goto(PAGE, wait='#btnZip')
    await v.settle(1200)
    await v.camera(None, dur=0)

    # ── 1. what it is ─────────────────────────────────────────────────────────
    v.caption('How to get Ampere on your computer.', 3.2)
    await v.wait(3.6)
    v.caption('It takes about a minute. No account needed.', 3.0)
    await v.wait(3.2)

    # ── 2. the two ways to download ───────────────────────────────────────────
    await v.click('text=Download Extension', dur=1.0)
    await v.wait_for_js("() => document.querySelector('#download').getBoundingClientRect().top < 400", timeout=10)
    await v.settle(900)
    await v.camera('#download .download-cards', width=1300, dur=0.9)
    v.caption('Two ways to download', 2.6)
    await v.wait(2.8)
    await v.move('#btnFolder', dur=0.9)
    await v.highlight('.dl-card.recommended', dur=2.4)
    v.caption('Choose Folder writes the files straight into a folder you pick.', 3.6)
    await v.wait(3.8)
    v.caption('It also lets this page update Ampere for you later.', 3.2)
    await v.wait(3.4)

    # ── 3. the ZIP ────────────────────────────────────────────────────────────
    await v.highlight('#btnZip', dur=2.0)
    v.caption('Or download a ZIP.', 2.4)
    await v.click('#btnZip', dur=1.0)
    await v.camera('#zipProgress', width=900, dur=0.9)
    await v.wait_for_js("() => /ZIP downloaded|✗/.test(document.querySelector('#zipStatus').textContent)", timeout=120)
    v.sfx('chime')
    await v.settle(400)
    await v.camera('#download .download-cards', width=1300, dur=0.8)
    v.caption('Downloaded: NewTab-extension.zip', 3.0)
    await v.wait(3.4)

    # ── 4. the four steps ─────────────────────────────────────────────────────
    await v.camera(None, dur=0.8)
    await v.scroll_to('#install', dur=1.2, offset=40)
    await v.settle(600)
    v.caption('Now four steps.', 2.2)
    await v.wait(2.4)
    steps = [
        ('Step 1: unzip it somewhere permanent. Do not move the folder afterwards.', '.step:nth-child(1)', 4.2),
        ('Step 2: open chrome://extensions in a new tab.', '.step:nth-child(2)', 3.6),
        ('Step 3: turn on Developer mode, top right.', '.step:nth-child(3)', 3.4),
        ('Step 4: Load unpacked, then pick the Ampere folder.', '.step:nth-child(4)', 3.8),
    ]
    for text, sel, secs in steps:
        await v.camera(f'#install {sel}', width=1100, dur=0.8)
        await v.highlight(f'#install {sel}', dur=secs - 0.4)
        v.caption(text, secs)
        if sel.endswith('(2)'):
            await v.click('#install .code-block', dur=0.9)          # copies chrome://extensions
            v.sfx('pop')
        await v.wait(secs)

    # ── 5. done ───────────────────────────────────────────────────────────────
    await v.camera(None, dur=0.8)
    v.caption('Open a new tab. Ampere is there.', 3.2)
    await v.wait(3.6)
    v.hide_cursor()
    await v.card('Ampere', 'proelectriccoder.pages.dev/Projects/Ampere', dur=3.0, fade_out=False)
