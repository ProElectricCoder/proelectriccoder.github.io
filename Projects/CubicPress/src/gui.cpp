// The window: one custom-drawn surface (GDI+) in the ProElectricCoder style, background from cubic::gradient().
// All layout is in 96-DPI units; paint() records the clickable areas it draws, so hit testing cannot drift.
#include "gui.h"
#include "app_info.h"
#include "core.h"
#include "cubic_gradient.h"
#include "ffmpeg.h"

#include <windowsx.h>
#include <dwmapi.h>
#include <shellapi.h>
#include <shobjidl.h>
#include <objidl.h>
#include <algorithm>
using std::max;
using std::min;
#include <gdiplus.h>

#include <atomic>
#include <cmath>
#include <functional>
#include <memory>
#include <set>
#include <thread>

namespace gui {
namespace {

namespace gp = Gdiplus;

constexpr UINT WM_APP_UI = WM_APP + 1;   // lParam = new std::function<void()>*, run on the UI thread

// --- palette (the same tokens as the web apps and SEP Encryptor) ---------------
const gp::Color kText1(255, 232, 237, 248), kText2(255, 160, 172, 196), kText3(255, 110, 122, 146);
const gp::Color kBlue(255, 0, 200, 255), kGreen(255, 0, 255, 136), kRed(255, 255, 90, 105), kAmber(255, 255, 190, 60);
const gp::Color kCard(165, 10, 14, 28), kLine(255, 34, 46, 66), kField(255, 13, 16, 30);

struct Item {
    std::wstring path, name;
    core::Kind kind = core::Kind::Other;
    core::MediaInfo info;
    bool probed = false;
    std::uint64_t size = 0;
    core::Result result;
    bool finished = false;
    double progress = -1;                 // >= 0 while this file is being worked on
};

enum class Act { None, AddFiles, AddFolder, Clear, Remove, Preset, Video, Audio, Image, Files, Output, ResetOutput,
                 Start, Cancel, GetFfmpeg, OpenFolder, ScrollBar };
struct Hit { gp::RectF r; Act act; int arg; };

struct App {
    HWND hwnd = nullptr;
    float scale = 1;
    core::Tools tools;
    std::vector<Item> items;
    core::Options options;
    std::wstring status = L"Ready";
    bool busy = false, downloading = false;
    double overall = 0;
    float scroll = 0, maxScroll = 0;
    bool dragThumb = false;
    float dragOffset = 0, trackTop = 0, trackHeight = 0, thumbHeight = 0;
    std::atomic<bool> cancel{false};
    std::thread worker;
    std::vector<Hit> hits;
    Hit hover{ {}, Act::None, 0 };
    HBITMAP back = nullptr;               // gradient background, rebuilt on resize
    int backW = 0, backH = 0;
    HICON icon = nullptr;
};
App app;

void repaint() { InvalidateRect(app.hwnd, nullptr, FALSE); }

void post(std::function<void()> fn)
{
    auto *p = new std::function<void()>(std::move(fn));
    if (!PostMessageW(app.hwnd, WM_APP_UI, 0, reinterpret_cast<LPARAM>(p))) delete p;
}

// Runs work on the worker thread; done() runs on the UI thread afterwards.
void background(std::function<void()> work, std::function<void()> done)
{
    if (app.busy) return;   // one job at a time; assigning over a running std::thread would abort
    app.cancel = false;
    app.busy = true;
    app.worker = std::thread([work = std::move(work), done = std::move(done)] {
        work();
        post([done] {
            app.worker.join();
            app.busy = false;
            done();
            repaint();
        });
    });
    repaint();
}

std::wstring toolStatus()
{
    if (!app.tools.ready()) return L"FFmpeg is missing: only lossless file compression works";
    return L"Ready";
}

void probeNew()
{
    if (app.busy || !app.tools.ready()) return;
    std::vector<std::pair<int, std::wstring>> todo;
    for (int i = 0; i < int(app.items.size()); ++i) {
        const Item &it = app.items[i];
        if (!it.probed && it.kind != core::Kind::Other && it.kind != core::Kind::Packed) todo.push_back({i, it.path});
    }
    if (todo.empty()) return;
    app.status = L"Detecting codecs...";
    const core::Tools tools = app.tools;
    background([todo, tools] {
        for (const auto &entry : todo) {
            if (app.cancel) break;
            const core::MediaInfo info = core::probe(entry.second, tools);
            const int row = entry.first;
            post([row, info] { app.items[row].info = info; app.items[row].probed = true; repaint(); });
        }
    }, [] { app.status = toolStatus(); });
}

void addPaths(const std::vector<std::wstring> &paths)
{
    if (app.busy) return;
    std::set<std::wstring> known;
    for (const Item &it : app.items) known.insert(it.path);
    for (const std::wstring &file : core::expandPaths(paths)) {
        if (!known.insert(file).second) continue;
        Item item;
        item.path = file;
        item.name = core::fileName(file);
        item.kind = core::detectKind(file);
        item.size = core::fileSize(file);
        app.items.push_back(std::move(item));
    }
    app.overall = 0;
    probeNew();
    repaint();
}

void inspectTools()
{
    app.status = L"Checking FFmpeg and NVENC...";
    auto found = std::make_shared<core::Tools>(ffmpeg::locate());
    background([found] { ffmpeg::inspect(*found); }, [found] {
        app.tools = *found;
        app.status = toolStatus();
        for (Item &it : app.items) it.probed = it.info.ok;
        probeNew();
    });
}

void offerDownload()
{
    if (app.busy) return;
    const std::wstring text = L"Video, audio and image compression need FFmpeg, which was not found.\n\n"
                              L"Download it now (well over 100 MB) from github.com/BtbN/FFmpeg-Builds into\n"
                              + ffmpeg::installDir() + L"?";
    if (MessageBoxW(app.hwnd, text.c_str(), APP_NAME, MB_YESNO | MB_ICONQUESTION) != IDYES) return;
    app.downloading = true;
    app.overall = 0;
    app.status = L"Downloading FFmpeg...";
    auto error = std::make_shared<std::wstring>();
    background([error] {
        int last = -1;
        *error = ffmpeg::download(app.cancel, [&](double f) {
            const int percent = int(f * 100);
            if (percent != last) { last = percent; post([f] { app.overall = f; repaint(); }); }
        });
    }, [error] {
        app.downloading = false;
        app.overall = 0;
        app.status = toolStatus();
        if (error->empty()) inspectTools();
        else if (*error != L"Cancelled") MessageBoxW(app.hwnd, error->c_str(), APP_NAME, MB_ICONWARNING);
    });
}

void start()
{
    if (app.busy || app.items.empty()) return;
    std::vector<std::pair<int, Item>> todo;
    for (int i = 0; i < int(app.items.size()); ++i)
        if (!app.items[i].finished) todo.push_back({i, app.items[i]});
    if (todo.empty()) { app.status = L"Everything in the list is already done"; repaint(); return; }
    const core::Options options = app.options;
    const core::Tools tools = app.tools;
    app.overall = 0;
    app.status = L"Compressing...";
    background([todo, options, tools] {
        for (std::size_t n = 0; n < todo.size() && !app.cancel; ++n) {
            const int row = todo[n].first;
            const Item &it = todo[n].second;
            const double total = double(todo.size());
            post([row] { app.items[row].progress = 0; repaint(); });
            const bool media = it.kind != core::Kind::Other && it.kind != core::Kind::Packed;
            const core::MediaInfo info = it.probed || !media ? it.info : core::probe(it.path, tools);
            ULONGLONG last = 0;
            const core::Result r = core::compress(it.path, it.kind, info, options, tools, app.cancel, [&](double f) {
                if (GetTickCount64() - last < 100) return;
                last = GetTickCount64();
                post([row, f, n, total] { app.items[row].progress = f; app.overall = (n + f) / total; repaint(); });
            });
            post([row, r, n, total] {
                Item &item = app.items[row];
                item.progress = -1;
                item.result = r;
                item.finished = r.ok;
                app.overall = (n + 1) / total;
                repaint();
            });
        }
    }, [] {
        app.status = app.cancel ? L"Cancelled" : L"Finished";
        FLASHWINFO flash{ sizeof(flash), app.hwnd, FLASHW_TRAY | FLASHW_TIMERNOFG, 3, 0 };
        FlashWindowEx(&flash);
    });
}

// --- native dialogs ------------------------------------------------------------
std::vector<std::wstring> pick(bool folders, bool many)
{
    std::vector<std::wstring> out;
    IFileOpenDialog *dialog = nullptr;
    if (FAILED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&dialog)))) return out;
    DWORD flags = 0;
    dialog->GetOptions(&flags);
    dialog->SetOptions(flags | FOS_FORCEFILESYSTEM | (folders ? FOS_PICKFOLDERS : 0) | (many ? FOS_ALLOWMULTISELECT : 0));
    IShellItemArray *array = nullptr;
    if (SUCCEEDED(dialog->Show(app.hwnd)) && SUCCEEDED(dialog->GetResults(&array))) {
        DWORD count = 0;
        array->GetCount(&count);
        for (DWORD i = 0; i < count; ++i) {
            IShellItem *item = nullptr;
            PWSTR path = nullptr;
            if (FAILED(array->GetItemAt(i, &item))) continue;
            if (SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH, &path))) { out.push_back(path); CoTaskMemFree(path); }
            item->Release();
        }
        array->Release();
    }
    dialog->Release();
    return out;
}

