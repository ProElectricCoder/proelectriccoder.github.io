#pragma once

#include <windows.h>

#include <string>
#include <vector>

namespace gui {

int run(HINSTANCE instance, int show, const std::vector<std::wstring> &paths);

}
