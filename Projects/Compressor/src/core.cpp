#include "core.h"

#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QProcess>
#include <zstd.h>

#include <memory>
#include <vector>

namespace core {
namespace {

QByteArray head(const QString &path, qint64 bytes)
{
    QFile file(path);
    return file.open(QIODevice::ReadOnly) ? file.read(bytes) : QByteArray();
}

// Files without a telling extension are recognised by their first bytes.
Kind sniff(const QByteArray &h)
{
    if (h.startsWith("\x28\xB5\x2F\xFD")) return Kind::Zstd;
    if (h.startsWith("\xFF\xD8\xFF") || h.startsWith("\x89PNG\r\n")) return Kind::Image;
    if (h.startsWith("\x1A\x45\xDF\xA3")) return Kind::Video;                       // Matroska / WebM
    if (h.startsWith("fLaC") || h.startsWith("OggS") || h.startsWith("ID3")) return Kind::Audio;
    if (h.startsWith("RIFF") && h.mid(8, 4) == "WAVE") return Kind::Audio;
    if (h.startsWith("RIFF") && h.mid(8, 4) == "AVI ") return Kind::Video;
    if (h.mid(4, 4) == "ftyp") {
        const QByteArray brand = h.mid(8, 4);
        if (brand == "avif" || brand == "heic" || brand == "heix" || brand == "mif1") return Kind::Image;
        if (brand == "M4A ") return Kind::Audio;
        return Kind::Video;
    }
    return Kind::Other;
}

bool lossless(const QString &audioCodec)
{
    return audioCodec == "flac" || audioCodec == "alac" || audioCodec.startsWith("pcm_");
}

AudioFormat resolveAudio(const MediaInfo &info, const Options &o)
{
    if (o.audio != AudioFormat::Auto) return o.audio;
    // Balanced keeps lossless sources lossless; the other presets favour size or speed.
    if (o.preset == Preset::Balanced && lossless(info.audioCodec)) return AudioFormat::Flac;
    return o.preset == Preset::Fastest ? AudioFormat::Aac : AudioFormat::Opus;
}

ImageFormat resolveImage(const MediaInfo &info, const Options &o)
{
    const QString &p = info.pixelFormat;
    const bool alpha = p.startsWith("rgba") || p.startsWith("bgra") || p.startsWith("argb")
                    || p.startsWith("abgr") || p.startsWith("ya") || p.startsWith("gbrap") || p == "pal8";
    ImageFormat f = o.image;
    if (f == ImageFormat::Auto)
        f = o.preset == Preset::Smallest ? ImageFormat::Avif : ImageFormat::WebP;
    // Keep transparency: our AVIF and JPEG paths would drop it.
    if (alpha && f != ImageFormat::WebP) f = ImageFormat::WebP;
    return f;
}

bool runFfmpeg(const QString &program, const QStringList &args, const std::atomic<bool> &cancel, QString &error)
{
    QProcess process;
    process.setProcessChannelMode(QProcess::MergedChannels);
    process.start(program, args);
    if (!process.waitForStarted()) { error = process.errorString(); return false; }
    QByteArray log;
    while (!process.waitForFinished(200)) {
        log = (log + process.readAll()).right(4000);
        if (cancel) {
            process.kill();
            process.waitForFinished();
            error = "Cancelled";
            return false;
        }
        if (process.state() == QProcess::NotRunning) break;
    }
    log = (log + process.readAll()).right(4000);
    if (process.exitStatus() == QProcess::NormalExit && process.exitCode() == 0) return true;
    const QStringList lines = QString::fromUtf8(log).trimmed().split('\n');
    error = lines.isEmpty() ? QStringLiteral("FFmpeg failed") : lines.last().trimmed();
    return false;
}

// Streaming zstd in both directions, so file size is not limited by memory.
bool zstdFile(const QString &input, const QString &output, bool decompress, Preset preset,
              const std::atomic<bool> &cancel, QString &error)
{
    QFile in(input), out(output);
    if (!in.open(QIODevice::ReadOnly)) { error = in.errorString(); return false; }
    if (!out.open(QIODevice::WriteOnly)) { error = out.errorString(); return false; }

    std::unique_ptr<ZSTD_CCtx, decltype(&ZSTD_freeCCtx)> c(ZSTD_createCCtx(), &ZSTD_freeCCtx);
    std::unique_ptr<ZSTD_DCtx, decltype(&ZSTD_freeDCtx)> d(ZSTD_createDCtx(), &ZSTD_freeDCtx);
    if (!decompress) {
        const int level = preset == Preset::Smallest ? 19 : preset == Preset::Balanced ? 9 : 1;
        ZSTD_CCtx_setParameter(c.get(), ZSTD_c_compressionLevel, level);
        ZSTD_CCtx_setParameter(c.get(), ZSTD_c_checksumFlag, 1);
        ZSTD_CCtx_setParameter(c.get(), ZSTD_c_nbWorkers, 4);   // ignored by single-threaded builds
    }

    std::vector<char> inBuf(1 << 20), outBuf(1 << 20);
    size_t pending = 0;   // non-zero after decompression means the file was cut short
    for (;;) {
        if (cancel) { error = "Cancelled"; return false; }
        const qint64 got = in.read(inBuf.data(), qint64(inBuf.size()));
        if (got < 0) { error = in.errorString(); return false; }
        const bool last = got == 0;
        ZSTD_inBuffer src{inBuf.data(), size_t(got), 0};
        bool more = true;
        while (more) {
            ZSTD_outBuffer dst{outBuf.data(), outBuf.size(), 0};
            size_t r;
            if (decompress) {
                if (last) break;
                r = ZSTD_decompressStream(d.get(), &dst, &src);
                if (!ZSTD_isError(r)) pending = r;
                more = src.pos < src.size || dst.pos == dst.size;
            } else {
                r = ZSTD_compressStream2(c.get(), &dst, &src, last ? ZSTD_e_end : ZSTD_e_continue);
                more = last ? r != 0 : src.pos < src.size;
            }
            if (ZSTD_isError(r)) { error = ZSTD_getErrorName(r); return false; }
            if (out.write(outBuf.data(), qint64(dst.pos)) != qint64(dst.pos)) { error = out.errorString(); return false; }
        }
        if (last) break;
    }
    if (decompress && pending != 0) { error = "The .zst file is incomplete"; return false; }
    if (!out.flush()) { error = out.errorString(); return false; }
    return true;
}

}

QString MediaInfo::describe() const
{
    QStringList parts;
    if (!videoCodec.isEmpty()) parts << videoCodec;
    if (!audioCodec.isEmpty()) parts << audioCodec;
    return parts.join(" / ");
}

Kind detectKind(const QString &path)
{
    static const QStringList video{"mp4", "mkv", "mov", "avi", "webm", "wmv", "flv", "m4v", "mpg", "mpeg", "m2ts", "mts", "3gp"};
    static const QStringList audio{"mp3", "wav", "flac", "aac", "m4a", "ogg", "opus", "wma", "aiff", "aif"};
    // GIF is left out on purpose: converting it like a still picture would lose the animation.
    static const QStringList image{"jpg", "jpeg", "png", "bmp", "tif", "tiff", "webp", "avif"};
    const QString ext = QFileInfo(path).suffix().toLower();
    if (ext == "zst") return Kind::Zstd;
    if (video.contains(ext)) return Kind::Video;
    if (audio.contains(ext)) return Kind::Audio;
    if (image.contains(ext)) return Kind::Image;
    if (ext == "ts") {   // MPEG transport stream or TypeScript source
        const QByteArray h = head(path, 377);
        return h.size() > 376 && h[0] == 'G' && h[188] == 'G' && h[376] == 'G' ? Kind::Video : Kind::Other;
    }
    return ext.isEmpty() ? sniff(head(path, 16)) : Kind::Other;
}

QString kindName(Kind kind)
{
    switch (kind) {
    case Kind::Video: return "Video";
    case Kind::Audio: return "Audio";
    case Kind::Image: return "Image";
    case Kind::Zstd: return "Unpack";
    default: return "File";
    }
}

MediaInfo probe(const QString &path, const Tools &tools)
{
    MediaInfo info;
    if (!tools.ready()) return info;
    QProcess process;
    process.start(tools.ffprobe, {"-v", "error", "-protocol_whitelist", "file", "-print_format", "json",
                                  "-show_streams", QFileInfo(path).absoluteFilePath()});
    if (!process.waitForFinished(30000) || process.exitCode() != 0) return info;
    const QJsonArray streams = QJsonDocument::fromJson(process.readAllStandardOutput()).object()["streams"].toArray();
    for (const QJsonValue &value : streams) {
        const QJsonObject s = value.toObject();
        const QString type = s["codec_type"].toString(), codec = s["codec_name"].toString();
        if (type == "video" && !s["disposition"].toObject()["attached_pic"].toInt() && info.videoCodec.isEmpty()) {
            info.videoCodec = codec;
            info.pixelFormat = s["pix_fmt"].toString();
        } else if (type == "audio" && info.audioCodec.isEmpty()) {
            info.audioCodec = codec;
        } else if (type == "subtitle") {
            info.subtitleCodecs << codec;
        }
    }
    info.ok = !info.videoCodec.isEmpty() || !info.audioCodec.isEmpty();
    return info;
}

QString pickVideoEncoder(const Options &o, const Tools &tools)
{
    VideoCodec codec = o.video;
    if (codec == VideoCodec::Auto)
        codec = o.preset == Preset::Smallest ? VideoCodec::Av1 : VideoCodec::Hevc;
    const QString nvenc = codec == VideoCodec::H264 ? "h264_nvenc" : codec == VideoCodec::Hevc ? "hevc_nvenc" : "av1_nvenc";
    // NVENC only for speed: at equal quality the CPU encoders give smaller files.
    if (o.preset == Preset::Fastest) {
        if (tools.nvenc.contains(nvenc)) return nvenc;
        if (o.video == VideoCodec::Auto) return tools.nvenc.contains("h264_nvenc") ? "h264_nvenc" : "libx264";
    }
    if (codec == VideoCodec::H264) return "libx264";
    if (codec == VideoCodec::Hevc) return "libx265";
    return tools.encoders.contains("libsvtav1") ? "libsvtav1" : "libaom-av1";
}

QString outputExtension(Kind kind, const MediaInfo &info, const Options &o)
{
    if (kind == Kind::Video) return "mkv";   // holds any codec and subtitle type
    if (kind == Kind::Audio) {
        switch (resolveAudio(info, o)) {
        case AudioFormat::Aac: return "m4a";
        case AudioFormat::Mp3: return "mp3";
        case AudioFormat::Flac: return "flac";
        default: return "opus";
        }
    }
    if (kind == Kind::Image) {
        switch (resolveImage(info, o)) {
        case ImageFormat::Avif: return "avif";
        case ImageFormat::Jpeg: return "jpg";
        default: return "webp";
        }
    }
    return "zst";
}

QStringList ffmpegArgs(const QString &input, const QString &output, Kind kind,
                       const MediaInfo &info, const Options &o, const Tools &tools)
{
    QStringList a{"-hide_banner", "-nostdin", "-loglevel", "error", "-y",
                  "-protocol_whitelist", "file", "-i", input};
    const bool small = o.preset == Preset::Smallest, fast = o.preset == Preset::Fastest;

    if (kind == Kind::Video) {
        const QString enc = pickVideoEncoder(o, tools);
        a << "-map" << "0:V:0" << "-map" << "0:a?" << "-map" << "0:s?" << "-map" << "0:t?"
          << "-c:a" << "copy" << "-c:s" << "copy" << "-c:t" << "copy" << "-c:v" << enc;
        // MP4 text subtitles cannot be copied into MKV.
        for (int i = 0; i < info.subtitleCodecs.size(); ++i)
            if (info.subtitleCodecs[i] == "mov_text") a << QString("-c:s:%1").arg(i) << "srt";
        if (enc.endsWith("_nvenc")) {
            a << "-preset" << "p4" << "-rc" << "vbr" << "-b:v" << "0"
              << "-cq" << (enc == "av1_nvenc" ? "32" : "28");
        } else if (enc == "libx264") {
            a << "-preset" << (small ? "slow" : fast ? "veryfast" : "medium") << "-crf" << (small ? "26" : "23");
        } else if (enc == "libx265") {
            a << "-preset" << (small ? "slow" : fast ? "veryfast" : "medium") << "-crf" << (small ? "28" : "26");
        } else if (enc == "libsvtav1") {
            a << "-preset" << (small ? "4" : fast ? "10" : "7") << "-crf" << (small ? "34" : "32");
        } else {
            a << "-cpu-used" << (small ? "4" : "6") << "-crf" << (small ? "34" : "32") << "-b:v" << "0";
        }
        if (enc.startsWith("h264") || enc == "libx264") a << "-pix_fmt" << "yuv420p";
    } else if (kind == Kind::Audio) {
        a << "-map" << "0:a:0" << "-map_metadata" << "0";
        switch (resolveAudio(info, o)) {
        case AudioFormat::Aac: a << "-c:a" << "aac" << "-b:a" << (small ? "96k" : "160k"); break;
        case AudioFormat::Mp3: a << "-c:a" << "libmp3lame" << "-q:a" << (small ? "6" : "3"); break;
        case AudioFormat::Flac: a << "-c:a" << "flac" << "-compression_level" << (fast ? "3" : "12"); break;
        default: a << "-c:a" << "libopus" << "-b:a" << (small ? "64k" : "128k"); break;
        }
    } else if (kind == Kind::Image) {
        a << "-map" << "0:v:0" << "-frames:v" << "1";
        switch (resolveImage(info, o)) {
        case ImageFormat::Avif:
            a << "-c:v" << "libaom-av1" << "-still-picture" << "1" << "-crf" << (small ? "32" : "26")
              << "-b:v" << "0" << "-cpu-used" << (small ? "4" : "6");
            break;
        case ImageFormat::Jpeg:
            a << "-c:v" << "mjpeg" << "-q:v" << (small ? "7" : "4");
            break;
        default:
            a << "-c:v" << "libwebp" << "-quality" << (small ? "70" : "82")
              << "-compression_level" << (small ? "6" : fast ? "1" : "4");
            break;
        }
    }
    return a << output;
}

QString freePath(const QString &directory, const QString &base, const QString &extension)
{
    const QDir dir(directory);
    const QString suffix = extension.isEmpty() ? QString() : "." + extension;
    QString path = dir.filePath(base + suffix);
    for (int n = 2; QFileInfo::exists(path); ++n)
        path = dir.filePath(QString("%1 (%2)%3").arg(base).arg(n).arg(suffix));
    return path;
}

Result compress(const QString &input, Kind kind, const MediaInfo &info,
                const Options &o, const Tools &tools, const std::atomic<bool> &cancel)
{
    Result r;
    const QFileInfo file(input);
    r.before = file.size();
    const bool media = kind == Kind::Video || kind == Kind::Audio || kind == Kind::Image;
    if (media && !tools.ready()) { r.message = "Needs FFmpeg"; return r; }
    // A media extension on a file ffprobe cannot read: keep it byte for byte instead.
    if (media && (!info.ok || (kind == Kind::Audio ? info.audioCodec : info.videoCodec).isEmpty()))
        kind = Kind::Other;

    QString base, ext;
    if (kind == Kind::Zstd) {   // "report.txt.zst" unpacks to "report.txt"
        const QFileInfo inner(file.completeBaseName());
        base = inner.completeBaseName().isEmpty() ? inner.fileName() : inner.completeBaseName();
        ext = inner.completeBaseName().isEmpty() ? QString() : inner.suffix();
    } else if (kind == Kind::Other) {
        base = file.fileName();
        ext = "zst";
    } else {
        base = file.completeBaseName() + " (compressed)";
        ext = outputExtension(kind, info, o);
    }

    // Work in a ".part" file so a failure or cancel never leaves a half-written result.
    const QString part = freePath(file.absolutePath(), base + ".part", ext);
    QString error;
    const bool ok = (kind == Kind::Other || kind == Kind::Zstd)
        ? zstdFile(input, part, kind == Kind::Zstd, o.preset, cancel, error)
        : runFfmpeg(tools.ffmpeg, ffmpegArgs(file.absoluteFilePath(), part, kind, info, o, tools), cancel, error);
    if (!ok) {
        QFile::remove(part);
        r.message = error;
        return r;
    }

    r.after = QFileInfo(part).size();
    if (kind != Kind::Zstd && r.after >= r.before) {
        QFile::remove(part);
        r.ok = r.skipped = true;
        r.message = "Already well compressed, original kept";
        return r;
    }
    r.output = freePath(file.absolutePath(), base, ext);
    if (!QFile::rename(part, r.output)) {
        QFile::remove(part);
        r.message = "Could not save the output file";
        return r;
    }
    r.ok = true;
    r.message = "Done";
    return r;
}

}
