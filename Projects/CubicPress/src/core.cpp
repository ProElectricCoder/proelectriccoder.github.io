#include "core.h"

#include <windows.h>
#include <lzma.h>
#include <zstd.h>

#include <algorithm>
#include <cwchar>
#include <cstdlib>
#include <cwctype>
#include <filesystem>
#include <memory>
#include <sstream>

namespace fs = std::filesystem;

namespace core {

bool Tools::has(const std::string &e) const { return std::find(encoders.begin(), encoders.end(), e) != encoders.end(); }
bool Tools::hasNvenc(const std::string &e) const { return std::find(nvenc.begin(), nvenc.end(), e) != nvenc.end(); }

std::wstring widen(const std::string &s)
{
    if (s.empty()) return {};
    const int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0);
    std::wstring w(n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), &w[0], n);
    return w;
}

std::string narrow(const std::wstring &w)
{
    if (w.empty()) return {};
    const int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), int(w.size()), nullptr, 0, nullptr, nullptr);
    std::string s(n, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.data(), int(w.size()), &s[0], n, nullptr, nullptr);
    return s;
}

std::wstring fileName(const std::wstring &path) { return fs::path(path).filename().wstring(); }

std::wstring formatSize(std::uint64_t bytes)
{
    const wchar_t *units[] = { L"B", L"KB", L"MB", L"GB", L"TB" };
    double v = double(bytes);
    int u = 0;
    while (v >= 1024 && u < 4) { v /= 1024; ++u; }
    wchar_t buffer[32];
    swprintf(buffer, 32, u == 0 ? L"%.0f %ls" : L"%.1f %ls", v, units[u]);
    return buffer;
}

std::uint64_t fileSize(const std::wstring &path)
{
    std::error_code ec;
    const auto n = fs::file_size(fs::path(path), ec);
    return ec ? 0 : n;
}

std::vector<std::wstring> expandPaths(const std::vector<std::wstring> &paths)
{
    std::vector<std::wstring> files;
    for (const auto &p : paths) {
        std::error_code ec;
        const fs::path full = fs::absolute(fs::path(p), ec);
        if (ec) continue;
        if (fs::is_regular_file(full, ec)) { files.push_back(full.wstring()); continue; }
        if (!fs::is_directory(full, ec)) continue;
        fs::recursive_directory_iterator it(full, fs::directory_options::skip_permission_denied, ec), end;
        for (; !ec && it != end; it.increment(ec)) {
            std::error_code entry;
            if (!it->is_symlink(entry) && it->is_regular_file(entry)) files.push_back(it->path().wstring());
        }
    }
    return files;
}

// --- processes ---------------------------------------------------------------

namespace {

// The quoting rules of the Microsoft C runtime.
std::wstring quote(const std::wstring &arg)
{
    if (!arg.empty() && arg.find_first_of(L" \t\n\v\"") == std::wstring::npos) return arg;
    std::wstring out = L"\"";
    std::size_t slashes = 0;
    for (wchar_t c : arg) {
        if (c == L'\\') { ++slashes; continue; }
        out.append(c == L'"' ? slashes * 2 + 1 : slashes, L'\\');
        slashes = 0;
        out += c;
    }
    out.append(slashes * 2, L'\\');
    return out + L'"';
}

struct Handle {
    HANDLE h = nullptr;
    ~Handle() { close(); }
    void close() { if (h && h != INVALID_HANDLE_VALUE) CloseHandle(h); h = nullptr; }
};

}

