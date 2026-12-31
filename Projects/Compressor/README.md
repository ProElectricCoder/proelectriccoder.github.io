# Compressor (working name)

A Windows app that compresses a whole mix of files at once. Written in C++ with Qt 6.

| Files | What happens | Output |
|---|---|---|
| Video | Re-encoded (H.264, HEVC or AV1), audio and subtitles copied | `name (compressed).mkv` |
| Audio | Opus, AAC, MP3 or FLAC | `name (compressed).opus` etc. |
| Images | AVIF, WebP or JPEG | `name (compressed).webp` etc. |
| Everything else | zstd, lossless | `name.ext.zst` |
| `.zst` files | Unpacked | `name.ext` |

- Originals are never changed or overwritten.
- A result that is not smaller than the original is thrown away.
- NVENC is used by the Fastest preset when a test encode shows the graphics card supports it.
- FFmpeg is looked for next to the app and on PATH. If missing, the app offers to download
  [BtbN's build](https://github.com/BtbN/FFmpeg-Builds) and checks its SHA-256.

## Get it

GitHub → Actions → **Compressor (Windows)** → latest run → download the `Compressor-windows` artifact,
unzip and run `Compressor.exe`.

## Build

```
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release
ctest --test-dir build -C Release
```

## Not done yet

- Image metadata (EXIF) is not kept, so check that phone photos still come out the right way up.
- Folders are compressed file by file, not into one archive.
- HDR video is not handled specially.
- Animated GIF is only compressed losslessly; an animated `.png` or `.webp` is treated as a still image.
