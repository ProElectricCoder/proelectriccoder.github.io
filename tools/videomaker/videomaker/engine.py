"""engine.py — renders a video frame by frame from a Python script.

How it works
  * The page (for example the DeepBlue IDE) is opened in Chromium at 1920x1080.
  * The script is a list of actions: click, type, wait, camera move, caption... Each action advances a *video clock*;
    the real time the page needs is irrelevant, so slow things (loading Python, rendering) never show as dead air.
  * For every video frame the engine works out the whole state (camera, cursor, captions, fade) from the clock,
    draws it onto the page with overlay.js, and takes a picture of the camera's window. A picture that does not
    change between frames is taken once and held, so a 40 s video usually needs a few hundred pictures.
  * The camera takes pictures with Chrome's own "clip + scale", so zooming in is sharp, not a blown-up bitmap.
  * ffmpeg turns the pictures into a video, using the GPU encoder when there is one, and the sound effects the script
    triggered (sfx.py) are mixed in.
"""
import os
import asyncio
import base64
import json
import math
import random
import shutil
import tempfile
import time
from pathlib import Path

from playwright.async_api import async_playwright

from . import progress
from . import encode, sfx

HERE = Path(__file__).parent

# output size (width, height) by kind and resolution name
SIZES = {
    'short': {'540': (540, 960), '720': (720, 1280), '1080': (1080, 1920), '1440': (1440, 2560), '4k': (2160, 3840)},
    'long':  {'540': (960, 540), '720': (1280, 720), '1080': (1920, 1080), '1440': (2560, 1440), '4k': (3840, 2160)},
}


def smooth(p):
    p = min(max(p, 0.0), 1.0)
    return p * p * (3 - 2 * p)


def smoother(p):                       # gentler start and stop: used for the camera
    p = min(max(p, 0.0), 1.0)
    return p * p * p * (p * (p * 6 - 15) + 10)


