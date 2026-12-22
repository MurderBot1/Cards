#include "model_download.hpp"

#include <thread>

#include "cardscan/model_source.hpp"
#include "sha256.hpp"

namespace fs = std::filesystem;

namespace binder {

struct ModelDownloads::State {
    mutable std::mutex mu;
    std::string state = "idle";
    unsigned long long total = 0;
    std::string error;
};

ModelDownloads::ModelDownloads(fs::path data_dir, MakeTransport make_transport, std::function<void()> installed,
                               std::function<void(const std::string&)> log, std::string base_url, carddownload::Verify verify)
    : data_dir_(std::move(data_dir)),
      make_transport_(std::move(make_transport)),
      installed_(std::move(installed)),
      log_(std::move(log)),
      base_url_(std::move(base_url)),
      verify_(std::move(verify)),
      state_(std::make_shared<State>()) {}

ModelDownloads::Status ModelDownloads::corner_model() const {
    Status s;
    std::error_code ec;
    const fs::path file = data_dir_ / fs::u8path(cardscan::kCornerModelFile);
    s.installed = fs::exists(file, ec);
    std::lock_guard<std::mutex> l(state_->mu);
    s.state = state_->state;
    s.total = state_->total;
    s.error = state_->error;
    if (s.state == "downloading") {
        fs::path part = file;
        part += ".part";
        auto size = fs::file_size(part, ec);
        if (!ec) s.bytes = size;
    }
    return s;
}

bool ModelDownloads::start_corner_model() {
    if (!make_transport_) return false;
    std::error_code ec;
    if (fs::exists(data_dir_ / fs::u8path(cardscan::kCornerModelFile), ec)) return true;
    {
        std::lock_guard<std::mutex> l(state_->mu);
        if (state_->state == "downloading") return true;
        state_->state = "downloading";
        state_->total = 0;
        state_->error.clear();
    }
    std::thread([state = state_, data_dir = data_dir_, make = make_transport_, installed = installed_, log = log_, base = base_url_, verify = verify_] {
        auto say = [&](const std::string& m) {
            if (log) log("[corner model] " + m);
        };
        carddownload::Options options;
        options.base_url = base;
        options.verify = verify;
        options.files = {cardscan::kCornerModelFile};
        options.on_size = [state](unsigned long long bytes) {
            std::lock_guard<std::mutex> l(state->mu);
            state->total = bytes;
        };
        carddownload::Result result;
        try {
            auto transport = make();
            result = carddownload::download_missing(*transport, data_dir, options, say);
        } catch (const std::exception& e) {  // no transport to download with
            result.ok = false;
            result.error = std::string("could not start the download (") + e.what() + ")";
        }
        {
            std::lock_guard<std::mutex> l(state->mu);
            state->state = result.ok ? "idle" : "error";
            state->error = result.ok ? "" : result.error;
        }
        if (result.ok && installed) installed();
    }).detach();
    return true;
}

void ModelDownloads::update_corner_model(std::string release_url) {
    if (!make_transport_) return;
    std::thread([data_dir = data_dir_, make = make_transport_, installed = installed_, log = log_, base = base_url_, verify = verify_,
                 release_url = std::move(release_url)] {
        auto say = [&](const std::string& m) {
            if (log) log("[corner model] " + m);
        };
        try {  // (anything thrown out of a thread ends the process)
            carddownload::Options options;
            options.base_url = base;
            options.verify = verify;
            options.release_url = release_url;
            options.catalog_files = {cardscan::kCornerModelFile};
            options.version_file = "corner-model-version.txt";
            options.what = "corner model";
            options.sha256 = sha256_file_hex;
            auto transport = make();
            if (carddownload::refresh_catalog(*transport, data_dir, options, say).updated && installed) installed();
        } catch (const std::exception& e) {
            say(std::string("update check failed: ") + e.what());
        }
    }).detach();
}

}  // namespace binder
