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


# ── shortcut icons ─────────────────────────────────────────────────────────────
# Inside the real extension, shortcut icons come from Chrome's favicon cache (chrome-extension://…/_favicon/).
# A normal web page has no such cache, so the film makes the page believe it is the extension and answers those requests
# with the site's real icon from Google's favicon service (the one the extension itself uses elsewhere).

async def fake_extension_icons(v):
    v.init_script("window.chrome = window.chrome || {}; window.chrome.runtime = Object.assign(window.chrome.runtime || {}, "
                  "{id: 'videomaker', getURL: p => location.origin + p});")

    async def answer(route):
        from urllib.parse import urlparse, parse_qs
        page_url = parse_qs(urlparse(route.request.url).query).get('pageUrl', [''])[0]
        host = urlparse(page_url).hostname or ''
        try:
            r = await route.fetch(url=f'https://www.google.com/s2/favicons?sz=64&domain={host}', timeout=8000)
            if r.ok:
                await route.fulfill(response=r)
                return
        except Exception:
            pass
        # no internet (or the service is down): a plain letter badge instead of a broken-image mark
        letter = (host.replace('www.', '')[:1] or '?').upper()
        svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#3a4258"/>'
               f'<text x="32" y="43" font-family="Arial,sans-serif" font-size="32" font-weight="700" text-anchor="middle" fill="#fff">{letter}</text></svg>')
        await route.fulfill(status=200, content_type='image/svg+xml', body=svg)
    await v.ctx.route('**/_favicon/**', answer)


async def wait_icons(v, timeout=6):
    """Real-time wait (not video time) until every shortcut icon on the page has loaded, or the time is up."""
    try:
        await v.wait_for_js("() => [...document.querySelectorAll('.shortcut-icon')].every(i => i.complete && i.naturalWidth > 0)", timeout=timeout)
    except Exception:
        pass


# ── offline renders ────────────────────────────────────────────────────────────
async def local_jszip(v):
    """Only for a render on a computer with no access to cdnjs: VIDEOMAKER_JSZIP=path/to/jszip.min.js serves that file instead
    (the Ampere download page needs JSZip to build its ZIP). Nothing happens when the variable is not set."""
    import os
    path = os.environ.get('VIDEOMAKER_JSZIP')
    if path:
        await v.ctx.route('**/jszip.min.js', lambda route: route.fulfill(path=path, content_type='application/javascript'))


# ── a download bar that takes exactly `seconds` of video time ──────────────────
PACE_JS = """() => {
    const vm = window.__pace = {ticks: 0, armed: false, pending: 0};
    const orig = window.fetch.bind(window);
    window.fetch = async (url, init) => {
        const res = await orig(url, init);
        // only the release files: not the file list (it has ?_= in the address), not other requests
        if (!vm.armed || String(url).includes('?_=') || !(init && init.cache === 'no-cache') || !res.ok) return res;
        const buf = new Uint8Array(await res.arrayBuffer());
        const STEPS = 10, size = Math.ceil(buf.length / STEPS);
        vm.pending++;
        let i = 0;
        const stream = new ReadableStream({
            async pull(ctl) {
                while (vm.ticks <= i) await new Promise(r => setTimeout(r, 4));
                ctl.enqueue(buf.slice(i * size, (i + 1) * size));
                if (++i >= STEPS) ctl.close();
            }
        });
        return new Response(stream, {status: res.status, headers: {'content-length': String(buf.length)}});
    };
}"""


async def paced_download(v, button, status, seconds=1.0, timeout=120):
    """Clicks `button` and shows the download bar filling in exactly `seconds` of video time, however fast the real download is.
    The files are fetched at full speed in the background; the page is handed them in ten equal steps."""
    await v.js(PACE_JS)
    await v.js("() => { window.__pace.armed = true; }")
    await v.click(button, dur=1.0)
    # real time: wait until every file has arrived (the count stops growing)
    last, still = -1, 0
    for _ in range(int(timeout / 0.2)):
        n = await v.js("() => window.__pace.pending")
        still = still + 1 if (n == last and n > 0) else 0
        last = n
        if still >= 4:
            break
        await v.settle(200)
    steps = 10
    for k in range(1, steps + 1):
        await v.js(f"() => {{ window.__pace.ticks = {k}; }}")
        await v.settle(80)                                   # real time: lets the page draw this step
        await v.wait(seconds / steps)                        # video time: one tenth of the bar
    await v.wait_for_js(f"() => /downloaded|✗/.test(document.querySelector('{status}').textContent)", timeout=timeout)
