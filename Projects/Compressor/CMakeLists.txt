cmake_minimum_required(VERSION 3.21)
project(Compressor VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)
if(MSVC)
    add_compile_options(/utf-8)
endif()

find_package(Qt6 REQUIRED COMPONENTS Widgets Network)

# zstd (lossless compression for everything that is not media):
# use the system library if there is one, otherwise build it from the official release.
find_library(ZSTD_SYSTEM_LIB zstd)
find_path(ZSTD_SYSTEM_INC zstd.h)
if(ZSTD_SYSTEM_LIB AND ZSTD_SYSTEM_INC)
    add_library(zstd_dep INTERFACE)
    target_include_directories(zstd_dep INTERFACE ${ZSTD_SYSTEM_INC})
    target_link_libraries(zstd_dep INTERFACE ${ZSTD_SYSTEM_LIB})
else()
    include(FetchContent)
    set(ZSTD_BUILD_PROGRAMS OFF CACHE BOOL "" FORCE)
    set(ZSTD_BUILD_SHARED OFF CACHE BOOL "" FORCE)
    set(ZSTD_BUILD_TESTS OFF CACHE BOOL "" FORCE)
    FetchContent_Declare(zstd
        URL https://github.com/facebook/zstd/releases/download/v1.5.6/zstd-1.5.6.tar.gz
        URL_HASH SHA256=8c29e06cf42aacc1eafc4077ae2ec6c6fcb96a626157e0593d5e82a34fd403c1
        SOURCE_SUBDIR build/cmake)
    FetchContent_MakeAvailable(zstd)
    add_library(zstd_dep INTERFACE)
    target_link_libraries(zstd_dep INTERFACE libzstd_static)
    target_include_directories(zstd_dep INTERFACE ${zstd_SOURCE_DIR}/lib)
endif()

add_library(core STATIC src/core.cpp)
target_include_directories(core PUBLIC src)
target_link_libraries(core PUBLIC Qt6::Core zstd_dep)

add_executable(Compressor WIN32 src/main.cpp src/mainwindow.cpp src/ffmpegsetup.cpp)
target_link_libraries(Compressor PRIVATE core Qt6::Widgets Qt6::Network)

enable_testing()
add_executable(test_core tests/test_core.cpp)
target_link_libraries(test_core PRIVATE core)
add_test(NAME core COMMAND test_core)
