// The window: one custom-drawn surface (GDI+) in the ProElectricCoder style, background from cubic::gradient().
// All layout is in 96-DPI units; paint() records the clickable areas it draws, so hit testing cannot drift.
// Dropdowns are drawn here too; only typed values use a real EDIT control.
#include "gui.h"
#include "app_info.h"
#include "core.h"
#include "cubic_gradient.h"
#include "ffmpeg.h"

#include <windowsx.h>
#include <commctrl.h>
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
    bool custom = false;                  // has its own settings
    core::Options own;
};

enum class Act { None, AddFiles, AddFolder, Clear, Remove, Select, Field, RowField, MenuItem, MenuBack, Tab,
                 Output, ResetOutput, UseGlobal, CopyCommand, Start, Cancel, GetFfmpeg, OpenFolder, ScrollBar };
struct Hit { gp::RectF r; Act act; int arg; };

// One dropdown (or text box): what it shows, what it offers and what a choice does to the settings.
struct Choice { std::wstring label, tag; std::function<void(core::Options &)> apply; };
struct Field {
    int row = -1;                          // -1 = settings for all files
    std::wstring value;
    std::vector<Choice> choices;           // empty = a text box
    std::function<void(core::Options &, const std::wstring &)> typed;   // "Custom..." or the text box
    std::wstring initial;
};

struct App {
    HWND hwnd = nullptr;
    float scale = 1;
    core::Tools tools;
    std::vector<Item> items;
    core::Options options;
    std::wstring status = L"Ready";
    bool busy = false, downloading = false;
    double overall = 0;
    int selected = -1, tab = 0;            // tab: video, audio, image, other
    float scroll = 0, maxScroll = 0;
    bool dragThumb = false;
    float dragOffset = 0, trackTop = 0, trackHeight = 0, thumbHeight = 0;
    std::atomic<bool> cancel{false};
    std::thread worker;
    std::vector<Hit> hits;
    std::vector<Field> fields;             // rebuilt by every paint, like hits
    bool menuOpen = false;
    Field menu;
    gp::RectF menuAnchor;
    HWND edit = nullptr;
    Field editing;
    HFONT editFont = nullptr;
    HBRUSH editBrush = nullptr;
    Hit hover{ {}, Act::None, 0 };
    HBITMAP back = nullptr;               // gradient background, rebuilt on resize
    int backW = 0, backH = 0;
    HICON icon = nullptr;
};
App app;

const core::Options &effective(const Item &it) { return it.custom ? it.own : app.options; }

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

void closeEdit(bool commit);

