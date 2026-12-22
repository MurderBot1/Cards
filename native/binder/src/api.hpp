// The Binder HTTP API (replaces the Flask routes in app.py).
#pragma once

#include <filesystem>
#include <functional>
#include <string>
#include <vector>

#include "cardauth/auth.hpp"
#include "cardhttp/server.hpp"
#include "cardscan/engine.hpp"
#include "cardstore/store.hpp"
#include "model_download.hpp"
#include "setup_status.hpp"
#include "updater.hpp"

namespace binder {

struct ApiContext {
    cardstore::Store& store;
    cardscan::Engine& engine;
    cardauth::Config auth;
    std::filesystem::path frontend_dir;  // index.html, css/, js/
    SetupStatus* setup = nullptr;        // background first-run work, for GET /api/setup; none = nothing to report
    // How POST /api/open-url opens a release URL (already checked to be one); default: the system browser. Tests
    // replace it so nothing is launched.
    std::function<bool(const std::string&)> open_url;
    // Downloads and installs newer releases (POST /api/update/*); none = this build can't (Android and iOS install
    // updates through their own bridges), and those routes answer 501.
    Updater* updater = nullptr;
    // Reports and downloads the optional scanner models (GET/POST /api/detection...); none = nothing to report, and the download route
    // answers 501 (so does one with no way to download).
    ModelDownloads* models = nullptr;
    // Where POST /api/save-file puts exported files (the user's Downloads folder); empty = this build can't (the page then
    // saves through the app's own bridge, or the browser).
    std::filesystem::path save_dir;
    // The secret every /api request must carry (see cardhttp::Guard); register_routes makes one up if it's empty.
    std::string api_token;
    // The server is bound to the network (--headless), not only to this computer.
    bool lan = false;
    std::vector<std::string> allowed_hosts;  // extra names this computer is reached by, with `lan`
};

// Minimum Laplacian-variance blur score an uploaded scan must clear, per the
// minImageQuality setting ("low" | "medium" | "high"; anything else = medium).
// Mirrors the sharpness thresholds the frontend's auto-capture loop uses —
// same setting, same focus measure, just computed on the full-resolution
// upload as a final backstop.
double min_blur_score_for(const std::string& min_image_quality);

// Registers /api/* and the static frontend routes, and the guard that decides who may call them.
void register_routes(cardhttp::Server& server, ApiContext& ctx);

}  // namespace binder
