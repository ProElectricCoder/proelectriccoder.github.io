#include "cli.h"
#include "app_info.h"
#include "core.h"
#include "ffmpeg.h"

#include <windows.h>

#include <atomic>
#include <cwchar>

namespace cli {
namespace {

std::atomic<bool> g_cancel{false};

BOOL WINAPI onCtrl(DWORD) { g_cancel = true; return TRUE; }

// Works for a console (Unicode) and for a pipe or file (UTF-8).
void print(const std::wstring &text, DWORD stream = STD_OUTPUT_HANDLE)
{
    HANDLE out = GetStdHandle(stream);
    if (!out || out == INVALID_HANDLE_VALUE) return;
    DWORD mode = 0, written = 0;
    if (GetConsoleMode(out, &mode)) {
        WriteConsoleW(out, text.data(), DWORD(text.size()), &written, nullptr);
    } else {
        const std::string bytes = core::narrow(text);
        WriteFile(out, bytes.data(), DWORD(bytes.size()), &written, nullptr);
    }
}

void attachConsole()
{
    HANDLE out = GetStdHandle(STD_OUTPUT_HANDLE);
    if (out && out != INVALID_HANDLE_VALUE && GetFileType(out) != FILE_TYPE_UNKNOWN) return;   // redirected
    if (!AttachConsole(ATTACH_PARENT_PROCESS)) return;
    HANDLE console = CreateFileW(L"CONOUT$", GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE,
                                 nullptr, OPEN_EXISTING, 0, nullptr);
    SetStdHandle(STD_OUTPUT_HANDLE, console);
    SetStdHandle(STD_ERROR_HANDLE, console);
}

const wchar_t *kHelp =
    L"Usage: CubicPress [options] <files or folders...>\n"
    L"\n"
    L"  -p, --preset <smallest|balanced|fastest>   default: balanced\n"
    L"      --video <auto|h264|h265|av1|vp9|h266>\n"
    L"      --audio <auto|opus|aac|mp3|flac|vorbis|ac3>\n"
    L"      --image <auto|avif|webp|jpeg|jxl|png>\n"
    L"      --files <auto|zstd|xz>                 lossless method for other files\n"
    L"  -o, --output <folder>     save here instead of next to each original\n"
    L"      --info                only show what was detected\n"
    L"      --download-ffmpeg     download FFmpeg if it is missing\n"
    L"      --version\n"
    L"  -h, --help\n"
    L"\n"
    L"Videos, audio and images are re-encoded with FFmpeg. Other files are compressed\n"
    L"losslessly to .zst or .xz, and those files are unpacked. Originals are never changed.\n"
    L"With no arguments the window opens. In an interactive cmd prompt use\n"
    L"\"start /wait CubicPress ...\" so the prompt waits for the job.\n";

template <class T>
bool choose(const std::wstring &value, std::initializer_list<const wchar_t *> names, T &out)
{
    int i = 0;
    for (const wchar_t *name : names) {
        if (value == name) { out = T(i); return true; }
        ++i;
    }
    return false;
}

}

bool wantsWindow(const std::vector<std::wstring> &args)
{
    if (args.empty()) return true;
    DWORD ids[2];
    HANDLE out = GetStdHandle(STD_OUTPUT_HANDLE);
    if (out && out != INVALID_HANDLE_VALUE && GetFileType(out) != FILE_TYPE_UNKNOWN) return false;
    if (AttachConsole(ATTACH_PARENT_PROCESS)) {
        const bool shared = GetConsoleProcessList(ids, 2) > 1;
        FreeConsole();
        if (shared) return false;
    }
    for (const auto &a : args)
        if (GetFileAttributesW(a.c_str()) == INVALID_FILE_ATTRIBUTES) return false;
    return true;
}

int run(const std::vector<std::wstring> &args)
{
    attachConsole();
    SetConsoleCtrlHandler(onCtrl, TRUE);

    core::Options o;
    std::vector<std::wstring> paths;
    bool infoOnly = false, getFfmpeg = false, literal = false;
    for (std::size_t i = 0; i < args.size(); ++i) {
        const std::wstring &a = args[i];
        if (literal || a.empty() || a[0] != L'-') { paths.push_back(a); continue; }
        if (a == L"--") { literal = true; continue; }
        if (a == L"-h" || a == L"--help") { print(kHelp); return 0; }
        if (a == L"--version") { print(std::wstring(APP_NAME) + L" " + APP_VERSION + L"\n"); return 0; }
        if (a == L"--info") { infoOnly = true; continue; }
        if (a == L"--download-ffmpeg") { getFfmpeg = true; continue; }
        std::wstring value = i + 1 < args.size() ? args[i + 1] : L"";
        if (value == L"hevc") value = L"h265";
        if (value == L"vvc") value = L"h266";
        bool ok = !value.empty();
        if (a == L"-p" || a == L"--preset") ok = choose(value, {L"smallest", L"balanced", L"fastest"}, o.preset);
        else if (a == L"--video") ok = choose(value, {L"auto", L"h264", L"h265", L"av1", L"vp9", L"h266"}, o.video);
        else if (a == L"--audio") ok = choose(value, {L"auto", L"opus", L"aac", L"mp3", L"flac", L"vorbis", L"ac3"}, o.audio);
        else if (a == L"--image") ok = choose(value, {L"auto", L"avif", L"webp", L"jpeg", L"jxl", L"png"}, o.image);
        else if (a == L"--files") ok = choose(value, {L"auto", L"zstd", L"xz"}, o.file);
        else if (a == L"-o" || a == L"--output") o.outputDir = value;
        else ok = false;
        if (!ok) { print(L"Unknown option or value: " + a + L"\nTry --help\n", STD_ERROR_HANDLE); return 2; }
        ++i;
    }

    core::Tools tools = ffmpeg::locate();
    if (getFfmpeg && !tools.ready()) {
        print(L"Downloading FFmpeg...\n");
        int shown = -10;
        const std::wstring error = ffmpeg::download(g_cancel, [&](double f) {
            const int percent = int(f * 100);
            if (percent >= shown + 10) { shown = percent; print(std::to_wstring(percent) + L"%\n"); }
        });
        if (!error.empty()) { print(error + L"\n", STD_ERROR_HANDLE); return 1; }
        tools = ffmpeg::locate();
        print(L"FFmpeg installed in " + ffmpeg::installDir() + L"\n");
    }
    if (paths.empty()) {
        if (getFfmpeg) return 0;
        print(L"No files given. Try --help\n", STD_ERROR_HANDLE);
        return 2;
    }

    int failed = 0;
    for (const auto &p : paths)
        if (GetFileAttributesW(p.c_str()) == INVALID_FILE_ATTRIBUTES) {
            print(L"Not found: " + p + L"\n", STD_ERROR_HANDLE);
            ++failed;
        }
    const std::vector<std::wstring> files = core::expandPaths(paths);
    if (!infoOnly) ffmpeg::inspect(tools);
    if (!tools.ready()) print(L"FFmpeg not found: media files are skipped (use --download-ffmpeg).\n", STD_ERROR_HANDLE);

    std::uint64_t before = 0, after = 0;
    for (std::size_t i = 0; i < files.size() && !g_cancel; ++i) {
        const core::Kind kind = core::detectKind(files[i]);
        const bool media = kind != core::Kind::Other && kind != core::Kind::Packed;
        const core::MediaInfo info = media ? core::probe(files[i], tools) : core::MediaInfo{};
        const std::wstring prefix = L"[" + std::to_wstring(i + 1) + L"/" + std::to_wstring(files.size()) + L"] "
                                  + core::fileName(files[i]);
        if (infoOnly) {
            print(prefix + L": " + core::kindName(kind)
                  + (info.ok ? L", " + core::widen(info.describe()) : L"")
                  + L", " + core::formatSize(core::fileSize(files[i])) + L"\n");
            continue;
        }
        const core::Result r = core::compress(files[i], kind, info, o, tools, g_cancel);
        if (!r.ok) {
            ++failed;
            print(prefix + L": " + r.message + L"\n", STD_ERROR_HANDLE);
        } else if (r.skipped) {
            print(prefix + L": " + r.message + L"\n");
        } else {
            before += r.before;
            after += r.after;
            print(prefix + L": " + core::formatSize(r.before) + L" -> " + core::formatSize(r.after)
                  + L"  " + core::fileName(r.output) + L"\n");
        }
    }
    if (before) print(L"Total: " + core::formatSize(before) + L" -> " + core::formatSize(after) + L"\n");
    if (g_cancel) return 1;
    return failed ? 1 : 0;
}

}