void start()
{
    if (app.busy || app.items.empty()) return;
    app.menuOpen = false;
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
            const core::Result r = core::compress(it.path, it.kind, info, it.custom ? it.own : options, tools, app.cancel, [&](double f) {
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

// --- settings ------------------------------------------------------------------
bool isMedia(core::Kind k) { return k == core::Kind::Video || k == core::Kind::Audio || k == core::Kind::Image; }

// A new setting means finished files can be compressed again.
void resetFinished(int row)
{
    for (int i = 0; i < int(app.items.size()); ++i) {
        Item &it = app.items[i];
        if (row >= 0 ? i != row : it.custom) continue;
        it.finished = false;
        it.result = {};
    }
    app.overall = 0;
    app.status = toolStatus();
}

void change(int row, const std::function<void(core::Options &)> &apply)
{
    if (app.busy || row >= int(app.items.size())) return;
    if (row >= 0) {
        Item &it = app.items[row];
        if (!it.custom) { it.own = app.options; it.custom = true; }
        apply(it.own);
    } else {
        apply(app.options);
    }
    resetFinished(row);
}

template <class T>
Choice pickOne(const wchar_t *label, const wchar_t *tag, T core::Options::*member, T value)
{
    return {label, tag, [member, value](core::Options &o) { o.*member = value; }};
}

bool toInt(const std::wstring &s, int low, int high, int &out)
{
    const int n = _wtoi(s.c_str());
    if (n < low) return false;
    out = min(n, high);
    return true;
}

std::wstring number(int n) { return std::to_wstring(n); }

// A dropdown of plain numbers, with "as source / automatic" first and an optional "Custom...".
Field numbers(int row, int current, int core::Options::*member, const wchar_t *zero, int zeroValue,
              std::initializer_list<int> list, const wchar_t *unit, int low, int high)
{
    Field f;
    f.row = row;
    f.value = current == zeroValue ? zero : number(current) + unit;
    f.choices.push_back(pickOne(zero, L"", member, zeroValue));
    for (int n : list)
        f.choices.push_back({number(n) + unit, L"", [member, n](core::Options &o) { o.*member = n; }});
    if (high) {
        f.typed = [member, low, high](core::Options &o, const std::wstring &s) {
            int n = 0;
            if (toInt(s, low, high, n)) o.*member = n;
        };
        f.initial = current > 0 ? number(current) : L"";
    }
    return f;
}

Field presetField(int row, const core::Options &o)
{
    using P = core::Preset;
    Field f;
    f.row = row;
    f.choices = { pickOne(L"Smallest", L"Smallest", &core::Options::preset, P::Smallest),
                  pickOne(L"Balanced", L"", &core::Options::preset, P::Balanced),
                  pickOne(L"Fastest", L"Fastest", &core::Options::preset, P::Fastest) };
    f.value = f.choices[int(o.preset)].label;
    return f;
}

Field videoField(int row, const core::Options &o)
{
    using V = core::VideoCodec;
    const auto c = &core::Options::video;
    Field f;
    f.row = row;
    f.choices = { pickOne(L"Automatic", L"", c, V::Auto),
                  pickOne(L"AVC (H.264)", L"Fastest", c, V::H264),
                  pickOne(L"HEVC (H.265)", L"Balanced", c, V::H265),
                  pickOne(L"AV1", L"Smallest", c, V::Av1),
                  pickOne(L"VP9", L"Web", c, V::Vp9),
                  pickOne(L"VVC (H.266)", L"Very slow", c, V::H266) };
    f.value = f.choices[int(o.video)].label;
    return f;
}

Field audioField(int row, const core::Options &o, bool insideVideo)
{
    using A = core::AudioFormat;
    const auto c = &core::Options::audio;
    Field f;
    f.row = row;
    f.choices = { pickOne(insideVideo ? L"Copy (unchanged)" : L"Automatic", L"", c, A::Auto),
                  pickOne(L"Opus", L"Smallest", c, A::Opus), pickOne(L"AAC", L"Compatible", c, A::Aac),
                  pickOne(L"MP3", L"", c, A::Mp3), pickOne(L"FLAC", L"Lossless", c, A::Flac),
                  pickOne(L"Vorbis", L"", c, A::Vorbis), pickOne(L"AC-3", L"", c, A::Ac3) };
    f.value = f.choices[int(o.audio)].label;
    return f;
}

Field imageField(int row, const core::Options &o)
{
    using I = core::ImageFormat;
    const auto c = &core::Options::image;
    Field f;
    f.row = row;
    f.choices = { pickOne(L"Automatic", L"", c, I::Auto), pickOne(L"AVIF", L"Smallest", c, I::Avif),
                  pickOne(L"WebP", L"Fastest", c, I::WebP), pickOne(L"JPEG", L"Compatible", c, I::Jpeg),
                  pickOne(L"JPEG XL", L"Small", c, I::Jxl), pickOne(L"PNG", L"Lossless", c, I::Png) };
    f.value = f.choices[int(o.image)].label;
    return f;
}

Field fileField(int row, const core::Options &o)
{
    using F = core::FileFormat;
    const auto c = &core::Options::file;
    Field f;
    f.row = row;
    f.choices = { pickOne(L"Automatic", L"", c, F::Auto), pickOne(L"zstd (.zst)", L"Fastest", c, F::Zstd),
                  pickOne(L"LZMA2 (.xz)", L"Smallest", c, F::Xz) };
    f.value = f.choices[int(o.file)].label;
    return f;
}

Field bitrateField(int row, const core::Options &o, const core::MediaInfo *info)
{
    Field f;
    f.row = row;
    const int source = info ? info->videoKbps : 0;
    const auto share = [source](int percent) {
        return source ? L"  \u00b7  " + number(int(static_cast<long long>(source) * percent / 100)) + L" kb/s" : std::wstring();
    };
    for (int percent : {100, 75, 50, 25}) {
        const std::wstring label = (percent == 100 ? std::wstring(L"Same as source") : number(percent) + L"% of source") + share(percent);
        f.choices.push_back({label, percent == 25 ? L"Smallest" : L"", [percent](core::Options &x) { x.videoKbps = -1; x.videoPercent = percent; }});
        if (o.videoKbps == -1 && o.videoPercent == percent) f.value = label;
    }
    f.choices.push_back({L"Constant quality (CRF)", L"", [](core::Options &x) { x.videoKbps = 0; }});
    if (o.videoKbps == 0) f.value = L"Constant quality (CRF)";
    if (o.videoKbps > 0) f.value = number(o.videoKbps) + L" kb/s";
    if (f.value.empty()) f.value = number(o.videoPercent) + L"% of source";
    f.typed = [](core::Options &x, const std::wstring &s) { toInt(s, 10, 1000000, x.videoKbps); };
    f.initial = number(o.videoKbps > 0 ? o.videoKbps : source * o.videoPercent / 100);
    return f;
}

Field encoderField(int row, const core::Options &o)
{
    using E = core::Encoder;
    const auto c = &core::Options::encoder;
    Field f;
    f.row = row;
    f.choices = { pickOne(L"Automatic", L"", c, E::Auto), pickOne(L"CPU", L"Smallest", c, E::Cpu),
                  pickOne(L"NVENC (GPU)", L"Fastest", c, E::Nvenc) };
    f.value = f.choices[int(o.encoder)].label;
    return f;
}

Field speedField(int row, const core::Options &o)
{
    const auto c = &core::Options::speed;
    Field f;
    f.row = row;
    f.choices = { pickOne(L"From preset", L"", c, 0), pickOne(L"Very fast", L"Fastest", c, 1), pickOne(L"Fast", L"", c, 2),
                  pickOne(L"Medium", L"", c, 3), pickOne(L"Slow", L"", c, 4), pickOne(L"Very slow", L"Smallest", c, 5) };
    f.value = f.choices[o.speed].label;
    return f;
}

Field textField(int row, const std::wstring &value)
{
    Field f;
    f.row = row;
    f.value = value;
    f.initial = value;
    f.typed = [](core::Options &o, const std::wstring &s) { o.extraArgs = s; };
    return f;
}

// The dropdown shown on each file's card.
Field rowField(int row)
{
    const Item &it = app.items[row];
    const core::Options &o = effective(it);
    switch (it.kind) {
    case core::Kind::Video: return videoField(row, o);
    case core::Kind::Audio: return audioField(row, o, false);
    case core::Kind::Image: return imageField(row, o);
    default: return fileField(row, o);
    }
}

// --- clipboard -------------------------------------------------------------------
void copyCommand()
{
    if (app.selected < 0 || !app.tools.ready()) return;
    const Item &it = app.items[app.selected];
    if (!isMedia(it.kind) || !it.info.ok) return;
    const core::Options &o = effective(it);
    const std::size_t dot = it.path.find_last_of(L'.');
    const std::wstring out = it.path.substr(0, dot) + L" (compressed)." + core::outputExtension(it.kind, it.info, o);
    const std::wstring line = core::commandLine(app.tools.ffmpeg,
        core::ffmpegArgs(it.path, out, it.kind, it.info, o, app.tools));
    if (!OpenClipboard(app.hwnd)) return;
    EmptyClipboard();
    const SIZE_T bytes = (line.size() + 1) * sizeof(wchar_t);
    if (HGLOBAL mem = GlobalAlloc(GMEM_MOVEABLE, bytes)) {
        memcpy(GlobalLock(mem), line.c_str(), bytes);
        GlobalUnlock(mem);
        if (!SetClipboardData(CF_UNICODETEXT, mem)) GlobalFree(mem);
    }
    CloseClipboard();
    app.status = L"FFmpeg command copied";
}

// --- widgets ---------------------------------------------------------------------
gp::Color tagColor(const std::wstring &tag)
{
    if (tag == L"Smallest") return kGreen;
    if (tag == L"Fastest") return kAmber;
    return kBlue;
}

void pill(gp::Graphics &g, float right, float y, const std::wstring &tag)
{
    const float w = 14 + tag.size() * 6.6f;
    const gp::Color c = tagColor(tag);
    const gp::RectF r(right - w, y, w, 17);
    box(g, r, 8, gp::Color(34, c.GetR(), c.GetG(), c.GetB()));
    text(g, tag, r, 10.5f, c, Align::Center, true);
}

// A closed dropdown or text box. Clicking it is handled through app.fields.
void dropdown(gp::Graphics &g, const gp::RectF &r, Field field, Act act)
{
    const int index = int(app.fields.size());
    const bool hot = !app.busy && hovered(act, index);
    box(g, r, 8, hot ? gp::Color(255, 22, 32, 52) : kField, hot ? gp::Color(150, 0, 200, 255) : kLine);
    std::wstring tag;
    for (const Choice &c : field.choices)
        if (c.label == field.value) tag = c.tag;
    const bool box_ = field.choices.empty();
    const float arrow = box_ ? 8.0f : 22.0f;
    const float tagW = tag.empty() || r.Width < 200 ? 0 : 18 + tag.size() * 6.6f;
    const std::wstring shown = field.value.empty() ? L"none" : field.value;
    text(g, shown, gp::RectF(r.X + 9, r.Y, r.Width - 9 - arrow - tagW, r.Height), 12.5f, field.value.empty() ? kText3 : kText1);
    if (tagW > 0) pill(g, r.X + r.Width - arrow, r.Y + (r.Height - 17) / 2, tag);
    if (!box_) {
        gp::Pen pen(kText3, 1.5f);
        const float cx = r.X + r.Width - 12, cy = r.Y + r.Height / 2;
        g.DrawLine(&pen, cx - 4, cy - 2, cx, cy + 2);
        g.DrawLine(&pen, cx, cy + 2, cx + 4, cy - 2);
    }
    if (!app.busy) app.hits.push_back({r, act, index});
    app.fields.push_back(std::move(field));
}

void drawRow(gp::Graphics &g, const Item &it, int index, const gp::RectF &r, const gp::RectF &view)
{
    const auto visible = [&](const gp::RectF &h) { return h.Y >= view.Y && h.Y + h.Height <= view.Y + view.Height; };
    const bool chosen = app.selected == index;
    box(g, r, 10, gp::Color(chosen ? 255 : 215, 16, chosen ? 30 : 21, chosen ? 52 : 38), chosen ? kBlue : kLine);
    const std::size_t first = app.hits.size();
    app.hits.push_back({r, Act::Select, index});

    const gp::Color accent = kindColor(it.kind);
    const gp::RectF badge(r.X + 12, r.Y + 14, 54, 28);
    box(g, badge, 8, gp::Color(36, accent.GetR(), accent.GetG(), accent.GetB()));
    text(g, core::kindName(it.kind), badge, 11.5f, accent, Align::Center, true);

    const float right = r.X + r.Width - 40, stateW = 100, dropW = it.kind == core::Kind::Packed ? 0.0f : 168.0f;
    const float nameX = r.X + 76, nameW = right - stateW - dropW - 16 - nameX;
    text(g, (it.custom ? L"\u2022 " : L"") + it.name, gp::RectF(nameX, r.Y + 7, nameW, 22), 13.5f, kText1, Align::Left, true);

    std::wstring detail = core::formatSize(it.size);
    if (it.finished && !it.result.skipped) detail += L" \u2192 " + core::formatSize(it.result.after);
    if (it.info.ok) detail += L"  \u00b7  " + core::widen(it.info.describe());
    else if (it.probed) detail += L"  \u00b7  unreadable, kept lossless";
    text(g, detail, gp::RectF(nameX, r.Y + 29, nameW, 20), 11.5f, kText3);

    if (dropW > 0) {
        const gp::RectF d(right - stateW - dropW - 8, r.Y + 13, dropW, 30);
        const std::size_t before = app.hits.size();
        dropdown(g, d, rowField(index), Act::RowField);
        if (app.hits.size() > before && !visible(d)) app.hits.pop_back();
    }

    const gp::RectF state(right - stateW, r.Y + 7, stateW, r.Height - 14);
    if (it.progress >= 0) {
        text(g, number(int(it.progress * 100)) + L"%", gp::RectF(state.X, state.Y, state.Width, 24), 13, kBlue, Align::Right, true);
        const gp::RectF track(state.X + 24, state.Y + 31, state.Width - 24, 5);
        box(g, track, 3, kField);
        box(g, gp::RectF(track.X, track.Y, track.Width * float(it.progress), track.Height), 3, kBlue);
    } else if (it.finished && it.result.skipped) {
        text(g, L"Kept original", state, 12, kAmber, Align::Right);
    } else if (it.finished && it.kind == core::Kind::Packed) {
        text(g, L"Unpacked", state, 13, kGreen, Align::Right, true);
    } else if (it.finished) {
        const double saved = it.result.before ? 100.0 * (1.0 - double(it.result.after) / double(it.result.before)) : 0;
        const bool bigger = saved < 0;
        text(g, (bigger ? L"+" : L"\u2212") + number(int(std::fabs(saved))) + L"%", state, 17, bigger ? kAmber : kGreen, Align::Right, true);
    } else if (!it.result.message.empty()) {
        text(g, it.result.message, state, 11, kRed, Align::Right);
    } else {
        text(g, L"Waiting", state, 12, kText3, Align::Right);
    }

    if (!app.busy) {
        const gp::RectF x(r.X + r.Width - 34, r.Y + 14, 28, 28);
        const bool hot = hovered(Act::Remove, index);
        if (hot) box(g, x, 8, gp::Color(255, 56, 22, 30));
        text(g, L"\u00d7", x, 18, hot ? kRed : kText3, Align::Center);
        if (visible(x)) app.hits.push_back({x, Act::Remove, index});
    }
    // Only the part of the card inside the list can be clicked.
    gp::RectF &card = app.hits[first].r;
    const float top = max(card.Y, view.Y), bottom = min(card.Y + card.Height, view.Y + view.Height);
    card.Y = top;
    card.Height = max(0.0f, bottom - top);
}

void drawPanel(gp::Graphics &g, const gp::RectF &panel)
{
    box(g, panel, 14, kCard, kLine);
    const float x = panel.X + 14, w = panel.Width - 28;
    float y = panel.Y + 12;

    const int row = app.selected;
    const Item *it = row >= 0 ? &app.items[row] : nullptr;
    const core::Options &o = it ? effective(*it) : app.options;

    text(g, it ? it->name : std::wstring(L"Settings for all files"), gp::RectF(x, y, it ? w - 96 : w, 24), 14, kText1, Align::Left, true);
    if (it) button(g, gp::RectF(x + w - 90, y - 2, 90, 28), L"All files", Style::Ghost, Act::UseGlobal, true);
    y += 34;

    const auto line = [&](const wchar_t *label, Field field) {
        text(g, label, gp::RectF(x, y, 92, 29), 12, kText2);
        dropdown(g, gp::RectF(x + 94, y, w - 94, 29), std::move(field), Act::Field);
        y += 33;
    };
    line(L"Preset", presetField(row, o));

    // tabs; a selected file only has the tabs that apply to it
    const wchar_t *tabs[] = {L"Video", L"Audio", L"Image", L"Other"};
    bool allowed[] = {true, true, true, true};
    if (it) {
        allowed[0] = it->kind == core::Kind::Video;
        allowed[1] = it->kind == core::Kind::Video || it->kind == core::Kind::Audio;
        allowed[2] = it->kind == core::Kind::Image;
        allowed[3] = it->kind == core::Kind::Other;
    }
    if (!allowed[app.tab])
        for (int i = 0; i < 4; ++i)
            if (allowed[i]) { app.tab = i; break; }
    y += 4;
    box(g, gp::RectF(x, y, w, 32), 9, kField, kLine);
    for (int i = 0; i < 4; ++i) {
        const gp::RectF r(x + 3 + i * (w - 6) / 4, y + 3, (w - 6) / 4, 26);
        const bool on = app.tab == i && allowed[i];
        if (on) box(g, r, 7, kBlue);
        text(g, tabs[i], r, 12, on ? gp::Color(255, 2, 10, 20) : allowed[i] ? kText2 : gp::Color(255, 60, 68, 88), Align::Center, on);
        if (allowed[i]) app.hits.push_back({r, Act::Tab, i});
    }
    y += 40;

    const core::MediaInfo *info = it && it->info.ok ? &it->info : nullptr;
    if (app.tab == 0 && allowed[0]) {
        line(L"Codec", videoField(row, o));
        line(L"Encoder", encoderField(row, o));
        line(L"Bitrate", bitrateField(row, o, info));
        if (o.videoKbps == 0) line(L"CRF", numbers(row, o.crf, &core::Options::crf, L"From preset", -1, {18, 23, 28, 32, 36}, L"", 1, 63));
        line(L"Speed", speedField(row, o));
        line(L"Resolution", numbers(row, o.height, &core::Options::height, L"Same as source", 0, {2160, 1440, 1080, 720, 480}, L"p", 16, 8640));
        line(L"Frame rate", numbers(row, o.fps, &core::Options::fps, L"Same as source", 0, {60, 30, 24, 15}, L" fps", 1, 480));
    } else if (app.tab == 1 && allowed[1]) {
        const bool insideVideo = it && it->kind == core::Kind::Video;
        line(L"Codec", audioField(row, o, insideVideo));
        const std::wstring same = info && info->audioKbps ? L"Same as source \u00b7 " + number(info->audioKbps) + L"k" : L"Same as source";
        line(L"Bitrate", numbers(row, o.audioKbps, &core::Options::audioKbps, same.c_str(), -1, {320, 192, 128, 96, 64}, L" kb/s", 8, 640));
        line(L"Sample rate", numbers(row, o.sampleRate, &core::Options::sampleRate, L"Same as source", 0, {48000, 44100, 32000}, L" Hz", 8000, 192000));
        line(L"Channels", numbers(row, o.channels, &core::Options::channels, L"Same as source", 0, {2, 1}, L"", 0, 0));
    } else if (app.tab == 2 && allowed[2]) {
        line(L"Format", imageField(row, o));
        line(L"Quality", numbers(row, o.imageQuality, &core::Options::imageQuality, L"From preset", 0, {95, 85, 75, 60}, L"", 1, 100));
    } else if (app.tab == 3 && allowed[3]) {
        line(L"Method", fileField(row, o));
    }
    if (app.tab != 3 && allowed[app.tab]) line(L"FFmpeg args", textField(row, o.extraArgs));

    // bottom of the panel: things that are not per tab
    float b = panel.Y + panel.Height - 46;
    if (it && isMedia(it->kind))
        button(g, gp::RectF(x, b, w, 32), L"Copy FFmpeg command", Style::Muted, Act::CopyCommand, info != nullptr && app.tools.ready());
    else {
        const bool custom = !app.options.outputDir.empty();
        text(g, L"Save to", gp::RectF(x, b, 92, 32), 12, kText2);
        const gp::RectF field(x + 94, b, custom ? w - 132 : w - 94, 32);
        box(g, field, 8, hovered(Act::Output, 0) && !app.busy ? gp::Color(255, 22, 30, 48) : kField, kLine);
        text(g, custom ? app.options.outputDir : L"Next to each file", gp::RectF(field.X + 9, field.Y, field.Width - 16, field.Height),
             12.5f, custom ? kText1 : kText2, Align::Left, false, true);
        if (!app.busy) app.hits.push_back({field, Act::Output, 0});
        if (custom) button(g, gp::RectF(x + w - 32, b, 32, 32), L"\u00d7", Style::Muted, Act::ResetOutput, !app.busy);
    }
}

// The open dropdown, drawn over everything else.
void drawMenu(gp::Graphics &g, float W, float H)
{
    const std::vector<Choice> &choices = app.menu.choices;
    const bool custom = bool(app.menu.typed);
    const int count = int(choices.size()) + custom;
    const float rowH = 29, height = count * rowH + 10, width = max(app.menuAnchor.Width, 270.0f);
    const float x = min(app.menuAnchor.X, W - width - 8);
    float y = app.menuAnchor.Y + app.menuAnchor.Height + 4;
    if (y + height > H - 8) y = max(8.0f, app.menuAnchor.Y - height - 4);

    app.hits.push_back({gp::RectF(0, 0, W, H), Act::MenuBack, 0});
    box(g, gp::RectF(x, y, width, height), 10, gp::Color(255, 15, 20, 36), gp::Color(160, 0, 200, 255));
    for (int i = 0; i < count; ++i) {
        const gp::RectF r(x + 5, y + 5 + i * rowH, width - 10, rowH);
        if (hovered(Act::MenuItem, i)) box(g, r, 7, gp::Color(255, 30, 46, 72));
        const bool extra = i == int(choices.size());
        const std::wstring label = extra ? L"Custom\u2026" : choices[i].label;
        const bool on = !extra && label == app.menu.value;
        text(g, label, gp::RectF(r.X + 8, r.Y, r.Width - 12, r.Height), 12.5f, on ? kBlue : kText1, Align::Left, on);
        if (!extra && !choices[i].tag.empty()) pill(g, r.X + r.Width - 6, r.Y + 6, choices[i].tag);
        app.hits.push_back({r, Act::MenuItem, i});
    }
}

void paint(gp::Graphics &g, float W, float H)
{
    app.hits.clear();
    app.fields.clear();
    if (app.selected >= int(app.items.size())) app.selected = -1;
    // header
    if (app.icon) {
        HDC dc = g.GetHDC();
        DrawIconEx(dc, int(20 * app.scale), int(16 * app.scale), app.icon, int(40 * app.scale), int(40 * app.scale), 0, nullptr, DI_NORMAL);
        g.ReleaseHDC(dc);
    }
    text(g, APP_NAME, gp::RectF(68, 12, 400, 28), 22, kText1, Align::Left, true);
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

    const float top = 72, bottom = H - 86, panelW = 336;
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
            drawRow(g, app.items[i], int(i), gp::RectF(view.X, y, rowW, rowH), view);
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
    if (app.menuOpen) drawMenu(g, W, H);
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

// Commits (or drops) the text box that is open.
void closeEdit(bool commit)
{
    if (!app.edit) return;
    HWND edit = app.edit;
    app.edit = nullptr;                    // destroying it sends WM_KILLFOCUS back here
    if (commit) {
        std::wstring value(GetWindowTextLengthW(edit), L'\0');
        if (!value.empty()) GetWindowTextW(edit, &value[0], int(value.size()) + 1);
        const auto typed = app.editing.typed;
        change(app.editing.row, [&](core::Options &o) { typed(o, value); });
    }
    DestroyWindow(edit);
    repaint();
}

LRESULT CALLBACK editProc(HWND h, UINT msg, WPARAM wp, LPARAM lp, UINT_PTR, DWORD_PTR)
{
    if (msg == WM_KEYDOWN && (wp == VK_RETURN || wp == VK_ESCAPE)) {
        closeEdit(wp == VK_RETURN);
        SetFocus(app.hwnd);
        return 0;
    }
    if (msg == WM_CHAR && (wp == VK_RETURN || wp == VK_ESCAPE)) return 0;   // no beep
    if (msg == WM_KILLFOCUS) { closeEdit(true); return 0; }
    return DefSubclassProc(h, msg, wp, lp);
}

void openEdit(const Field &field, const gp::RectF &r)
{
    const float s = app.scale;
    app.editing = field;
    app.edit = CreateWindowExW(0, L"EDIT", field.initial.c_str(), WS_CHILD | WS_VISIBLE | WS_BORDER | ES_AUTOHSCROLL,
                               int(r.X * s), int((r.Y + 3) * s), int(r.Width * s), int((r.Height - 6) * s),
                               app.hwnd, nullptr, nullptr, nullptr);
    if (!app.editFont)
        app.editFont = CreateFontW(-int(14 * s), 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
    SendMessageW(app.edit, WM_SETFONT, reinterpret_cast<WPARAM>(app.editFont), TRUE);
    SetWindowSubclass(app.edit, editProc, 1, 0);
    SetFocus(app.edit);
    SendMessageW(app.edit, EM_SETSEL, 0, -1);
}

void click(const Hit &h, float y)
{
    // The clickable areas can be one frame old, so check again.
    if (app.busy && h.act != Act::Cancel && h.act != Act::ScrollBar && h.act != Act::OpenFolder
        && h.act != Act::Select && h.act != Act::Tab) return;
    switch (h.act) {
    case Act::AddFiles: addPaths(pick(false, true)); break;
    case Act::AddFolder: addPaths(pick(true, true)); break;
    case Act::Clear: app.items.clear(); app.selected = -1; app.overall = 0; app.scroll = 0; app.status = toolStatus(); break;
    case Act::Remove:
        if (h.arg < int(app.items.size())) {
            app.items.erase(app.items.begin() + h.arg);
            app.selected = -1;
        }
        break;
    case Act::Select: app.selected = app.selected == h.arg ? -1 : h.arg; break;
    case Act::UseGlobal:
        if (app.selected >= 0 && app.items[app.selected].custom) {
            app.items[app.selected].custom = false;
            resetFinished(app.selected);
        }
        app.selected = -1;
        break;
    case Act::Tab: app.tab = h.arg; break;
    case Act::Field:
    case Act::RowField:
        if (h.arg < int(app.fields.size())) {
            const Field field = app.fields[h.arg];
            if (field.choices.empty()) openEdit(field, h.r);
            else { app.menu = field; app.menuAnchor = h.r; app.menuOpen = true; }
        }
        break;
    case Act::MenuBack: app.menuOpen = false; break;
    case Act::MenuItem:
        app.menuOpen = false;
        if (h.arg < int(app.menu.choices.size())) change(app.menu.row, app.menu.choices[h.arg].apply);
        else openEdit(app.menu, app.menuAnchor);
        break;
    case Act::CopyCommand: copyCommand(); break;
    case Act::Output: {
        const auto picked = pick(true, false);
        if (!picked.empty()) { app.options.outputDir = picked[0]; for (Item &it : app.items) it.own.outputDir = picked[0]; }
        break;
    }
    case Act::ResetOutput: app.options.outputDir.clear(); for (Item &it : app.items) it.own.outputDir.clear(); break;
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
    repaint();
}

LRESULT CALLBACK proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp)
{
    const float x = GET_X_LPARAM(lp) / app.scale, y = GET_Y_LPARAM(lp) / app.scale;
    switch (msg) {
    case WM_PAINT: onPaint(); return 0;
    case WM_ERASEBKGND: return 1;
    case WM_SIZE: closeEdit(true); app.menuOpen = false; repaint(); return 0;
    case WM_GETMINMAXINFO: {
        auto *info = reinterpret_cast<MINMAXINFO *>(lp);
        info->ptMinTrackSize = { LONG(1060 * app.scale), LONG(690 * app.scale) };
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
    case WM_LBUTTONDOWN: SetFocus(hwnd); closeEdit(true); click(hitAt(x, y), y); return 0;
    case WM_LBUTTONDBLCLK: SendMessageW(hwnd, WM_LBUTTONDOWN, wp, lp); return 0;
    case WM_CTLCOLOREDIT: {
        HDC dc = reinterpret_cast<HDC>(wp);
        SetTextColor(dc, RGB(232, 237, 248));
        SetBkColor(dc, RGB(13, 16, 30));
        if (!app.editBrush) app.editBrush = CreateSolidBrush(RGB(13, 16, 30));
        return reinterpret_cast<LRESULT>(app.editBrush);
    }
    case WM_LBUTTONUP:
        if (app.dragThumb) { app.dragThumb = false; ReleaseCapture(); repaint(); }
        return 0;
    case WM_MOUSEWHEEL:
        if (app.menuOpen || app.edit) return 0;
        app.scroll -= GET_WHEEL_DELTA_WPARAM(wp) / 120.0f * 64;
        repaint();
        return 0;
    case WM_KEYDOWN:
        if (wp == 'O' && GetKeyState(VK_CONTROL) < 0 && !app.busy) addPaths(pick(false, true));
        else if (wp == VK_RETURN) start();
        else if (wp == VK_ESCAPE) {
            if (app.menuOpen) app.menuOpen = false;
            else if (app.busy) app.cancel = true;
            else app.selected = -1;
            repaint();
        }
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
    wc.style = CS_DBLCLKS;
    wc.lpfnWndProc = proc;
    wc.hInstance = instance;
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1));
    wc.lpszClassName = L"MassFileCompressorWindow";
    RegisterClassExW(&wc);

    HDC screen = GetDC(nullptr);
    app.scale = GetDeviceCaps(screen, LOGPIXELSX) / 96.0f;
    ReleaseDC(nullptr, screen);
    app.icon = static_cast<HICON>(LoadImageW(instance, MAKEINTRESOURCEW(1), IMAGE_ICON, 256, 256, LR_DEFAULTCOLOR));

    RECT r{ 0, 0, LONG(1180 * app.scale), LONG(720 * app.scale) };
    AdjustWindowRectEx(&r, WS_OVERLAPPEDWINDOW, FALSE, 0);
    app.hwnd = CreateWindowExW(0, wc.lpszClassName, APP_NAME, WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT,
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
