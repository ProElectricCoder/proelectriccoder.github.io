"""DeepBlue IDE tip: test any screen size."""
from . import _ide as ide

KIND = 'short'
BTN = '[data-action="setPresetSize"][data-arg="{}"]'


async def scene(v, final=True):
    await ide.setup(v)
    await v.camera_xy(1600, 500, ide.CAM_W, dur=0)
    v.caption('Test any screen size', 2.8)
    await v.wait(3.0)
    for kind in ('tablet', 'mobile', 'desktop'):
        await v.click(BTN.format(kind), dur=0.8)
        await v.settle(800)
        await v.wait(1.8)
    if final:
        await ide.end(v)
