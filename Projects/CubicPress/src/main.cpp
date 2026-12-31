// One exe for both: no arguments (or files dropped on it) opens the window, anything else is the CLI.
#include "cli.h"
#include "gui.h"

#include <shellapi.h>

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int show)
{
    int argc = 0;
    LPWSTR *argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    std::vector<std::wstring> args;
    for (int i = 1; argv && i < argc; ++i) args.push_back(argv[i]);
    LocalFree(argv);
    return cli::wantsWindow(args) ? gui::run(instance, show, args) : cli::run(args);
}
