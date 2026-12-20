# SEP Encryptor

Lock files with a password (and, if you like, a key file) so only you can open them again. It runs **in your browser** or as a small **desktop app** for Windows, Linux and macOS. Nothing is uploaded: your files and passwords never leave your computer.

- Web app: <https://proelectriccoder.pages.dev/Projects/SEP/>
- Deep documentation (file format, algorithms, API, security notes): [DOCS.md](DOCS.md)

## Which mode should I use?

| You want… | Choose | Safe for secrets? |
| --- | --- | --- |
| The best choice for new files (the default) | **SEP2 Strong** (pick ChaCha20-Poly1305, HMAC-SHA256 CTR or AES-256-GCM; password, key file, or both) | Yes |
| Opening or making files for older apps | **AES-256-GCM Only (Password)** | Yes |
| Two layers, one password (older format) | **Double Layer: SEP + AES (Password Only)** | Yes |
| Two layers, password **and** a key file you keep somewhere else | **Double Layer: SEP + AES (Key + Password)** | Yes (adds a second secret to guard) |
| Fast scrambling of a huge file, not real secrecy | **SEP Only (Key File)** | Light protection only: not a true one-time pad (see the docs) |
| — | **SEP Only (Password)** | **No.** Do not use it to protect anything private |

**SEP2** is the new format: every file gets its own random salt and nonce, the key comes from PBKDF2 (600,000 rounds), and the whole file including its header is authenticated, so a wrong password or any change to the file is detected. Older SEP files still open: the app recognises SEP2 files by themselves when you press Decrypt. Format details: [DOCS.md](DOCS.md#12-sep2-the-strong-format).

Plain version: **if the file matters, use SEP2, or at least an option that includes AES.** The AES-256-GCM layer is what actually protects your data, and it also notices if the file was changed or the password is wrong. The SEP layer is an extra scramble on top. On its own it is *not* strong encryption (the reasons are in [DOCS.md](DOCS.md#7-security-notes)).

## Using the web app

1. Open the page and drop files (or a whole folder) onto it.
2. Pick a mode and type your password (and load or generate a key file if the mode needs one).
3. Press **Encrypt**. Each file is saved as `name.enc`. To open one again, add the `.enc` file, enter the same password, and press **Decrypt**.

**Whole folders:** *Encrypt Directory to Disk* reads a folder straight from disk and writes the encrypted copies, folder structure included, to another folder (or back over the originals if you choose *Replace in Source Folder*). This needs a browser with the File System Access API, such as Chrome or Edge.

**Key files:** *Generate Key* creates a `key.sep` file and downloads it. Keep it somewhere other than next to your encrypted files. Lose the key file and the files that need it are gone for good.

## Using the desktop app

The desktop app is a small native program (no Python needed) from its own project, **SEP-Encryptor**: <https://github.com/ProElectricCoder/SEP-Encryptor/releases>

1. Download the build for your system: `sep-windows-x64.zip`, `sep-linux-x64.tar.gz` or `sep-linux-arm64.tar.gz`, or `sep-macos-arm64.tar.gz` or `sep-macos-x64.tar.gz`.
2. Unpack it and run **`sep.exe`** (Windows), `sep-gui` (Linux) or `SEP Encryptor.app` (macOS). On Windows the first run sets itself up for your account (Start Menu entry, right-click menu); it needs no installer and no administrator rights.
3. Windows may show a SmartScreen warning because the certificate is self-signed, and macOS asks you to right-click and choose Open the first time. Check the download against `SHA256SUMS.txt` on the release page if you want to be sure.
4. Add your files, choose a strategy, enter the password, press Encrypt or Decrypt.

It also works from a terminal (`sep encrypt notes.txt -s aes_pwd`, `sep decrypt notes.txt.enc`, `sep genkey`); the full list of commands is in [the docs](DOCS.md#63-native-app-sep-encryptor).

**The old Python app.** `sep_encryptor.pyw` (with `sep_crypto.py`, needs `pip install customtkinter cryptography`) is still in this folder but is **legacy**. Prefer the native app. Files made with the old app's password-only modes open everywhere; its key-file modes work differently and only open in the old app ([details](DOCS.md#how-the-apps-use-a-key-file-they-differ)).

## Things worth knowing

- **There is no password recovery.** Nobody, including this project, can open a file whose password and key you have lost.
- **Choose a long password.** A few unrelated words (a passphrase) beats a short, clever one.
- **The web app and the desktop app read each other's files.** The desktop app is built to follow the web app's format, key files included. Only the old Python app is different: its key-file modes do not cross over to the web app ([details](DOCS.md#how-the-apps-use-a-key-file-they-differ)).
- **Remember your mode.** The file does not say how it was locked, so write down which mode (and whether a key file) you used.
- **Back up before you "Replace in Source Folder".** It overwrites your originals with the encrypted versions.
- Compression happens before encryption, so many encrypted files come out smaller than the originals.
- This is a personal tool, not an audited product. For anything life-changing, also consider a widely reviewed tool such as age, VeraCrypt or 7-Zip with AES.

## For developers

`sep-crypto.js` (browser or Node 18+) is the reference; the native app is a C++ port of it and `sep_crypto.py` is the legacy Python version. They share one format. The API and byte layouts are in [DOCS.md](DOCS.md).

    import { encryptFile, decryptFile } from 'https://proelectriccoder.pages.dev/Projects/SEP/sep-crypto.js';
    const sealed = await encryptFile(bytes, '.txt', 'my password');
    const { data, ext } = await decryptFile(sealed, 'my password');

## Feedback

Found a bug or have an idea? Email [proelectriccoder@gmail.com](mailto:proelectriccoder@gmail.com).
