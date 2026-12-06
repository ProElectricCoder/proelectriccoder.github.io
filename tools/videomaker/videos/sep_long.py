"""SEP Encryptor: the longer video (about 70 seconds, landscape).

Easiest of the four: add files, lock them with a password, unlock them again, then look at the stronger options.
Downloads are caught and fed back in, so the round trip is real.
"""
import tempfile
from pathlib import Path

KIND = 'long'
PASSWORD = 'correct-horse-battery'


async def scene(v):
    saved = []
    tmp = Path(tempfile.mkdtemp(prefix='sep-'))

    async def keep(d):
        p = tmp / d.suggested_filename
        await d.save_as(str(p))
        saved.append(p)
    v.page.on('download', lambda d: v.page.context._loop.create_task(keep(d)))
    v.page.on('dialog', lambda d: v.page.context._loop.create_task(d.accept()))

    # ── set-up the viewer never sees ──────────────────────────────────────────
    await v.goto('/Projects/SEP/', wait='#dzInput')
    await v.wait_for_js("() => document.readyState === 'complete' && !!document.querySelector('#header *')")
    await v.js("() => { const s = document.createElement('style'); s.textContent = '.dz-input{pointer-events:none}'; document.head.appendChild(s); }")
    await v.settle(1500)

    # ── 1. what it is ─────────────────────────────────────────────────────────
    await v.camera(None, dur=0)
    v.caption('SEP Encryptor: lock your files in the browser.', 3.4)
    await v.wait(3.8)

    # ── 2. add files ──────────────────────────────────────────────────────────
    v.caption('1. Add your files', 2.4)
    await v.camera('#dropzone', width=900, dur=1.0)
    await v.move('#dropzone', dur=0.9)
    await v.page.set_input_files('#dzInput', [
        {'name': 'passwords.txt', 'mimeType': 'text/plain', 'buffer': b'hunter2\nletmein\n' * 40},
        {'name': 'holiday.jpg', 'mimeType': 'image/jpeg', 'buffer': bytes(range(256)) * 400},
        {'name': 'taxes-2026.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 ' + bytes(range(256)) * 300},
    ])
    v.sfx('pop')
    await v.settle(600)
    await v.highlight('#flList', dur=2.2)
    await v.wait(2.6)
    v.caption('Nothing is uploaded. It all stays on your device.', 3.0)
    await v.wait(3.4)

    # ── 3. choose a strategy ──────────────────────────────────────────────────
    v.caption('2. Choose how to lock them', 2.6)
    await v.camera('#stratBtn', width=900, dur=1.0)
    await v.click('#stratBtn', dur=0.8)
    await v.camera('#stratMenu', width=900, dur=0.8)
    await v.wait(3.0)
    await v.click('#stratMenu [data-value="aes_pwd"]', dur=0.8)
    await v.wait(0.6)

    # ── 4. password and encrypt ───────────────────────────────────────────────
    v.caption('3. Set a password', 2.4)
    await v.wait_for_js("() => getComputedStyle(document.querySelector('#pwdBlock')).display !== 'none'", timeout=10)
    await v.camera('#pwdInput', width=900, dur=0.8)
    await v.click('#pwdInput', dur=0.7)
    await v.type(PASSWORD, cps=10, settle_ms=200)
    await v.wait(0.8)
    await v.camera('#encryptBtn', width=1000, dur=0.9)
    v.caption('4. Encrypt', 1.8)
    await v.click('#encryptBtn', dur=0.8)
    await v.wait_for_js("() => /encrypted/.test(document.querySelector('#toastMsg')?.textContent || '')", timeout=60)
    await v.settle(500)
    v.sfx('chime')
    await v.wait(2.8)

    # ── 5. unlock them again ──────────────────────────────────────────────────
    v.caption('Now unlock them again', 2.6)
    await v.camera('#btnClear', width=1100, dur=0.9)
    await v.click('#btnClear', dur=0.8)
    await v.settle(500)
    await v.camera('#dropzone', width=900, dur=0.9)
    enc = [str(p) for p in saved if p.name.endswith('.enc')]
    await v.page.set_input_files('#dzInput', enc)
    v.sfx('pop')
    await v.settle(600)
    await v.highlight('#flList', dur=2.0)
    await v.wait(2.4)
    await v.camera('#decryptBtn', width=1000, dur=0.9)
    await v.click('#decryptBtn', dur=0.9)
    await v.wait_for_js("() => /decrypted/.test(document.querySelector('#toastMsg')?.textContent || '')", timeout=60)
    await v.settle(500)
    v.sfx('chime')
    v.caption('Your files are back, exactly as they were.', 3.0)
    await v.wait(3.4)

    # ── 6. stronger options ───────────────────────────────────────────────────
    v.caption('Want it stronger? Add a key file.', 3.0)
    await v.camera('#stratBtn', width=900, dur=1.0)
    await v.click('#stratBtn', dur=0.8)
    await v.click('#stratMenu [data-value="both"]', dur=0.8)
    await v.wait(0.6)
    await v.camera('#genKeyBtn', width=1000, dur=0.9)
    await v.click('#genKeyBtn', dur=0.9)
    await v.settle(600)
    v.sfx('chime')
    await v.highlight('#keyStatus', dur=2.2)
    await v.wait(2.8)
    v.caption('SEP plus AES-256, with a key and a password.', 3.4)
    await v.camera(None, dur=1.0)
    await v.wait(3.8)

    # ── 7. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('SEP Encryptor', 'proelectriccoder.pages.dev/Projects/SEP', dur=3.0, fade_out=False)
