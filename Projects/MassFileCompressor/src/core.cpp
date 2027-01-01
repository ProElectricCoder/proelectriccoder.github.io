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

std::wstring commandLine(const std::wstring &program, const std::vector<std::wstring> &args)
{
    std::wstring line = quote(program);
    for (const auto &a : args) line += L' ' + quote(a);
    return line;
}

std::vector<std::wstring> splitArgs(const std::wstring &text)
{
    std::vector<std::wstring> out;
    std::wstring word;
    bool quoted = false, any = false;
    for (wchar_t c : text) {
        if (c == L'"') { quoted = !quoted; any = true; }
        else if (!quoted && (c == L' ' || c == L'\t')) {
            if (any) out.push_back(word);
            word.clear();
            any = false;
        } else { word += c; any = true; }
    }
    if (any) out.push_back(word);
    return out;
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
    std::wstring line = commandLine(program, args);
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
    const auto rate = [](int kbps) { return kbps ? " " + std::to_string(kbps) + "k" : std::string(); };
    std::string out;
    if (!videoCodec.empty()) {
        out = videoCodec;
        if (width) out += " " + std::to_string(width) + "x" + std::to_string(height);
        out += rate(videoKbps);
    }
    if (!audioCodec.empty()) out += (out.empty() ? "" : " / ") + audioCodec + rate(audioKbps);
    return out;
}

