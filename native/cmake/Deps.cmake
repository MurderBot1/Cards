# Third-party dependencies shared by the modules, fetched once at configure
# time (pinned). Every download carries a SHA-256, and sources from GitHub are named by commit, so what is built can't
# change under us. To upgrade one, change the version or commit and put the new file's hash beside it. Macros rather than functions so the targets/variables
# FetchContent creates land in the caller's scope.
include(FetchContent)

# cpp-httplib needs the Windows 10 API; MinGW's headers don't declare it unless asked to (MSVC's do).
if(MINGW)
    add_compile_definitions(_WIN32_WINNT=0x0A00)
endif()

# Downloaded archives get the time they were extracted at, not the time stored in them (the CMake >= 3.24
# default, set via policy so older CMake — Android Gradle plugins ship 3.22 — doesn't see an unknown keyword).
if(POLICY CMP0135)
    cmake_policy(SET CMP0135 NEW)
endif()

macro(binder_use_json)
    if(NOT TARGET nlohmann_json::nlohmann_json)
        FetchContent_Declare(nlohmann_json
            URL https://github.com/nlohmann/json/releases/download/v3.11.3/json.tar.xz
            URL_HASH SHA256=d6c65aca6b1ed68e7a182f4757257b107ae403032760ed6ef121c9d55e81757d)
        FetchContent_MakeAvailable(nlohmann_json)
    endif()
endmacro()

macro(binder_use_httplib)
    if(NOT TARGET httplib::httplib)
        # Deterministic build: no optional TLS/compression backends picked up
        # from whatever happens to be installed on the build machine.
        set(HTTPLIB_USE_OPENSSL_IF_AVAILABLE OFF CACHE BOOL "" FORCE)
        set(HTTPLIB_USE_ZLIB_IF_AVAILABLE OFF CACHE BOOL "" FORCE)
        set(HTTPLIB_USE_BROTLI_IF_AVAILABLE OFF CACHE BOOL "" FORCE)
        set(HTTPLIB_USE_ZSTD_IF_AVAILABLE OFF CACHE BOOL "" FORCE)
        set(HTTPLIB_USE_NON_BLOCKING_GETADDRINFO OFF CACHE BOOL "" FORCE)  # nothing here looks up host names with it
        FetchContent_Declare(httplib
            GIT_REPOSITORY https://github.com/yhirose/cpp-httplib.git
            GIT_TAG 573302761d94ac186b892938e112fec4e337f6da)  # v0.72.0
        FetchContent_MakeAvailable(httplib)
    endif()
endmacro()

# Release builds link OpenCV and SQLite statically from source instead of using whatever the build machine
# has, so the shipped app doesn't depend on system copies of either.
option(BINDER_STATIC_DEPS "Build OpenCV and SQLite from source and link them statically (release builds)" OFF)

# SQLite: prefer the system library (Linux/macOS have one); otherwise download the
# amalgamation and build it (Windows, Android's NDK).
macro(binder_use_sqlite)
    if(NOT TARGET SQLite::SQLite3)
        if(NOT BINDER_STATIC_DEPS)
            find_package(SQLite3 QUIET)
        endif()
        if(BINDER_STATIC_DEPS OR NOT SQLite3_FOUND)
            FetchContent_Declare(sqlite_amalgamation
                URL https://www.sqlite.org/2026/sqlite-amalgamation-3550000.zip
                URL_HASH SHA256=c3408626159420e3096ff78825648787eb92e3e1250ecbae1ea096cfeb1fd782)
            FetchContent_MakeAvailable(sqlite_amalgamation)
            add_library(binder_sqlite3 STATIC ${sqlite_amalgamation_SOURCE_DIR}/sqlite3.c)
            target_include_directories(binder_sqlite3 PUBLIC ${sqlite_amalgamation_SOURCE_DIR})
            find_package(Threads REQUIRED)
            target_link_libraries(binder_sqlite3 PUBLIC Threads::Threads ${CMAKE_DL_LIBS})
            add_library(SQLite::SQLite3 ALIAS binder_sqlite3)
        endif()
    endif()
