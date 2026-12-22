#include "app.hpp"

#include <cstdio>
#include <filesystem>
#include <mutex>
#include <thread>

#include "api.hpp"
#include "cardhttp/server.hpp"
#include "cardlog/cardlog.hpp"
#include "cardscan/model_source.hpp"
#include "cardscan/pipeline_engine.hpp"
#include "cardstore/store.hpp"
#include "carddownload/download.hpp"
#include "asset_check.hpp"
#include "updater.hpp"
#ifdef BINDER_HAVE_CURL_TRANSPORT
#include "cardfetch/curl_transport.hpp"
#endif
#ifdef BINDER_HAVE_ONNX
#include "cardonnx/onnx_models.hpp"
#endif

#if defined(__APPLE__)
#include <TargetConditionals.h>
#endif

namespace fs = std::filesystem;

namespace binder {

namespace {
// The request line as it goes into the log: the path arrives decoded, so a %0A in it would otherwise start a new line.
std::string printable(const std::string& text) {
    static const char* hex = "0123456789abcdef";
    std::string out;
    for (unsigned char c : text) {
        if (c < 0x20 || c == 0x7f) out += std::string("\\x") + hex[c >> 4] + hex[c & 15];
        else out += static_cast<char>(c);
    }
    return out;
}
}  // namespace

struct App::Impl {
    AppOptions options;
    cardstore::Store store;
    std::shared_ptr<cardscan::PipelineEngine> engine;  // shared: the background warm-up thread outlives a quick App
    std::shared_ptr<SetupStatus> setup = std::make_shared<SetupStatus>();  // shared with the download thread
    std::unique_ptr<ModelDownloads> models;  // the optional corner model: its status, and downloading it
    cardlog::RotatingLog api_log;
    cardhttp::Server server;
    ApiContext ctx;
    std::unique_ptr<Updater> updater;  // desktop builds only
    std::mutex quit_mu;
    std::function<void()> quit;

    explicit Impl(AppOptions o)
        : options(std::move(o)),
          store(options.paths.db_path),
          engine(make_engine(options)),
          api_log(options.paths.log_dir / "api.log"),
          ctx{store, *engine, options.paths.frontend_dir, setup.get()} {
        ctx.save_dir = options.paths.downloads_dir;
        ctx.api_token = options.api_token;
        ctx.lan = options.lan;
        ctx.allowed_hosts = options.allowed_hosts;
    }

    static void say(const AppOptions& o, const std::string& message) {
        if (o.log) o.log(message);
        cardlog::append_line(o.paths.startup_log, cardlog::timestamp() + " " + message);
    }