// Lines look like: stream|codec_name=h264|codec_type=video|pix_fmt=yuv420p|bit_rate=4200000|disposition:attached_pic=0
MediaInfo parseProbe(const std::string &text)
{
    MediaInfo info;
    int totalKbps = 0;
    std::istringstream lines(text);
    std::string line;
    while (std::getline(lines, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        std::istringstream fields(line);
        std::string section, field, codec, type, pixels;
        bool picture = false;
        int kbps = 0, width = 0, height = 0;
        double duration = 0;
        std::getline(fields, section, '|');
        while (std::getline(fields, field, '|')) {
            const std::size_t eq = field.find('=');
            if (eq == std::string::npos) continue;
            const std::string key = field.substr(0, eq), value = field.substr(eq + 1);
            std::istringstream number(value);     // "N/A" simply stays 0
            number.imbue(std::locale::classic());
            double n = 0;
            number >> n;
            if (key == "codec_name") codec = value;
            else if (key == "codec_type") type = value;
            else if (key == "pix_fmt") pixels = value;
            else if (key == "duration") duration = n;
            else if (key == "bit_rate") kbps = int(n / 1000 + 0.5);
            else if (key == "width") width = int(n);
            else if (key == "height") height = int(n);
            else if (key == "disposition:attached_pic") picture = value == "1";
        }
        if (section == "format") {
            info.seconds = duration;
            totalKbps = kbps;
        } else if (type == "video" && !picture && info.videoCodec.empty()) {
            info.videoCodec = codec;
            info.pixelFormat = pixels;
            info.videoKbps = kbps;
            info.width = width;
            info.height = height;
        } else if (type == "audio" && info.audioCodec.empty()) {
            info.audioCodec = codec;
            info.audioKbps = kbps;
        } else if (type == "subtitle") {
            info.subtitleCodecs.push_back(codec);
        }
    }
    // MKV and WebM often give only the total bitrate.
    if (!info.videoCodec.empty() && !info.videoKbps && totalKbps > info.audioKbps)
        info.videoKbps = totalKbps - info.audioKbps;
    if (info.videoCodec.empty() && !info.audioKbps) info.audioKbps = totalKbps;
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
         L"stream=codec_type,codec_name,pix_fmt,bit_rate,width,height:stream_disposition=attached_pic:format=duration,bit_rate",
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
    // By default NVENC only for speed: at equal quality the CPU encoders give smaller files.
    if (o.encoder == Encoder::Nvenc) return hardware;
    if (o.encoder == Encoder::Auto && o.preset == Preset::Fastest) {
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

int targetVideoKbps(const MediaInfo &info, const Options &o)
{
    if (o.videoKbps >= 0) return o.videoKbps;
    return int(static_cast<long long>(info.videoKbps) * o.videoPercent / 100);
}

namespace {

const wchar_t *audioEncoder(AudioFormat f)
{
    switch (f) {
    case AudioFormat::Aac: return L"aac";
    case AudioFormat::Mp3: return L"libmp3lame";
    case AudioFormat::Flac: return L"flac";
    case AudioFormat::Vorbis: return L"libvorbis";
    case AudioFormat::Ac3: return L"ac3";
    default: return L"libopus";
    }
}

// Codec, bitrate and layout for one audio stream.
void audioArgs(std::vector<std::wstring> &a, const MediaInfo &info, const Options &o)
{
    const AudioFormat format = resolveAudio(info, o);
    const bool compact = o.preset == Preset::Smallest;
    const auto add = [&a](const std::wstring &k, const std::wstring &v) { a.push_back(k); a.push_back(v); };
    add(L"-c:a", audioEncoder(format));
    if (format == AudioFormat::Flac) {
        add(L"-compression_level", o.preset == Preset::Fastest ? L"3" : L"12");
    } else {
        // "Same as source" means nothing for a lossless source, so those get the preset's bitrate.
        int kbps = o.audioKbps > 0 ? o.audioKbps : lossless(info.audioCodec) ? 0 : info.audioKbps;
        if (!kbps) kbps = compact ? 64 : format == AudioFormat::Opus ? 128 : 160;
        const int most = format == AudioFormat::Mp3 ? 320 : format == AudioFormat::Ac3 ? 640 : 500;
        add(L"-b:a", std::to_wstring(std::max(32, std::min(kbps, most))) + L"k");
    }
    if (o.sampleRate) add(L"-ar", std::to_wstring(o.sampleRate));
    if (o.channels) add(L"-ac", std::to_wstring(o.channels));
}

}

std::vector<std::wstring> ffmpegArgs(const std::wstring &input, const std::wstring &output, Kind kind,
                                     const MediaInfo &info, const Options &o, const Tools &tools)
{
    std::vector<std::wstring> a{L"-hide_banner", L"-nostdin", L"-loglevel", L"error", L"-nostats",
                                L"-progress", L"pipe:1", L"-y", L"-protocol_whitelist", L"file", L"-i", input};
    const auto add = [&a](std::initializer_list<const wchar_t *> items) { a.insert(a.end(), items.begin(), items.end()); };
    const auto set = [&a](const std::wstring &k, const std::wstring &v) { a.push_back(k); a.push_back(v); };
    const bool compact = o.preset == Preset::Smallest, fast = o.preset == Preset::Fastest;
    // 1 fastest .. 5 slowest; the presets are Fastest = 2, Balanced = 3, Smallest = 4.
    const int level = std::max(1, std::min(5, o.speed ? o.speed : compact ? 4 : fast ? 2 : 3)) - 1;

    if (kind == Kind::Video) {
        const std::string enc = pickVideoEncoder(o, tools);
        add({L"-map", L"0:V:0", L"-map", L"0:a?", L"-map", L"0:s?", L"-map", L"0:t?",
             L"-c:s", L"copy", L"-c:t", L"copy"});
        // Audio is copied bit for bit unless something about it was changed.
        if (o.audio == AudioFormat::Auto && o.audioKbps < 0 && !o.sampleRate && !o.channels) set(L"-c:a", L"copy");
        else audioArgs(a, info, o);
        set(L"-c:v", widen(enc));
        // MP4 text subtitles cannot be copied into MKV.
        for (std::size_t i = 0; i < info.subtitleCodecs.size(); ++i)
            if (info.subtitleCodecs[i] == "mov_text") set(L"-c:s:" + std::to_wstring(i), L"srt");

        const int kbps = targetVideoKbps(info, o);
        const auto quality = [&](int fallback) { return std::to_wstring(o.crf >= 0 ? o.crf : fallback); };
        const auto rate = [&] { set(L"-b:v", std::to_wstring(kbps) + L"k"); };
        const auto cap = [&] {
            set(L"-maxrate", std::to_wstring(kbps + kbps / 2) + L"k");
            set(L"-bufsize", std::to_wstring(kbps * 2) + L"k");
        };
        if (enc.find("_nvenc") != std::string::npos) {
            const wchar_t *speeds[] = {L"p1", L"p3", L"p4", L"p6", L"p7"};
            set(L"-preset", speeds[level]);
            set(L"-rc", L"vbr");
            if (kbps) { rate(); cap(); }
            else { set(L"-b:v", L"0"); set(L"-cq", quality(enc == "av1_nvenc" ? 32 : 28)); }
        } else if (enc == "libx264" || enc == "libx265") {
            const wchar_t *speeds[] = {L"ultrafast", L"veryfast", L"medium", L"slow", L"veryslow"};
            set(L"-preset", speeds[level]);
            if (kbps) { rate(); cap(); }
            else set(L"-crf", quality(enc == "libx264" ? (compact ? 26 : 23) : (compact ? 28 : 26)));
        } else if (enc == "libsvtav1") {
            const wchar_t *speeds[] = {L"12", L"10", L"7", L"4", L"2"};
            set(L"-preset", speeds[level]);
            if (kbps) rate(); else set(L"-crf", quality(compact ? 34 : 32));
        } else if (enc == "libvvenc") {   // 10-bit input only
            const wchar_t *speeds[] = {L"faster", L"fast", L"medium", L"slow", L"slower"};
            set(L"-preset", speeds[level]);
            if (kbps) rate(); else set(L"-qp", quality(compact ? 34 : 32));
            set(L"-pix_fmt", L"yuv420p10le");
        } else {                          // libvpx-vp9, libaom-av1
            const wchar_t *speeds[] = {L"6", L"5", L"3", L"2", L"1"};
            add({L"-row-mt", L"1"});
            set(L"-cpu-used", speeds[level]);
            if (kbps) rate(); else { set(L"-b:v", L"0"); set(L"-crf", quality(compact ? 36 : 32)); }
        }
        if (enc == "h264_nvenc" || enc == "libx264") set(L"-pix_fmt", L"yuv420p");
        if (o.height && info.height > o.height) set(L"-vf", L"scale=-2:" + std::to_wstring(o.height));
        if (o.fps) set(L"-r", std::to_wstring(o.fps));
    } else if (kind == Kind::Audio) {
        add({L"-map", L"0:a:0", L"-map_metadata", L"0"});
        audioArgs(a, info, o);
    } else if (kind == Kind::Image) {
        add({L"-map", L"0:v:0", L"-frames:v", L"1"});
        const int q = o.imageQuality;
        switch (resolveImage(info, o)) {
        case ImageFormat::Avif:
            add({L"-c:v", L"libaom-av1", L"-still-picture", L"1", L"-b:v", L"0", L"-cpu-used", compact ? L"4" : L"6"});
            set(L"-crf", std::to_wstring(q ? (100 - q) * 63 / 100 : compact ? 32 : 26));
            break;
        case ImageFormat::Jpeg:
            add({L"-c:v", L"mjpeg"});
            set(L"-q:v", std::to_wstring(q ? 2 + (100 - q) * 29 / 99 : compact ? 7 : 4));
            break;
        case ImageFormat::Jxl: {
            add({L"-c:v", L"libjxl", L"-effort", compact ? L"9" : fast ? L"3" : L"7"});
            const int tenths = q ? 100 - q : compact ? 20 : 10;
            set(L"-distance", std::to_wstring(tenths / 10) + L"." + std::to_wstring(tenths % 10));
            break;
        }
        case ImageFormat::Png:   // lossless
            add({L"-c:v", L"png", L"-compression_level", fast ? L"3" : L"9", L"-pred", L"mixed"});
            break;
        default:
            add({L"-c:v", L"libwebp", L"-compression_level", compact ? L"6" : fast ? L"1" : L"4"});
            set(L"-quality", std::to_wstring(q ? q : compact ? 70 : 82));
            break;
        }
    }
    for (const auto &extra : splitArgs(o.extraArgs)) a.push_back(extra);
    a.push_back(output);
    return a;
}

namespace {

// Is this a plain re-encode into the codec the file already has? Then a bigger result is pointless.
bool sameCodec(Kind kind, const MediaInfo &info, const Options &o, const Tools &tools)
{
    if (o.height || o.fps || o.sampleRate || o.channels || !o.extraArgs.empty()) return false;
    if (kind == Kind::Video) {
        const std::string e = pickVideoEncoder(o, tools);
        const std::string codec = e.find("264") != std::string::npos ? "h264"
            : e.find("265") != std::string::npos || e.find("hevc") != std::string::npos ? "hevc"
            : e.find("av1") != std::string::npos ? "av1" : e.find("vp9") != std::string::npos ? "vp9" : "vvc";
        return codec == info.videoCodec;
    }
    if (kind == Kind::Audio) {
        const char *names[] = {"", "opus", "aac", "mp3", "flac", "vorbis", "ac3"};
        return info.audioCodec == names[int(resolveAudio(info, o))];
    }
    const char *names[] = {"", "av1", "webp", "mjpeg", "jpegxl", "png"};
    return info.videoCodec == names[int(resolveImage(info, o))];
}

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
    const bool reencoded = kind == Kind::Video || kind == Kind::Audio || kind == Kind::Image;
    // A conversion to another codec is kept even when bigger: that was the point of it.
    const bool pointless = !reencoded || sameCodec(kind, info, o, tools);
    if (kind != Kind::Packed && r.after >= r.before && pointless) {
        DeleteFileW(part.c_str());
        r.ok = r.skipped = true;
        r.message = L"Not smaller, original kept";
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
