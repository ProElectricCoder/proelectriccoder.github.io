"""Shared set-up for the DeepBlue IDE tip shorts (one feature each, about 20 seconds, vertical)."""

CAM_W = 608
BTN_RUN = '[data-action="runCode"]'
SCROLL0 = "document.querySelectorAll('.cm-scroller').forEach(e => e.scrollLeft = 0)"

FILES = {
    'index.html': """<link rel="stylesheet" href="style.css">
<h1>Hello</h1>
<p>Edit me. The preview updates as you type.</p>
<script src="script.js"></script>
""",
    'style.css': """body{margin:0;height:100vh;
display:grid;place-items:center;
background:#0a2a66;color:#fff;
font:600 22px system-ui}
h1{text-shadow:0 0 30px #00e5ff}
""",
    'script.js': """document.title = 'My page'
document.querySelector('h1').textContent
""",
    'hello.py': 'print("Hello from Python")\n',
}


async def setup(v, open_file='index.html', run=True, files=FILES):
    """Everything the viewer never sees: the tour is skipped, a small project is written, the preview is running."""
    v.init_script("localStorage.setItem('deepBlue_tour_completed', 'true')")
    await v.goto('/Projects/IDE/', wait='.cm-content')
    await v.js("""() => { const s = document.createElement('style');
        s.textContent = '#toast-host{display:none!important} .save-warning{display:none!important} .cm-tooltip-autocomplete{display:none!important}';
        document.head.appendChild(s); }""")
    await v.js("""async ([files, first]) => {
        const { S } = await import('/Projects/IDE/js/state.js');
        S.autoRun = true;
        // the editor's own demo project is cleared first so only the tip's files are on screen
        for (const p of window.ide.files()) if (!(p.split('/').pop() in files)) window.ide.delete(p);
        for (const [name, text] of Object.entries(files)) window.ide.write(name, text);
        await window.ide.open(first);
    }""", [files, open_file])
    await v.settle(600)
    if run:
        await v.page.click(BTN_RUN)
        await v.wait_for_js("""() => { const f = document.querySelector('iframe[id^="iframe-"]'); return !!f && (f.srcdoc || f.src || '').length > 0; }""")
        await v.settle(1500)


async def end(v):
    v.hide_cursor()
    await v.card('DeepBlue IDE', 'proelectriccoder.pages.dev/Projects/IDE', dur=2.4, fade_out=False)