// --- drawing -------------------------------------------------------------------
void roundPath(gp::GraphicsPath &p, const gp::RectF &r, float radius)
{
    const float d = min(radius * 2, min(r.Width, r.Height));
    if (d <= 0) { p.AddRectangle(r); return; }
    p.AddArc(r.X, r.Y, d, d, 180, 90);
    p.AddArc(r.X + r.Width - d, r.Y, d, d, 270, 90);
    p.AddArc(r.X + r.Width - d, r.Y + r.Height - d, d, d, 0, 90);
    p.AddArc(r.X, r.Y + r.Height - d, d, d, 90, 90);
    p.CloseFigure();
}

void box(gp::Graphics &g, const gp::RectF &r, float radius, gp::Color fill, gp::Color line = gp::Color(0, 0, 0, 0))
{
    gp::GraphicsPath path;
    roundPath(path, r, radius);
    gp::SolidBrush brush(fill);
    g.FillPath(&brush, &path);
    if (line.GetA()) { gp::Pen pen(line, 1); g.DrawPath(&pen, &path); }
}

enum class Align { Left, Center, Right };

void text(gp::Graphics &g, const std::wstring &s, const gp::RectF &r, float size, gp::Color color,
          Align align = Align::Left, bool bold = false, bool path = false)
{
    static const wchar_t *face = gp::FontFamily(L"Segoe UI").IsAvailable() ? L"Segoe UI" : L"Tahoma";
    gp::Font font(face, size, bold ? gp::FontStyleBold : gp::FontStyleRegular, gp::UnitPixel);
    gp::StringFormat format;
    format.SetAlignment(align == Align::Left ? gp::StringAlignmentNear : align == Align::Center ? gp::StringAlignmentCenter : gp::StringAlignmentFar);
    format.SetLineAlignment(gp::StringAlignmentCenter);
    format.SetFormatFlags(gp::StringFormatFlagsNoWrap);
    format.SetTrimming(path ? gp::StringTrimmingEllipsisPath : gp::StringTrimmingEllipsisCharacter);
    gp::SolidBrush brush(color);
    g.DrawString(s.c_str(), int(s.size()), &font, r, &format, &brush);
}

