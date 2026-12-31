#include "ffmpeg.h"
#include "app_info.h"

#include <windows.h>
#include <bcrypt.h>
#include <winhttp.h>

#include <filesystem>
#include <sstream>

namespace fs = std::filesystem;

namespace ffmpeg {
namespace {

const wchar_t *kBase = L"https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/";
const wchar_t *kZip = L"ffmpeg-master-latest-win64-gpl.zip";

std::wstring env(const wchar_t *name)
{
    const DWORD n = GetEnvironmentVariableW(name, nullptr, 0);
    if (!n) return {};
    std::wstring value(n, L'\0');
    value.resize(GetEnvironmentVariableW(name, &value[0], n));
    return value;
}

std::wstring appDir()
{
    std::wstring path(32768, L'\0');
    path.resize(GetModuleFileNameW(nullptr, &path[0], DWORD(path.size())));
    return fs::path(path).parent_path().wstring();
}

// Deliberately not SearchPathW: it would also run an ffmpeg.exe that happens to sit in the current folder.
std::wstring find(const std::wstring &name)
{
    std::vector<fs::path> dirs{fs::path(appDir()), fs::path(appDir()) / L"ffmpeg", fs::path(installDir())};
    std::wstringstream path(env(L"PATH"));
    std::wstring entry;
    while (std::getline(path, entry, L';')) {
        if (entry.size() > 1 && entry.front() == L'"') entry = entry.substr(1, entry.size() - 2);
        if (fs::path(entry).is_absolute()) dirs.emplace_back(entry);
    }
    for (const auto &dir : dirs) {
        std::error_code ec;
        if (fs::is_regular_file(dir / name, ec)) return (dir / name).wstring();
    }
    return {};
}

struct Internet {
    HINTERNET h = nullptr;
    ~Internet() { if (h) WinHttpCloseHandle(h); }
};

std::wstring fetch(const std::wstring &url, const std::wstring &path,
                   const std::atomic<bool> &cancel, const core::Progress &progress)
{
    URL_COMPONENTS parts{};
    parts.dwStructSize = sizeof(parts);
    wchar_t host[256], rest[4096];
    parts.lpszHostName = host;
    parts.dwHostNameLength = 256;
    parts.lpszUrlPath = rest;
    parts.dwUrlPathLength = 4096;
    if (!WinHttpCrackUrl(url.c_str(), 0, 0, &parts)) return L"Bad address";

    Internet session, connection, request;
    session.h = WinHttpOpen(APP_NAME, 4 /* automatic proxy */, nullptr, nullptr, 0);
    if (!session.h) session.h = WinHttpOpen(APP_NAME, WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, nullptr, nullptr, 0);
    if (session.h) connection.h = WinHttpConnect(session.h, host, parts.nPort, 0);
    if (connection.h) request.h = WinHttpOpenRequest(connection.h, L"GET", rest, nullptr, nullptr, nullptr, WINHTTP_FLAG_SECURE);
    if (!request.h || !WinHttpSendRequest(request.h, nullptr, 0, nullptr, 0, 0, 0) || !WinHttpReceiveResponse(request.h, nullptr))
        return L"Cannot connect (error " + std::to_wstring(GetLastError()) + L")";

    DWORD status = 0, size = sizeof(status);
    WinHttpQueryHeaders(request.h, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &status, &size, nullptr);
    if (status != 200) return L"The server answered " + std::to_wstring(status);
    DWORD total = 0;
    size = sizeof(total);
    WinHttpQueryHeaders(request.h, WINHTTP_QUERY_CONTENT_LENGTH | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &total, &size, nullptr);

    HANDLE file = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return L"Cannot write " + path;
    std::wstring error;
    std::vector<char> buffer(1 << 16);
    std::uint64_t done = 0;
    for (;;) {
        DWORD got = 0, written = 0;
        if (cancel) { error = L"Cancelled"; break; }
        if (!WinHttpReadData(request.h, buffer.data(), DWORD(buffer.size()), &got)) { error = L"The download was interrupted"; break; }
        if (!got) break;
        if (!WriteFile(file, buffer.data(), got, &written, nullptr) || written != got) { error = L"Disk full?"; break; }
        done += got;
        if (progress && total) progress(double(done) / total);
    }
    CloseHandle(file);
    if (error.empty() && total && done != total) error = L"The download was incomplete";
    return error;
}

std::string sha256(const std::wstring &path)
{
    BCRYPT_ALG_HANDLE algorithm = nullptr;
    BCRYPT_HASH_HANDLE hash = nullptr;
    unsigned char digest[32] = {};
    bool ok = BCryptOpenAlgorithmProvider(&algorithm, BCRYPT_SHA256_ALGORITHM, nullptr, 0) == 0
           && BCryptCreateHash(algorithm, &hash, nullptr, 0, nullptr, 0, 0) == 0;
    HANDLE file = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    ok = ok && file != INVALID_HANDLE_VALUE;
    std::vector<unsigned char> buffer(1 << 16);
    DWORD got = 0;
    while (ok && (ok = ReadFile(file, buffer.data(), DWORD(buffer.size()), &got, nullptr)) && got)
        ok = BCryptHashData(hash, buffer.data(), got, 0) == 0;
    ok = ok && BCryptFinishHash(hash, digest, sizeof(digest), 0) == 0;
    if (file != INVALID_HANDLE_VALUE) CloseHandle(file);
    if (hash) BCryptDestroyHash(hash);
    if (algorithm) BCryptCloseAlgorithmProvider(algorithm, 0);
    if (!ok) return {};
    std::string hex;
    for (unsigned char b : digest) {
        hex += "0123456789abcdef"[b >> 4];
        hex += "0123456789abcdef"[b & 15];
    }
    return hex;
}

std::wstring install(const std::atomic<bool> &cancel, const core::Progress &progress)
{
    const fs::path dir(installDir());
    std::error_code ec;
    fs::create_directories(dir, ec);
    const std::wstring zip = (dir / kZip).wstring(), sums = (dir / L"checksums.sha256").wstring();

    std::wstring error = fetch(std::wstring(kBase) + kZip, zip, cancel, progress);
    if (error.empty()) error = fetch(std::wstring(kBase) + L"checksums.sha256", sums, cancel, {});
    if (!error.empty()) return error;

    std::string list, expected;
    HANDLE file = CreateFileW(sums.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    if (file != INVALID_HANDLE_VALUE) {
        char buffer[4096];
        DWORD got = 0;
        while (ReadFile(file, buffer, sizeof(buffer), &got, nullptr) && got) list.append(buffer, got);
        CloseHandle(file);
    }
    std::istringstream lines(list);
    std::string line;
    const std::string name = core::narrow(kZip);
    while (std::getline(lines, line)) {
        while (!line.empty() && (line.back() == '\r' || line.back() == ' ')) line.pop_back();
        if (line.size() > 64 + name.size() && line.compare(line.size() - name.size(), name.size(), name) == 0)
            expected = line.substr(0, 64);
    }
    if (expected.empty() || sha256(zip) != expected) return L"Checksum mismatch. The download was not used.";

    // Windows 10 and later ship tar.exe, which reads zip files.
    const std::wstring tar = env(L"SystemRoot") + L"\\System32\\tar.exe";
    if (!core::runProcess(tar, {L"-xf", zip, L"-C", dir.wstring(), L"--strip-components=2",
                                L"*/bin/ffmpeg.exe", L"*/bin/ffprobe.exe"}, cancel, {}, 300000))
        return L"Could not unpack the download";
    return {};
}

}

std::wstring installDir()
{
    const std::wstring local = env(L"LOCALAPPDATA");
    return ((local.empty() ? fs::path(appDir()) : fs::path(local) / APP_NAME) / L"ffmpeg").wstring();
}

core::Tools locate()
{
    core::Tools t;
    t.ffmpeg = find(L"ffmpeg.exe");
    t.ffprobe = find(L"ffprobe.exe");
    return t;
}

void inspect(core::Tools &tools)
{
    tools.encoders.clear();
    tools.nvenc.clear();
    if (!tools.ready()) return;
    const std::atomic<bool> never{false};
    core::runProcess(tools.ffmpeg, {L"-hide_banner", L"-encoders"}, never, [&](const std::string &line) {
        std::istringstream words(line);
        std::string flags, name;
        if (words >> flags >> name) tools.encoders.push_back(name);
    }, 20000);
    // Being listed does not mean the graphics card can do it, so encode a few frames.
    for (const char *encoder : {"h264_nvenc", "hevc_nvenc", "av1_nvenc"}) {
        if (!tools.has(encoder)) continue;
        if (core::runProcess(tools.ffmpeg, {L"-hide_banner", L"-loglevel", L"error", L"-f", L"lavfi", L"-i",
                             L"color=size=320x240:duration=0.2", L"-c:v", core::widen(encoder),
                             L"-pix_fmt", L"yuv420p", L"-f", L"null", L"-"}, never, {}, 20000))
            tools.nvenc.push_back(encoder);
    }
}

std::wstring download(const std::atomic<bool> &cancel, const core::Progress &progress)
{
    std::wstring error = install(cancel, progress);
    DeleteFileW((fs::path(installDir()) / kZip).c_str());
    DeleteFileW((fs::path(installDir()) / L"checksums.sha256").c_str());
    if (error.empty() && !locate().ready()) error = L"FFmpeg was not found after unpacking";
    return cancel ? L"Cancelled" : error;
}

}
