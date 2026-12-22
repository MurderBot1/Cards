// The scanner models that are optional: not in the app and not fetched on first launch, only when the person turns the feature on
// (so far the corner model, Settings > Scanner > Detection). They come from the same "Assets" release as the catalog and are
// downloaded on a background thread into the data directory; status() says how it is going, for the settings page to poll.
#pragma once

#include <filesystem>
#include <functional>
#include <memory>
#include <mutex>
#include <string>

#include "carddownload/download.hpp"
#include "cardfetch/fetch.hpp"

namespace binder {

class ModelDownloads {
public:
    using MakeTransport = std::function<std::unique_ptr<cardfetch::Transport>()>;

    struct Status {
        bool installed = false;           // the file is in the data directory
        std::string state = "idle";       // "idle" | "downloading" | "error"
        unsigned long long bytes = 0;     // downloaded so far, while "downloading"
        unsigned long long total = 0;     // the size, once the server has said (else 0)
        std::string error;                // why the last attempt failed, while "error"
    };

    // `installed` is called (on the download thread) once the file has landed, so the engine can load it. `base_url` must end in '/'.
    ModelDownloads(std::filesystem::path data_dir, MakeTransport make_transport, std::function<void()> installed = {},
                   std::function<void(const std::string&)> log = {}, std::string base_url = carddownload::kDefaultBaseUrl,
                   carddownload::Verify verify = {});

    Status corner_model() const;

    // Whether this build has anything to download with (a model that is already in the data directory works either way).
    bool can_download() const { return static_cast<bool>(make_transport_); }

    // Starts downloading the corner model unless it is already there or already on its way. False when there is no way to
    // download (no transport factory). The download runs on a detached thread that owns what it uses, so it may outlive this object.
    bool start_corner_model();

    // Looks, on a detached thread, for a newer corner model than the one in the data directory and swaps it in; `installed`
    // is called when it did. Until then, and if anything fails, the old one stays in use. Does nothing when there is no
    // model yet (start_corner_model's job) or no way to download. `release_url` is where the Assets release lists its files.
    void update_corner_model(std::string release_url = carddownload::Options{}.release_url);

private:
    struct State;
    std::filesystem::path data_dir_;
    MakeTransport make_transport_;
    std::function<void()> installed_;
    std::function<void(const std::string&)> log_;
    std::string base_url_;
    carddownload::Verify verify_;
    std::shared_ptr<State> state_;
};

}  // namespace binder