bool hovered(Act act, int arg) { return app.hover.act == act && app.hover.arg == arg; }

enum class Style { Primary, Ghost, Muted };

void button(gp::Graphics &g, const gp::RectF &r, const std::wstring &label, Style style, Act act, bool enabled, int arg = 0)
{
    const bool hot = enabled && hovered(act, arg);
    gp::Color fill, line, ink;
    if (style == Style::Primary) { fill = hot ? gp::Color(255, 70, 218, 255) : kBlue; line = fill; ink = gp::Color(255, 2, 10, 20); }
    else if (style == Style::Ghost) { fill = hot ? gp::Color(255, 18, 42, 58) : gp::Color(255, 11, 26, 38); line = gp::Color(150, 0, 200, 255); ink = gp::Color(255, 140, 226, 255); }
    else { fill = hot ? gp::Color(255, 34, 38, 54) : gp::Color(255, 22, 26, 40); line = kLine; ink = kText1; }
    if (!enabled) { fill = gp::Color(255, 20, 23, 34); line = kLine; ink = kText3; }
    box(g, r, 9, fill, line);
    text(g, label, r, 13, ink, Align::Center, style == Style::Primary);
    if (enabled) app.hits.push_back({r, act, arg});
}

gp::Color kindColor(core::Kind k)
{
    switch (k) {
    case core::Kind::Video: return gp::Color(255, 120, 110, 255);
    case core::Kind::Audio: return gp::Color(255, 255, 170, 60);
    case core::Kind::Image: return gp::Color(255, 0, 220, 150);
    case core::Kind::Packed: return gp::Color(255, 240, 100, 190);
    default: return gp::Color(255, 0, 180, 240);
    }
}

