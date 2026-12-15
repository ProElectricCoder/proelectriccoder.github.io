# SEP Encryptor

Lock files with a password (and, if you like, a key file) so only you can open them again. It runs **in your browser** or as a small **desktop app**. Nothing is uploaded: your files and passwords never leave your computer.

- Web app: <https://proelectriccoder.pages.dev/Projects/SEP/>
- Deep documentation (file format, algorithms, API, security notes): [DOCS.md](DOCS.md)

## Which mode should I use?

| You want… | Choose | Safe for secrets? |
| --- | --- | --- |
| The simplest, strongest choice | **AES-256-GCM Only (Password)** | Yes |
| Two layers, one password | **Double Layer: SEP + AES (Password Only)** (the default) | Yes |
| Two layers, password **and** a key file you keep somewhere else | **Double Layer: SEP + AES (Key + Password)** | Yes (adds a second secret to guard) |
| Fast scrambling of a huge file, not real secrecy | **SEP Only (Key File)** | Light protection only: not a true one-time pad (see the docs) |
| — | **SEP Only (Password)** | **No.** Do not use it to protect anything private |

Plain version: **if the file matters, pick an option that includes AES.** The AES-256-GCM layer is what actually protects your data, and it also notices if the file was changed or the password is wrong. The SEP layer is an extra scramble on top. On its own it is *not* strong encryption (the reasons are in [DOCS.md](DOCS.md#7-security-notes)).

## Using the web app

1. Open the page and drop files (or a whole folder) onto it.
2. Pick a mode and type your password (and load or generate a key file if the mode needs one).
3. Press **Encrypt**. Each file is saved as `name.enc`. To open one again, add the `.enc` file, enter the same password, and press **Decrypt**.

**Whole folders:** *Encrypt Directory to Disk* reads a folder straight from disk and writes the encrypted copies, folder structure included, to another folder (or back over the originals if you choose *Replace in Source Folder*). This needs a browser with the File System Access API, such as Chrome or Edge.

**Key files:** *Generate Key* creates a `key.sep` file and downloads it. Keep it somewhere other than next to your encrypted files. Lose the key file and the files that need it are gone for good.

## Using the desktop app

The desktop app (`sep_encryptor.pyw`) does the same thing without a browser.

1. Install Python 3.
2. Install the two packages it needs:

       pip install customtkinter cryptography

3. Keep `sep_encryptor.pyw` and `sep_crypto.py` in the same folder and run `sep_encryptor.pyw` (double-click it on Windows).
4. Browse to your files, choose a strategy, enter the password, then press Encrypt or Decrypt. Results are saved next to the originals.

## Things worth knowing

- **There is no password recovery.** Nobody, including this project, can open a file whose password and key you have lost.
- **Choose a long password.** A few unrelated words (a passphrase) beats a short, clever one.
- **Password-only files work in both apps.** A `.enc` file made with a password-based mode (AES-256-GCM Only, Double Layer Password Only, SEP Only Password) opens in the web app or the desktop app. **Key-file modes do not cross over**: the two apps use the key file differently, so a file made with a key file must be opened in the app that made it, and its `key.sep` stays with that app. Details are in [DOCS.md](DOCS.md#how-the-apps-use-a-key-file-they-differ).
- **Back up before you "Replace in Source Folder".** It overwrites your originals with the encrypted versions.
- Compression happens before encryption, so many encrypted files come out smaller than the originals.
- This is a personal tool, not an audited product. For anything life-changing, also consider a widely reviewed tool such as age, VeraCrypt or 7-Zip with AES.

## For developers

`sep-crypto.js` (browser or Node 18+) and `sep_crypto.py` (Python) implement the same format, and files made by one open in the other. The API and byte layouts are in [DOCS.md](DOCS.md).

    import { encryptFile, decryptFile } from 'https://proelectriccoder.pages.dev/Projects/SEP/sep-crypto.js';
    const sealed = await encryptFile(bytes, '.txt', 'my password');
    const { data, ext } = await decryptFile(sealed, 'my password');

## Feedback

Found a bug or have an idea? Email [proelectriccoder@gmail.com](mailto:proelectriccoder@gmail.com).
