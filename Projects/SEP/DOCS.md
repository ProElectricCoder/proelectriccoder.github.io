# SEP Encryptor: technical documentation

This document describes exactly what SEP Encryptor does to your bytes: the file format, the algorithms, the programs that implement it, and, honestly, what is and is not secure. For a short, friendly guide see [README.md](README.md).

Contents

1. [Overview](#1-overview)
2. [Strategies](#2-strategies)
3. [File format](#3-file-format)
4. [Algorithms in detail](#4-algorithms-in-detail)
5. [Key files](#5-key-files)
6. [The apps](#6-the-apps)
7. [Security notes](#7-security-notes)
8. [API reference](#8-api-reference)
9. [Compatibility and testing](#9-compatibility-and-testing)
10. [Troubleshooting](#10-troubleshooting)
11. [Known limitations and ideas](#11-known-limitations-and-ideas)

## 1. Overview

SEP Encryptor turns a file into an encrypted `.enc` file using up to two independent layers:

| Layer | Name | What it does | Strength |
| --- | --- | --- | --- |
| 1 | **SEP** | gzip, then a small header (`SEP1`, version, original file extension), then XOR with a 1024-byte key | Light scrambling. **Not** strong encryption (see [section 7](#7-security-notes)) |
| 2 | **AES shield** | gzip, then AES-256-GCM with a key derived from the password by PBKDF2-HMAC-SHA256 | Strong, and authenticated |

Everything runs locally. The browser app uses the WebCrypto API (`crypto.subtle`) and `CompressionStream`; the native Windows/Linux/macOS app (SEP-Encryptor) is a C++ port, and the older Python app uses Python's `cryptography` package and `gzip`. No network requests are made with your data.

Three implementations of the same format exist:

| Implementation | Language | Used by | Status |
| --- | --- | --- | --- |
| `sep-crypto.js` | JavaScript (ES module; browsers and Node 18+) | the web app, `index.html` | reference |
| [SEP-Encryptor](https://github.com/ProElectricCoder/SEP-Encryptor) | C++17 | `sep.exe` (Windows GUI), `sep.com` and `sep` (command line), Linux and macOS builds | **current desktop app** |
| `sep_crypto.py` | Python 3 | `sep_encryptor.pyw` | legacy (old desktop app) |

The native app is a port of `sep-crypto.js`; its author reports that output was checked in both directions against Node for all five strategies, and `sep selftest` re-runs built-in test vectors. The rest of this document describes the format and the web app first, then the legacy Python app. Where they differ it says so; see [section 6.3](#63-native-app-sep-encryptor) for the native app.

Both set `CRYPTO_VERSION = 5` and `REQUIRED_KEY_LENGTH = 1024`.

## 2. Strategies

A *strategy* says which layers are used and where their secrets come from. The web app and the native apps default to **SEP2** (section 12); the rows below are the older SEP1 strategies, which remain readable and writable.

| Web id | Name | Layer 1 (SEP) key | Layer 2 (AES) | Use for secrets? |
| --- | --- | --- | --- | --- |
| `both` | Double Layer: SEP + AES (Key + Password) | the key file | password | Yes |
| `both_pwd` | Double Layer: SEP + AES (Password Only) | derived from a password | password | Yes (default) |
| `sep_key` | SEP Only (Key File) | the key file | none | Light protection only |
| `sep_pwd` | SEP Only (Password) | derived from a password | none | **No** |
| `aes_pwd` | AES-256-GCM Only (Password) | none | password | Yes |

In the double-layer modes you may use the same password for both layers ("Same for both layers") or two different ones ("Different per layer"). In the web app the first password is the **SEP** password and the second is the **AES** password; in the legacy Python app the first field is the **AES** password and the second the **SEP** one. Keep this in mind if you open a "different per layer" file in the other app.

### How the apps use a key file (they differ)

The two apps agree on everything in the password-based strategies, but **not** on the key-file strategies (`both`, `sep_key`):

| | Web app | Legacy Python app |
| --- | --- | --- |
| Key used for the XOR layer | The key file is turned into text (base64 of its 1024 bytes, 1368 characters) and used **as the SEP password**. The XOR key is therefore the first 1024 characters of that base64 text | The 1024 raw key bytes, used directly as the XOR key |
| `sep_key` | SEP layer with password = base64(key) | SEP layer with the raw key |
| `both` | **Both layers** use the password `yourPassword + base64(key)`: the key file is mixed into the AES password too | XOR layer with the raw key; AES layer with `yourPassword` only |

Result: **a file made in a key-file strategy in one app cannot be opened in the other**, even with the same password and the same key bytes. Password-based strategies (`both_pwd`, `sep_pwd`, `aes_pwd`) are fully interchangeable. Use one app for a given key-file set of files.

**The strategy is not recorded in the file.** A `.enc` file has no header outside its encryption, so you must remember (or write down) which strategy and which secrets you used. Using the wrong strategy simply fails, or in the SEP-only modes produces garbage (see [section 10](#10-troubleshooting)).

## 3. File format

All numbers are single bytes unless stated. `‖` means concatenation. Lengths are in bytes.

### 3.1 The SEP1 payload (layer 1, before XOR)

```
offset  size       field
0       4          magic: 0x53 0x45 0x50 0x31   ("SEP1")
4       1          CRYPTO_VERSION (currently 5)
5       1          extLen: length of the extension, 0-255
6       extLen     extension as UTF-8, including the dot, e.g. ".txt"
6+extLen  rest     gzip(original file)
```

The `1` in `SEP1` belongs to the magic and is not a version number; the version is byte 4. When unpacking, if the magic is missing the whole payload is treated as raw data with no extension (this is how a wrong key shows up: usually a gzip error follows). A version other than 5 only produces a warning.

### 3.2 The SEP blob (layer 1, output)

```
salt (16 random bytes)  ‖  XOR( SEP1 payload , key )
```

`key` is either the key file (1024 bytes) or password-derived (section 4.2). The salt is stored in the clear. When a key file is used the salt is still written but not used for the XOR.

### 3.3 The AES blob (layer 2)

```
salt (16 random bytes)  ‖  iv (12 random bytes)  ‖  AES-256-GCM( gzip(input) )
```

AES-GCM appends a 16-byte authentication tag to its ciphertext (WebCrypto and `cryptography` both do this by default, so the two interoperate). The `input` is the SEP blob in a double-layer file, or the raw file in AES-only mode.

### 3.4 What a `.enc` file contains, per strategy

| Strategy | `.enc` file |
| --- | --- |
| `both`, `both_pwd` | AES blob whose plaintext is `gzip(SEP blob)` |
| `sep_key`, `sep_pwd` | the SEP blob |
| `aes_pwd` | AES blob whose plaintext is `gzip(original file)` |

Size: a double-layer file is about `44 + 16 + 6 + extLen + gzip(original)` bytes plus a few bytes of gzip framing. The SEP blob is gzip'd a second time inside the AES layer; that pass cannot shrink already compressed data, so it costs roughly 20 bytes. For compressible files the result is usually smaller than the original, and for already-compressed files (zip, jpg, mp4) slightly bigger.

## 4. Algorithms in detail

### 4.1 Compression

Plain gzip (`CompressionStream('gzip')` in JavaScript, `gzip.compress` in Python). It happens **before** encryption (compressing ciphertext would achieve nothing). Compressing before encrypting can in theory leak information about the content through the output size; for a personal file tool this is a normal trade-off.

### 4.2 SEP key from a password

```
combined = UTF8(password) ‖ salt                  (salt is the 16 random bytes)
key[i]   = combined[i mod len(combined)]          for i = 0 … 1023
```

That is, the password followed by the public salt, repeated to fill 1024 bytes. There is no hashing and no stretching. The password must not be empty. (When the password is longer than 1024 bytes, which is the case for the web app's base64 key text, the salt never enters the key.)

### 4.3 The XOR cipher

```
out[i] = data[i] XOR key[i mod 1024]
```

A repeating-key XOR over the whole payload. The same function encrypts and decrypts.

### 4.4 AES key derivation

PBKDF2 with HMAC-SHA-256, 100,000 iterations, the 16-byte salt from the blob, producing a 256-bit key used with AES-GCM. The password is encoded as UTF-8. A fresh random salt and a fresh random 96-bit IV are generated for every encryption, so encrypting the same file twice never gives the same output.

### 4.5 Decryption order

Reverse of encryption: AES layer first (this checks the tag, so a wrong password or a modified file is rejected immediately), then gunzip, then (for double layer) un-XOR, unpack `SEP1`, and gunzip again.

## 5. Key files

A key file is 1024 bytes from a cryptographically secure random generator (`crypto.getRandomValues` or `os.urandom`).

The two apps **store it differently**:

| App | Key file on disk | Size |
| --- | --- | --- |
| Web app (`key.sep`) | UTF-16LE text file with a byte-order mark (`FF FE`). Each pair of key bytes `b1, b2` becomes one 16-bit code `(b1 << 8) | b2`, written little-endian | 1026 bytes |
| Legacy Python app | the 1024 raw bytes | 1024 bytes |

So a key file made in one app **cannot be loaded in the other** as-is (the legacy Python app would use the wrong bytes and the web app would read raw bytes as pairs of codes). Even after converting, the apps use the key in different ways ([section 2](#how-the-apps-use-a-key-file-they-differ)), so files made in a key-file strategy still do not cross over. Converting is useful if you want to keep using the *same secret* in the other app for new files:

```python
import struct

def web_to_raw(blob: bytes) -> bytes:           # key.sep from the web app -> legacy Python key
    if blob[:2] == b'\xff\xfe': blob = blob[2:]
    out = bytearray()
    for (code,) in struct.iter_unpack('<H', blob[:1024]):
        out += bytes((code >> 8, code & 0xFF))
    return bytes(out)

def raw_to_web(raw: bytes) -> bytes:            # legacy Python key -> web-style key.sep
    codes = [(raw[i] << 8) | (raw[i + 1] if i + 1 < len(raw) else 0) for i in range(0, len(raw), 2)]
    return b'\xff\xfe' + struct.pack('<%dH' % len(codes), *codes)
```

(Both functions were checked against the web app's own encoder: the results are byte-for-byte identical.)

Handle the web-style key as a binary file. Some of its 16-bit codes are not valid text (for example lone surrogates), so opening and re-saving it in a text editor can corrupt it.

## 6. The apps

### 6.1 Web app (`index.html`)

- Imports `sep-crypto.js` from the same site and calls these depending on the strategy (`ks` is the base64 text of the key file):

  | Strategy | Encrypt call |
  | --- | --- |
  | `both` | `encryptFile(data, ext, password + ks)` |
  | `both_pwd`, same password | `encryptFile(data, ext, password)` |
  | `both_pwd`, different passwords | `encryptAES(await encryptSEP(data, ext, sepPassword), aesPassword)` |
  | `sep_key` | `encryptSEP(data, ext, ks)` |
  | `sep_pwd` | `encryptSEP(data, ext, password)` |
  | `aes_pwd` | `encryptAES(data, password)` |
- Each file is read **completely into memory**, processed, and offered as a download. Very large files are limited by your browser's memory.
- Output names: `name.enc` for the SEP-based modes (the original extension is stored inside, and restored when decrypting); `name.ext.enc` for AES-only (the extension stays in the file name because AES-only stores no extension). Decrypting only accepts files ending in `.enc`.
- *Encrypt Directory to Disk* uses the File System Access API (Chromium browsers). It walks the source folder, encrypts or decrypts each file with the current strategy, and writes the results with the same folder structure into the output folder, or back into the source folder if you choose *Replace in Source Folder*. In directory decrypt mode, files not ending in `.enc` are skipped.
- *Generate Key* creates a key with `crypto.getRandomValues` and downloads it as `key.sep` in the web format from [section 5](#5-key-files).

### 6.2 Legacy Python app (`sep_encryptor.pyw`)

> **Legacy.** The current desktop app is the native one ([6.3](#63-native-app-sep-encryptor)). Use this one only for files you already made with it.

> **Legacy.** The current desktop app is the native one in [6.3](#63-native-app-sep-encryptor). Keep using this one only for files you already made with it.

- Python with `customtkinter` (the window) and `cryptography` (AES-GCM and PBKDF2). `sep_crypto.py` must sit next to it.
- Strategies (the list in the window): Double Layer with Password and Key; Double Layer with Password Only (the default); SEP Layer Only with a Key File; SEP Layer Only with a Password; AES Layer Only with a Password.
- Encrypted files are written next to the originals as `name.enc`. You can set an output name; with several files it appends `_1`, `_2`, …
- **AES-only in the legacy Python app does not keep the extension**: `report.docx` becomes `report.enc`, and decrypting gives `report` with no extension. (The web app avoids this by naming the file `report.docx.enc`.) Rename the result back by hand, or use a SEP-based mode, which stores the extension inside.
- Decrypting a file that does not end in `.enc`, `.sep` or `.aes` writes `name_decrypted.ext`, and if that name is already taken it adds `_decrypted` again.
- *Generate Key* saves 1024 raw random bytes; *Load Key* warns if the file is not exactly 1024 bytes.
- It processes files one after another and stops at the first error.

### 6.3 Native app (SEP-Encryptor)

The current desktop app lives in its own repository: <https://github.com/ProElectricCoder/SEP-Encryptor> (downloads on its Releases page). Everything below is taken from that project's README; this site's tests could not run the executable, so treat the key-file points as the author's statement, not something verified here.

- **Builds:** `sep-windows-x64.zip` (`sep.exe` GUI and `sep.com` terminal tool), `sep-linux-x64.tar.gz` and `sep-linux-arm64.tar.gz` (`sep`, the GTK 3 GUI `sep-gui`, an `install.sh`), `sep-macos-arm64.tar.gz` and `sep-macos-x64.tar.gz` (`SEP Encryptor.app` and `sep`), plus `SHA256SUMS.txt`. Tagged releases are built and tested by GitHub Actions; a rolling "nightly" pre-release follows `main`.
- **Windows first run:** `sep.exe` copies itself to `%LOCALAPPDATA%\Programs\SEP` and sets up PATH, the right-click menu and file types for your account; no installer and no admin rights. The signing certificate is self-signed, so SmartScreen may warn. macOS builds are ad-hoc signed, not notarised (first launch: right-click, Open).
- **Strategies:** the same five ids as the web app (`both`, `both_pwd` (default), `sep_key`, `sep_pwd`, `aes_pwd`), selected with `-s` / `--strategy`.
- **Commands:** `sep encrypt <file...>`, `sep decrypt <file...>`, `sep encryptdir <folder...>`, `sep decryptdir <folder...>`, `sep genkey [file.sep]` (a 1024-byte key, default `key.sep`), `sep selftest`, `sep install-shell`, `sep uninstall-shell` (Windows). Options: `-p/--password`, `-p2/--password2`, `-k/--key`, `-s/--strategy`, `-o/--out`, `--replace`, `-y/--yes`. Without `-p` it asks for the password with hidden input.
- **Compatibility:** it follows `sep-crypto.js`, including the base64 treatment of a key file, so (unlike the legacy Python app) the key-file strategies are meant to interoperate with the web app. If a key-file file ever fails to open across the two, run `sep selftest` and report it.
- **Limits:** whole files are read into memory, and the GUI window has a fixed size.

## 7. Security notes

### What is strong

The AES layer: AES-256-GCM with a random salt and IV per file, so the password is the only secret that matters. GCM also **authenticates**: a wrong password or any change to the file is detected and reported, and nothing is output. Any mode that includes AES inherits this.

### What is not

**SEP Only (Password) gives no real protection.** The key is the password followed by the public salt, repeated, and the plaintext starts with known bytes (`SEP1`, the version, the extension, then the gzip magic `1F 8B 08`). XOR-ing the first bytes of the file with those known bytes reveals the beginning of the key, which is the password itself. This was demonstrated with the real code: a file made with the password `hunter2!` and the extension `.txt` gave back `hunter2!` from 13 known bytes, instantly and without guessing. Short passwords are recovered completely; for longer ones, a few more guessed bytes finish the job.

**SEP Only (Key File) is repeating-key XOR, not a one-time pad.** A genuine one-time pad needs a key at least as long as the message and never reused. Here the 1024-byte key (in the web app, its first 1024 base64 characters) is repeated over the whole file and reused for every file you encrypt with it. Reuse lets an attacker who has two files XOR them together and cancel the key, and the known header again leaks the first key bytes. Because gzip output looks random, this is hard to exploit in practice for a single small file, but it is not the information-theoretic security a one-time pad has. Treat it as scrambling.

**In the double-layer modes** the SEP layer sits *inside* AES, so an attacker must defeat AES first. With the password they get the SEP blob, and with a password-derived SEP key it is no obstacle at all. In `both_pwd` mode, layer 1 adds essentially nothing against someone who guesses the password. In `both` mode the key file is a real second secret: in the web app it is part of the AES password itself, so an attacker with only your password cannot even start; in the legacy Python app the key protects only the inner XOR layer, so someone with your password gets past AES and then faces the weaker XOR layer alone.

### Other points

- **Password strength is everything.** PBKDF2 with 100,000 iterations slows guessing, but today's guidance for PBKDF2-HMAC-SHA256 is considerably higher, and fast hardware tests billions of guesses per second against short passwords. Use a long passphrase (four or more random words) or a password manager.
- **No integrity in SEP-only modes.** A wrong password gives garbage (usually a gzip error) and a modified file may decrypt to modified data without any warning.
- **Metadata leaks.** File size (roughly) is visible. The output name keeps the original name (unless renamed) and, for AES-only in the web app, the original extension. SEP-based modes hide the extension inside the file.
- **No key stretching of key files, no key rotation, no recovery.** Lose the password or the key file and the data is gone.
- **Memory.** Passwords and plaintext live in memory while the app runs; malware or a shared computer is outside what any file encryptor can defend against.
- **Not audited.** This code has not had an independent security review. For high-stakes data use a widely reviewed tool.

### Recommendations

1. Use `aes_pwd` or `both_pwd` with a long passphrase for anything private. Use `both` if you want a second secret that lives elsewhere.
2. Never rely on the SEP-only modes for confidentiality.
3. Keep key files away from the files they protect, and back them up.
4. Use one key file per set of files you are prepared to lose together.

## 8. API reference

Both modules export the same functions (Python names in snake_case). All data is bytes (`Uint8Array` / `bytes`). Extension arguments include the dot (`".txt"`) and are at most 255 UTF-8 bytes.

| JavaScript | Python | Description |
| --- | --- | --- |
| `encryptFile(data, ext, password, keyLength?)` | `encrypt_file(...)` | Double layer, password only: SEP (password-derived key) then AES. Returns the `.enc` bytes |
| `decryptFile(bytes, password, keyLength?)` | `decrypt_file(...)` | Reverse. Returns `{ data, ext, version }` |
| `encryptSEP(data, ext, password, keyLength?)` | `encrypt_sep(...)` | Layer 1 only, password-derived key |
| `decryptSEP(bytes, password, keyLength?)` | `decrypt_sep(...)` | Returns `{ data, ext, version }` |
| `encryptAES(data, password)` | `encrypt_aes(...)` | Layer 2 only |
| `decryptAES(bytes, password)` | `decrypt_aes(...)` | Returns the plaintext bytes |
| `packSEP1(data, ext)` / `unpackSEP1(payload)` | `pack_sep1` / `unpack_sep1` | The header from [3.1](#31-the-sep1-payload-layer-1-before-xor) |
| `processXOR(data, key)` | `process_xor(...)` | Repeating-key XOR |
| `createKeyFromPassword(password, keyLength?, salt?)` | `create_key_from_password(...)` | Section 4.2 |
| `generateRandomKey(keyLength?)` | `generate_random_key(...)` | 1024 random bytes |
| `compressData` / `decompressData` | `compress_data` / `decompress_data` | gzip (the JavaScript versions are async) |
| `getCryptoRandom(n)` | `get_crypto_random(n)` | `n` secure random bytes |
| `REQUIRED_KEY_LENGTH`, `CRYPTO_VERSION` | same, uppercase | `1024`, `5` |

The functions above only cover password-derived keys. For a **key file**, do it the way each app does:

```js
import * as sep from './sep-crypto.js';

// Web style: the key file becomes text and acts as (part of) the password
const keyText = (keyBytes) => btoa(String.fromCharCode(...keyBytes));          // keyBytes: 1024 bytes
const sealBoth   = (data, ext, password, keyBytes) => sep.encryptFile(data, ext, password + keyText(keyBytes));
const sealSepKey = (data, ext, keyBytes)           => sep.encryptSEP(data, ext, keyText(keyBytes));

// Legacy Python style: the raw key is the XOR key, the password only protects the AES layer
async function sealBothLegacy(data, ext, password, keyBytes) {
	const salt = sep.getCryptoRandom(16);
	const xored = sep.processXOR(sep.packSEP1(await sep.compressData(data), ext), keyBytes);
	const blob = new Uint8Array(16 + xored.length); blob.set(salt, 0); blob.set(xored, 16);
	return sep.encryptAES(blob, password);
}
```

Errors: empty passwords, a file shorter than the salt/IV, or a failed AES check throw `Error` (JavaScript) or `ValueError` (Python). The AES check cannot tell a wrong password from a damaged file: the message says both.

## 9. Compatibility and testing

The password-based JavaScript and Python functions were checked against each other: a double-layer file and a SEP-only file made by each were opened by the other, including with a non-ASCII password, and the extension and version came through. The same check is easy to repeat: encrypt `"Hello, World!"` with the password `pässword 123` in one module and decrypt in the other.

Because salts and IVs are random, there are no fixed output vectors. A useful self-test is a round trip:

```js
const sealed = await encryptFile(new TextEncoder().encode('test'), '.txt', 'pw');
const back = await decryptFile(sealed, 'pw');           // back.ext === '.txt', back.version === 5
```

and a negative test: decrypting with a different password must throw.

## 10. Troubleshooting

| Message or symptom | Likely cause |
| --- | --- |
| "AES Decryption failed! Incorrect password or corrupted data." | Wrong password, a damaged or incomplete file, or the file was made with a different strategy (for example it is SEP-only but you chose a mode with AES) |
| "File is corrupted or too small." | Fewer than 28 bytes; not a SEP file |
| "SEP Decryption failed! Corrupted data or missing salt." | Fewer than 16 bytes in a SEP-only file |
| Garbage output or a gzip error in a SEP-only mode | Wrong password or wrong key file (SEP-only modes cannot tell you which) |
| "Version mismatch" warning | The file was made with a different `CRYPTO_VERSION`; it may still open |
| A key-file file made in the other app will not open | Key-file strategies differ between the apps ([section 2](#how-the-apps-use-a-key-file-they-differ)); open it in the app that made it |
| Key shows "Invalid: N bytes" in the web app | The file is not a 1024-byte key in the web format; it may be a legacy Python key (convert it, [section 5](#5-key-files)) |
| Legacy Python app: "This strategy requires a loaded Key File" | Use *Load Key* or *Generate Key* first |
| Decrypted file has no extension | It was encrypted AES-only in the legacy Python app ([6.2](#62-legacy-python-app-sep_encryptorpyw)) |
| "Encrypt Directory to Disk" is missing or fails | The browser lacks the File System Access API; use Chrome or Edge |

## 11. Known limitations and ideas

These are limits of the current design, not promises:

- Layer 1 is weak (section 7). A sturdier design would drop the SEP-only modes, or replace password-derived XOR with a real stream cipher or HKDF-derived key stream.
- PBKDF2 uses 100,000 iterations, below present guidance, and the iteration count is not stored in the file, so changing it would need a new format version.
- Files carry no header outside the encryption, so the strategy cannot be detected. A small public header (format id, strategy, KDF settings) would fix that at the price of revealing that the file is a SEP file.
- The legacy Python app and the web app use key files differently (sections 2 and 5), so key-file strategies do not cross over. The native app follows the web app, which is one more reason to prefer it.
- Whole files are processed in memory; large files would need chunked streaming encryption.
- The legacy Python app's AES-only mode drops the file extension (the native app follows the web app's naming).

## 12. SEP2: the strong format

SEP2 replaces SEP1's repeating-key XOR. In SEP1 the XOR key was the password (plus salt) repeated to 1024 bytes with no key derivation, so any known plaintext such as a file header reveals it, and a key file reused one keystream for every file. SEP2 keeps the keyed-stream-cipher idea but uses real primitives.

- **Suites** (all share one container): `1` ChaCha20-Poly1305 (default, RFC 8439), `2` HMAC-SHA256 counter-mode keystream XORed with the data plus an HMAC tag (encrypt-then-MAC), `3` AES-256-GCM.
- **Key schedule:** `master = PBKDF2-HMAC-SHA256(len(pw)||pw||len(key)||key, salt, 600000, 32)`; the cipher keys are `HMAC-SHA256(master, "SEP2 enc"||suite||1)` (and `"SEP2 mac"` for suite 2). A password, a key file, or both may be used; the header records which are needed.
- **Container:** a 36-byte header (`SEP2`, version, suite, flags, KDF id, iterations, 16-byte salt, 7-byte nonce prefix, chunk size) followed by 64 KiB chunks, each `ciphertext || 16-byte tag`. The header is the associated data of every chunk. The chunk nonce is `prefix || index || final-flag`, so reordering, dropping or truncating chunks is detected.
- **Plaintext:** `[extension length][extension][file bytes]`, gzip-compressed, and encrypted along with the data.
- **Web API** (`sep2-crypto.js`): `encryptSEP2(bytes, ext, { password, keyBytes }, { suite })`, `decryptSEP2(bytes, { password, keyBytes })` returning `{ data, ext, suite }`, `isSEP2(bytes)`, `SUITE`. In the apps the key file is the same 1024-byte `.sep` file as before.
- **Not hidden:** file size, the suite, the iteration count and whether a password or key file is needed are visible in the header. A weak password is still weak.

The full byte-level specification and a C++ implementation are in the SEP Encryptor repository (`docs/SEP2.md`, `src/sep2.cpp`). The JavaScript and C++ versions are tested against each other in both directions, and the ChaCha20-Poly1305 code against the RFC 8439 test vector and OpenSSL.
