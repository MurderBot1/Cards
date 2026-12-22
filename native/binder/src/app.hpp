// The assembled backend: store + recognition engine + HTTP server + API routes + logging, built from a set
// of resolved paths. Shared by the desktop executable and the Android JNI library; neither owns a window or
// a UI loop here — that's the caller's business.
#pragma once

#include <functional>
#include <memory>
#include <string>
#include <vector>

#include "cardauth/auth.hpp"
#include "cardfetch/fetch.hpp"
#include "cardpaths/cardpaths.hpp"
#include "cardscan/engine.hpp"

namespace binder {

// The port the phone apps ask for first. The WebView keeps the page's localStorage (the sign-in, the settings) per
// origin, so a different port on each launch would lose them. Below the ports the system hands out on its own.
constexpr int kMobilePort = 28650;

struct AppOptions {
    cardpaths::Paths paths;
    std::function<void(const std::string&)> log;  // status messages (also appended to startup.log); optional
    cardauth::Config auth;                         // where the LoginServer is
    // Fetch the catalog and vector index from the release when they're missing, in the background. Off by default so
    // tests never touch the network. Needs a transport: `make_transport` if set (Android passes one backed by the
    // JVM), else libcurl when the build has it; with neither this does nothing.
    bool download_missing_data = false;
    std::function<std::unique_ptr<cardfetch::Transport>()> make_transport;
    // Who may call the API (see cardhttp::Guard). An empty token means a new random one for this launch; `lan` says
    // the server will be bound to the network, not only to this computer.
    std::string api_token;
    bool lan = false;
    std::vector<std::string> allowed_hosts;
};

class App {
public:
    // Creates the user-data directories, copies a bundled catalog on first run, opens/creates db.json and builds
    // the engine and routes. Throws if the data directory is unusable.
    explicit App(AppOptions options);
    ~App();
    App(const App&) = delete;
    App& operator=(const App&) = delete;

    // Bind before serving, so a window can be pointed at the port first. false / -1 if it couldn't be bound.
    bool bind(const std::string& host, int port);
    int bind_any_port(const std::string& host);
    // `preferred` if it is free, else any port (something else has it; the page's stored data is then not visible for
    // this launch). Returns the port bound, or -1.
    int bind_preferred_port(const std::string& host, int preferred);

    // The address to open (a web view, or a browser) on the server at `base` ("http://127.0.0.1:<port>"): it carries
    // the launch's token, which signs that browser in. Keep it out of logs.
    std::string sign_in_url(const std::string& base) const;

    // Blocks serving requests until stop().
    bool serve();
    void stop();
    bool is_running() const;

    // Loads the detector / OCR / embedder / vector index in the background, rather than on whichever scan
    // request happens to need them first. With AppOptions::download_missing_data it first downloads whatever
    // catalog files are missing (the first launch of a build that doesn't bundle them), then loads.
    void warm_up_in_background();

    // For a caller that started with download_missing_data off because it wants the user's say first (Android asks
    // before using mobile data): shows `message` on the setup screen when there are files to download, and
    // download_when_ready() later turns downloading on and runs the warm-up again, which now fetches them.
    void announce_pending_download(const std::string& message);
    void download_when_ready();

    // Called (from a request thread) after an update's installer has been started, when the app should close so it
    // can replace the running copy. Without one the update is installed but the app keeps running.
    void set_quit_handler(std::function<void()> quit);

    cardscan::Engine& engine();

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

}  // namespace binder