void drawRow(gp::Graphics &g, const Item &it, int index, const gp::RectF &r)
{
    const bool hot = app.hover.arg == index && app.hover.act == Act::Remove;
    box(g, r, 10, gp::Color(hot ? 255 : 215, 16, 21, 38), kLine);
    const gp::Color accent = kindColor(it.kind);
    const gp::RectF badge(r.X + 12, r.Y + 14, 58, 28);
    box(g, badge, 8, gp::Color(36, accent.GetR(), accent.GetG(), accent.GetB()));
    text(g, core::kindName(it.kind), badge, 11.5f, accent, Align::Center, true);

    const float right = r.X + r.Width - 44, stateW = 150;
    const float nameW = right - stateW - (r.X + 82) - 8;
    text(g, it.name, gp::RectF(r.X + 82, r.Y + 7, nameW, 22), 13.5f, kText1, Align::Left, true);

    std::wstring detail;
    if (it.info.ok) detail = core::widen(it.info.describe()) + L"   \u2022   ";
    else if (it.probed) detail = L"unreadable, will be kept lossless   \u2022   ";
    detail += core::formatSize(it.size);
    if (it.finished && !it.result.skipped) detail += L"  \u2192  " + core::formatSize(it.result.after);
    text(g, detail, gp::RectF(r.X + 82, r.Y + 29, nameW, 20), 12, kText3);

    const gp::RectF state(right - stateW, r.Y + 7, stateW, r.Height - 14);
    if (it.progress >= 0) {
        text(g, std::to_wstring(int(it.progress * 100)) + L"%", gp::RectF(state.X, state.Y, state.Width, 24), 13, kBlue, Align::Right, true);
        const gp::RectF track(state.X + 40, state.Y + 31, state.Width - 40, 5);
        box(g, track, 3, kField);
        box(g, gp::RectF(track.X, track.Y, track.Width * float(it.progress), track.Height), 3, kBlue);
    } else if (it.finished && it.result.skipped) {
        text(g, L"Kept original", state, 12.5f, kAmber, Align::Right);
    } else if (it.finished && it.kind == core::Kind::Packed) {
        text(g, L"Unpacked", state, 13, kGreen, Align::Right, true);
    } else if (it.finished) {
        const double saved = it.result.before ? 100.0 * (1.0 - double(it.result.after) / double(it.result.before)) : 0;
        text(g, L"\u2212" + std::to_wstring(int(saved)) + L"%", state, 17, kGreen, Align::Right, true);
    } else if (!it.result.message.empty()) {
        text(g, it.result.message, state, 11.5f, kRed, Align::Right);
    } else {
        text(g, L"Waiting", state, 12.5f, kText3, Align::Right);
    }

    if (!app.busy) {
        const gp::RectF x(r.X + r.Width - 36, r.Y + 14, 28, 28);
        if (hot) box(g, x, 8, gp::Color(255, 56, 22, 30));
        text(g, L"\u00d7", x, 18, hot ? kRed : kText3, Align::Center);
        app.hits.push_back({x, Act::Remove, index});
    }
}

// A labelled group of segmented choices; wraps to two rows when there are many.
float chips(gp::Graphics &g, float x, float y, float w, const wchar_t *label, std::initializer_list<const wchar_t *> names,
            int selected, Act act, int perRow)
{
    text(g, label, gp::RectF(x, y, w, 18), 11, kText3, Align::Left, true);
    y += 22;
    const int count = int(names.size()), rows = (count + perRow - 1) / perRow;
    const float cell = (w - 6) / perRow;
    box(g, gp::RectF(x, y, w, rows * 27.0f + 6), 10, kField, kLine);
    int i = 0;
    for (const wchar_t *name : names) {
        const gp::RectF r(x + 3 + (i % perRow) * cell, y + 3 + (i / perRow) * 27.0f, cell, 27);
        const bool on = i == selected;
        if (on) box(g, r, 8, kBlue);
        else if (hovered(act, i) && !app.busy) box(g, r, 8, gp::Color(255, 26, 34, 54));
        text(g, name, r, 12.5f, on ? gp::Color(255, 2, 10, 20) : kText2, Align::Center, on);
        if (!app.busy) app.hits.push_back({r, act, i});
        ++i;
    }
    return y + rows * 27.0f + 6 + 10;
}

void drawPanel(gp::Graphics &g, const gp::RectF &panel)
{
    box(g, panel, 14, kCard, kLine);
    const float x = panel.X + 16, w = panel.Width - 32;
    float y = panel.Y + 14;
    y = chips(g, x, y, w, L"PRESET", {L"Smallest", L"Balanced", L"Fastest"}, int(app.options.preset), Act::Preset, 3);
    const wchar_t *hint = app.options.preset == core::Preset::Smallest ? L"\u2605 BEST COMPRESSION  (slowest)"
                        : app.options.preset == core::Preset::Balanced ? L"Good size at a reasonable speed"
                        : L"Uses NVENC when your GPU has it";
    text(g, hint, gp::RectF(x, y - 11, w, 18), 11.5f, app.options.preset == core::Preset::Smallest ? kGreen : kText3);
    y += 16;
    y = chips(g, x, y, w, L"VIDEO CODEC", {L"Auto", L"H.264", L"H.265", L"AV1", L"VP9", L"H.266"}, int(app.options.video), Act::Video, 3);
    y = chips(g, x, y, w, L"AUDIO FORMAT", {L"Auto", L"Opus", L"AAC", L"MP3", L"FLAC", L"Vorbis", L"AC-3"}, int(app.options.audio), Act::Audio, 4);
    y = chips(g, x, y, w, L"IMAGE FORMAT", {L"Auto", L"AVIF", L"WebP", L"JPEG", L"JPEG XL", L"PNG"}, int(app.options.image), Act::Image, 3);
    y = chips(g, x, y, w, L"OTHER FILES (LOSSLESS)", {L"Auto", L"zstd", L"xz (LZMA2)"}, int(app.options.file), Act::Files, 3);

    text(g, L"SAVE TO", gp::RectF(x, y, w, 18), 11, kText3, Align::Left, true);
    y += 22;
    const bool custom = !app.options.outputDir.empty();
    const gp::RectF field(x, y, custom ? w - 40 : w, 32);
    box(g, field, 9, hovered(Act::Output, 0) && !app.busy ? gp::Color(255, 22, 30, 48) : kField, kLine);
    text(g, custom ? app.options.outputDir : L"Same folder as each file", gp::RectF(field.X + 10, field.Y, field.Width - 20, field.Height),
         12.5f, custom ? kText1 : kText2, Align::Left, false, true);
    if (!app.busy) app.hits.push_back({field, Act::Output, 0});
    if (custom) button(g, gp::RectF(x + w - 32, y, 32, 32), L"\u00d7", Style::Muted, Act::ResetOutput, !app.busy);
}