    static std::shared_ptr<cardscan::PipelineEngine> make_engine(const AppOptions& o) {
        // Recognition reads the catalog and models from the data directory. Models that aren't there yet (or
        // aren't compiled into this build) just skip their pipeline stage.
#ifdef BINDER_HAVE_ONNX
        using Models = cardonnx::OnnxModelSource;
#else
        using Models = cardscan::DataDirModelSource;  // built without ONNX Runtime: detector/OCR/embedder unavailable
#endif
        return std::make_shared<cardscan::PipelineEngine>(o.paths.data_dir / cardscan::kCatalogFile,
                                                          std::make_unique<Models>(o.paths.data_dir),
                                                          [o](const std::string& m) { say(o, "[scanner] " + m); });
    }
};

App::App(AppOptions options) {
    cardpaths::ensure_dirs(options.paths);
    cardpaths::ensure_bundled_catalog(options.paths);
    impl_ = std::make_unique<Impl>(std::move(options));
    impl_->store.ensure_exists();

    // The corner model is fetched when the person turns "Corner detection" on (Settings > Scanner), through the same transport as
    // the catalog; once it lands the engine is told to look for it.
    {
        auto make_transport = impl_->options.make_transport;
#ifdef BINDER_HAVE_CURL_TRANSPORT
        if (!make_transport) make_transport = [] { return std::make_unique<cardfetch::CurlTransport>(); };
#endif
        // (made even with no transport, so the settings page can still say the model is there when someone put it in the data directory)
        auto engine = impl_->engine;
        auto options = impl_->options;
        impl_->models = std::make_unique<ModelDownloads>(
            impl_->options.paths.data_dir, make_transport, [engine] { engine->reload_detection_model(); },
            [options](const std::string& m) { Impl::say(options, m); }, carddownload::kDefaultBaseUrl, asset_verifier());
        impl_->ctx.models = impl_->models.get();
    }

    // Updates: the desktop builds download and run installers themselves, the Android app does it in Kotlin and iOS
    // can't. Needs libcurl to download with.
#if defined(BINDER_HAVE_CURL_TRANSPORT) && !defined(__ANDROID__) && !(defined(__APPLE__) && TARGET_OS_IPHONE)
    {
        Updater::Hooks hooks;
        hooks.make_transport = [] { return std::make_unique<cardfetch::CurlTransport>(); };
        Impl* impl = impl_.get();
        hooks.quit = [impl] {
            std::function<void()> quit;
            {
                std::lock_guard<std::mutex> l(impl->quit_mu);
                quit = impl->quit;
            }
            if (quit) quit();
        };
        impl_->updater = std::make_unique<Updater>(impl_->options.paths.user_data_dir / "update", std::move(hooks));
        impl_->ctx.updater = impl_->updater.get();
    }
#endif

    impl_->server.on_access([this](const cardhttp::AccessLogEntry& e) {
        if (e.path.rfind("/api/", 0) != 0) return;  // only API traffic, not the static frontend
        char duration[32];
        std::snprintf(duration, sizeof(duration), "%.1f", e.duration_ms);
        impl_->api_log.write(printable(e.method + " " + e.path + (e.query_string.empty() ? "" : "?" + e.query_string)) + " -> " +
                             std::to_string(e.status) + " (" + duration + "ms) from " + e.remote_addr);
    });
    register_routes(impl_->server, impl_->ctx);
}

App::~App() = default;

bool App::bind(const std::string& host, int port) { return impl_->server.bind(host, port); }
int App::bind_any_port(const std::string& host) { return impl_->server.bind_any_port(host); }
int App::bind_preferred_port(const std::string& host, int preferred) {
    return bind(host, preferred) ? preferred : bind_any_port(host);
}
std::string App::sign_in_url(const std::string& base) const { return base + "/?token=" + impl_->ctx.api_token; }
bool App::serve() { return impl_->server.listen_after_bind(); }
void App::stop() { impl_->server.stop(); }
bool App::is_running() const { return impl_->server.is_running(); }

void App::warm_up_in_background() {
    // "Corner detection" was turned on but the model never finished downloading (no connection at the time, or the app was
    // closed first): try again now. Until it is there the scanner uses card detection. A model that is there is checked
    // for a newer upload.
    if (impl_->options.download_missing_data && impl_->models && impl_->store.detection_mode() == "corner") {
        if (impl_->models->corner_model().installed) impl_->models->update_corner_model();
        else impl_->models->start_corner_model();
    }
    auto engine = impl_->engine;
    auto make_transport = impl_->options.make_transport;
#ifdef BINDER_HAVE_CURL_TRANSPORT
    if (!make_transport) make_transport = [] { return std::make_unique<cardfetch::CurlTransport>(); };
#endif
    if (impl_->options.download_missing_data && make_transport) {
        // Detached like the warm-up: the window and API come up straight away, and scans answer "no catalog" until
        // the files land. Everything it uses is captured by value, so it may outlive the App.
        auto options = impl_->options;
        auto setup = impl_->setup;
        const auto data_dir = options.paths.data_dir;
        carddownload::Options download;
        download.verify = asset_verifier(download.base_url);
        const bool needed = !carddownload::missing_files(data_dir, download).empty();
        // Marked before the thread starts, so the very first /api/setup poll already sees it.
        if (needed) setup->set_task("Downloading assets");
        download.on_file = [setup, data_dir](const std::string& name, size_t number, size_t total) {
            fs::path part = data_dir / fs::u8path(name);
            part += ".part";
            setup->set_task("Downloading assets", name + " (" + std::to_string(number) + " of " + std::to_string(total) + ")", part);
        };
        download.on_size = [setup](unsigned long long bytes) { setup->set_total(bytes); };
        setup->set_warming(true);
        std::thread([engine, options, setup, data_dir, download, needed, make_transport] {
          // (anything thrown out of a thread ends the process)
          try {
            if (needed) {
                carddownload::Result result;
                try {
                    auto transport = make_transport();
                    result = carddownload::download_missing(
                        *transport, data_dir, download, [&](const std::string& m) { Impl::say(options, "[catalog] " + m); });
                } catch (const std::exception& e) {  // no transport to download with
                    result.ok = false;
                    result.error = std::string("could not start the download (") + e.what() + ")";
                }
                if (!result.downloaded.empty()) engine->reload_data();
                if (result.ok) setup->clear();
                else setup->fail(result.error);
            }
            engine->warm_up();
            setup->set_warming(false);
            // A newer catalog may have been published since this device got its copy. The old one keeps working
            // meanwhile (no setup screen); once the new pair is in, the engine loads it.
            try {
                auto transport = make_transport();
                carddownload::Options refresh = download;
                refresh.before_replace = [engine] { engine->reload_data(); };
                auto r = carddownload::refresh_catalog(*transport, data_dir, refresh,
                                                       [&](const std::string& m) { Impl::say(options, "[catalog] " + m); });
                if (r.updated) {
                    engine->reload_data();
                    engine->warm_up();
                }
            } catch (const std::exception& e) {
                Impl::say(options, std::string("[catalog] update check failed: ") + e.what());
            }
          } catch (const std::exception& e) {
              setup->set_warming(false);
              setup->fail(std::string("could not load the card data (") + e.what() + ")");
          }
        }).detach();
        return;
    }
    auto setup = impl_->setup;
    setup->set_warming(true);
    std::thread([engine, setup] {
        try {
            engine->warm_up();
        } catch (const std::exception& e) {
            setup->fail(std::string("could not load the card data (") + e.what() + ")");
        }
        setup->set_warming(false);
    }).detach();
}

void App::announce_pending_download(const std::string& message) {
    if (!carddownload::missing_files(impl_->options.paths.data_dir).empty()) impl_->setup->set_task(message);
}

void App::download_when_ready() {
    impl_->options.download_missing_data = true;
    warm_up_in_background();
}

void App::set_quit_handler(std::function<void()> quit) {
    std::lock_guard<std::mutex> l(impl_->quit_mu);
    impl_->quit = std::move(quit);
}

cardscan::Engine& App::engine() { return *impl_->engine; }

}  // namespace binder
