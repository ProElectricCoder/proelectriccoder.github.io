"""Shared by the two Ampere videos: shows the background settings being changed, colours, direction and power.

Each step moves the cursor to the control it changes (the colour pickers, the direction list, the power slider) and then sets it.
All colours are 6 digits.
"""

SET_VAL = """([sel, val]) => { const e = document.querySelector(sel); e.value = val;
    e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); }"""
SCROLL_TO = "sel => document.querySelector(sel).scrollIntoView({block: 'center', behavior: 'instant'})"

# (start colour, end colour, direction, power)
GRADIENTS = [
    ('#000000', '#006666', 'to bottom right', 4),
    ('#000000', '#00ffff', 'to bottom', 10),
    ('#1a0033', '#7a00ff', 'to top right', 3),
    ('#0a2a66', '#00a86b', 'to right', 6),
    ('#330011', '#d6336c', 'to bottom left', 5),
]


async def gradient(v, start, end, direction, power, hold=1.0):
    """One background: cursor to each control in turn, then set it."""
    for sel, val in (('#bgTopInput', start), ('#bgBottomInput', end), ('#bgDirectionInput', direction), ('#bgPowerInput', str(power))):
        await v.move(sel, dur=0.45)
        await v.js(SET_VAL, [sel, val])
        v.sfx('swish' if sel != '#bgPowerInput' else 'tick')
        await v.wait(0.35)
    await v.wait(hold)


async def show(v, count=len(GRADIENTS), hold=1.0):
    await v.js(SCROLL_TO, '#bgDirectionInput')
    await v.wait(0.4)
    for g in GRADIENTS[:count]:
        await gradient(v, *g, hold=hold)
