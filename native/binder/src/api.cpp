#include "api.hpp"

#include <algorithm>
#include <cstdlib>

#include "open_url.hpp"
#include "save_file.hpp"

#include <nlohmann/json.hpp>

#include "cardhttp/guard.hpp"

namespace binder {

using cardhttp::Request;
using cardhttp::Response;
using nlohmann::json;

namespace {

template <class R>
Response respond(const R& r) {
    return Response::json(r.status, r.body.dump());
}

Response error(int status, const std::string& message) { return Response::json(status, json{{"error", message}}.dump()); }

// Request body as a JSON object, or a 400 explaining why not.
bool parse_object(const Request& req, json& out, Response& failure) {
    out = json::parse(req.body, nullptr, /*allow_exceptions=*/false);
    if (out.is_discarded() || !out.is_object()) {
        failure = error(400, "request body must be a JSON object");
        return false;
    }
    return true;
}

std::string form_value(const Request& req, const char* key) {
    auto it = req.form.find(key);
    return it == req.form.end() ? "" : it->second;
}

bool valid_game(const std::string& g) { return g == "mtg" || g == "pokemon" || g == "yugioh"; }

}  // namespace

double min_blur_score_for(const std::string& q) {
    if (q == "low") return 15;
    if (q == "high") return 90;
    return 40;
}

// The same policy as app/_headers (the website); app/test/csp.test.mjs checks they agree.
constexpr const char* kContentSecurityPolicy =
    "default-src 'self'; "
    "script-src 'self' 'sha256-+2wH23tiqCwgLlDejkf+CcuW9lqY17r5/iNxXfYRAOg='; "
    "style-src 'self' 'unsafe-inline'; "
    "font-src 'self'; "
    "img-src 'self' data: blob: https://cards.scryfall.io https://errors.scryfall.com https://svgs.scryfall.io https://images.pokemontcg.io https://images.scrydex.com https://images.ygoprodeck.com; "
    "media-src 'self' blob:; "
    "connect-src 'self' https://binder.trentcridland.workers.dev https://api.scryfall.com https://api.pokemontcg.io https://db.ygoprodeck.com https://api.frankfurter.dev https://open.er-api.com https://api.github.com; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "form-action 'self'; "
    "frame-ancestors 'none'";

void register_routes(cardhttp::Server& server, ApiContext& ctx) {
    auto& store = ctx.store;
    auto& engine = ctx.engine;
    engine.set_detection_mode(store.detection_mode());  // how the scanner finds cards, as last chosen in Settings

    if (ctx.api_token.empty()) ctx.api_token = cardhttp::random_token();
    cardhttp::Guard guard;
    guard.token = ctx.api_token;
    guard.lan = ctx.lan;
    guard.extra_hosts = ctx.allowed_hosts;
    guard.multipart_paths = {"/api/detect", "/api/scan"};
    guard.local_only = {"/api/open-url", "/api/save-file", "/api/update/"};
    server.set_guard(guard);
    server.set_default_headers({{"Content-Security-Policy", kContentSecurityPolicy},
                                {"X-Frame-Options", "DENY"},
                                {"X-Content-Type-Options", "nosniff"},
                                {"Referrer-Policy", "strict-origin-when-cross-origin"}});

    // ---- auth: bridge to the LoginServer ---------------------------------
    auto auth_route = [&ctx](const char* command, int ok_status, int rejected_status) {
        return [&ctx, command, ok_status, rejected_status](const Request& req) {
            json body;
            Response failure;
            if (!parse_object(req, body, failure)) return failure;
            std::string username = body.value("username", json("")).is_string() ? body.value("username", "") : "";
            std::string password = body.value("password", json("")).is_string() ? body.value("password", "") : "";
            if (auto problem = cardauth::validate_credentials(username, password)) return error(400, *problem);

            auto reply = cardauth::send_command(ctx.auth, command, username, password);
            if (!reply.ok) return error(reply.unavailable ? 502 : rejected_status, reply.message);
            return Response::json(ok_status, json{{"username", username}}.dump());
        };
    };
    server.route("POST", "/api/auth/register", auth_route("REGISTER", 201, 409));
    server.route("POST", "/api/auth/login", auth_route("LOGIN", 200, 401));

    // ---- first-run setup progress (the frontend polls this to show its "setting up" screen) ----------
    server.route("GET", "/api/setup", [&ctx](const Request&) {
        SetupStatus::Snapshot s = ctx.setup ? ctx.setup->snapshot() : SetupStatus::Snapshot{};
        return Response::json(200, json{{"active", s.active}, {"task", s.task}, {"detail", s.detail},
                                        {"bytes", s.bytes}, {"total", s.total}, {"error", s.error}, {"warming", s.warming}}.dump());
    });

    // ---- collections -------------------------------------------------------
    server.route("GET", "/api/collections", [&](const Request&) { return respond(store.list_collections()); });
    server.route("POST", "/api/collections", [&](const Request& req) {
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        return respond(store.create_collection(body));
    });
    server.route("GET", "/api/collections/<id>", [&](const Request& req) { return respond(store.get_collection(req.params.at("id"))); });
    server.route("PATCH", "/api/collections/<id>", [&](const Request& req) {
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        return respond(store.update_collection(req.params.at("id"), body));
    });
    server.route("DELETE", "/api/collections/<id>", [&](const Request& req) { return respond(store.delete_collection(req.params.at("id"))); });

    // ---- cards within a collection -----------------------------------------
    server.route("POST", "/api/collections/<id>/cards", [&](const Request& req) {
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        return respond(store.add_card(req.params.at("id"), body));
    });
    // many cards in one request (an import): { cards: [card, ...] } -> the updated collection, all or nothing
    server.route("POST", "/api/collections/<id>/cards/bulk", [&](const Request& req) {
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        return respond(store.add_cards(req.params.at("id"), body));
    });
    // copies of a card to another list: { to: list id, quantity?: copies } -> { source, target }
    server.route("POST", "/api/collections/<id>/cards/<card_id>/move", [&](const Request& req) {
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        return respond(store.move_card(req.params.at("id"), req.params.at("card_id"), body));
    });
    // which cards of a deck the person has: { owned: { card id: copies } } -> the updated deck
    server.route("POST", "/api/collections/<id>/owned", [&](const Request& req) {
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        return respond(store.set_owned(req.params.at("id"), body));
    });
    server.route("PATCH", "/api/collections/<id>/cards/<card_id>", [&](const Request& req) {
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        return respond(store.update_card(req.params.at("id"), req.params.at("card_id"), body));
    });

    // ---- sync: the frontend's sync.js exports this device's collections, sends them to the account service, and
    // writes back what that returned (see cardstore::Store::sync_state / sync_apply) -------------------------------
    server.route("GET", "/api/sync/state", [&](const Request&) { return respond(store.sync_state()); });
    server.route("POST", "/api/sync/apply", [&](const Request& req) {
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        return respond(store.sync_apply(body));
    });

    // ---- the update banner's "Update" button (and the seller's Stripe sign-up): open a page in the system browser ----------
    server.route("POST", "/api/open-url", [&ctx](const Request& req) {
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        std::string url = body.contains("url") && body["url"].is_string() ? body["url"].get<std::string>() : "";
        if (!is_openable_url(url)) return error(400, "only this project's release downloads and Stripe's seller sign-up pages can be opened");
        bool opened = ctx.open_url ? ctx.open_url(url) : open_release_url(url);
        return opened ? Response::json(200, json{{"opened", true}}.dump()) : error(501, "couldn't open the browser");
    });

    // ---- in-app updates (desktop): download the installer (checked against the release's SHA-256), then run it.
    // GET /api/update/status -> { state, bytes, total, error, version }; POST /api/update/download { url, sha256 };
    // POST /api/update/install (the app then quits and the installer starts the new version). ---------------------
    server.route("GET", "/api/update/status", [&ctx](const Request&) {
        if (!ctx.updater) return error(501, "this build can't install updates itself");
        auto s = ctx.updater->status();
        return Response::json(200, json{{"state", s.state}, {"bytes", s.bytes}, {"total", s.total}, {"error", s.error},
                                        {"version", s.version}}.dump());
    });
    server.route("POST", "/api/update/download", [&ctx](const Request& req) {
        if (!ctx.updater) return error(501, "this build can't install updates itself");
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        std::string url = body.contains("url") && body["url"].is_string() ? body["url"].get<std::string>() : "";
        std::string sha = body.contains("sha256") && body["sha256"].is_string() ? body["sha256"].get<std::string>() : "";
        std::string problem;
        if (!ctx.updater->start_download(url, sha, problem)) return error(400, problem);
        return Response::json(202, json{{"started", true}}.dump());
    });
    server.route("POST", "/api/update/install", [&ctx](const Request&) {
        if (!ctx.updater) return error(501, "this build can't install updates itself");
        std::string problem;
        if (!ctx.updater->install(problem)) return error(409, problem);
        return Response::json(200, json{{"installing", true}}.dump());
    });

    // ---- exports: the page posts the CSV text of a collection and it is saved in the Downloads folder -------------------
    server.route("POST", "/api/save-file", [&ctx](const Request& req) {
        if (ctx.save_dir.empty()) return error(501, "this build can't save files itself");
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        std::string name = body.contains("name") && body["name"].is_string() ? body["name"].get<std::string>() : "";
        if (!body.contains("content") || !body["content"].is_string()) return error(400, "content is required");
        const std::string& content = body["content"].get_ref<const std::string&>();
        if (!is_safe_export_name(name)) return error(400, "name must be a .csv file name");
        if (content.size() > 64u * 1024u * 1024u) return error(413, "that file is too big");
        auto saved = save_export(ctx.save_dir, name, content);
        if (!saved.ok) return error(500, saved.error);
        return Response::json(200, json{{"path", saved.path.u8string()}, {"name", saved.path.filename().u8string()}}.dump());
    });

    // ---- settings ----------------------------------------------------------
    server.route("GET", "/api/settings", [&](const Request&) { return respond(store.get_settings()); });
    server.route("PUT", "/api/settings", [&](const Request& req) {
        json body;
        Response failure;
        if (!parse_object(req, body, failure)) return failure;
        auto result = store.update_settings(body);
        engine.set_detection_mode(store.detection_mode());  // the scanner follows the setting at once
        return respond(result);
    });

    // ---- detection (Settings > Scanner): how the card is found, and the optional model it needs -------------------------
    // GET /api/detection -> { mode: "card"|"corner", corner_model: { available, installed, state: "idle"|"downloading"|"error",
    // bytes, total, error } }; POST /api/detection/corner-model starts downloading the model (202; 200 when it is already
    // there; 501 in a build that can't download). The scanner uses card detection until the file is there.
    auto detection_status = [&store, &ctx] {
        json corner = {{"available", false}, {"installed", false}, {"state", "idle"}, {"bytes", 0}, {"total", 0}, {"error", nullptr}};
        if (ctx.models) {
            auto s = ctx.models->corner_model();
            corner = {{"available", ctx.models->can_download()}, {"installed", s.installed}, {"state", s.state}, {"bytes", s.bytes}, {"total", s.total},
                      {"error", s.error.empty() ? json(nullptr) : json(s.error)}};
        }
        return json{{"mode", store.detection_mode()}, {"corner_model", corner}};
    };
    server.route("GET", "/api/detection", [detection_status](const Request&) { return Response::json(200, detection_status().dump()); });
    server.route("POST", "/api/detection/corner-model", [&ctx, detection_status](const Request&) {
        if (!ctx.models || !ctx.models->start_corner_model()) return error(501, "This build can't download the corner model");
        auto status = detection_status();
        return Response::json(status["corner_model"]["installed"].get<bool>() ? 200 : 202, status.dump());
    });

    // ---- recognition -------------------------------------------------------
    server.route("GET", "/api/search", [&](const Request& req) {
        auto get = [&](const char* k) {
            auto it = req.query.find(k);
            return it == req.query.end() ? std::string() : it->second;
        };
        std::string q = get("q");
        auto b = q.find_first_not_of(" \t\r\n"), e = q.find_last_not_of(" \t\r\n");
        q = b == std::string::npos ? "" : q.substr(b, e - b + 1);
        // `limit` (1-100, default 30) and `offset` page through the results; anything unreadable falls back to the default
        auto number = [&](const char* k, int fallback, int lo, int hi) {
            std::string v = get(k);
            if (v.empty() || v.size() > 9 || v.find_first_not_of("0123456789") != std::string::npos) return fallback;
            return std::min(hi, std::max(lo, std::atoi(v.c_str())));
        };
        return Response::json(200, engine.search(get("game"), q, number("limit", 30, 1, 100), number("offset", 0, 0, 1000000)).dump());
    });

    // The back of a double-faced card, for the card sheet's "Flip" button: GET /api/card-back?uid=<catalog id> ->
    // {"image": "<url>"}, or {"image": ""} for a card with one face (or one that is not in the catalog).
    server.route("GET", "/api/card-back", [&](const Request& req) {
        auto it = req.query.find("uid");
        std::string uid = it == req.query.end() ? std::string() : it->second;
        if (uid.size() > 200) uid.clear();
        return Response::json(200, nlohmann::json{{"image", uid.empty() ? std::string() : engine.back_image(uid)}}.dump());
    });

    // Detection only: cheap enough for the scan modal's live-preview loop.
    server.route("POST", "/api/detect", [&](const Request& req) {
        auto f = req.files.find("image");
        if (f == req.files.end()) return error(400, "image is required");
        return respond(engine.detect(f->second.data));
    });

    server.route("POST", "/api/scan", [&](const Request& req) {
        auto f = req.files.find("image");
        if (f == req.files.end()) return error(400, "image is required");
        std::string game = form_value(req, "game");  // the game selected in the UI; only a hint
        double min_blur = min_blur_score_for(store.min_image_quality());
        return respond(engine.scan(f->second.data, valid_game(game) ? game : "", min_blur));
    });

    // ---- frontend ----------------------------------------------------------
    server.serve_file("/", ctx.frontend_dir / "index.html");
    server.serve_directory("/css", ctx.frontend_dir / "css");
    server.serve_directory("/js", ctx.frontend_dir / "js");
}

}  // namespace binder
