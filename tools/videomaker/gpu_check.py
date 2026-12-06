"""Prints which graphics device the browser really draws with: python gpu_check.py [--chrome]"""
import asyncio
import sys
from playwright.async_api import async_playwright

ARGS = ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--enable-zero-copy']
JS = """() => { const c = document.createElement('canvas'); const gl = c.getContext('webgl2') || c.getContext('webgl');
  if (!gl) return 'no WebGL (software or blocked)';
  const e = gl.getExtension('WEBGL_debug_renderer_info');
  return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); }"""


async def main():
    launch = {'headless': True, 'args': ARGS}
    if '--chrome' in sys.argv:
        launch['channel'] = 'chrome'
    async with async_playwright() as p:
        b = await p.chromium.launch(**launch)
        pg = await b.new_page()
        r = await pg.evaluate(JS)
        print('Browser draws with:', r)
        print('GPU is used.' if not any(w in r for w in ('SwiftShader', 'llvmpipe', 'no WebGL', 'Software')) else
              'Software drawing (CPU). Try --chrome, or update your graphics driver.')
        await b.close()

asyncio.run(main())