endmacro()

# OpenCV (core, imgproc, imgcodecs only): the system library if there is one, otherwise a
# pinned minimal static build fetched from git (no GUI/video/ML modules, no optional codecs).
# Exposes the `binder_opencv` target either way.
option(BINDER_FORCE_FETCH_OPENCV "Always build OpenCV from source instead of using a system copy" OFF)
macro(binder_use_opencv)
    if(NOT TARGET binder_opencv)
        if(NOT BINDER_FORCE_FETCH_OPENCV AND NOT BINDER_STATIC_DEPS)
            find_package(OpenCV QUIET COMPONENTS core imgproc imgcodecs)
            # The code is written against OpenCV 4: 5.x moved functions we use (arcLength, approxPolyDP, contourArea,
            # getPerspectiveTransform) out of imgproc. A system OpenCV 5 is therefore not usable; build the pinned 4.x.
            if(OpenCV_FOUND AND NOT OpenCV_VERSION VERSION_LESS 5)
                message(STATUS "System OpenCV ${OpenCV_VERSION} is not supported (needs 4.x); building OpenCV 4.12 from source")
                set(OpenCV_FOUND FALSE)
            endif()
        endif()
        if(OpenCV_FOUND AND NOT BINDER_FORCE_FETCH_OPENCV AND NOT BINDER_STATIC_DEPS)
            add_library(binder_opencv INTERFACE)
            target_include_directories(binder_opencv SYSTEM INTERFACE ${OpenCV_INCLUDE_DIRS})
            target_link_libraries(binder_opencv INTERFACE ${OpenCV_LIBS})
        else()
            set(BUILD_LIST "core,imgproc,imgcodecs" CACHE STRING "" FORCE)
            set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
            # Match the rest of the project's MSVC runtime (OpenCV defaults to the static one, which would
            # mismatch our /MD objects at link time).
            set(BUILD_WITH_STATIC_CRT OFF CACHE BOOL "" FORCE)
            foreach(opt BUILD_TESTS BUILD_PERF_TESTS BUILD_EXAMPLES BUILD_DOCS BUILD_opencv_apps BUILD_JAVA
                        BUILD_opencv_python2 BUILD_opencv_python3 BUILD_PACKAGE BUILD_WITH_DEBUG_INFO
                        WITH_FFMPEG WITH_GSTREAMER WITH_IPP WITH_ITT WITH_OPENCL WITH_QUIRC WITH_TIFF
                        WITH_WEBP WITH_JASPER WITH_OPENJPEG WITH_OPENEXR WITH_GDAL WITH_PROTOBUF
                        WITH_V4L WITH_GTK WITH_1394 WITH_EIGEN WITH_LAPACK WITH_OPENCLAMDBLAS
                        WITH_OPENCLAMDFFT WITH_CUDA WITH_VTK WITH_ADE WITH_JPEG_PARALLEL WITH_OBSENSOR)
                set(${opt} OFF CACHE BOOL "" FORCE)
            endforeach()
            if(ANDROID)  # only the libraries — not OpenCV's own Android SDK/sample projects or media NDK integration
                foreach(opt BUILD_ANDROID_PROJECTS BUILD_ANDROID_EXAMPLES BUILD_ANDROID_SERVICE
                            WITH_ANDROID_MEDIANDK WITH_ANDROID_NATIVE_CAMERA)
                    set(${opt} OFF CACHE BOOL "" FORCE)
                endforeach()
            endif()
            if(IOS)  # no video capture: only the three libraries are built
                foreach(opt WITH_AVFOUNDATION WITH_CAP_IOS)
                    set(${opt} OFF CACHE BOOL "" FORCE)
                endforeach()
            endif()
            set(OPENCV_GENERATE_PKGCONFIG OFF CACHE BOOL "" FORCE)
            set(BUILD_PROTOBUF OFF CACHE BOOL "" FORCE)
            FetchContent_Declare(opencv
                # pinned to the 4.12.0 commit (git verifies the content). Not below 4.12.0: CVE-2025-53644 (JPEG heap write)
                GIT_REPOSITORY https://github.com/opencv/opencv.git
                GIT_TAG 49486f61fb25722cbcf586b7f4320921d46fb38e)
            FetchContent_MakeAvailable(opencv)
            add_library(binder_opencv INTERFACE)
            target_link_libraries(binder_opencv INTERFACE opencv_core opencv_imgproc opencv_imgcodecs)
            # In-tree OpenCV doesn't export its include paths to consumers outside its own directory.
            target_include_directories(binder_opencv SYSTEM INTERFACE
                ${opencv_SOURCE_DIR}/include
                ${opencv_SOURCE_DIR}/modules/core/include
                ${opencv_SOURCE_DIR}/modules/imgproc/include
                ${opencv_SOURCE_DIR}/modules/imgcodecs/include
                ${CMAKE_BINARY_DIR})
        endif()
    endif()
