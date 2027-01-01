cmake_minimum_required(VERSION 3.20)
project(MassFileCompressor VERSION 0.2.0 LANGUAGES C CXX RC)

if(NOT WIN32)
    message(FATAL_ERROR "Mass File Compressor is Windows only (cross-compile with a mingw-w64 toolchain file).")
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
# One self-contained exe: static C runtime.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
add_compile_definitions(UNICODE _UNICODE _WIN32_WINNT=0x0A00 NOMINMAX)
if(MSVC)
    add_compile_options($<$<COMPILE_LANGUAGE:C,CXX>:/utf-8>)
endif()

include(FetchContent)
set(CMAKE_POLICY_DEFAULT_CMP0091 NEW)
set(ZSTD_USE_STATIC_RUNTIME ON CACHE BOOL "" FORCE)
set(ZSTD_BUILD_PROGRAMS OFF CACHE BOOL "" FORCE)
set(ZSTD_BUILD_SHARED OFF CACHE BOOL "" FORCE)
set(ZSTD_BUILD_TESTS OFF CACHE BOOL "" FORCE)
FetchContent_Declare(zstd
    URL https://github.com/facebook/zstd/releases/download/v1.5.6/zstd-1.5.6.tar.gz
    URL_HASH SHA256=8c29e06cf42aacc1eafc4077ae2ec6c6fcb96a626157e0593d5e82a34fd403c1
    SOURCE_SUBDIR build/cmake)
FetchContent_MakeAvailable(zstd)

# xz / LZMA2
set(BUILD_SHARED_LIBS OFF)
set(BUILD_TESTING OFF)
FetchContent_Declare(xz
    URL https://github.com/tukaani-project/xz/releases/download/v5.6.3/xz-5.6.3.tar.gz
    URL_HASH SHA256=b1d45295d3f71f25a4c9101bd7c8d16cb56348bbef3bbc738da0351e17c73317)
FetchContent_MakeAvailable(xz)

add_library(core STATIC src/core.cpp src/ffmpeg.cpp)
target_include_directories(core PUBLIC src ${zstd_SOURCE_DIR}/lib ${xz_SOURCE_DIR}/src/liblzma/api)
target_link_libraries(core PUBLIC libzstd_static liblzma winhttp bcrypt)

add_executable(MassFileCompressor WIN32 src/main.cpp src/gui.cpp src/cli.cpp resources/app.rc)
target_link_libraries(MassFileCompressor PRIVATE core gdiplus dwmapi comctl32 comdlg32 ole32 shell32 uuid)

add_executable(test_core tests/test_core.cpp)
target_link_libraries(test_core PRIVATE core)
enable_testing()
add_test(NAME core COMMAND test_core)

if(MSVC)
    # app.rc already embeds the manifest.
    target_link_options(MassFileCompressor PRIVATE /MANIFEST:NO)
else()
    target_link_options(MassFileCompressor PRIVATE -municode -static)
    target_link_options(test_core PRIVATE -static)
endif()