bool runProcess(const std::wstring &program, const std::vector<std::wstring> &args,
                const std::atomic<bool> &cancel, const std::function<void(const std::string &)> &onLine,
                unsigned timeoutMs)
{
    SECURITY_ATTRIBUTES inherit{ sizeof(inherit), nullptr, TRUE };
    Handle read, write, nul, job, process, thread;
    if (!CreatePipe(&read.h, &write.h, &inherit, 0)) return false;
    SetHandleInformation(read.h, HANDLE_FLAG_INHERIT, 0);
    nul.h = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &inherit, OPEN_EXISTING, 0, nullptr);

    STARTUPINFOW si{};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdInput = nul.h;
    si.hStdOutput = si.hStdError = write.h;
    PROCESS_INFORMATION pi{};
    std::wstring line = quote(program);
    for (const auto &a : args) line += L' ' + quote(a);
    if (!CreateProcessW(program.c_str(), &line[0], nullptr, nullptr, TRUE,
                        CREATE_NO_WINDOW | CREATE_SUSPENDED, nullptr, nullptr, &si, &pi)) return false;
    process.h = pi.hProcess;
    thread.h = pi.hThread;
    // A job object so FFmpeg dies with us, even if the app is killed.
    job.h = CreateJobObjectW(nullptr, nullptr);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    SetInformationJobObject(job.h, JobObjectExtendedLimitInformation, &limits, sizeof(limits));
    AssignProcessToJobObject(job.h, process.h);
    ResumeThread(thread.h);
    write.close();

    std::string pending;
    const auto drain = [&] {
        DWORD available = 0;
        while (PeekNamedPipe(read.h, nullptr, 0, nullptr, &available, nullptr) && available) {
            char buffer[4096];
            DWORD got = 0;
            if (!ReadFile(read.h, buffer, std::min<DWORD>(available, sizeof(buffer)), &got, nullptr) || !got) break;
            pending.append(buffer, got);
            std::size_t nl;
            while ((nl = pending.find('\n')) != std::string::npos) {
                std::string one = pending.substr(0, nl);
                pending.erase(0, nl + 1);
                if (!one.empty() && one.back() == '\r') one.pop_back();
                if (onLine) onLine(one);
            }
        }
    };
    const ULONGLONG started = GetTickCount64();
    for (;;) {
        const bool exited = WaitForSingleObject(process.h, 30) == WAIT_OBJECT_0;
        drain();
        if (exited) break;
        if (cancel || (timeoutMs && GetTickCount64() - started > timeoutMs)) {
            TerminateProcess(process.h, 1);
            WaitForSingleObject(process.h, 5000);
            return false;
        }
    }
    if (!pending.empty() && onLine) onLine(pending);
    DWORD code = 1;
    GetExitCodeProcess(process.h, &code);
    return code == 0;
}

// --- detection ---------------------------------------------------------------

namespace {

std::string head(const std::wstring &path, DWORD bytes)
{
    Handle file;
    file.h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    if (file.h == INVALID_HANDLE_VALUE) return {};
    std::string data(bytes, '\0');
    DWORD got = 0;
    if (!ReadFile(file.h, &data[0], bytes, &got, nullptr)) return {};
    data.resize(got);
    return data;
}

bool starts(const std::string &h, const char *magic, std::size_t n, std::size_t at = 0)
{
    return h.size() >= at + n && h.compare(at, n, magic, n) == 0;
}

// Files without a telling extension are recognised by their first bytes.
Kind sniff(const std::string &h)
{
    if (starts(h, "\x28\xB5\x2F\xFD", 4)) return Kind::Packed;
    if (starts(h, "\xFD" "7zXZ", 5)) return Kind::Packed;
    if (starts(h, "\xFF\xD8\xFF", 3) || starts(h, "\x89PNG\r\n", 6)) return Kind::Image;
    if (starts(h, "\x1A\x45\xDF\xA3", 4)) return Kind::Video;                       // Matroska / WebM
    if (starts(h, "fLaC", 4) || starts(h, "OggS", 4) || starts(h, "ID3", 3)) return Kind::Audio;
    if (starts(h, "RIFF", 4) && starts(h, "WAVE", 4, 8)) return Kind::Audio;
    if (starts(h, "RIFF", 4) && starts(h, "AVI ", 4, 8)) return Kind::Video;
    if (starts(h, "ftyp", 4, 4) && h.size() >= 12) {
        const std::string brand = h.substr(8, 4);
        if (brand == "avif" || brand == "heic" || brand == "heix" || brand == "mif1") return Kind::Image;
        return brand == "M4A " ? Kind::Audio : Kind::Video;
    }
    return Kind::Other;
}

std::wstring lower(std::wstring s)
{
    for (auto &c : s) c = wchar_t(std::towlower(c));
    return s;
}

bool in(const std::wstring &ext, std::initializer_list<const wchar_t *> list)
{
    for (const wchar_t *item : list)
        if (ext == item) return true;
    return false;
}

}