endmacro()

include(${CMAKE_CURRENT_LIST_DIR}/OrtNuget.cmake)

# ONNX Runtime: a prebuilt package for the host platform, extracted at configure time.
# Sets ONNXRUNTIME_ROOT_DIR (what cardnet's CMake looks for: <root>/include and <root>/lib).
option(BINDER_WITH_ONNX "Build the ONNX Runtime-backed detector/OCR/embedder (downloads a prebuilt ONNX Runtime)" ON)
set(BINDER_ONNXRUNTIME_VERSION "1.19.2" CACHE STRING "ONNX Runtime release to download")
# (of that release: the NuGet package, used by desktop and iOS, and the Android AAR)
set(BINDER_ONNXRUNTIME_NUPKG_SHA256 fa133c8fe6238445a0dd3e8447baa5c7d16f418caa8e576c7e253ba77b27b61b)
set(BINDER_ONNXRUNTIME_AAR_SHA256 84737dd1fdb715f0ee695c0a9864f6949b66ecb4c46ca733bc9211bf0c2a7b5f)
macro(binder_use_onnxruntime)
    if(NOT ONNXRUNTIME_ROOT_DIR AND NOT DEFINED ENV{ONNXRUNTIME_ROOT_DIR})
        if(ANDROID)
            # The official Android package is an AAR (a zip): headers/ and one libonnxruntime.so per ABI under
            # jni/. Reshape it into the <root>/include + <root>/lib layout cardnet's CMake expects, for the
            # ABI being built. (The same library is also packaged into the APK by Gradle, which depends on
            # the same version of the AAR.)
            FetchContent_Declare(onnxruntime_android
                URL https://repo1.maven.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/${BINDER_ONNXRUNTIME_VERSION}/onnxruntime-android-${BINDER_ONNXRUNTIME_VERSION}.aar
                URL_HASH SHA256=${BINDER_ONNXRUNTIME_AAR_SHA256}
                DOWNLOAD_NAME onnxruntime-android.zip)  # so it's recognised as an archive and extracted
            FetchContent_MakeAvailable(onnxruntime_android)
            set(ONNXRUNTIME_ROOT_DIR "${CMAKE_BINARY_DIR}/onnxruntime-root")
            file(MAKE_DIRECTORY "${ONNXRUNTIME_ROOT_DIR}/lib")
            file(COPY "${onnxruntime_android_SOURCE_DIR}/headers/" DESTINATION "${ONNXRUNTIME_ROOT_DIR}/include")
            file(COPY "${onnxruntime_android_SOURCE_DIR}/jni/${ANDROID_ABI}/libonnxruntime.so"
                 DESTINATION "${ONNXRUNTIME_ROOT_DIR}/lib")
        elseif(IOS)
            # The NuGet package (the one desktop uses) carries onnxruntime.xcframework, zipped, with a static
            # onnxruntime.framework per platform (device / simulator). Reshape the slice for the SDK being built
            # into the <root>/include + <root>/lib/libonnxruntime.a layout cardnet's CMake expects.
            FetchContent_Declare(onnxruntime_ios
                URL https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/${BINDER_ONNXRUNTIME_VERSION}/microsoft.ml.onnxruntime.${BINDER_ONNXRUNTIME_VERSION}.nupkg
                URL_HASH SHA256=${BINDER_ONNXRUNTIME_NUPKG_SHA256}
                DOWNLOAD_NAME microsoft.ml.onnxruntime.${BINDER_ONNXRUNTIME_VERSION}.zip)
            FetchContent_MakeAvailable(onnxruntime_ios)
            file(ARCHIVE_EXTRACT INPUT "${onnxruntime_ios_SOURCE_DIR}/runtimes/ios/native/onnxruntime.xcframework.zip"
                 DESTINATION "${onnxruntime_ios_SOURCE_DIR}/ios")
            file(GLOB _binder_ort_slices LIST_DIRECTORIES true "${onnxruntime_ios_SOURCE_DIR}/ios/onnxruntime.xcframework/ios-*")
            set(_binder_ort_framework "")
            foreach(_slice IN LISTS _binder_ort_slices)
                if(IS_DIRECTORY "${_slice}/onnxruntime.framework" AND NOT _slice MATCHES "maccatalyst")
                    if(CMAKE_OSX_SYSROOT MATCHES "simulator")
                        if(_slice MATCHES "simulator")
                            set(_binder_ort_framework "${_slice}/onnxruntime.framework")
                        endif()
                    elseif(NOT _slice MATCHES "simulator")
                        set(_binder_ort_framework "${_slice}/onnxruntime.framework")
                    endif()
                endif()
            endforeach()
            if(NOT _binder_ort_framework)
                message(FATAL_ERROR "No onnxruntime.framework for ${CMAKE_OSX_SYSROOT} in the ONNX Runtime iOS package "
                        "(slices: ${_binder_ort_slices})")
            endif()
            message(STATUS "ONNX Runtime iOS framework: ${_binder_ort_framework}")
            set(ONNXRUNTIME_ROOT_DIR "${CMAKE_BINARY_DIR}/onnxruntime-root")
            file(MAKE_DIRECTORY "${ONNXRUNTIME_ROOT_DIR}/lib")
            file(COPY "${_binder_ort_framework}/Headers/" DESTINATION "${ONNXRUNTIME_ROOT_DIR}/include")
            file(COPY "${_binder_ort_framework}/onnxruntime" DESTINATION "${ONNXRUNTIME_ROOT_DIR}/lib")
            file(RENAME "${ONNXRUNTIME_ROOT_DIR}/lib/onnxruntime" "${ONNXRUNTIME_ROOT_DIR}/lib/libonnxruntime.a")
        else()
            # Desktop: the NuGet package (the GitHub releases this used to download are gone; see cmake/OrtNuget.cmake).
            string(TOLOWER "${CMAKE_SYSTEM_PROCESSOR}" _binder_arch)
            if(WIN32)
                set(_binder_ort_rid "win-x64")
                if(_binder_arch MATCHES "arm64|aarch64")
                    set(_binder_ort_rid "win-arm64")
                endif()
            elseif(APPLE)
                set(_binder_ort_rid "osx-x86_64")
                if(_binder_arch MATCHES "arm64|aarch64")
                    set(_binder_ort_rid "osx-arm64")
                endif()
            else()
                set(_binder_ort_rid "linux-x64")
                if(_binder_arch MATCHES "aarch64|arm64")
                    set(_binder_ort_rid "linux-arm64")
                endif()
            endif()
            # (saved under a .zip name so CMake unpacks it: a .nupkg is a zip)
            FetchContent_Declare(onnxruntime
                URL https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/${BINDER_ONNXRUNTIME_VERSION}/microsoft.ml.onnxruntime.${BINDER_ONNXRUNTIME_VERSION}.nupkg
                URL_HASH SHA256=${BINDER_ONNXRUNTIME_NUPKG_SHA256}
                DOWNLOAD_NAME microsoft.ml.onnxruntime.${BINDER_ONNXRUNTIME_VERSION}.zip)
            FetchContent_MakeAvailable(onnxruntime)
            set(ONNXRUNTIME_ROOT_DIR "${CMAKE_BINARY_DIR}/onnxruntime-root")
            binder_ort_from_nuget("${onnxruntime_SOURCE_DIR}" "${BINDER_ONNXRUNTIME_VERSION}" "${_binder_ort_rid}" "${ONNXRUNTIME_ROOT_DIR}")
            message(STATUS "ONNX Runtime ${BINDER_ONNXRUNTIME_VERSION} (${_binder_ort_rid}) from NuGet: ${ONNXRUNTIME_ROOT_DIR}")
        endif()
    endif()
