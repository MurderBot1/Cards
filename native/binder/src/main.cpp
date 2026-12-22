// Binder — Card Tracker. Wires the modules together: cardpaths decides where
// things live, cardstore holds collections/settings, cardscan recognises
// cards, cardhttp serves the API + frontend.
#include <cstdio>
#include <chrono>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <thread>
#include <vector>

#include "app.hpp"
#include "cardlog/cardlog.hpp"
#include "cardpaths/cardpaths.hpp"
#ifdef BINDER_HAVE_VIEW
#include "cardview/view.hpp"
#endif

namespace {

struct Args {
    bool headless = false;
    bool help = false;
    bool download = true;  // fetch the card catalog on first run
    int port = 5000;
    bool port_given = false;  // in window mode, no --port means "any free port"
    std::vector<std::string> allowed_hosts;  // --allow-host
    cardpaths::Options paths;
};

bool parse_args(int argc, char** argv, Args& a, std::string& error) {
    for (int i = 1; i < argc; ++i) {
        std::string arg = argv[i];
        auto value = [&](std::string& out) {
            if (i + 1 >= argc) {
                error = arg + " needs a value";
                return false;
            }
            out = argv[++i];
            return true;
        };
        std::string v;
        if (arg == "--headless") a.headless = true;
        else if (arg == "--no-download") a.download = false;
        else if (arg == "--help" || arg == "-h") a.help = true;
        else if (arg == "--port") {
            if (!value(v)) return false;
            a.port = std::atoi(v.c_str());
            a.port_given = true;
            if (a.port < 1 || a.port > 65535) {
                error = "--port must be 1-65535";
                return false;
            }
        } else if (arg == "--allow-host") {
            if (!value(v)) return false;
            a.allowed_hosts.push_back(v);
        } else if (arg == "--frontend-dir") {
            if (!value(v)) return false;
            a.paths.frontend_dir = v;
        } else if (arg == "--data-dir") {
            if (!value(v)) return false;
            a.paths.user_data_dir = v;
        } else {
            error = "unknown argument: " + arg;
            return false;
        }
    }
    return true;
}

const char* kUsage =
    "Binder — Card Tracker\n"
    "  --headless          serve on 0.0.0.0 (reachable from your LAN) instead of localhost only\n"
    "                      Opening the app from a browser needs the link printed at startup (also in open-binder.txt in\n"
    "                      the data directory); set BINDER_TOKEN to keep the same link across restarts\n"
    "  --allow-host NAME   with --headless: also answer to this DNS name (IP addresses, *.local and plain names\n"
    "                      always work)\n"
    "  --no-download       don't fetch the card catalog from the GitHub release when it's missing\n"
    "  --port N            port to listen on (default: 5000 with --headless, otherwise any free port)\n"
    "  --frontend-dir DIR  frontend files (default: found next to the executable or in the repo)\n"
    "  --data-dir DIR      db.json / logs / catalog location (default: per-user app-data directory)\n";

// BINDER_TOKEN: the token to use instead of a new one each launch (for scripts and bookmarks). Empty if unset;
// false if it is set to something too weak or that wouldn't survive a URL or a cookie.
bool token_from_environment(std::string& out) {
    const char* value = std::getenv("BINDER_TOKEN");
    out = value ? value : "";
    const char* allowed = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_";
    return out.empty() || (out.size() >= 16 && out.find_first_not_of(allowed) == std::string::npos);
}

// Keeps the sign-in link where this user can find it again (a packaged Windows build has no console). Readable by
// its owner only; on Windows the per-user data directory already is.
bool write_link_file(const std::filesystem::path& file, const std::string& link) {
    namespace fs = std::filesystem;
    std::error_code ec;
    fs::remove(file, ec);
    { std::ofstream create(file, std::ios::binary); }
    fs::permissions(file, fs::perms::owner_read | fs::perms::owner_write, fs::perm_options::replace, ec);
    std::ofstream out(file, std::ios::binary | std::ios::trunc);
    out << link << "\n";
    return static_cast<bool>(out);
}

}  // namespace