void paint(gp::Graphics &g, float W, float H)
{
    app.hits.clear();
    // header
    if (app.icon) {
        HDC dc = g.GetHDC();
        DrawIconEx(dc, int(20 * app.scale), int(16 * app.scale), app.icon, int(40 * app.scale), int(40 * app.scale), 0, nullptr, DI_NORMAL);
        g.ReleaseHDC(dc);
    }
    text(g, APP_NAME, gp::RectF(68, 12, 300, 28), 22, kText1, Align::Left, true);
    text(g, L"Compress anything, keep the originals", gp::RectF(69, 40, 320, 18), 12, kText3);

    // FFmpeg / NVENC pill
    const bool ready = app.tools.ready(), nvenc = !app.tools.nvenc.empty();
    const std::wstring pill = !ready ? L"Get FFmpeg" : nvenc ? L"FFmpeg \u2022 NVENC" : L"FFmpeg \u2022 CPU only";
    const gp::RectF pr(W - 190, 20, 170, 30);
    const gp::Color tone = !ready ? kAmber : nvenc ? kGreen : kBlue;
    box(g, pr, 15, gp::Color(!ready && hovered(Act::GetFfmpeg, 0) ? 70 : 32, tone.GetR(), tone.GetG(), tone.GetB()),
        gp::Color(130, tone.GetR(), tone.GetG(), tone.GetB()));
    text(g, pill, pr, 12, tone, Align::Center, true);
    if (!ready && !app.busy) app.hits.push_back({pr, Act::GetFfmpeg, 0});

    const float top = 72, bottom = H - 86, panelW = 308;
    const gp::RectF list(16, top, W - panelW - 44, bottom - top);
    drawPanel(g, gp::RectF(W - panelW - 16, top, panelW, bottom - top));

    // file list
    box(g, list, 14, kCard, kLine);
    button(g, gp::RectF(list.X + 14, list.Y + 14, 100, 32), L"+ Add files", Style::Ghost, Act::AddFiles, !app.busy);
    button(g, gp::RectF(list.X + 122, list.Y + 14, 104, 32), L"+ Add folder", Style::Ghost, Act::AddFolder, !app.busy);
    button(g, gp::RectF(list.X + list.Width - 84, list.Y + 14, 70, 32), L"Clear", Style::Muted, Act::Clear, !app.busy && !app.items.empty());
    std::uint64_t total = 0;
    for (const Item &it : app.items) total += it.size;
    if (!app.items.empty())
        text(g, std::to_wstring(app.items.size()) + (app.items.size() == 1 ? L" file  \u2022  " : L" files  \u2022  ") + core::formatSize(total),
             gp::RectF(list.X + 236, list.Y + 14, list.Width - 330, 32), 12, kText3, Align::Right);

    const gp::RectF view(list.X + 14, list.Y + 58, list.Width - 28, list.Height - 72);
    const float rowH = 56, gap = 8, content = app.items.size() * (rowH + gap) - gap;
    app.maxScroll = max(0.0f, content - view.Height);
    app.scroll = min(max(app.scroll, 0.0f), app.maxScroll);

    if (app.items.empty()) {
        gp::GraphicsPath dash;
        roundPath(dash, view, 14);
        gp::Pen pen(gp::Color(90, 0, 200, 255), 1.5f);
        pen.SetDashStyle(gp::DashStyleDash);
        g.DrawPath(&pen, &dash);
        const float mid = view.Y + view.Height / 2;
        text(g, L"Drop files or folders here", gp::RectF(view.X, mid - 34, view.Width, 30), 19, kText1, Align::Center, true);
        text(g, L"Video, audio, images, text and any other file", gp::RectF(view.X, mid + 2, view.Width, 22), 13, kText3, Align::Center);
        if (!app.busy) app.hits.push_back({view, Act::AddFiles, 1});
    } else {
        const bool scrolls = app.maxScroll > 0;
        const float rowW = view.Width - (scrolls ? 14 : 0);
        const gp::GraphicsState state = g.Save();
        g.SetClip(view);
        const std::size_t first = std::size_t(app.scroll / (rowH + gap));
        for (std::size_t i = first; i < app.items.size(); ++i) {
            const float y = view.Y + i * (rowH + gap) - app.scroll;
            if (y > view.Y + view.Height) break;
            const std::size_t hitsBefore = app.hits.size();
            drawRow(g, app.items[i], int(i), gp::RectF(view.X, y, rowW, rowH));
            // Rows scrolled partly out of view must not be clickable outside it.
            if (app.hits.size() > hitsBefore) {
                const gp::RectF &h = app.hits.back().r;
                if (h.Y < view.Y || h.Y + h.Height > view.Y + view.Height) app.hits.pop_back();
            }
        }
        g.Restore(state);
        if (scrolls) {
            app.trackTop = view.Y;
            app.trackHeight = view.Height;
            app.thumbHeight = max(30.0f, view.Height * view.Height / content);
            const float ty = view.Y + (view.Height - app.thumbHeight) * app.scroll / app.maxScroll;
            const gp::RectF thumb(view.X + view.Width - 7, ty, 7, app.thumbHeight);
            box(g, thumb, 4, gp::Color(app.dragThumb || hovered(Act::ScrollBar, 0) ? 220 : 120, 90, 130, 170));
            app.hits.push_back({gp::RectF(view.X + view.Width - 10, view.Y, 10, view.Height), Act::ScrollBar, 0});
        }
    }

    // bottom bar
    const gp::RectF bar(16, H - 74, W - 32, 58);
    box(g, bar, 14, kCard, kLine);
    std::uint64_t before = 0, after = 0;
    int failed = 0;
    for (const Item &it : app.items) {
        if (it.finished && !it.result.skipped && it.kind != core::Kind::Packed) { before += it.result.before; after += it.result.after; }
        if (!it.finished && !it.result.message.empty()) ++failed;
    }
    std::wstring summary = app.status;
    if (before) summary += L"   \u2022   saved " + core::formatSize(before - after) + L" of " + core::formatSize(before);
    if (failed) summary += L"   \u2022   " + std::to_wstring(failed) + L" failed";
    const float barW = bar.Width - 200;
    text(g, summary, gp::RectF(bar.X + 18, bar.Y + 8, barW - 100, 22), 13, kText2);
    const gp::RectF track(bar.X + 18, bar.Y + 37, barW, 7);
    box(g, track, 4, kField);
    if (app.overall > 0) box(g, gp::RectF(track.X, track.Y, max(7.0f, track.Width * float(app.overall)), track.Height), 4,
                             app.overall >= 1 ? kGreen : kBlue);
    if (app.busy || before)
        button(g, gp::RectF(bar.X + barW - 62, bar.Y + 6, 80, 26), app.busy ? L"Cancel" : L"Show", Style::Muted,
               app.busy ? Act::Cancel : Act::OpenFolder, true);
    button(g, gp::RectF(bar.X + bar.Width - 166, bar.Y + 9, 152, 40), app.busy ? L"Working..." : L"Compress", Style::Primary,
           Act::Start, !app.busy && !app.items.empty());
}

