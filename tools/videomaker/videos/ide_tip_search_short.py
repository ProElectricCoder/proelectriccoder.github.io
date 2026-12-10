"""DeepBlue IDE tip: search every file at once."""
from . import _ide as ide

KIND = 'short'


async def scene(v, final=True):
    await ide.setup(v)
    await v.camera_xy(670, 420, ide.CAM_W, dur=0)
    v.caption('Search every file', 2.6)
    await v.wait(2.8)
    await v.press('Control+Shift+f', 0.1, None)
    await v.wait_for_js("() => document.querySelector('#search-toolbar')?.classList.contains('visible')", timeout=10)
    await v.camera_xy(900, 230, ide.CAM_W, dur=0.8)
    await v.type('h1', cps=4, settle_ms=200)
    await v.wait(0.6)
    await v.click('text=Search all files', dur=0.8)
    await v.settle(800)
    if await v.js("() => !!document.querySelector('#search-results.visible')"):
        await v.camera('#search-results', width=ide.CAM_W, dur=0.9)
    v.caption('Every match, in every file', 2.6)
    await v.wait(3.4)
    if final:
        await ide.end(v)