endmacro()

# webview/webview: the native window + system web view (WebKitGTK / WKWebView / WebView2).
option(BINDER_WITH_VIEW "Build the native window (cardview) and open it from binder" ON)
macro(binder_use_webview)
    if(NOT TARGET webview::core_static)
        set(WEBVIEW_BUILD_TESTS OFF CACHE BOOL "" FORCE)
        set(WEBVIEW_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
        set(WEBVIEW_BUILD_DOCS OFF CACHE BOOL "" FORCE)
        set(WEBVIEW_INSTALL_DOCS OFF CACHE BOOL "" FORCE)
        set(WEBVIEW_INSTALL_TARGETS OFF CACHE BOOL "" FORCE)
        set(WEBVIEW_BUILD_SHARED_LIBRARY OFF CACHE BOOL "" FORCE)
        set(WEBVIEW_BUILD_STATIC_LIBRARY ON CACHE BOOL "" FORCE)
        set(WEBVIEW_ENABLE_CHECKS OFF CACHE BOOL "" FORCE)
        set(WEBVIEW_ENABLE_PACKAGING OFF CACHE BOOL "" FORCE)
        if(WIN32)
            # webview downloads the WebView2 headers itself, unchecked; declaring them first (the first declaration wins)
            # adds the hash. The version is the one this webview release asks for (its cmake/webview.cmake).
            FetchContent_Declare(microsoft_web_webview2
                URL https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.1150.38
                URL_HASH SHA256=921c004bd1764b585496b2eb3eec0a59a9a98e698246f1d9a3f1c08d1d84ebd5
                DOWNLOAD_NAME microsoft.web.webview2.zip)
        endif()
        FetchContent_Declare(webview
            URL https://github.com/webview/webview/archive/3ab4b5d722438fc8a13e6ca830c5e2372d19a01d.tar.gz  # 0.12.0
            URL_HASH SHA256=3668dca249ce182803fe886c9c9e8e27d2c278a52a647198b947ed9d415019d5)
        FetchContent_MakeAvailable(webview)
    endif()
endmacro()

# zlib + libcurl for the catalog tool, where the machine has no copy (Windows): downloaded and built here, curl
# with the OS's own TLS (Schannel) so it needs no OpenSSL and uses the Windows certificate store. Defines the same
# imported-style targets find_package would (ZLIB::ZLIB, CURL::libcurl) and sets ZLIB_FOUND / CURL_FOUND.
#
# zlib is compiled from its sources into a target of our own rather than taken from its CMake project: that one
# is named `zlib`, which is also the name of the copy a from-source OpenCV builds, and target names are global.
macro(binder_fetch_zlib_and_curl)
    if(NOT TARGET ZLIB::ZLIB)
        # (SOURCE_SUBDIR pointing nowhere: download the sources but don't add zlib's own CMake project)
        FetchContent_Declare(zlib_src URL https://github.com/madler/zlib/releases/download/v1.3.1/zlib-1.3.1.tar.xz
            URL_HASH SHA256=38ef96b8dfe510d42707d9c781877914792541133e1870841463bfa73f883e32
            SOURCE_SUBDIR binder-no-cmake)
        FetchContent_MakeAvailable(zlib_src)
        set(_zlib_sources adler32.c compress.c crc32.c deflate.c gzclose.c gzlib.c gzread.c gzwrite.c infback.c
                          inffast.c inflate.c inftrees.c trees.c uncompr.c zutil.c)
        list(TRANSFORM _zlib_sources PREPEND "${zlib_src_SOURCE_DIR}/")
        add_library(binder_zlib STATIC ${_zlib_sources})
        target_include_directories(binder_zlib PUBLIC "${zlib_src_SOURCE_DIR}")
        target_compile_definitions(binder_zlib PRIVATE _CRT_SECURE_NO_DEPRECATE _CRT_NONSTDC_NO_DEPRECATE)
        add_library(ZLIB::ZLIB ALIAS binder_zlib)
        set(ZLIB_FOUND TRUE)
    endif()

    if(NOT TARGET CURL::libcurl)
        set(BUILD_CURL_EXE OFF CACHE BOOL "" FORCE)
        set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
        set(BUILD_STATIC_LIBS ON CACHE BOOL "" FORCE)
        set(BUILD_TESTING OFF CACHE BOOL "" FORCE)
        set(BUILD_LIBCURL_DOCS OFF CACHE BOOL "" FORCE)
        set(BUILD_MISC_DOCS OFF CACHE BOOL "" FORCE)
        set(ENABLE_CURL_MANUAL OFF CACHE BOOL "" FORCE)
        set(CURL_ENABLE_EXPORT_TARGET OFF CACHE BOOL "" FORCE)
        set(HTTP_ONLY ON CACHE BOOL "" FORCE)
        set(CURL_USE_SCHANNEL ON CACHE BOOL "" FORCE)
        set(CURL_USE_OPENSSL OFF CACHE BOOL "" FORCE)
        set(CURL_USE_LIBPSL OFF CACHE BOOL "" FORCE)
        set(CURL_USE_LIBSSH2 OFF CACHE BOOL "" FORCE)
        set(CURL_USE_LIBSSH OFF CACHE BOOL "" FORCE)
        set(USE_LIBIDN2 OFF CACHE BOOL "" FORCE)
        set(USE_NGHTTP2 OFF CACHE BOOL "" FORCE)  # HTTP/1.1 only, whatever the build machine has installed
        set(CURL_DISABLE_LDAP ON CACHE BOOL "" FORCE)
        set(CURL_ZLIB OFF CACHE STRING "" FORCE)
        set(CURL_BROTLI OFF CACHE STRING "" FORCE)
        set(CURL_ZSTD OFF CACHE STRING "" FORCE)
        FetchContent_Declare(curl_src URL https://github.com/curl/curl/releases/download/curl-8_24_0/curl-8.24.0.tar.xz
            URL_HASH SHA256=fc2186817a3966cc99567da5d7284bcd5ed0538d654a634f666ebeeeebe4b174)
        FetchContent_MakeAvailable(curl_src)
        if(NOT TARGET CURL::libcurl)
            if(TARGET libcurl_static)
                add_library(CURL::libcurl ALIAS libcurl_static)
            elseif(TARGET libcurl)
                add_library(CURL::libcurl ALIAS libcurl)
            endif()
        endif()
        if(TARGET CURL::libcurl)
            set(CURL_FOUND TRUE)
        endif()
    endif()
endmacro()
