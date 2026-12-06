"""Renders the video thumbnails (1280x720 JPEG, under 2 MB, what YouTube asks for):  python make_thumbnails.py"""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright

HERE = Path(__file__).parent
NAMES = {'ide': 'ide-long', 'sep': 'sep-long', 'chat': 'chat-long', 'ampere': 'ampere-long',
         'engine': 'engine-long', 'getaway': 'getaway-long'}


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 720}, device_scale_factor=1)).new_page()
        for key, name in NAMES.items():
            await pg.goto(f'{(HERE / "thumbnail.html").as_uri()}#{key}')
            await pg.reload()
            await pg.wait_for_timeout(300)
            out = HERE / f'{name}.jpg'
            for q in (95, 90, 85, 80, 70):
                await pg.screenshot(path=str(out), type='jpeg', quality=q)
                if out.stat().st_size < 1_900_000:
                    break
            print(f'{out.name}: {out.stat().st_size // 1024} KB')
        await b.close()

asyncio.run(main())
