"""DeepBlue IDE tip: F1 lists every shortcut."""
from . import _ide as ide

KIND = 'short'


async def scene(v, final=True):
    await ide.setup(v)
    await v.camera_xy(670, 420, ide.CAM_W, dur=0)
    v.caption('Forgot a shortcut? F1', 2.6)
    await v.wait(2.8)
    await v.press('F1', 0.1, None)
    await v.wait_for_js("() => !!document.querySelector('#kb-overlay .kb-box')", timeout=10)
    await v.camera('.kb-box', width=ide.CAM_W, dur=0.9)
    await v.wait(4.2)
    if final:
        await ide.end(v)