Kind detectKind(const std::wstring &path)
{
    const std::wstring ext = lower(fs::path(path).extension().wstring());
    if (ext == L".zst" || ext == L".xz") return Kind::Packed;
    if (in(ext, {L".mp4", L".mkv", L".mov", L".avi", L".webm", L".wmv", L".flv", L".m4v", L".mpg", L".mpeg", L".m2ts", L".mts", L".3gp"}))
        return Kind::Video;
    if (in(ext, {L".mp3", L".wav", L".flac", L".aac", L".m4a", L".ogg", L".opus", L".wma", L".aiff", L".aif"}))
        return Kind::Audio;
    // GIF is left out on purpose: converting it like a still picture would lose the animation.
    if (in(ext, {L".jpg", L".jpeg", L".png", L".bmp", L".tif", L".tiff", L".webp", L".avif", L".jxl"}))
        return Kind::Image;
    if (ext == L".ts") {   // MPEG transport stream or TypeScript source
        const std::string h = head(path, 377);
        return h.size() > 376 && h[0] == 'G' && h[188] == 'G' && h[376] == 'G' ? Kind::Video : Kind::Other;
    }
    return ext.empty() ? sniff(head(path, 16)) : Kind::Other;
}

const wchar_t *kindName(Kind kind)
{
    switch (kind) {
    case Kind::Video: return L"Video";
    case Kind::Audio: return L"Audio";
    case Kind::Image: return L"Image";
    case Kind::Packed: return L"Unpack";
    default: return L"File";
    }
}

std::string MediaInfo::describe() const
{
    if (videoCodec.empty()) return audioCodec;
    return audioCodec.empty() ? videoCodec : videoCodec + " / " + audioCodec;
}

