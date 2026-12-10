"""DeepBlue IDE: the six tips joined into one video (about 90 seconds, vertical), with one end card.

Each tip is the same scene as its own short; between tips a one-second number card.
"""
from . import ide_tip_devices_short as devices
from . import ide_tip_open_short as open_
from . import ide_tip_python_short as python
from . import ide_tip_search_short as search
from . import ide_tip_shortcuts_short as shortcuts
from . import ide_tip_undo_short as undo

KIND = 'short'

TIPS = [
    ('Jump to any file', open_),
    ('Search every file', search),
    ('Undo a deleted file', undo),
    ('Test any screen size', devices),
    ('Run Python', python),
    ('Never forget a shortcut', shortcuts),
]


async def scene(v):
    for i, (title, mod) in enumerate(TIPS, 1):
        await v.card(f'{i} / {len(TIPS)}', title, dur=1.4)
        await mod.scene(v, final=(i == len(TIPS)))
