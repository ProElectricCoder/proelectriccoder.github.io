"""DeepBlue IDE tip: Ctrl+P opens any file by name."""
from . import _ide as ide

KIND = 'short'


async def scene(v, final=True):
    await ide.setup(v)
    await v.camera_xy(670, 420, ide.CAM_W, dur=0)
    v.caption('Ctrl+P opens any file', 2.8)
    await v.wait(3.0)
    await v.press('Control+p', 0.1, None)
    await v.wait_for_js("() => !!document.querySelector('#kb-overlay input')", timeout=10)
    await v.camera_xy(960, 330, ide.CAM_W, dur=0.8)
    await v.type('sty', cps=4, settle_ms=200)
    await v.wait(1.4)
    await v.press('Enter', 0.1, 'enter')
    await v.settle(600)
    await v.camera_xy(670, 420, ide.CAM_W, dur=0.8)
    v.caption('Type a few letters. Enter.', 2.4)
    await v.wait(3.0)
    if final:
        await ide.end(v)
