"""Renders the video thumbnails:  python make_thumbnails.py
   <project>-long.jpg   1280x720   (what YouTube asks for: 16:9, under 2 MB)
   <project>-short.jpg  1080x1920  (9:16, for Shorts)
make_video.py also uses these as the first frame of every video of that project (see --lead)."""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright

HERE = Path(__file__).parent
PROJECTS = ['ide', 'sep', 'chat', 'ampere', 'engine', 'getaway']
SIZES = {'long': (1280, 720), 'short': (1080, 1920)}


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for kind, (w, h) in SIZES.items():
            pg = await (await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1)).new_page()
            for key in PROJECTS:
                await pg.goto(f'{(HERE / "thumbnail.html").as_uri()}#{key}{"-short" if kind == "short" else ""}')
                await pg.reload()
                await pg.wait_for_timeout(300)
                out = HERE / f'{key}-{kind}.jpg'
                for q in (95, 90, 85, 80, 70):
                    await pg.screenshot(path=str(out), type='jpeg', quality=q)
                    if out.stat().st_size < 1_900_000:
                        break
                print(f'{out.name}: {out.stat().st_size // 1024} KB')
        await b.close()

asyncio.run(main())