// Lines look like: stream|codec_name=h264|codec_type=video|pix_fmt=yuv420p|disposition:attached_pic=0
MediaInfo parseProbe(const std::string &text)
{
    MediaInfo info;
    std::istringstream lines(text);
    std::string line;
    while (std::getline(lines, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        std::istringstream fields(line);
        std::string section, field, codec, type, pixels, duration;
        bool picture = false;
        std::getline(fields, section, '|');
        while (std::getline(fields, field, '|')) {
            const std::size_t eq = field.find('=');
            if (eq == std::string::npos) continue;
            const std::string key = field.substr(0, eq), value = field.substr(eq + 1);
            if (key == "codec_name") codec = value;
            else if (key == "codec_type") type = value;
            else if (key == "pix_fmt") pixels = value;
            else if (key == "duration") duration = value;
            else if (key == "disposition:attached_pic") picture = value == "1";
        }
        if (section == "format") {
            std::istringstream number(duration);
            number.imbue(std::locale::classic());
            number >> info.seconds;
        } else if (type == "video" && !picture && info.videoCodec.empty()) {
            info.videoCodec = codec;
            info.pixelFormat = pixels;
        } else if (type == "audio" && info.audioCodec.empty()) {
            info.audioCodec = codec;
        } else if (type == "subtitle") {
            info.subtitleCodecs.push_back(codec);
        }
    }
    info.ok = !info.videoCodec.empty() || !info.audioCodec.empty();
    return info;
}

MediaInfo probe(const std::wstring &path, const Tools &tools)
{
    if (!tools.ready()) return {};
    std::string out;
    const std::atomic<bool> never{false};
    const bool ok = runProcess(tools.ffprobe,
        {L"-v", L"error", L"-protocol_whitelist", L"file", L"-show_entries",
         L"stream=codec_type,codec_name,pix_fmt:stream_disposition=attached_pic:format=duration",
         L"-of", L"compact", path},
        never, [&](const std::string &line) { out += line + "\n"; }, 30000);
    return ok ? parseProbe(out) : MediaInfo{};
}

// --- choosing codecs ---------------------------------------------------------

namespace {

bool lossless(const std::string &codec) { return codec == "flac" || codec == "alac" || codec.rfind("pcm_", 0) == 0; }

AudioFormat resolveAudio(const MediaInfo &info, const Options &o)
{
    if (o.audio != AudioFormat::Auto) return o.audio;
    // Balanced keeps lossless sources lossless; the other presets favour size or speed.
    if (o.preset == Preset::Balanced && lossless(info.audioCodec)) return AudioFormat::Flac;
    return o.preset == Preset::Fastest ? AudioFormat::Aac : AudioFormat::Opus;
}

ImageFormat resolveImage(const MediaInfo &info, const Options &o)
{
    const std::string &p = info.pixelFormat;
    const auto starts = [&](const char *s) { return p.rfind(s, 0) == 0; };
    const bool alpha = starts("rgba") || starts("bgra") || starts("argb") || starts("abgr")
                    || starts("ya") || starts("gbrap") || p == "pal8";
    ImageFormat f = o.image;
    if (f == ImageFormat::Auto)
        f = o.preset == Preset::Smallest ? ImageFormat::Avif : ImageFormat::WebP;
    // Keep transparency: our AVIF and JPEG paths would drop it.
    return alpha && (f == ImageFormat::Avif || f == ImageFormat::Jpeg) ? ImageFormat::WebP : f;
}

}

// xz (LZMA2) gets files smaller, zstd is many times faster.
static FileFormat resolveFile(const Options &o)
{
    if (o.file != FileFormat::Auto) return o.file;
    return o.preset == Preset::Smallest ? FileFormat::Xz : FileFormat::Zstd;
}

std::string pickVideoEncoder(const Options &o, const Tools &tools)
{
    VideoCodec codec = o.video;
    if (codec == VideoCodec::Auto)
        codec = o.preset == Preset::Smallest ? VideoCodec::Av1 : VideoCodec::H265;
    // NVENC has no VP9 or H.266 encoder.
    if (codec == VideoCodec::Vp9) return "libvpx-vp9";
    if (codec == VideoCodec::H266) return "libvvenc";
    const std::string hardware = codec == VideoCodec::H264 ? "h264_nvenc" : codec == VideoCodec::H265 ? "hevc_nvenc" : "av1_nvenc";
    // NVENC only for speed: at equal quality the CPU encoders give smaller files.
    if (o.preset == Preset::Fastest) {
        if (tools.hasNvenc(hardware)) return hardware;
        if (o.video == VideoCodec::Auto) return tools.hasNvenc("h264_nvenc") ? "h264_nvenc" : "libx264";
    }
    if (codec == VideoCodec::H264) return "libx264";
    if (codec == VideoCodec::H265) return "libx265";
    return tools.has("libsvtav1") ? "libsvtav1" : "libaom-av1";
}

std::wstring outputExtension(Kind kind, const MediaInfo &info, const Options &o)
{
    if (kind == Kind::Video) return L"mkv";   // holds any codec and subtitle type
    if (kind == Kind::Audio) {
        switch (resolveAudio(info, o)) {
        case AudioFormat::Aac: return L"m4a";
        case AudioFormat::Mp3: return L"mp3";
        case AudioFormat::Flac: return L"flac";
        case AudioFormat::Vorbis: return L"ogg";
        case AudioFormat::Ac3: return L"ac3";
        default: return L"opus";
        }
    }
    if (kind == Kind::Image) {
        switch (resolveImage(info, o)) {
        case ImageFormat::Avif: return L"avif";
        case ImageFormat::Jpeg: return L"jpg";
        case ImageFormat::Jxl: return L"jxl";
        case ImageFormat::Png: return L"png";
        default: return L"webp";
        }
    }
    return resolveFile(o) == FileFormat::Xz ? L"xz" : L"zst";
}

std::vector<std::wstring> ffmpegArgs(const std::wstring &input, const std::wstring &output, Kind kind,
                                     const MediaInfo &info, const Options &o, const Tools &tools)
{
    std::vector<std::wstring> a{L"-hide_banner", L"-nostdin", L"-loglevel", L"error", L"-nostats",
                                L"-progress", L"pipe:1", L"-y", L"-protocol_whitelist", L"file", L"-i", input};
    const auto add = [&a](std::initializer_list<const wchar_t *> items) { a.insert(a.end(), items.begin(), items.end()); };
    const bool compact = o.preset == Preset::Smallest, fast = o.preset == Preset::Fastest;

    if (kind == Kind::Video) {
        const std::string enc = pickVideoEncoder(o, tools);
        add({L"-map", L"0:V:0", L"-map", L"0:a?", L"-map", L"0:s?", L"-map", L"0:t?",
             L"-c:a", L"copy", L"-c:s", L"copy", L"-c:t", L"copy", L"-c:v"});
        a.push_back(widen(enc));
        // MP4 text subtitles cannot be copied into MKV.
        for (std::size_t i = 0; i < info.subtitleCodecs.size(); ++i)
            if (info.subtitleCodecs[i] == "mov_text") {
                a.push_back(L"-c:s:" + std::to_wstring(i));
                a.push_back(L"srt");
            }
        if (enc.find("_nvenc") != std::string::npos) {
            add({L"-preset", L"p4", L"-rc", L"vbr", L"-b:v", L"0", L"-cq", enc == "av1_nvenc" ? L"32" : L"28"});
        } else if (enc == "libx264") {
            add({L"-preset", compact ? L"slow" : fast ? L"veryfast" : L"medium", L"-crf", compact ? L"26" : L"23"});
        } else if (enc == "libx265") {
            add({L"-preset", compact ? L"slow" : fast ? L"veryfast" : L"medium", L"-crf", compact ? L"28" : L"26"});
        } else if (enc == "libvpx-vp9") {
            add({L"-row-mt", L"1", L"-b:v", L"0", L"-deadline", L"good", L"-cpu-used", compact ? L"2" : fast ? L"5" : L"3",
                 L"-crf", compact ? L"36" : L"32"});
        } else if (enc == "libvvenc") {   // 10-bit input only
            add({L"-preset", compact ? L"medium" : fast ? L"faster" : L"fast", L"-qp", compact ? L"34" : L"32",
                 L"-pix_fmt", L"yuv420p10le"});
        } else if (enc == "libsvtav1") {
            add({L"-preset", compact ? L"4" : fast ? L"10" : L"7", L"-crf", compact ? L"34" : L"32"});
        } else {
            add({L"-cpu-used", compact ? L"4" : L"6", L"-crf", compact ? L"34" : L"32", L"-b:v", L"0"});
        }
        if (enc == "h264_nvenc" || enc == "libx264") add({L"-pix_fmt", L"yuv420p"});
    } else if (kind == Kind::Audio) {
        add({L"-map", L"0:a:0", L"-map_metadata", L"0"});
        switch (resolveAudio(info, o)) {
        case AudioFormat::Aac: add({L"-c:a", L"aac", L"-b:a", compact ? L"96k" : L"160k"}); break;
        case AudioFormat::Mp3: add({L"-c:a", L"libmp3lame", L"-q:a", compact ? L"6" : L"3"}); break;
        case AudioFormat::Flac: add({L"-c:a", L"flac", L"-compression_level", fast ? L"3" : L"12"}); break;
        case AudioFormat::Vorbis: add({L"-c:a", L"libvorbis", L"-q:a", compact ? L"2" : L"5"}); break;
        case AudioFormat::Ac3: add({L"-c:a", L"ac3", L"-b:a", compact ? L"128k" : L"192k"}); break;
        default: add({L"-c:a", L"libopus", L"-b:a", compact ? L"64k" : L"128k"}); break;
        }
    } else if (kind == Kind::Image) {
        add({L"-map", L"0:v:0", L"-frames:v", L"1"});
        switch (resolveImage(info, o)) {
        case ImageFormat::Avif:
            add({L"-c:v", L"libaom-av1", L"-still-picture", L"1", L"-crf", compact ? L"32" : L"26",
                 L"-b:v", L"0", L"-cpu-used", compact ? L"4" : L"6"});
            break;
        case ImageFormat::Jpeg: add({L"-c:v", L"mjpeg", L"-q:v", compact ? L"7" : L"4"}); break;
        case ImageFormat::Jxl:
            add({L"-c:v", L"libjxl", L"-distance", compact ? L"2.0" : L"1.0", L"-effort", compact ? L"9" : fast ? L"3" : L"7"});
            break;
        case ImageFormat::Png:   // lossless
            add({L"-c:v", L"png", L"-compression_level", fast ? L"3" : L"9", L"-pred", L"mixed"});
            break;
        default:
            add({L"-c:v", L"libwebp", L"-quality", compact ? L"70" : L"82",
                 L"-compression_level", compact ? L"6" : fast ? L"1" : L"4"});
            break;
        }
    }
    a.push_back(output);
    return a;
}

std::wstring freePath(const std::wstring &directory, const std::wstring &base, const std::wstring &extension)
{
    const std::wstring suffix = extension.empty() ? L"" : L"." + extension;
    fs::path path = fs::path(directory) / (base + suffix);
    std::error_code ec;
    for (int n = 2; fs::exists(path, ec); ++n)
        path = fs::path(directory) / (base + L" (" + std::to_wstring(n) + L")" + suffix);
    return path.wstring();
}

// --- jobs --------------------------------------------------------------------

namespace {

// Streaming zstd in both directions, so file size is not limited by memory.
bool zstdFile(const std::wstring &input, const std::wstring &output, bool decompress, Preset preset,
              const std::atomic<bool> &cancel, const Progress &progress, std::wstring &error)
{
    Handle in, out;
    in.h = CreateFileW(input.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, nullptr);
    if (in.h == INVALID_HANDLE_VALUE) { error = L"Cannot open the file"; return false; }
    out.h = CreateFileW(output.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (out.h == INVALID_HANDLE_VALUE) { error = L"Cannot write the output file"; return false; }

    std::unique_ptr<ZSTD_CCtx, decltype(&ZSTD_freeCCtx)> c(ZSTD_createCCtx(), &ZSTD_freeCCtx);
    std::unique_ptr<ZSTD_DCtx, decltype(&ZSTD_freeDCtx)> d(ZSTD_createDCtx(), &ZSTD_freeDCtx);
    if (!decompress) {
        const int level = preset == Preset::Smallest ? 19 : preset == Preset::Balanced ? 9 : 1;
        ZSTD_CCtx_setParameter(c.get(), ZSTD_c_compressionLevel, level);
        ZSTD_CCtx_setParameter(c.get(), ZSTD_c_checksumFlag, 1);
        ZSTD_CCtx_setParameter(c.get(), ZSTD_c_nbWorkers, 4);   // ignored by single-threaded builds
    }

    const std::uint64_t total = fileSize(input);
    std::uint64_t done = 0;
    std::vector<char> inBuf(1 << 20), outBuf(1 << 20);
    std::size_t pending = 0;   // non-zero after decompression means the file was cut short
    for (;;) {
        if (cancel) { error = L"Cancelled"; return false; }
        DWORD got = 0;
        if (!ReadFile(in.h, inBuf.data(), DWORD(inBuf.size()), &got, nullptr)) { error = L"Cannot read the file"; return false; }
        const bool last = got == 0;
        ZSTD_inBuffer src{inBuf.data(), got, 0};
        bool more = true;
        while (more) {
            ZSTD_outBuffer dst{outBuf.data(), outBuf.size(), 0};
            std::size_t r;
            if (decompress) {
                if (last) break;
                r = ZSTD_decompressStream(d.get(), &dst, &src);
                if (!ZSTD_isError(r)) pending = r;
                more = src.pos < src.size || dst.pos == dst.size;
            } else {
                r = ZSTD_compressStream2(c.get(), &dst, &src, last ? ZSTD_e_end : ZSTD_e_continue);
                more = last ? r != 0 : src.pos < src.size;
            }
            if (ZSTD_isError(r)) { error = widen(ZSTD_getErrorName(r)); return false; }
            DWORD written = 0;
            if (dst.pos && (!WriteFile(out.h, outBuf.data(), DWORD(dst.pos), &written, nullptr) || written != dst.pos)) {
                error = L"Cannot write the output file (disk full?)";
                return false;
            }
        }
        if (last) break;
        done += got;
        if (progress && total) progress(double(done) / double(total));
    }
    if (decompress && pending != 0) { error = L"The compressed file is incomplete"; return false; }
    return true;
}

bool xzFile(const std::wstring &input, const std::wstring &output, bool decompress, Preset preset,
            const std::atomic<bool> &cancel, const Progress &progress, std::wstring &error)
{
    Handle in, out;
    in.h = CreateFileW(input.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, nullptr);
    if (in.h == INVALID_HANDLE_VALUE) { error = L"Cannot open the file"; return false; }
    out.h = CreateFileW(output.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (out.h == INVALID_HANDLE_VALUE) { error = L"Cannot write the output file"; return false; }

    lzma_stream stream = LZMA_STREAM_INIT;
    const std::unique_ptr<lzma_stream, decltype(&lzma_end)> guard(&stream, &lzma_end);
    const std::uint32_t level = preset == Preset::Smallest ? 9 : preset == Preset::Balanced ? 6 : 1;
    const lzma_ret init = decompress ? lzma_stream_decoder(&stream, UINT64_MAX, LZMA_CONCATENATED)
                                     : lzma_easy_encoder(&stream, level, LZMA_CHECK_CRC64);
    if (init != LZMA_OK) { error = L"Not enough memory for xz"; return false; }

    const std::uint64_t total = fileSize(input);
    std::uint64_t done = 0;
    std::vector<std::uint8_t> inBuf(1 << 18), outBuf(1 << 18);
    lzma_action action = LZMA_RUN;
    stream.next_out = outBuf.data();
    stream.avail_out = outBuf.size();
    for (;;) {
        if (cancel) { error = L"Cancelled"; return false; }
        if (stream.avail_in == 0 && action == LZMA_RUN) {
            DWORD got = 0;
            if (!ReadFile(in.h, inBuf.data(), DWORD(inBuf.size()), &got, nullptr)) { error = L"Cannot read the file"; return false; }
            stream.next_in = inBuf.data();
            stream.avail_in = got;
            if (!got) action = LZMA_FINISH;
            done += got;
            if (progress && total) progress(double(done) / double(total));
        }
        const lzma_ret r = lzma_code(&stream, action);
        if (stream.avail_out == 0 || r == LZMA_STREAM_END) {
            const DWORD n = DWORD(outBuf.size() - stream.avail_out);
            DWORD written = 0;
            if (n && (!WriteFile(out.h, outBuf.data(), n, &written, nullptr) || written != n)) {
                error = L"Cannot write the output file (disk full?)";
                return false;
            }
            stream.next_out = outBuf.data();
            stream.avail_out = outBuf.size();
        }
        if (r == LZMA_STREAM_END) return true;
        if (r != LZMA_OK) {
            error = decompress ? L"The compressed file is incomplete or damaged" : L"xz compression failed";
            return false;
        }
    }
}

bool encode(const Tools &tools, const std::vector<std::wstring> &args, double seconds,
            const std::atomic<bool> &cancel, const Progress &progress, std::wstring &error)
{
    std::string last;
    const bool ok = runProcess(tools.ffmpeg, args, cancel, [&](const std::string &line) {
        if (line.rfind("out_time_us=", 0) == 0) {
            const double us = std::atof(line.c_str() + 12);
            if (progress && seconds > 0) progress(std::min(1.0, std::max(0.0, us / 1e6 / seconds)));
        } else if (!line.empty() && line.find('=') == std::string::npos) {
            last = line;
        } else if (line.find("rror") != std::string::npos) {
            last = line;
        }
    });
    if (!ok) error = cancel ? L"Cancelled" : last.empty() ? L"FFmpeg failed" : widen(last);
    return ok;
}

}

Result compress(const std::wstring &input, Kind kind, const MediaInfo &info, const Options &o,
                const Tools &tools, const std::atomic<bool> &cancel, const Progress &progress)
{
    Result r;
    const fs::path file(input);
    r.before = fileSize(input);
    const bool media = kind == Kind::Video || kind == Kind::Audio || kind == Kind::Image;
    if (media && !tools.ready()) { r.message = L"Needs FFmpeg"; return r; }
    // A media extension on a file ffprobe cannot read: keep it byte for byte instead.
    if (media && (!info.ok || (kind == Kind::Audio ? info.audioCodec : info.videoCodec).empty()))
        kind = Kind::Other;

    std::wstring base, ext;
    if (kind == Kind::Packed) {   // "report.txt.zst" unpacks to "report.txt"
        const fs::path inner = file.stem();
        base = inner.stem().wstring();
        ext = inner.extension().wstring();
        if (!ext.empty()) ext.erase(0, 1);
    } else if (kind == Kind::Other) {
        base = file.filename().wstring();
        ext = outputExtension(kind, info, o);
    } else {
        base = file.stem().wstring() + L" (compressed)";
        ext = outputExtension(kind, info, o);
    }
    const std::wstring directory = o.outputDir.empty() ? file.parent_path().wstring() : o.outputDir;
    std::error_code ec;
    fs::create_directories(fs::path(directory), ec);

    // Work in a ".part" file so a failure or cancel never leaves a half-written result.
    const std::wstring part = freePath(directory, base + L".part", ext);
    std::wstring error;
    const bool unpack = kind == Kind::Packed;
    const bool xz = unpack ? starts(head(input, 6), "\xFD" "7zXZ", 5) : resolveFile(o) == FileFormat::Xz;
    const bool ok = (kind == Kind::Other || unpack)
        ? (xz ? xzFile(input, part, unpack, o.preset, cancel, progress, error)
              : zstdFile(input, part, unpack, o.preset, cancel, progress, error))
        : encode(tools, ffmpegArgs(input, part, kind, info, o, tools), info.seconds, cancel, progress, error);
    if (!ok) {
        DeleteFileW(part.c_str());
        r.message = error;
        return r;
    }

    r.after = fileSize(part);
    if (kind != Kind::Packed && r.after >= r.before) {
        DeleteFileW(part.c_str());
        r.ok = r.skipped = true;
        r.message = L"Already well compressed, original kept";
        return r;
    }
    r.output = freePath(directory, base, ext);
    if (!MoveFileW(part.c_str(), r.output.c_str())) {
        DeleteFileW(part.c_str());
        r.message = L"Could not save the output file";
        return r;
    }
    r.ok = true;
    r.message = L"Done";
    return r;
}

}