class Video:
    def __init__(self, name, kind='short', res='1080', fps=60, base='https://proelectriccoder.pages.dev', out_dir='out',
                 gpu=True, encoder=None, image_format='png', headed=False, chrome=False, viewport=(1920, 1080), seed=1):
        self.name, self.kind, self.fps, self.base = name, kind, fps, base.rstrip('/')
        self.out_w, self.out_h = SIZES[kind][res]
        self.vw, self.vh = viewport
        self.out_dir = Path(out_dir)
        self.gpu, self.encoder_name, self.image_format = gpu, encoder, image_format
        self.headed, self.chrome = headed, chrome
        self.rng = random.Random(seed)
        self.vertical = kind == 'short'
        self.aspect = self.out_w / self.out_h

        self.t = 0.0                    # the video clock, in seconds
        self.n = 0                      # next frame number
        self.sfx_events = []
        self.lead = 0.0                 # seconds the thumbnail stays as the very first picture (0 = none)
        self.poster = None
        self._dirty = True
        self._last_key = None
        self._last_file = None
        self._frames = []               # [file, count]
        self._tmp = Path(tempfile.mkdtemp(prefix='videomaker_'))
        self._init_scripts = []

        # things that change over time
        self._cam = self._cam_default()
        self._cam_tw = None             # (from_rect, to_rect, t0, dur)
        self._cur = {'x': self.vw * 0.5, 'y': self.vh * 0.55, 'vis': False}
        self._cur_tw = None             # (x0, y0, x1, y1, bend, t0, dur)
        self._ripples = []
        self._captions = []             # [text, t0, t1]
        self._hl = []                   # [rect, t0, t1]
        self._card = []                 # [title, sub, t0, t1, fade_out]
        self._fade = [(0.0, 0.0, 0.0, 0.0)]   # (t0, dur, from, to)

    # ── set-up ───────────────────────────────────────────────────────────────
    def init_script(self, js):
        """JavaScript that runs in every page before the page's own scripts (e.g. localStorage flags)."""
        self._init_scripts.append(js)

    def _timings(self):
        f = self.out_dir / '.timings.json'
        try:
            return json.loads(f.read_text())
        except Exception:
            return {}

    async def start(self):
        est = self._timings().get(self.name)
        progress.log(f'launching the browser ({self.vw}x{self.vh} page, {self.out_w}x{self.out_h} output, {self.fps} fps)')
        self._bar = progress.Bar('filming ', total=est)
        if not est:
            progress.log('first render of this video: no length estimate yet, so no percentage (later renders have one)')
        self._pw = await async_playwright().start()
        args = ['--hide-scrollbars', '--force-color-profile=srgb', '--autoplay-policy=no-user-gesture-required',
                '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
                '--disable-features=WebRtcHideLocalIpsWithMdns']   # two browsers on one machine find each other without mDNS
        if self.gpu:
            args += ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--enable-zero-copy']
        launch = {'headless': not self.headed, 'args': args}
        if self.chrome:
            launch['channel'] = 'chrome'
        self.browser = await self._pw.chromium.launch(**launch)
        self.ctx = await self.browser.new_context(viewport={'width': self.vw, 'height': self.vh}, device_scale_factor=1,
                                                  permissions=['microphone', 'camera'])
        await self.ctx.add_init_script(path=str(HERE / 'overlay.js'))
        await self._route_prod(self.ctx)
        await self._preload(self.ctx)
        self.page = await self.ctx.new_page()
        self.cdp = await self.ctx.new_cdp_session(self.page)

    async def _route_prod(self, ctx):
        PROD = 'https://proelectriccoder.pages.dev'
        if self.base.rstrip('/') != PROD:
            # Some pages import scripts by their full production address. When filming a local copy, serve those from
            # the local copy too, so what you film is the code you have on disk.
            base = self.base.rstrip('/')

            async def _local(route):
                r = await route.fetch(url=base + route.request.url[len(PROD):])
                await route.fulfill(response=r)
            await ctx.route(PROD + '/**', _local)

    async def _preload(self, ctx):
        # Debugging aid: VIDEOMAKER_PRELOAD=file.js runs that script in every page (for example to stub a blocked SDK).
        f = os.environ.get('VIDEOMAKER_PRELOAD')
        if f:
            await ctx.add_init_script(path=f)

    async def peer(self, path, init_script=None):
        """A second, unfilmed browser (its own storage, like another person's computer). Returns its Playwright page."""
        ctx = await self.browser.new_context(viewport={'width': 1280, 'height': 720}, permissions=['microphone', 'camera'])
        if init_script:
            await ctx.add_init_script(script=init_script)
        await self._route_prod(ctx)
        await self._preload(ctx)
        page = await ctx.new_page()
        await self._open(page, self.url(path))
        return page

    @staticmethod
    async def _open(page, url):
        """Open a page without letting one slow outside file (a font, an icon, a script) stall the whole render.
        The page counts as open once its HTML is parsed; the full load and the fonts get 20 s each and are then given up on."""
        await page.goto(url, wait_until='domcontentloaded', timeout=120000)
        try:
            await page.wait_for_load_state('load', timeout=20000)
        except Exception:
            print('  (page is still loading some outside file; carrying on)')
        try:
            await asyncio.wait_for(page.evaluate('document.fonts.ready'), 20)
        except Exception:
            pass

    def url(self, path):
        return path if path.startswith('http') else self.base + path

    async def goto(self, path, wait=None):
        while self._init_scripts:                      # scripts registered with init_script() apply from this page on
            await self.ctx.add_init_script(script=self._init_scripts.pop(0))
        await self._open(self.page, self.url(path))
        if wait:
            await self.page.wait_for_selector(wait, timeout=60000)
        self._dirty = True

    # ── real-time helpers (they do not move the video clock) ─────────────────
    async def wait_for(self, selector, timeout=60):
        await self.page.wait_for_selector(selector, timeout=timeout * 1000)
        self._dirty = True

    async def wait_for_js(self, expr, timeout=90):
        await self.page.wait_for_function(expr, timeout=timeout * 1000)
        self._dirty = True

    async def settle(self, ms=500):
        """Let the page finish its own work (a debounce, a render) before the next picture."""
        await self.page.wait_for_timeout(ms)
        self._dirty = True

    async def js(self, expr, arg=None):
        r = await self.page.evaluate(expr, arg) if arg is not None else await self.page.evaluate(expr)
        self._dirty = True
        return r

    # ── the video clock ──────────────────────────────────────────────────────
    async def wait(self, seconds):
        await self._advance(seconds)

    async def scroll_to(self, target, dur=1.0, offset=90):
        """Scrolls the page smoothly (on the video clock). target: a CSS selector (its top lands `offset` px from the top) or a number (pixels)."""
        y0 = await self.page.evaluate('() => window.scrollY')
        if isinstance(target, (int, float)):
            y1 = float(target)
        else:
            y1 = await self.page.evaluate('([s, o]) => document.querySelector(s).getBoundingClientRect().top + window.scrollY - o', [target, offset])
        steps = max(1, int(dur * 30))
        for i in range(1, steps + 1):
            k = i / steps
            k = k * k * (3 - 2 * k)                 # ease in and out
            await self.page.evaluate('y => window.scrollTo(0, y)', y0 + (y1 - y0) * k)
            self._dirty = True
            await self._advance(dur / steps)

    async def use_clock(self):
        """Puts the page's timers (setTimeout, Date, requestAnimationFrame) on the video clock, so a game's own delays
        (a bot thinking for a second) take video time instead of real time. Call it once, before the page starts its timers.
        While it is on, avoid wait_for_js (it polls with page timers): loop with js() and wait() instead."""
        await self.page.clock.install()
        self._clock = True

    async def _advance(self, dur):
        self.t += dur
        goal = round(self.t * self.fps)
        while self.n < goal:
            if getattr(self, '_clock', False):
                want = 1000.0 / self.fps + getattr(self, '_clock_carry', 0.0)      # whole milliseconds only; keep the remainder
                ms = int(want)
                self._clock_carry = want - ms
                if ms:
                    await self.page.clock.run_for(ms)
                self._dirty = True
            await self._emit(self.n)
            self.n += 1
        bar = getattr(self, '_bar', None)
        if bar:
            bar.update(self.t, f'video {self.t:5.1f} s  pictures {len(self._frames)}')

    def sfx(self, name, gain=1.0, at=None):
        self.sfx_events.append((self.t if at is None else at, name, gain))

    # ── state of the overlay at time t ───────────────────────────────────────
    def _cam_default(self):
        if not self.vertical:
            return [0.0, 0.0, float(self.vw), float(self.vh)]
        h = float(self.vh)
        w = h * self.aspect
        return [(self.vw - w) / 2, 0.0, w, h]

    def _cam_at(self, t):
        if not self._cam_tw:
            return self._cam
        a, b, t0, dur = self._cam_tw
        p = smoother((t - t0) / dur) if dur > 0 else 1.0
        if p >= 1.0:
            self._cam, self._cam_tw = b, None
            return b
        w = a[2] * (b[2] / a[2]) ** p                                   # zoom evenly (geometric)
        cx = (a[0] + a[2] / 2) + ((b[0] + b[2] / 2) - (a[0] + a[2] / 2)) * p
        cy = (a[1] + a[3] / 2) + ((b[1] + b[3] / 2) - (a[1] + a[3] / 2)) * p
        h = w / self.aspect
        return [cx - w / 2, cy - h / 2, w, h]

    def _cursor_at(self, t):
        if not self._cur_tw:
            return self._cur
        x0, y0, x1, y1, bend, t0, dur = self._cur_tw
        p = smooth((t - t0) / dur) if dur > 0 else 1.0
        if p >= 1.0:
            self._cur.update(x=x1, y=y1)
            self._cur_tw = None
            return self._cur
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2
        dx, dy = x1 - x0, y1 - y0
        cx, cy = mx - dy * bend, my + dx * bend                          # a slightly curved path, like a hand
        x = (1 - p) ** 2 * x0 + 2 * (1 - p) * p * cx + p * p * x1
        y = (1 - p) ** 2 * y0 + 2 * (1 - p) * p * cy + p * p * y1
        return {'x': x, 'y': y, 'vis': self._cur['vis']}

    @staticmethod
    def _alpha(t, t0, t1, fin=0.22, fout=0.25):
        if t < t0 or t > t1:
            return 0.0
        return min(1.0, (t - t0) / fin, (t1 - t) / fout)

    def _state(self, t):
        cam = self._cam_at(t)
        k = self.out_w / cam[2]
        r2 = lambda v, d=2: round(v, d)
        st = {'k': r2(k, 4), 'cam': [r2(v) for v in cam]}
        cur = self._cursor_at(t)
        st['cur'] = {'x': r2(cur['x']), 'y': r2(cur['y']), 'vis': cur['vis']}
        st['curSize'] = self.out_w * (0.036 if self.vertical else 0.019)

        st['rip'] = None
        for x, y, t0 in self._ripples:
            if 0 <= t - t0 < 0.5:
                st['rip'] = {'x': r2(x), 'y': r2(y), 'p': r2((t - t0) / 0.5, 3)}

        st['cap'] = None
        for text, t0, t1 in self._captions:
            a = self._alpha(t, t0, t1)
            if a > 0:
                st['cap'] = {'text': text, 'a': r2(smooth(a), 3)}
        st['capSize'] = self.out_w * (0.056 if self.vertical else 0.027)
        st['capY'] = self.cap_y if getattr(self, 'cap_y', None) is not None else (0.7 if self.vertical else 0.87)

        st['hl'] = None
        for rect, t0, t1 in self._hl:
            a = self._alpha(t, t0, t1, 0.25, 0.3)
            if a > 0:
                st['hl'] = {'rect': [r2(v) for v in rect], 'a': r2(smooth(a), 3)}

        st['card'] = None
        for title, sub, t0, t1, fade_out in self._card:
            a = self._alpha(t, t0, t1, 0.35, 0.35 if fade_out else 1e-9)
            if a > 0:
                big = self.out_w * (0.1 if self.vertical else 0.06)
                st['card'] = {'title': title, 'sub': sub, 'a': r2(smooth(a), 3), 'titleSize': big, 'subSize': big * 0.3, 'gap': big * 0.3}

        f = 0.0
        for t0, dur, a0, a1 in self._fade:
            if t >= t0:
                f = a1 if dur <= 0 else a0 + (a1 - a0) * smooth((t - t0) / dur)
        st['fade'] = r2(f, 3)
        return st

    # ── frames ───────────────────────────────────────────────────────────────
    async def _shot(self, cam, scroll=(0, 0)):
        # Chrome's clip is in document coordinates; the camera is in viewport coordinates, so add how far the page is scrolled
        # (the IDE scrolls its tab strip and editor into view, which can nudge the document sideways).
        scale = self.out_w / cam[2]
        params = {'format': self.image_format, 'fromSurface': True, 'captureBeyondViewport': False,
                  'clip': {'x': cam[0] + scroll[0], 'y': cam[1] + scroll[1], 'width': cam[2], 'height': cam[3], 'scale': scale}}
        if self.image_format == 'jpeg':
            params['quality'] = 96
        res = await self.cdp.send('Page.captureScreenshot', params)
        return base64.b64decode(res['data'])

    async def _emit(self, n):
        st = self._state(n / self.fps)
        key = json.dumps(st, sort_keys=True)
        if key != self._last_key or self._dirty:
            scroll = await self.page.evaluate('s => { window.__vm.set(s); return [window.scrollX, window.scrollY]; }', st)
            data = await self._shot(st['cam'], scroll)
            f = self._tmp / f'f{len(self._frames):06d}.{"png" if self.image_format == "png" else "jpg"}'
            f.write_bytes(data)
            self._frames.append([str(f), 1])
            self._last_key, self._dirty = key, False
        else:
            self._frames[-1][1] += 1

    # ── camera ───────────────────────────────────────────────────────────────
    async def _rect(self, target):
        if isinstance(target, (list, tuple)):
            return [float(v) for v in target]
        box = await self.page.locator(target).first.bounding_box()
        if not box:
            raise RuntimeError(f'camera/highlight target not visible: {target}')
        return [box['x'], box['y'], box['width'], box['height']]

    def _clamp_cam(self, cx, cy, w):
        w = min(w, self.vw, self.vh * self.aspect)
        h = w / self.aspect
        x = min(max(cx - w / 2, 0), self.vw - w)
        y = min(max(cy - h / 2, 0), self.vh - h)
        return [x, y, w, h]

    async def camera(self, target=None, width=None, dur=0.9):
        """Move the camera. target = a CSS selector, an [x, y, w, h] rectangle, or None for the full/default view.
        width = how many page pixels wide the camera sees (smaller = zoomed in). Without width the camera fits the target."""
        if target is None:
            goal = self._cam_default()
        else:
            x, y, w, h = await self._rect(target)
            if width is None:
                width = max(w * 1.12, (h * 1.12) * self.aspect)
            goal = self._clamp_cam(x + w / 2, y + h / 2, width)
        self._cam_tw = (self._cam_at(self.t), goal, self.t, dur)
        if dur > 0:
            self.sfx('whoosh', 0.35)
        await self._advance(dur)

    async def camera_xy(self, cx, cy, width, dur=0.9):
        goal = self._clamp_cam(cx, cy, width)
        self._cam_tw = (self._cam_at(self.t), goal, self.t, dur)
        await self._advance(dur)

    # ── cursor, clicks, typing ───────────────────────────────────────────────
    async def _point(self, target):
        if isinstance(target, (list, tuple)):
            return float(target[0]), float(target[1])
        x, y, w, h = await self._rect(target)
        return x + w / 2, y + h / 2

    async def move(self, target, dur=None):
        x, y = await self._point(target)
        self._cur['vis'] = True
        c = self._cursor_at(self.t)
        dist = math.hypot(x - c['x'], y - c['y'])
        dur = dur if dur is not None else min(1.0, 0.3 + dist / 1900)
        self._cur_tw = (c['x'], c['y'], x, y, self.rng.choice([-1, 1]) * 0.12, self.t, dur)
        await self._advance(dur)
        await self.page.mouse.move(x, y)
        self._dirty = True

    async def click(self, target, dur=None, after=0.2):
        x, y = await self._point(target)
        await self.move([x, y], dur)
        self.sfx('click')
        self._ripples.append((x, y, self.t))
        await self.page.mouse.click(x, y)
        self._dirty = True
        await self._advance(after)

    def hide_cursor(self):
        self._cur['vis'] = False
        self._dirty = True

    async def type(self, text, cps=11.0, settle_ms=0):
        """Type text one character at a time. cps = characters per second. settle_ms = real time to let the page react
        after each character (for live-preview demos)."""
        for ch in text:
            if ch == '\n':
                await self.page.keyboard.press('Enter'); self.sfx('enter')
            else:
                await self.page.keyboard.type(ch); self.sfx('space' if ch == ' ' else 'key', self.rng.uniform(0.7, 1.0))
            self._dirty = True
            if settle_ms:
                await self.page.wait_for_timeout(settle_ms)
            await self._advance(self.rng.uniform(0.6, 1.4) / cps)

    async def press(self, key, hold=0.15, sound='key'):
        await self.page.keyboard.press(key)
        if sound:
            self.sfx(sound)
        self._dirty = True
        await self._advance(hold)

    # ── on-screen things ─────────────────────────────────────────────────────
    def caption(self, text, dur=2.5, sound=True):
        """Show a caption for `dur` seconds. Does not wait: the next actions carry on underneath it."""
        self._captions.append([text, self.t, self.t + dur])
        if sound:
            self.sfx('pop', 0.6)

    async def highlight(self, target, dur=1.8, pad=0):
        x, y, w, h = await self._rect(target)
        self._hl.append([[x - pad, y - pad, w + 2 * pad, h + 2 * pad], self.t, self.t + dur])
        self.sfx('swish', 0.5)

    async def card(self, title, sub='', dur=2.5, sound='chime', block=True, fade_out=True):
        # fade_out=False keeps the card fully visible until the very last frame (use it for an end card)
        self._card.append([title, sub, self.t, self.t + dur + (0 if fade_out else 1.0), fade_out])
        if sound:
            self.sfx(sound, 0.7)
        if block:
            await self._advance(dur)

    async def fade(self, to=1.0, dur=0.5):
        self._fade.append((self.t, dur, self._fade[-1][3], to))
        await self._advance(dur)

    def cut_sound(self):
        self.sfx('whoosh', 0.5)

    # ── finish ───────────────────────────────────────────────────────────────
    async def finish(self):
        if getattr(self, '_bar', None):
            self._bar.close(f'video {self.t:.1f} s  pictures {len(self._frames)}')
        progress.log(f'filming done: {self.t:.1f} s of video, {self.n} frames, {len(self._frames)} distinct pictures')
        await self.browser.close()
        await self._pw.stop()
        self.out_dir.mkdir(parents=True, exist_ok=True)
        try:                                                  # remember the length: the next render of this video shows a percentage
            tm = self._timings()
            tm[self.name] = round(self.t, 2)
            (self.out_dir / '.timings.json').write_text(json.dumps(tm))
        except Exception:
            pass
        out = self.out_dir / f'{self.name}.mp4'
        ff = encode.ffmpeg_path()
        progress.log('looking for the fastest working encoder')
        enc = encode.pick_encoder(ff, prefer_gpu=self.gpu, force=self.encoder_name)
        progress.log(f'encoder: {enc[0]}')

        total = self.t
        if self.poster and self.lead > 0 and Path(self.poster).exists():
            # the thumbnail is the first picture, so the video's first frame and its thumbnail are the same image
            poster = self._poster_like(ff, self._frames[0][0])
            self._frames.insert(0, [poster, max(1, round(self.lead * self.fps))])
            self.sfx_events = [(t + self.lead, n, g) for t, n, g in self.sfx_events]
            total = self.t + self.lead
            progress.log(f'thumbnail {Path(self.poster).name} used as the first {self.lead:.1f} s')
        lst = self._tmp / 'frames.txt'
        with lst.open('w') as fh:
            for f, count in self._frames:
                fh.write(f"file '{Path(f).as_posix()}'\nduration {count / self.fps:.6f}\n")
            fh.write(f"file '{Path(self._frames[-1][0]).as_posix()}'\n")
        silent = self._tmp / 'silent.mp4'
        progress.log('encoding the pictures into video')
        self._run(encode.video_cmd(ff, self.fps, str(lst), str(silent), enc, (self.out_w, self.out_h)), 'encoding', total)

        progress.log(f'making the sound ({len(self.sfx_events)} effects)')
        wav = self._tmp / 'sfx.wav'
        sfx.mix(self.sfx_events, total, str(wav))
        progress.log('joining video and sound')
        self._run(encode.mux_cmd(ff, str(silent), str(wav), str(out)), 'joining ', total)
        shutil.rmtree(self._tmp, ignore_errors=True)
        progress.log(f'saved {out}')
        return out

    def _poster_like(self, ff, frame):
        """The thumbnail converted to the same size and picture format as the filmed frames (the frame list needs them identical)."""
        import re
        import subprocess
        info = subprocess.run([ff, '-hide_banner', '-i', frame], capture_output=True, text=True).stderr
        m = re.search(r'Video:.*?(\d{2,5})x(\d{2,5})', info)
        w, h = (int(m.group(1)), int(m.group(2))) if m else (self.out_w, self.out_h)
        out = self._tmp / ('poster' + Path(frame).suffix)
        subprocess.run([ff, '-y', '-v', 'error', '-i', str(Path(self.poster).resolve()), '-vf', f'scale={w}:{h}:flags=lanczos', '-frames:v', '1', str(out)], check=True)
        return str(out)

    @staticmethod
    def _run(cmd, label, total):
        """Runs ffmpeg and shows its progress as a bar (ffmpeg reports how many seconds of video it has written)."""
        import subprocess
        import threading
        cmd = cmd[:1] + ['-progress', 'pipe:1', '-nostats'] + cmd[1:]
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        err = []
        threading.Thread(target=lambda: err.append(p.stderr.read()), daemon=True).start()
        bar = progress.Bar(label, total=max(total, 0.1))
        speed = ''
        for line in p.stdout:
            k, _, val = line.strip().partition('=')
            if k == 'speed':
                speed = f'speed {val}'
            elif k == 'out_time_us' and val.lstrip('-').isdigit():
                bar.update(int(val) / 1e6, speed)
        p.wait()
        if p.returncode:
            bar.close()
            raise SystemExit('ffmpeg failed:\n' + ''.join(err)[-1500:])
        bar.close(speed)
