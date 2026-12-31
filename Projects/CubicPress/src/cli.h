#pragma once

#include <string>
#include <vector>

namespace cli {

// True if Explorer started us with nothing but file paths (dragged onto the exe): open the window then.
bool wantsWindow(const std::vector<std::wstring> &args);
int run(const std::vector<std::wstring> &args);

}
