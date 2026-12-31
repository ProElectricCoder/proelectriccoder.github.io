// Finding FFmpeg, offering to download it, and checking what it can do.
#pragma once

#include "core.h"

class QWidget;

namespace ffmpegsetup {

QString installDir();                       // <app folder>/ffmpeg
core::Tools locate();                       // app folder first, then PATH
void inspect(core::Tools &tools);           // list encoders and test NVENC (takes a few seconds)
bool downloadWithPrompt(QWidget *parent);   // true once ffmpeg.exe and ffprobe.exe are installed

}