// The background is cubicGradient() run diagonally, the same call SEP Encryptor's look comes from.
void buildBackground(HDC dc, int w, int h)
{
    if (app.back && app.backW == w && app.backH == h) return;
    if (app.back) DeleteObject(app.back);
    app.back = CreateCompatibleBitmap(dc, w, h);
    app.backW = w;
    app.backH = h;
    HDC mem = CreateCompatibleDC(dc);
    HGDIOBJ old = SelectObject(mem, app.back);
    {
        const auto stops = cubic::gradient({5, 5, 16}, {0, 51, 68}, 20, 3.0);
        std::vector<gp::Color> colors;
        std::vector<gp::REAL> positions;
        for (const auto &s : stops) {
            colors.emplace_back(255, s.color.r, s.color.g, s.color.b);
            positions.push_back(s.t);
        }
        gp::Graphics g(mem);
        // CSS "to bottom right": the colour follows the projection onto the (1,1) diagonal.
        const float far_ = (w + h) / 2.0f;
        gp::LinearGradientBrush brush(gp::PointF(0, 0), gp::PointF(far_, far_), colors.front(), colors.back());
        brush.SetInterpolationColors(colors.data(), positions.data(), int(colors.size()));
        brush.SetWrapMode(gp::WrapModeTileFlipXY);
        g.FillRectangle(&brush, 0, 0, w, h);
    }
    SelectObject(mem, old);
    DeleteDC(mem);
}

