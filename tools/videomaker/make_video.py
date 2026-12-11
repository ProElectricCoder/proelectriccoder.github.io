#!/usr/bin/env python3
"""Render one of the videos in videos/.

  python make_video.py ide-short                 1080x1920, 60 fps, GPU encoder if there is one
  python make_video.py ide-short --res 4k        2160x3840
  python make_video.py ide-short --preview       small and fast, for checking the timing
  python make_video.py all --res 4k              every video in turn (a failed one is reported at the end, the rest still render)
  python make_video.py --list

The page is read from https://proelectriccoder.pages.dev by default. To film a local copy of the site, run
`python -m http.server 8000` in the repository folder and add  --base http://localhost:8000
"""
import argparse
import asyncio
import importlib
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from videomaker import Video      # noqa: E402


def available():
    return sorted(p.stem.replace('_', '-') for p in (Path(__file__).parent / 'videos').glob('*.py') if not p.stem.startswith('_'))


async def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('name', nargs='?', help='which video (see --list)')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--res', default='1080', choices=['540', '720', '1080', '1440', '4k'], help='output size: 1080 = 1080p (default), 4k = 2160p')
    ap.add_argument('--fps', type=int, default=60)
    ap.add_argument('--base', default='https://proelectriccoder.pages.dev', help='site address to film')
    ap.add_argument('--out', default='out', help='folder for the finished video')
    ap.add_argument('--no-gpu', action='store_true', help='use the CPU encoder (libx264) even if a GPU encoder works')
    ap.add_argument('--encoder', help='force an ffmpeg encoder, for example h264_nvenc')
    ap.add_argument('--jpeg', action='store_true', help='faster, slightly softer pictures (default is lossless PNG)')
    ap.add_argument('--preview', action='store_true', help='quick draft: 720 wide, 30 fps, JPEG')
    ap.add_argument('--chrome', action='store_true', help='use the installed Google Chrome instead of the bundled Chromium')
    ap.add_argument('--lead', type=float, default=0.4, help='seconds the project thumbnail is shown as the first picture of the video (default 0.4, 0 = off)')
    ap.add_argument('--headed', action='store_true', help='show the browser window while rendering')
    a = ap.parse_args()
    from videomaker import encode
    encode.ffmpeg_path()          # fail now, before any filming, if ffmpeg is missing

    if a.list or not a.name:
        print('Videos:', ', '.join(available()))
        return
    if a.name == 'all':
        import subprocess
        rest = sys.argv[1:]
        rest.remove('all')
        failed = []
        names = available()
        from videomaker import progress
        t_all = time.time()
        for i, n in enumerate(names, 1):
            print(f'\n=== [{i}/{len(names)}] {n} ===', flush=True)
            if subprocess.call([sys.executable, str(Path(__file__).resolve()), n] + rest) != 0:
                failed.append(n)
            el = time.time() - t_all
            print(f'--- {i}/{len(names)} videos done ({i / len(names) * 100:.0f}%), elapsed {progress.hms(el)}, '
                  f'about {progress.hms(el / i * (len(names) - i))} left', flush=True)
        print('\nAll done.' if not failed else 'Finished. These failed: ' + ', '.join(failed))
        raise SystemExit(1 if failed else 0)
    if a.name not in available():
        raise SystemExit(f'No video called {a.name!r}. Choose from: ' + ', '.join(available()))
    mod = importlib.import_module('videos.' + a.name.replace('-', '_'))
    res, fps, fmt = a.res, a.fps, 'jpeg' if a.jpeg else 'png'
    if a.preview:
        res, fps, fmt = '720', 30, 'jpeg'

    v = Video(a.name + ('-preview' if a.preview else ''), kind=mod.KIND, res=res, fps=fps, base=a.base, out_dir=a.out,
              gpu=not a.no_gpu, encoder=a.encoder, image_format=fmt, headed=a.headed, chrome=a.chrome)
    t0 = time.time()
    from videomaker import progress
    Path(a.out).mkdir(parents=True, exist_ok=True)
    thumb = Path(__file__).parent / 'thumbnails' / f"{a.name.split('-')[0]}-{'short' if a.name.endswith('-short') else 'long'}.jpg"
    if a.lead > 0 and thumb.exists():
        v.poster, v.lead = str(thumb), a.lead
    progress.set_logfile(Path(a.out) / f'{a.name}.log')
    progress.log(f'Rendering {a.name}: {v.out_w}x{v.out_h} at {fps} fps')
    await v.start()
    try:
        await mod.scene(v)
    except BaseException:
        await v.browser.close()
        raise
    out = await v.finish()
    progress.log(f'Done in {progress.hms(time.time() - t0)}: {out}  ({v.t:.1f} s long)')


asyncio.run(main())
