// Everything without a window: file types, codec detection, FFmpeg arguments and the jobs.
#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace core {

enum class Kind { Video, Audio, Image, Other, Packed };   // Packed = a .zst or .xz file we can unpack
enum class Preset { Smallest, Balanced, Fastest };
enum class VideoCodec { Auto, H264, H265, Av1, Vp9, H266 };
enum class AudioFormat { Auto, Opus, Aac, Mp3, Flac, Vorbis, Ac3 };
enum class ImageFormat { Auto, Avif, WebP, Jpeg, Jxl, Png };
enum class FileFormat { Auto, Zstd, Xz };          // lossless, for everything that is not media

struct Options {
    Preset preset = Preset::Balanced;
    VideoCodec video = VideoCodec::Auto;
    AudioFormat audio = AudioFormat::Auto;
    ImageFormat image = ImageFormat::Auto;
    FileFormat file = FileFormat::Auto;
    std::wstring outputDir;                 // empty = next to the original
};

struct Tools {
    std::wstring ffmpeg, ffprobe;           // empty = not installed
    std::vector<std::string> encoders;      // encoders this FFmpeg build has
    std::vector<std::string> nvenc;         // NVENC encoders that passed a real test encode
    bool ready() const { return !ffmpeg.empty() && !ffprobe.empty(); }
    bool has(const std::string &encoder) const;
    bool hasNvenc(const std::string &encoder) const;
};

struct MediaInfo {
    bool ok = false;
    std::string videoCodec, audioCodec, pixelFormat;
    std::vector<std::string> subtitleCodecs;
    double seconds = 0;
    std::string describe() const;           // "h264 / aac"
};

struct Result {
    bool ok = false;
    bool skipped = false;                   // output was not smaller, so it was thrown away
    std::wstring output, message;
    std::uint64_t before = 0, after = 0;
};

using Progress = std::function<void(double)>;   // 0..1

std::wstring widen(const std::string &utf8);
std::string narrow(const std::wstring &text);
std::wstring fileName(const std::wstring &path);
std::wstring formatSize(std::uint64_t bytes);
std::uint64_t fileSize(const std::wstring &path);

// Files are returned as they are; folders are walked recursively. All paths come back absolute.
std::vector<std::wstring> expandPaths(const std::vector<std::wstring> &paths);

// Runs a program without a window. onLine gets every output line (stdout and stderr).
bool runProcess(const std::wstring &program, const std::vector<std::wstring> &args,
                const std::atomic<bool> &cancel, const std::function<void(const std::string &)> &onLine,
                unsigned timeoutMs = 0);

Kind detectKind(const std::wstring &path);
const wchar_t *kindName(Kind kind);
MediaInfo parseProbe(const std::string &compactOutput);
MediaInfo probe(const std::wstring &path, const Tools &tools);
std::string pickVideoEncoder(const Options &options, const Tools &tools);
std::wstring outputExtension(Kind kind, const MediaInfo &info, const Options &options);
std::vector<std::wstring> ffmpegArgs(const std::wstring &input, const std::wstring &output, Kind kind,
                                     const MediaInfo &info, const Options &options, const Tools &tools);
// A path that does not exist yet. Originals are never overwritten.
std::wstring freePath(const std::wstring &directory, const std::wstring &base, const std::wstring &extension);
Result compress(const std::wstring &input, Kind kind, const MediaInfo &info, const Options &options,
                const Tools &tools, const std::atomic<bool> &cancel, const Progress &progress = {});

}