void onPaint()
{
    PAINTSTRUCT ps;
    HDC screen = BeginPaint(app.hwnd, &ps);
    RECT rc;
    GetClientRect(app.hwnd, &rc);
    if (rc.right > 0 && rc.bottom > 0) {
        HDC mem = CreateCompatibleDC(screen);
        HBITMAP buffer = CreateCompatibleBitmap(screen, rc.right, rc.bottom);
        HGDIOBJ old = SelectObject(mem, buffer);
        buildBackground(screen, rc.right, rc.bottom);
        HDC back = CreateCompatibleDC(screen);
        HGDIOBJ oldBack = SelectObject(back, app.back);
        BitBlt(mem, 0, 0, rc.right, rc.bottom, back, 0, 0, SRCCOPY);
        SelectObject(back, oldBack);
        DeleteDC(back);
        {
            gp::Graphics g(mem);
            g.SetSmoothingMode(gp::SmoothingModeAntiAlias);
            g.SetTextRenderingHint(gp::TextRenderingHintClearTypeGridFit);
            g.ScaleTransform(app.scale, app.scale);
            paint(g, rc.right / app.scale, rc.bottom / app.scale);
        }
        BitBlt(screen, 0, 0, rc.right, rc.bottom, mem, 0, 0, SRCCOPY);
        SelectObject(mem, old);
        DeleteObject(buffer);
        DeleteDC(mem);
    }
    EndPaint(app.hwnd, &ps);
}

// --- input ---------------------------------------------------------------------
Hit hitAt(float x, float y)
{
    for (auto it = app.hits.rbegin(); it != app.hits.rend(); ++it)
        if (it->r.Contains(x, y)) return *it;
    return {{}, Act::None, 0};
}

void dragTo(float y)
{
    const float span = app.trackHeight - app.thumbHeight;
    if (span > 0) app.scroll = (y - app.dragOffset - app.trackTop) / span * app.maxScroll;
    repaint();
}

// A new setting means finished files can be compressed again.
void resetFinished()
{
    for (Item &it : app.items) { it.finished = false; it.result = {}; }
    app.overall = 0;
    app.status = toolStatus();
}

void click(const Hit &h, float y)
{
    // The clickable areas can be one frame old, so check again.
    if (app.busy && h.act != Act::Cancel && h.act != Act::ScrollBar && h.act != Act::OpenFolder) return;
    const core::Options before = app.options;
    switch (h.act) {
    case Act::AddFiles: addPaths(pick(false, true)); break;
    case Act::AddFolder: addPaths(pick(true, true)); break;
    case Act::Clear: app.items.clear(); app.overall = 0; app.scroll = 0; app.status = toolStatus(); break;
    case Act::Remove:
        if (h.arg < int(app.items.size())) app.items.erase(app.items.begin() + h.arg);
        break;
    case Act::Preset: app.options.preset = core::Preset(h.arg); break;
    case Act::Video: app.options.video = core::VideoCodec(h.arg); break;
    case Act::Audio: app.options.audio = core::AudioFormat(h.arg); break;
    case Act::Image: app.options.image = core::ImageFormat(h.arg); break;
    case Act::Files: app.options.file = core::FileFormat(h.arg); break;
    case Act::Output: {
        const auto picked = pick(true, false);
        if (!picked.empty()) app.options.outputDir = picked[0];
        break;
    }
    case Act::ResetOutput: app.options.outputDir.clear(); break;
    case Act::Start: start(); break;
    case Act::Cancel: app.cancel = true; app.status = L"Cancelling..."; break;
    case Act::GetFfmpeg: offerDownload(); break;
    case Act::OpenFolder:
        for (const Item &it : app.items)
            if (it.finished && !it.result.output.empty()) {
                const std::wstring args = L"/select,\"" + it.result.output + L"\"";
                ShellExecuteW(app.hwnd, L"open", L"explorer.exe", args.c_str(), nullptr, SW_SHOWNORMAL);
                break;
            }
        break;
    case Act::ScrollBar: {
        const float thumbY = app.trackTop + (app.trackHeight - app.thumbHeight) * (app.maxScroll ? app.scroll / app.maxScroll : 0);
        app.dragOffset = y >= thumbY && y <= thumbY + app.thumbHeight ? y - thumbY : app.thumbHeight / 2;
        app.dragThumb = true;
        SetCapture(app.hwnd);
        dragTo(y);
        break;
    }
    default: break;
    }
    if (before.preset != app.options.preset || before.video != app.options.video || before.audio != app.options.audio
        || before.image != app.options.image || before.file != app.options.file || before.outputDir != app.options.outputDir) resetFinished();
    repaint();
}

