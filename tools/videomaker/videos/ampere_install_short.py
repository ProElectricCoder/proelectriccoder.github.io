"""How to download and install Ampere: the short (about 30 seconds, vertical)."""
from . import _bg as bg

KIND = 'short'

CAM_W = 608
PAGE = '/Projects/Ampere/'
# keeps the page narrow enough for the vertical frame: one column, no wide margins
NARROW = '#download, #install { max-width: 520px !important; margin-left: auto !important; margin-right: auto !important; padding-left: 0 !important; padding-right: 0 !important; } .download-cards { grid-template-columns: 1fr !important; } .hero { padding-left: 20px !important; padding-right: 20px !important; } .hero-title { font-size: 52px !important; } .hero-sub { max-width: 500px !important; margin-left: auto !important; margin-right: auto !important; } .hero-actions { flex-wrap: wrap !important; justify-content: center !important; }'


async def scene(v):
    await bg.local_jszip(v)
    await v.goto(PAGE, wait='#btnZip')
    await v.js("css => { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }", NARROW)
    await v.settle(1200)
    await v.camera_xy(960, 540, CAM_W, dur=0)
    v.cap_y = 0.1

    v.caption('Get Ampere in a minute.', 3.0)
    await v.wait(3.4)

    await v.click('text=Download Extension', dur=0.9)
    await v.wait_for_js("() => document.querySelector('#download').getBoundingClientRect().top < 300", timeout=10)
    await v.settle(800)
    await v.camera_xy(960, 620, CAM_W, dur=0.8)
    v.caption('Download the ZIP.', 2.4)
    await v.click('#btnZip', dur=1.0)
    await v.wait_for_js("() => /ZIP downloaded|✗/.test(document.querySelector('#zipStatus').textContent)", timeout=120)
    v.sfx('chime')
    await v.settle(400)
    await v.wait(1.4)

    await v.scroll_to('#install', dur=1.1, offset=60)
    await v.settle(600)
    for text, sel in (('1. Unzip it. Keep the folder.', 1), ('2. Open chrome://extensions', 2), ('3. Turn on Developer mode', 3), ('4. Load unpacked. Pick the folder.', 4)):
        await v.camera(f'#install .step:nth-child({sel})', width=CAM_W, dur=0.7)
        await v.highlight(f'#install .step:nth-child({sel})', dur=2.0)
        v.caption(text, 2.4)
        await v.wait(2.6)

    v.hide_cursor()
    await v.card('Ampere', 'proelectriccoder.pages.dev/Projects/Ampere', dur=2.8, fade_out=False)
