"""DeepBlue IDE tip: Alt+Z brings back a deleted file."""
from . import _ide as ide

KIND = 'short'


async def scene(v, final=True):
    await ide.setup(v)
    await v.page.click('.sidebar >> text=DeepBlue')           # open the folder (not filmed)
    await v.settle(500)
    await v.camera_xy(300, 300, ide.CAM_W, dur=0)
    v.caption('Deleted a file by mistake?', 2.6)
    await v.wait(3.0)
    await v.js("() => window.ide.delete('hello.py')")
    v.sfx('swish')
    await v.settle(600)
    await v.wait(1.6)
    v.caption('Alt+Z brings it back', 2.6)
    await v.press('Alt+z', 0.1, None)
    await v.settle(600)
    v.sfx('chime')
    await v.wait(3.0)
    if final:
        await ide.end(v)