LRESULT CALLBACK proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp)
{
    const float x = GET_X_LPARAM(lp) / app.scale, y = GET_Y_LPARAM(lp) / app.scale;
    switch (msg) {
    case WM_PAINT: onPaint(); return 0;
    case WM_ERASEBKGND: return 1;
    case WM_SIZE: repaint(); return 0;
    case WM_GETMINMAXINFO: {
        auto *info = reinterpret_cast<MINMAXINFO *>(lp);
        info->ptMinTrackSize = { LONG(940 * app.scale), LONG(700 * app.scale) };
        return 0;
    }
    case WM_DPICHANGED: {
        app.scale = HIWORD(wp) / 96.0f;
        const RECT *r = reinterpret_cast<RECT *>(lp);
        SetWindowPos(hwnd, nullptr, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE);
        return 0;
    }
    case WM_MOUSEMOVE: {
        if (app.dragThumb) { dragTo(y); return 0; }
        const Hit h = hitAt(x, y);
        if (h.act != app.hover.act || h.arg != app.hover.arg) { app.hover = h; repaint(); }
        TRACKMOUSEEVENT track{ sizeof(track), TME_LEAVE, hwnd, 0 };
        TrackMouseEvent(&track);
        return 0;
    }
    case WM_MOUSELEAVE: app.hover = {{}, Act::None, 0}; repaint(); return 0;
    case WM_SETCURSOR:
        if (LOWORD(lp) == HTCLIENT) {
            SetCursor(LoadCursorW(nullptr, app.hover.act != Act::None ? IDC_HAND : IDC_ARROW));
            return TRUE;
        }
        break;
    case WM_LBUTTONDOWN: click(hitAt(x, y), y); return 0;
    case WM_LBUTTONUP:
        if (app.dragThumb) { app.dragThumb = false; ReleaseCapture(); repaint(); }
        return 0;
    case WM_MOUSEWHEEL:
        app.scroll -= GET_WHEEL_DELTA_WPARAM(wp) / 120.0f * 64;
        repaint();
        return 0;
    case WM_KEYDOWN:
        if (wp == 'O' && GetKeyState(VK_CONTROL) < 0 && !app.busy) addPaths(pick(false, true));
        else if (wp == VK_RETURN) start();
        else if (wp == VK_ESCAPE && app.busy) app.cancel = true;
        return 0;
    case WM_DROPFILES: {
        const HDROP drop = reinterpret_cast<HDROP>(wp);
        std::vector<std::wstring> paths;
        const UINT count = DragQueryFileW(drop, 0xFFFFFFFF, nullptr, 0);
        for (UINT i = 0; i < count; ++i) {
            std::wstring p(DragQueryFileW(drop, i, nullptr, 0), L'\0');
            DragQueryFileW(drop, i, &p[0], UINT(p.size()) + 1);
            paths.push_back(p);
        }
        DragFinish(drop);
        if (app.busy) app.status = L"Wait for the current job to finish before adding files";
        addPaths(paths);
        repaint();
        return 0;
    }
    case WM_APP_UI: {
        std::unique_ptr<std::function<void()>> fn(reinterpret_cast<std::function<void()> *>(lp));
        (*fn)();
        return 0;
    }
    case WM_CLOSE:
        if (app.busy && !app.downloading &&
            MessageBoxW(hwnd, L"A job is still running. Stop it and close?", APP_NAME, MB_YESNO | MB_ICONQUESTION) != IDYES)
            return 0;
        app.cancel = true;
        if (app.worker.joinable()) app.worker.join();
        DestroyWindow(hwnd);
        return 0;
    case WM_DESTROY: PostQuitMessage(0); return 0;
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

}

int run(HINSTANCE instance, int show, const std::vector<std::wstring> &paths)
{
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    gp::GdiplusStartupInput input;
    ULONG_PTR gdiplus = 0;
    gp::GdiplusStartup(&gdiplus, &input, nullptr);

    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = proc;
    wc.hInstance = instance;
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1));
    wc.lpszClassName = L"CubicPressWindow";
    RegisterClassExW(&wc);

    HDC screen = GetDC(nullptr);
    app.scale = GetDeviceCaps(screen, LOGPIXELSX) / 96.0f;
    ReleaseDC(nullptr, screen);
    app.icon = static_cast<HICON>(LoadImageW(instance, MAKEINTRESOURCEW(1), IMAGE_ICON, 256, 256, LR_DEFAULTCOLOR));

    RECT r{ 0, 0, LONG(1080 * app.scale), LONG(700 * app.scale) };
    AdjustWindowRectEx(&r, WS_OVERLAPPEDWINDOW, FALSE, 0);
    app.hwnd = CreateWindowExW(0, wc.lpszClassName, APP_NAME, WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT,
                               r.right - r.left, r.bottom - r.top, nullptr, nullptr, instance, nullptr);
    const BOOL dark = TRUE;
    DwmSetWindowAttribute(app.hwnd, 20 /* immersive dark title bar */, &dark, sizeof(dark));
    DragAcceptFiles(app.hwnd, TRUE);
    ShowWindow(app.hwnd, show);

    // List the files first: with no tools set yet this starts no job, and inspectTools() probes them afterwards.
    addPaths(paths);
    app.tools = ffmpeg::locate();
    if (app.tools.ready()) inspectTools();
    else { app.status = toolStatus(); UpdateWindow(app.hwnd); offerDownload(); }

    MSG msg;
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    if (app.worker.joinable()) app.worker.join();
    if (app.back) DeleteObject(app.back);
    if (app.icon) DestroyIcon(app.icon);
    gp::GdiplusShutdown(gdiplus);
    CoUninitialize();
    return 0;
}

}
