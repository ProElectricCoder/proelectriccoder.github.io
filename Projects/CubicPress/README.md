# CubicPress

A Windows app that compresses a whole mix of files at once. One `CubicPress.exe`, both a window and a command line.
C++17, plain Win32 and GDI+, with the CubicGradient look.

| Files | What happens | Output |
|---|---|---|
| Video | Re-encoded (H.264, H.265, AV1, VP9 or H.266), audio and subtitles copied | `name (compressed).mkv` |
| Audio | Opus, AAC, MP3, FLAC, Vorbis or AC-3 | `name (compressed).opus` etc. |
| Images | AVIF, WebP, JPEG, JPEG XL or PNG | `name (compressed).webp` etc. |
| Everything else | zstd or xz (LZMA2), lossless | `name.ext.zst` / `.xz` |
| `.zst` and `.xz` files | Unpacked | `name.ext` |

- Originals are never changed or overwritten.
- A result that is not smaller than the original is thrown away.
- NVENC is used by the Fastest preset when a test encode shows the graphics card supports it.
- FFmpeg is looked for next to the app, in `%LOCALAPPDATA%\CubicPress\ffmpeg` and on PATH. If missing, the app
  offers to download [BtbN's build](https://github.com/BtbN/FFmpeg-Builds) and checks its SHA-256.

## Get it

GitHub → Actions → **CubicPress (Windows)** → latest run → download the `CubicPress` artifact and unzip it.

## Command line

```
CubicPress [options] <files or folders...>
CubicPress -p smallest "D:\Videos"
CubicPress --image webp -o D:\small photo.png notes.txt
CubicPress --info D:\Music
CubicPress --download-ffmpeg
CubicPress --help
```

It is one windowed exe, so an interactive `cmd` prompt does not wait for it: use `start /wait CubicPress ...`.
Batch files wait by themselves, and in PowerShell add `| Out-Host`.

## Build

```
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release
ctest --test-dir build -C Release
```

MSVC or mingw-w64 (cross-compiling from Linux works with a toolchain file). zstd and xz are fetched and linked statically.

## Reusing CubicGradient

`src/cubic_gradient.h` is a header-only C++ version of `cubicGradient()` with no dependencies.

## Not done yet

- Image metadata (EXIF) is not kept, so check that phone photos still come out the right way up.
- Folders are compressed file by file, not into one archive.
- HDR video is not handled specially.
- Animated GIF is only compressed losslessly; an animated `.png` or `.webp` is treated as a still image.
