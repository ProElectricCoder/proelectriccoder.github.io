// Core tests. The FFmpeg part runs only when ffmpeg and ffprobe are on PATH.
#include "core.h"

#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QProcess>
#include <QStandardPaths>
#include <QTemporaryDir>
#include <cstdio>

static int failures = 0;
#define CHECK(x) do { if (!(x)) { std::printf("FAIL line %d: %s\n", __LINE__, #x); ++failures; } } while (0)

static QByteArray read(const QString &path)
{
    QFile f(path);
    return f.open(QIODevice::ReadOnly) ? f.readAll() : QByteArray();
}

static void write(const QString &path, const QByteArray &data)
{
    QFile f(path);
    if (f.open(QIODevice::WriteOnly)) f.write(data);
}

int main(int argc, char **argv)
{
    QCoreApplication app(argc, argv);
    QTemporaryDir tmp;
    const QDir dir(tmp.path());
    std::atomic<bool> cancel{false};
    core::Options o;
    core::Tools t;

    CHECK(core::detectKind("a.MP4") == core::Kind::Video);
    CHECK(core::detectKind("a.flac") == core::Kind::Audio);
    CHECK(core::detectKind("a.gif") == core::Kind::Other);
    write(dir.filePath("code.ts"), "const a = 1;\n");
    CHECK(core::detectKind(dir.filePath("code.ts")) == core::Kind::Other);
    write(dir.filePath("noext"), "\x89PNG\r\n\x1a\n0000");
    CHECK(core::detectKind(dir.filePath("noext")) == core::Kind::Image);

    // Lossless round trip, including the "never overwrite" rule.
    const QByteArray text = QByteArray("hello compressor\n").repeated(200000);
    write(dir.filePath("notes.txt"), text);
    core::Result packed = core::compress(dir.filePath("notes.txt"), core::Kind::Other, {}, o, t, cancel);
    CHECK(packed.ok && !packed.skipped && packed.after < packed.before);
    CHECK(packed.output.endsWith("notes.txt.zst"));
    core::Result unpacked = core::compress(packed.output, core::Kind::Zstd, {}, o, t, cancel);
    CHECK(unpacked.ok && unpacked.output.endsWith("notes (2).txt"));
    CHECK(read(unpacked.output) == text);
    CHECK(read(dir.filePath("notes.txt")) == text);

    // A cut-off archive is reported and leaves nothing behind.
    write(dir.filePath("broken.txt.zst"), read(packed.output).left(20));
    const int filesBefore = dir.entryList(QDir::Files).size();
    CHECK(!core::compress(dir.filePath("broken.txt.zst"), core::Kind::Zstd, {}, o, t, cancel).ok);
    CHECK(dir.entryList(QDir::Files).size() == filesBefore);

    // Output that is not smaller is thrown away.
    write(dir.filePath("tiny.bin"), "x");
    CHECK(core::compress(dir.filePath("tiny.bin"), core::Kind::Other, {}, o, t, cancel).skipped);

    // NVENC is used only for Fastest, and only when it passed its test.
    t.encoders = QStringList{"libsvtav1"};
    t.nvenc = QStringList{"h264_nvenc", "hevc_nvenc"};
    CHECK(core::pickVideoEncoder(o, t) == "libx265");
    o.preset = core::Preset::Fastest;
    CHECK(core::pickVideoEncoder(o, t) == "hevc_nvenc");
    o.video = core::VideoCodec::Av1;
    CHECK(core::pickVideoEncoder(o, t) == "libsvtav1");

    t = {};
    t.ffmpeg = QStandardPaths::findExecutable("ffmpeg");
    t.ffprobe = QStandardPaths::findExecutable("ffprobe");
    if (!t.ready()) {
        std::printf("FFmpeg not found, skipping media tests\n");
        return failures;
    }
    QProcess list;
    list.start(t.ffmpeg, {"-hide_banner", "-encoders"});
    list.waitForFinished();
    const QByteArray encoders = list.readAllStandardOutput();
    for (const char *name : {"libx264", "libx265", "libsvtav1", "libaom-av1", "libopus", "libwebp", "libmp3lame"})
        if (encoders.contains(name)) t.encoders << name;

    const auto make = [&](const QStringList &args, const QString &name) {
        QProcess p;
        p.start(t.ffmpeg, QStringList{"-hide_banner", "-loglevel", "error", "-y"} + args << dir.filePath(name));
        p.waitForFinished(60000);
        return dir.filePath(name);
    };
    const QString clip = make({"-f", "lavfi", "-i", "testsrc=size=640x360:duration=2", "-f", "lavfi", "-i",
                               "sine=duration=2", "-c:v", "mpeg4", "-q:v", "1", "-c:a", "aac"}, "clip.mp4");
    const QString tone = make({"-f", "lavfi", "-i", "sine=duration=5"}, "tone.wav");
    const QString photo = make({"-f", "lavfi", "-i", "testsrc=size=800x600", "-frames:v", "1"}, "photo.bmp");

    for (auto preset : {core::Preset::Smallest, core::Preset::Balanced, core::Preset::Fastest}) {
        core::Options opt;
        opt.preset = preset;
        for (const QString &path : {clip, tone, photo}) {
            const core::Kind kind = core::detectKind(path);
            const core::MediaInfo info = core::probe(path, t);
            CHECK(info.ok);
            const core::Result r = core::compress(path, kind, info, opt, t, cancel);
            std::printf("preset %d %s: %lld -> %lld %s\n", int(preset), qPrintable(QFileInfo(path).fileName()),
                        static_cast<long long>(r.before), static_cast<long long>(r.after), qPrintable(r.message));
            CHECK(r.ok);
        }
    }
    return failures;
}
