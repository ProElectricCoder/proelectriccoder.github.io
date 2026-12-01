"""SEP Encryptor: the short (about 25 seconds, vertical).

Story: what it is, add files, pick a strategy, type a password, encrypt, the link.
Everything runs in the page, so nothing needs to be set up beyond a couple of dummy files.
"""
KIND = 'short'

CAM_W = 608
LEFT_X, RIGHT_X = 636, 1276              # centres of the two columns on the 1920-wide page


async def scene(v):
    # ── set-up the viewer never sees ──────────────────────────────────────────
    await v.goto('/Projects/SEP/', wait='#dzInput')
    await v.wait_for_js("() => document.readyState === 'complete' && !!document.querySelector('#header *')")
    await v.js("""() => { const s = document.createElement('style');
        s.textContent = '.dz-input{pointer-events:none}'; document.head.appendChild(s); }""")
    await v.settle(1200)

    # ── 1. what it is ─────────────────────────────────────────────────────────
    await v.camera_xy(LEFT_X, 300, CAM_W, dur=0)
    v.caption('Encrypt files. Right in your browser.', 3.0)
    await v.wait(3.2)

    # ── 2. add files ──────────────────────────────────────────────────────────
    await v.camera_xy(LEFT_X, 800, CAM_W, dur=0.9)
    v.caption('Drop in your files.', 2.0)
    await v.move('#dropzone', dur=0.8)
    await v.page.set_input_files('#dzInput', [
        {'name': 'passwords.txt', 'mimeType': 'text/plain', 'buffer': b'hunter2\nletmein\n' * 40},
        {'name': 'holiday.jpg', 'mimeType': 'image/jpeg', 'buffer': bytes(range(256)) * 400},
        {'name': 'taxes-2026.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 ' + bytes(range(256)) * 300},
    ])
    v.sfx('pop')
    await v.settle(500)
    await v.wait(2.2)

    # ── 3. strategy ───────────────────────────────────────────────────────────
    await v.camera_xy(RIGHT_X, 700, CAM_W, dur=0.9)
    v.caption('Pick how strong.', 2.0)
    await v.click('#stratBtn', dur=0.8)
    await v.wait(1.3)
    await v.click('#stratMenu [data-value="both_pwd"]', dur=0.6)
    await v.wait(0.4)

    # ── 4. password ───────────────────────────────────────────────────────────
    v.caption('Set a password.', 2.0)
    await v.wait_for_js("() => getComputedStyle(document.querySelector('#pwdBlock')).display !== 'none'", timeout=10)
    await v.click('#pwdInput', dur=0.7)
    await v.type('correct-horse-battery', cps=11, settle_ms=200)
    await v.click('#pwdInput2', dur=0.5) if await v.js("() => getComputedStyle(document.querySelector('#pwd2Block')).display !== 'none'") else None
    if await v.js("() => getComputedStyle(document.querySelector('#pwd2Block')).display !== 'none'"):
        await v.type('correct-horse-battery', cps=11, settle_ms=200)
    await v.wait(0.6)

    # ── 5. encrypt ────────────────────────────────────────────────────────────
    await v.camera_xy(1090, 900, CAM_W, dur=0.8)         # the Encrypt button and the toast that appears below it
    v.caption('Encrypt.', 1.6)
    await v.click('#encryptBtn', dur=0.8)
    await v.wait_for_js("() => /encrypted/.test(document.querySelector('#toastMsg')?.textContent || '')", timeout=60)
    await v.settle(400)
    v.sfx('chime')
    await v.wait(2.4)

    # ── 6. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('SEP Encryptor', 'proelectriccoder.pages.dev/Projects/SEP', dur=2.8, fade_out=False)