int main(int argc, char** argv) {
    Args args;
    std::string error;
    if (!parse_args(argc, argv, args, error)) {
        std::cerr << error << "\n" << kUsage;
        return 2;
    }
    if (args.help) {
        std::cout << kUsage;
        return 0;
    }

    auto paths = cardpaths::resolve(cardpaths::system_environment(), args.paths);
    cardpaths::ensure_dirs(paths);

    // A packaged build has no console, so everything worth knowing at startup also goes to startup.log.
    auto print = [](const std::string& message) { std::cout << message << std::endl; };
    auto status = [&](const std::string& message) {
        print(message);
        cardlog::append_line(paths.startup_log, cardlog::timestamp() + " " + message);
    };

    if (!paths.frontend_found) {
        std::string msg = "FATAL: no index.html found. Looked in:";
        for (const auto& c : paths.frontend_candidates) msg += "\n  - " + c.string();
        status(msg);
        return 1;
    }
    cardpaths::ensure_bundled_catalog(paths);

    binder::AppOptions app_options{paths, print, {}};  // the app writes its own messages to startup.log
    app_options.download_missing_data = args.download;
    if (!token_from_environment(app_options.api_token)) {
        status("FATAL: BINDER_TOKEN must be at least 16 characters of letters, digits, - and _");
        return 2;
    }
    app_options.lan = args.headless;
    app_options.allowed_hosts = args.allowed_hosts;
    binder::App app(std::move(app_options));
    app.warm_up_in_background();

    // Window mode (the default) serves on localhost only, on a free port unless one was asked for; --headless
    // serves the whole LAN on a fixed port instead.
    const std::string host = args.headless ? "0.0.0.0" : "127.0.0.1";
    int port = args.port;
    bool bound;
    if (args.headless || args.port_given) {
        bound = app.bind(host, port);
    } else {
        port = app.bind_any_port(host);
        bound = port > 0;
    }
    if (!bound) {
        status("FATAL: could not listen on " + host + ":" + std::to_string(port) + " (port in use?)");
        return 1;
    }
    const std::string url = "http://127.0.0.1:" + std::to_string(port);
    const std::string sign_in = app.sign_in_url(url);
    // For a browser rather than our own window. The link holds the token, so it is never written to startup.log.
    auto offer_link = [&] {
        const auto file = paths.user_data_dir / "open-binder.txt";
        print("Open this link to use Binder: " + sign_in);
        if (write_link_file(file, sign_in)) status("The link to open is in " + file.u8string());
    };

    if (args.headless) {
        status("Binder running headless on http://0.0.0.0:" + std::to_string(port) +
               " — other devices on this network can connect using this machine's LAN IP. "
               "Anyone with the link below can use this Binder, and it is sent unencrypted; only do this on networks you trust.");
        offer_link();
        print("From another device, replace 127.0.0.1 in that link with this machine's LAN IP.");
        app.serve();
        return 0;
    }

#ifdef BINDER_HAVE_VIEW
    std::thread serving([&app] { app.serve(); });
    while (!app.is_running()) std::this_thread::sleep_for(std::chrono::milliseconds(5));
    try {
        cardview::View view({"Binder", 1200, 800, false});
        app.set_quit_handler([&view] { view.terminate(); });  // an installed update closes the app for the installer
        view.navigate(sign_in);
        status("Binder running on " + url);
        view.run();  // until the window is closed
        app.set_quit_handler({});
        app.stop();
        serving.join();
        return 0;
    } catch (const std::exception& e) {
        // No display / no web view available: keep serving so a browser can still be used.
        status(std::string("Could not open a window (") + e.what() + "). Serving on " + url + " instead.");
        offer_link();
        serving.join();
        return 0;
    }
#else
    status("Binder running on " + url + " (built without a window; open it in a browser)");
    offer_link();
    app.serve();
    return 0;
#endif
}
