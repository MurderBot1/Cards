// carddownload — fetches the prebuilt card catalog (cards.sqlite3), vector index (card-vectors.cvi) and scanner models that the
// release doesn't bundle, into the app's data directory, the first time they're missing. Files that already exist
// are never touched, so a catalog the user built themselves (binder-catalog) or bundled with the app stays.
#pragma once

#include <filesystem>
#include <functional>
#include <string>
#include <vector>

#include "cardfetch/fetch.hpp"

namespace carddownload {

// The "Assets" release always serves the latest upload of each file under this URL.
inline constexpr const char* kDefaultBaseUrl = "https://github.com/MurderBot1/Cards/releases/download/Assets/";

// Judges a downloaded `file` before it is installed as `name`: "" to accept, else why not. It may use `transport`.
using Verify = std::function<std::string(cardfetch::Transport& transport, const std::string& name,
                                         const std::filesystem::path& file)>;

struct Options {
    std::string base_url = kDefaultBaseUrl;  // must end in '/'
    // The catalog first (a user can search with it alone), then the scanner models: the art embedder and the three OCR files.
    std::vector<std::string> files = {"cards.sqlite3", "card-vectors.cvi", "dinov2_vits14.onnx", "ocr_det.onnx", "ocr_rec.onnx", "ocr_dict.txt"};
    int timeout_seconds = 60;  // connecting / stalled transfer, not the total time
    // refresh_catalog(): where the Assets release lists its files (GitHub's API), and which of them are the catalog
    // pair that is replaced together when a newer one is published.
    std::string release_url = "https://api.github.com/repos/MurderBot1/Cards/releases/tags/Assets";
    std::vector<std::string> catalog_files = {"cards.sqlite3", "card-vectors.cvi"};
    // Also for refresh_catalog(), which the corner model is updated with too: where the version of the copy on disk is
    // kept, and what to call these files in messages.
    std::string version_file = "catalog-version.txt";
    std::string what = "card catalog";
    // The SHA-256 (hex) of a file. When set, a copy with no version record is compared with the release's digest of
    // the upload, which catches a new file of the same size (a retrained model).
    std::function<std::string(const std::filesystem::path& file)> sha256;
    // Called once the new catalog files are fully downloaded, just before they replace the old ones, so the caller
    // can let go of the old files (Windows cannot replace a file that is open).
    std::function<void()> before_replace;
    // Applied to every downloaded file; a refused one is deleted and counts as a failed download, so in
    // refresh_catalog() the old pair stays.
    Verify verify;
    // Called just before each file starts: its name, which download this is (1-based) and how many there are.
    std::function<void(const std::string& name, size_t number, size_t total)> on_file;
    // Called with the current file's size in bytes once the server has said what it is (transports that can't tell
    // never call it), after on_file for that file.
    std::function<void(unsigned long long bytes)> on_size;
};

struct Result {
    bool ok = true;                         // every file is now present
    std::vector<std::string> downloaded;    // the ones fetched by this call
    std::string error;                      // first failure, when !ok
};

// The files of `options.files` that aren't in `data_dir` yet.
std::vector<std::string> missing_files(const std::filesystem::path& data_dir, const Options& options = {});

// Downloads every missing file into `data_dir`. Each goes to <name>.part first and is renamed once complete, so an
// interrupted download never leaves a truncated file that looks like a catalog (the next launch starts that file
// again). Stops at the first failure. Never throws; `log` (optional) gets status messages.
Result download_missing(cardfetch::Transport& transport, const std::filesystem::path& data_dir,
                        const Options& options = {}, const std::function<void(const std::string&)>& log = {});

struct Refresh {
    bool updated = false;  // the catalog files were replaced by a newer upload
    std::string error;     // set when a check or download failed (the old catalog is untouched)
};

// Looks at the Assets release and, when the catalog (cards.sqlite3 + card-vectors.cvi, always replaced together
// because the catalog rows point into the index) was uploaded again since this device got its copy, downloads the new
// pair and swaps it in. The version of the copy on disk is kept in "catalog-version.txt" (the release asset ids);
// a device with no such file (it predates this, or the files came from elsewhere) is compared by file size instead,
// and the file is written once they match. Does nothing when either catalog file is missing (download_missing's job)
// or when the release can't be reached. The new files go to <name>.part first and are moved in only when both are
// complete; a failure at any point keeps the old pair. Never throws.
Refresh refresh_catalog(cardfetch::Transport& transport, const std::filesystem::path& data_dir,
                        const Options& options = {}, const std::function<void(const std::string&)>& log = {});

}  // namespace carddownload
