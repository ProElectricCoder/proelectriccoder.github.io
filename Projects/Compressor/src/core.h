// Everything that does not need a window: file type detection, codec probing,
// FFmpeg argument building and the compression jobs themselves.
#pragma once

#include <QString>
#include <QStringList>
#include <atomic>

namespace core {

enum class Kind { Video, Audio, Image, Other, Zstd };   // Zstd = a .zst file we can unpack
enum class Preset { Smallest, Balanced, Fastest };
enum class VideoCodec { Auto, H264, Hevc, Av1 };
enum class AudioFormat { Auto, Opus, Aac, Mp3, Flac };
enum class ImageFormat { Auto, Avif, WebP, Jpeg };

struct Options {
    Preset preset = Preset::Balanced;
    VideoCodec video = VideoCodec::Auto;
    AudioFormat audio = AudioFormat::Auto;
    ImageFormat image = ImageFormat::Auto;
};

struct Tools {
    QString ffmpeg;                 // empty = not installed
    QString ffprobe;
    QStringList encoders;           // encoders this ffmpeg build has
    QStringList nvenc;              // NVENC encoders that passed a real test encode
    bool ready() const { return !ffmpeg.isEmpty() && !ffprobe.isEmpty(); }
};

struct MediaInfo {
    bool ok = false;
    QString videoCodec, audioCodec, pixelFormat;
    QStringList subtitleCodecs;
    QString describe() const;       // "h264 / aac"
};

struct Result {
    bool ok = false;
    bool skipped = false;           // output was not smaller, so it was thrown away
    QString output, message;
    qint64 before = 0, after = 0;
};

Kind detectKind(const QString &path);
QString kindName(Kind kind);
MediaInfo probe(const QString &path, const Tools &tools);
QString pickVideoEncoder(const Options &options, const Tools &tools);
QString outputExtension(Kind kind, const MediaInfo &info, const Options &options);
QStringList ffmpegArgs(const QString &input, const QString &output, Kind kind,
                       const MediaInfo &info, const Options &options, const Tools &tools);
// A path that does not exist yet, next to the input. Originals are never overwritten.
QString freePath(const QString &directory, const QString &base, const QString &extension);
Result compress(const QString &input, Kind kind, const MediaInfo &info,
                const Options &options, const Tools &tools, const std::atomic<bool> &cancel);

}
