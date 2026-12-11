# videomaker

Makes the YouTube videos for the projects from Python scripts: no screen recorder, no voice, no music. A script
drives the real website in a browser, and the program draws a cursor, captions and camera moves on top, records
every frame, adds sound effects it synthesises itself, and encodes an MP4.

```
python make_video.py ide-short            # 1080x1920, 60 fps
python make_video.py ide-short --res 4k   # 2160x3840
python make_video.py ide-short --preview  # small and quick, for checking the timing
python make_video.py all --res 4k   # every video, one after another
python make_video.py --list
```

The finished file is written to `out/`.

## What you see while it renders

Timestamped log lines for each stage (browser launch, filming, encoder choice, encoding, sound, joining) and a bar for each
long step with the percentage, time elapsed and time left. Filming has no known length the first time, so its percentage
appears from the second render of a video (the length is remembered in `out/.timings.json`). Encoding and joining always show
a percentage and ffmpeg's speed. Everything except the bars is also saved to `out/<video>.log`. `all` adds a
"3/14 videos done" line with the time left.

## Thumbnails

`python thumbnails/make_thumbnails.py` renders one picture per project and size: `<project>-long.jpg` (1280×720) and
`<project>-short.jpg` (1080×1920, 9:16). Every video of that project (`ide-*`, `ampere-install-*` use `ide` and `ampere`)
starts with its thumbnail for 0.4 s (`--lead 0.4`, `--lead 0` turns it off), so the first frame of the video is the thumbnail
whatever way YouTube picks it, and you can also upload the JPEG itself. The trailer has no thumbnail of its own.

## Install (once)

1. Python 3.9 or newer.
2. `pip install -r requirements.txt`
3. `playwright install chromium`
4. ffmpeg, so that typing `ffmpeg -version` in a terminal works
   (Windows: `winget install ffmpeg`, macOS: `brew install ffmpeg`, Linux: your package manager).

## Speed, 4K and the GPU

- **Encoding** uses the GPU when it can: NVIDIA (`h264_nvenc`), Apple (`h264_videotoolbox`), AMD (`h264_amf`) or Intel
  (`h264_qsv`). The program tests each one and falls back to the CPU encoder (`libx264`). It prints which one it used.
  Force one with `--encoder h264_nvenc`, or turn the GPU off with `--no-gpu`.
- **Taking the pictures** is done by the browser. Chromium that Playwright installs may draw in software;
  `--chrome` uses your installed Google Chrome instead, which normally has GPU drawing.
- A frame that does not change is captured once and held, so most of the work is in the moments where something moves.
- `--jpeg` captures slightly softer pictures a lot faster (the default is lossless PNG).
- Zooming is sharp at any size because the camera asks the browser to draw the zoomed area at full resolution; it does not
  enlarge a small picture.

## Filming your own copy of the site

By default the live site (`https://proelectriccoder.pages.dev`) is filmed. To film a local copy (for example before you
deploy a change):

```
cd <the repository folder>
python -m http.server 8000
# in another terminal, in tools/videomaker:
python make_video.py ide-short --base http://localhost:8000
```

## How a video script looks

Each file in `videos/` has `KIND = 'short'` (vertical 9:16) or `'long'` (16:9) and an `async def scene(v)`.
The page is always 1920x1080; for a short, the camera looks at a column of it.

```python
async def scene(v):
    await v.goto('/Projects/IDE/', wait='.cm-content')    # real time, not shown in the video
    await v.camera('#editor-panel')                         # move the camera to an element
    v.caption('Edit the code...', 2.2)                      # shown for 2.2 s, does not wait
    await v.click('.cm-content')                            # the cursor moves there and clicks
    await v.type('<h1>Hello', cps=11, settle_ms=400)        # typing, 11 characters a second
    await v.wait(1.5)                                       # hold for 1.5 s of video
    await v.card('DeepBlue IDE', 'proelectriccoder.pages.dev/Projects/IDE', dur=2.8)
```

| Call | What it does |
| --- | --- |
| `goto(path, wait=selector)` | open a page (real time) |
| `wait_for(selector)`, `wait_for_js(expr)`, `settle(ms)` | wait for the page (real time, not in the video) |
| `wait(s)` | hold the picture for `s` seconds of video |
| `camera(target, width, dur)`, `camera_xy(cx, cy, width, dur)` | move the camera; `width` is how many page pixels it sees |
| `move(target)`, `click(target)`, `hide_cursor()` | cursor |
| `type(text, cps, settle_ms)`, `press(key)` | keyboard (key taps are voiced as sound effects) |
| `caption(text, dur)`, `highlight(target, dur)`, `card(title, sub, dur)`, `fade(to, dur)` | on-screen text and effects |
| `js(expr, arg)`, `init_script(js)` | run code in the page |
| `sfx(name)` | play a sound effect: `key space enter click pop whoosh chime tick swish` |

A target is a CSS selector or an `[x, y, w, h]` rectangle in page pixels.

## Sound

All sounds are generated by `videomaker/sfx.py` (key taps, clicks, pops, whooshes, a chime), so there is nothing to
download or license. The sounds are triggered by the same actions that draw things on screen, so they always line up.

## Two-person scenes

`await v.peer(path)` opens a second, unfilmed browser with its own storage (another person's computer) and returns a normal Playwright page.
`videos/chat_short.py` uses it: the filmed browser makes a direct-chat offer, the hidden one answers it, and they exchange messages.
`ampere-install-*` really downloads the ZIP from the Ampere page, which needs JSZip from cdnjs. On a computer with no access to it, set `VIDEOMAKER_JSZIP=path/to/jszip.min.js`.

For debugging only, `VIDEOMAKER_PRELOAD=file.js` runs a script in every page (for example to stub a blocked SDK).

## Frame rate

Real renders are 60 fps by default (`--fps` changes it). `--preview` is 30 fps on purpose so it renders fast.

## The videos

| Name | Kind | About |
| --- | --- | --- |
| `sep-short`, `ampere-short`, `chat-short`, `ide-short`, `engine-short`, `getaway-short`, `ampere-install-short`, `ide-tip-open-short`, `ide-tip-search-short`, `ide-tip-undo-short`, `ide-tip-devices-short`, `ide-tip-python-short`, `ide-tip-shortcuts-short`, `ide-tips-all-short` (all six joined) | vertical 9:16 | 20 to 32 s each |
| `sep-long`, `ampere-long`, `chat-long`, `engine-long`, `ide-long`, `getaway-long` | landscape 16:9 | 55 to 85 s each |
| `trailer` | landscape 16:9 | about 40 s, the channel trailer |

Render all of them at 4K 60 fps (one after another):

```
for n in sep-short ampere-short chat-short ide-short engine-short getaway-short sep-long ampere-long chat-long ide-long engine-long getaway-long trailer; do python make_video.py $n --res 4k; done
```

Fonts: the pages load their fonts (for example Orbitron on the SEP heading) from Google Fonts, so film with an internet connection.

## Is the GPU used for filming?

`python gpu_check.py` (add `--chrome` to test your installed Chrome) prints the device the browser draws with.
If it says SwiftShader or software, filming runs on the CPU; the ffmpeg encode can still use NVENC.

## Games and timers

`await v.use_clock()` puts the page's timers on the video clock, so a game's own delays (bots thinking) take video time. `getaway_*.py` and the trailer use it.
