// Core tests. The FFmpeg part runs when ffmpeg.exe can be found.
#include "core.h"
#include "cubic_gradient.h"
#include "ffmpeg.h"

#include <cstdio>
#include <filesystem>
#include <fstream>
#include <iterator>

namespace fs = std::filesystem;

static int failures = 0;
#define CHECK(x) do { if (!(x)) { std::printf("FAIL line %d: %s\n", __LINE__, #x); ++failures; } } while (0)

static std::string read(const fs::path &p)
{
    std::ifstream f(p, std::ios::binary);
    return {std::istreambuf_iterator<char>(f), std::istreambuf_iterator<char>()};
}

static void write(const fs::path &p, const std::string &data) { std::ofstream(p, std::ios::binary) << data; }

static int count(const fs::path &dir)
{
    int n = 0;
    for (const auto &e : fs::directory_iterator(dir)) n += e.is_regular_file();
    return n;
}

int main()
{
    // Non-ASCII and spaces on purpose.
    const fs::path dir = fs::temp_directory_path() / L"compressor test \u00e9\u0639";
    fs::remove_all(dir);
    fs::create_directories(dir);
    const auto path = [&](const wchar_t *name) { return (dir / name).wstring(); };
    std::atomic<bool> cancel{false};
    core::Options o;
    core::Tools t;

    const auto stops = cubic::gradient({0, 0, 0}, {200, 100, 50}, 4, 2.0);
    CHECK(stops.size() == 5 && stops[2].color.r == 50 && stops[4].color.b == 50);

    CHECK(core::detectKind(L"a.MP4") == core::Kind::Video);
    CHECK(core::detectKind(L"a.flac") == core::Kind::Audio);
    CHECK(core::detectKind(L"a.gif") == core::Kind::Other);
    write(dir / L"code.ts", "const a = 1;\n");
    CHECK(core::detectKind(path(L"code.ts")) == core::Kind::Other);
    write(dir / L"noext", "\x89PNG\r\n\x1a\n0000");
    CHECK(core::detectKind(path(L"noext")) == core::Kind::Image);

    const core::MediaInfo parsed = core::parseProbe(
        "stream|codec_name=h264|codec_type=video|width=1920|height=1080|pix_fmt=yuv420p|bit_rate=N/A|disposition:attached_pic=0\r\n"
        "stream|codec_name=aac|codec_type=audio|bit_rate=128000|disposition:attached_pic=0\r\n"
        "stream|codec_name=mov_text|codec_type=subtitle|disposition:attached_pic=0\r\n"
        "format|duration=2.500000|bit_rate=4128000\r\n");
    CHECK(parsed.ok && parsed.describe() == "h264 1920x1080 4000k / aac 128k" && parsed.seconds == 2.5 && parsed.subtitleCodecs.size() == 1);

    // The source's bitrate is the default, and it can be scaled, replaced or switched off.
    core::Options rate;
    CHECK(core::targetVideoKbps(parsed, rate) == 4000);
    rate.videoPercent = 50;
    CHECK(core::targetVideoKbps(parsed, rate) == 2000);
    rate.videoKbps = 0;
    CHECK(core::targetVideoKbps(parsed, rate) == 0);
    rate.videoKbps = 900;
    CHECK(core::targetVideoKbps(parsed, rate) == 900);
    CHECK((core::splitArgs(L"-vf \"crop=10:10, hflip\"  -an") == std::vector<std::wstring>{L"-vf", L"crop=10:10, hflip", L"-an"}));

    // Lossless round trip, including the "never overwrite" rule.
    std::string text;
    for (int i = 0; i < 200000; ++i) text += "hello compressor\n";
    write(dir / L"notes.txt", text);
    const core::Result packed = core::compress(path(L"notes.txt"), core::Kind::Other, {}, o, t, cancel);
    CHECK(packed.ok && !packed.skipped && packed.after < packed.before);
    CHECK(core::fileName(packed.output) == L"notes.txt.zst");
    const core::Result unpacked = core::compress(packed.output, core::Kind::Packed, {}, o, t, cancel);
    CHECK(unpacked.ok && core::fileName(unpacked.output) == L"notes (2).txt");
    CHECK(read(unpacked.output) == text);
    CHECK(read(dir / L"notes.txt") == text);

    // A cut-off archive is reported and leaves nothing behind.
    write(dir / L"broken.txt.zst", read(packed.output).substr(0, 20));
    const int before = count(dir);
    CHECK(!core::compress(path(L"broken.txt.zst"), core::Kind::Packed, {}, o, t, cancel).ok);
    CHECK(count(dir) == before);

    // xz round trip.
    o.file = core::FileFormat::Xz;
    write(dir / L"data.csv", text);
    const core::Result xz = core::compress(path(L"data.csv"), core::Kind::Other, {}, o, t, cancel);
    CHECK(xz.ok && core::fileName(xz.output) == L"data.csv.xz" && xz.after < xz.before);
    CHECK(core::detectKind(xz.output) == core::Kind::Packed);
    const core::Result back = core::compress(xz.output, core::Kind::Packed, {}, o, t, cancel);
    CHECK(back.ok && read(back.output) == text);
    write(dir / L"cut.txt.xz", read(xz.output).substr(0, 40));
    CHECK(!core::compress(path(L"cut.txt.xz"), core::Kind::Packed, {}, o, t, cancel).ok);
    o.file = core::FileFormat::Auto;

    // Output that is not smaller is thrown away.
    write(dir / L"tiny.bin", "x");
    CHECK(core::compress(path(L"tiny.bin"), core::Kind::Other, {}, o, t, cancel).skipped);

    // NVENC is used only for Fastest, and only when it passed its test.
    t.encoders = {"libsvtav1"};
    t.nvenc = {"h264_nvenc", "hevc_nvenc"};
    CHECK(core::pickVideoEncoder(o, t) == "libx265");
    o.preset = core::Preset::Fastest;
    CHECK(core::pickVideoEncoder(o, t) == "hevc_nvenc");
    o.video = core::VideoCodec::Av1;
    CHECK(core::pickVideoEncoder(o, t) == "libsvtav1");

    t = ffmpeg::locate();
    if (!t.ready()) {
        std::printf("FFmpeg not found, skipping media tests\n");
    } else {
        ffmpeg::inspect(t);
        const auto make = [&](std::vector<std::wstring> args, const wchar_t *name) {
            args.insert(args.begin(), {L"-hide_banner", L"-loglevel", L"error", L"-y"});
            args.push_back(path(name));
            CHECK(core::runProcess(t.ffmpeg, args, cancel, {}, 60000));
            return path(name);
        };
        const std::wstring files[] = {
            make({L"-f", L"lavfi", L"-i", L"testsrc=size=640x360:duration=2", L"-f", L"lavfi", L"-i", L"sine=duration=2",
                  L"-c:v", L"mpeg4", L"-q:v", L"1", L"-c:a", L"aac"}, L"my clip.mp4"),
            make({L"-f", L"lavfi", L"-i", L"sine=duration=5"}, L"tone.wav"),
            make({L"-f", L"lavfi", L"-i", L"testsrc=size=800x600", L"-frames:v", L"1"}, L"photo.bmp"),
        };
        // Every codec and format choice has to produce a file.
        const auto every = [&](const std::wstring &file, int count, auto set) {
            const core::MediaInfo info = core::probe(file, t);
            for (int i = 1; i < count; ++i) {
                core::Options opt;
                opt.preset = core::Preset::Fastest;
                set(opt, i);
                const core::Result r = core::compress(file, core::detectKind(file), info, opt, t, cancel);
                if (!r.ok) std::printf("choice %d of %s: %s\n", i, core::narrow(core::fileName(file)).c_str(),
                                       core::narrow(r.message).c_str());
                CHECK(r.ok);
            }
        };
        every(files[0], 6, [](core::Options &o, int i) { o.video = core::VideoCodec(i); });
        every(files[1], 7, [](core::Options &o, int i) { o.audio = core::AudioFormat(i); });
        every(files[2], 6, [](core::Options &o, int i) { o.image = core::ImageFormat(i); });

        // Developer settings, in quality mode and with everything changed at once.
        core::Options dev;
        dev.videoKbps = 0; dev.crf = 30; dev.speed = 1; dev.height = 180; dev.fps = 15;
        dev.audio = core::AudioFormat::Aac; dev.audioKbps = 96; dev.channels = 1; dev.extraArgs = L"-metadata title=\"a b\"";
        const core::Result custom = core::compress(files[0], core::Kind::Video, core::probe(files[0], t), dev, t, cancel);
        CHECK(custom.ok && !custom.skipped);
        const core::MediaInfo made = core::probe(custom.output, t);
        CHECK(made.height == 180 && made.audioCodec == "aac");

        for (auto preset : {core::Preset::Smallest, core::Preset::Balanced, core::Preset::Fastest}) {
            core::Options opt;
            opt.preset = preset;
            for (const auto &file : files) {
                const core::MediaInfo info = core::probe(file, t);
                CHECK(info.ok);
                double reached = 0;
                const core::Result r = core::compress(file, core::detectKind(file), info, opt, t, cancel,
                                                      [&](double f) { reached = f; });
                std::printf("preset %d %s: %llu -> %llu (%s, progress %.0f%%)\n", int(preset),
                            core::narrow(core::fileName(file)).c_str(), static_cast<unsigned long long>(r.before),
                            static_cast<unsigned long long>(r.after), core::narrow(r.message).c_str(), reached * 100);
                CHECK(r.ok);
            }
        }
    }
    fs::remove_all(dir);
    std::printf(failures ? "%d FAILED\n" : "all passed\n", failures);
    return failures;
}
