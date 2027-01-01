// Finding FFmpeg, downloading it, and checking what it can do.
#pragma once

#include "core.h"

namespace ffmpeg {

std::wstring installDir();                  // %LOCALAPPDATA%\MassFileCompressor\ffmpeg
core::Tools locate();                       // next to the app, then installDir(), then PATH
void inspect(core::Tools &tools);           // list encoders and test NVENC (takes a few seconds)
// Downloads BtbN's build, checks its SHA-256 and unpacks it. Empty string on success.
std::wstring download(const std::atomic<bool> &cancel, const core::Progress &progress);

}
