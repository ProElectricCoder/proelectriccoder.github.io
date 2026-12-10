"""DeepBlue IDE tip: it runs Python."""
from . import _ide as ide

KIND = 'short'


async def scene(v, final=True):
    await ide.setup(v, open_file='hello.py', run=False)
    await v.camera_xy(670, 300, ide.CAM_W, dur=0)
    v.caption('It runs Python too', 2.6)
    await v.wait(2.8)
    await v.click('.cm-content', dur=0.7)
    await v.press('Control+End', 0.1, None)
    await v.type('for i in range(3):\nprint("Hello", i)', cps=14, settle_ms=60)
    await v.js(ide.SCROLL0)
    await v.wait(0.6)
    await v.click(ide.BTN_RUN, dur=0.9)
    await v.camera_xy(1390, 330, ide.CAM_W, dur=0.9)
    await v.wait_for_js("""() => [...document.querySelectorAll('iframe')].some(f => { try { return f.contentDocument.body.innerText.includes('Hello 2'); } catch (e) { return false; } })""", timeout=120)
    await v.wait(3.2)
    if final:
        await ide.end(v)
