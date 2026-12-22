// End-to-end API tests: the real routes + real store, over real HTTP, with a
// recording fake recognition engine.
#include <fstream>
#include <thread>

#include <httplib.h>

#include "api.hpp"
#include "open_url.hpp"
#include "sha256.hpp"
#include "updater.hpp"
#include "cardtest.hpp"

namespace fs = std::filesystem;
using nlohmann::json;

namespace {

class FakeEngine : public cardscan::Engine {
public:
    std::string last_search_game, last_search_query, last_scan_game, last_image;
    double last_min_blur = -1;
    int detect_calls = 0;

    int last_search_limit = -1, last_search_offset = -1;
    std::string detection_mode = "(never set)";
    int model_reloads = 0;
    void set_detection_mode(const std::string& mode) override { detection_mode = mode; }
    void reload_detection_model() override { ++model_reloads; }

    json search(const std::string& game, const std::string& query, int limit, int offset) override {
        last_search_game = game;
        last_search_query = query;
        last_search_limit = limit;
        last_search_offset = offset;
        return json::array({{{"name", "Lightning Bolt"}, {"game", game}}});
    }
    std::string back_image(const std::string& uid) override { return uid == "mtg-dfc" ? "http://x/back.jpg" : ""; }
    cardscan::Result detect(const std::string& image) override {
        ++detect_calls;
        last_image = image;
        return {200, {{"bbox", {1, 2, 3, 4}}}};
    }
    cardscan::Result scan(const std::string& image, const std::string& game, double min_blur) override {
        last_image = image;
        last_scan_game = game;
        last_min_blur = min_blur;
        if (image == "blurry") return {400, {{"error", "Image is too blurry"}}};
        return {200, {{"name", "Lightning Bolt"}, {"set", "M10"}}};
    }
};

// Serves one fixed body for any URL, as a file.
class FakeTransport : public cardfetch::Transport {
public:
    explicit FakeTransport(std::string body, long status = 200) : body_(std::move(body)), status_(status) {}
    cardfetch::Response get(const std::string&, int) override { return {status_, body_}; }
    long get_to_file(const std::string&, int, const fs::path& dest) override {
        if (on_download_size) on_download_size(body_.size());
        std::ofstream(dest, std::ios::binary) << body_;
        return status_;
    }

private:
    std::string body_;
    long status_;
};

// Records which URL was asked for, and serves `body` (or fails with `status`).
class RecordingTransport : public cardfetch::Transport {
public:
    RecordingTransport(std::string& url, std::string body, long status = 200) : url_(url), body_(std::move(body)), status_(status) {}
    cardfetch::Response get(const std::string&, int) override { return {status_, body_}; }
    long get_to_file(const std::string& url, int, const fs::path& dest) override {
        url_ = url;
        if (on_download_size) on_download_size(body_.size());
        if (status_ == 200) std::ofstream(dest, std::ios::binary) << body_;
        return status_;
    }

private:
    std::string& url_;
    std::string body_;
    long status_;
};

json parse(const httplib::Result& r) { return r ? json::parse(r->body, nullptr, false) : json(); }

}  // namespace

int main() {
    cardtest::TempDir tmp;
    cardstore::Store store(tmp.path() / "db.json");
    store.ensure_exists();
    FakeEngine engine;
    binder::SetupStatus setup;
    binder::ApiContext ctx{store, engine, fs::path(BINDER_REPO_APP_DIR), &setup};

    cardhttp::Server server;
    binder::register_routes(server, ctx);
    int port = server.bind_any_port("127.0.0.1");
    CHECK(port > 0);
    if (port <= 0) return cardtest::finish("binder_api");
    std::thread t([&] { server.listen_after_bind(); });
    for (int i = 0; i < 200 && !server.is_running(); ++i) std::this_thread::sleep_for(std::chrono::milliseconds(10));
    httplib::Client cli("127.0.0.1", port);
    CHECK_EQ(ctx.api_token.size(), static_cast<size_t>(64));  // none was given: one was made up
    cli.set_default_headers({{"Authorization", "Bearer " + ctx.api_token}});

    // ---- only this app may call the API: not other apps (no token), not web pages (CSRF, DNS rebinding)
    {
        httplib::Client other("127.0.0.1", port);
        const std::string host = "127.0.0.1:" + std::to_string(port);
        const std::string auth = "Bearer " + ctx.api_token;
        const std::string body = "{\"name\":\"planted\"}";
        for (const char* path : {"/api/collections", "/api/setup", "/api/sync/state", "/api/settings"}) {
            auto r = other.Get(path);
            CHECK(r && r->status == 401);
        }
        CHECK_EQ(other.Post("/api/collections", body, "application/json")->status, 401);
        CHECK_EQ(other.Delete("/api/collections/x")->status, 401);
        CHECK_EQ(other.Get("/api/collections", httplib::Headers{{"Authorization", "Bearer " + std::string(64, '0')}})->status, 401);
        // a web page's cross-origin "simple request", a rebinding name, and a body no preflight guards
        CHECK_EQ(other.Post("/api/collections", httplib::Headers{{"Authorization", auth}, {"Origin", "https://evil.example"}}, body, "application/json")->status, 403);
        CHECK_EQ(other.Post("/api/collections", httplib::Headers{{"Authorization", auth}, {"Origin", "null"}}, body, "application/json")->status, 403);
        CHECK_EQ(other.Get("/api/collections", httplib::Headers{{"Authorization", auth}, {"Host", "attacker.example:" + std::to_string(port)}})->status, 403);
        CHECK_EQ(other.Get("/", httplib::Headers{{"Host", "attacker.example"}})->status, 403);
        CHECK_EQ(other.Post("/api/collections", httplib::Headers{{"Authorization", auth}}, body, "text/plain")->status, 415);
        CHECK_EQ(other.Post("/api/open-url", httplib::Headers{{"Authorization", auth}}, "{}", "text/plain;charset=UTF-8")->status, 415);
        CHECK(store.list_collections().body.empty());

        // opening the sign-in link sets the cookie the page then calls the API with
        CHECK(other.Get("/?token=wrong")->get_header_value("Set-Cookie").empty());
        auto signed_in = other.Get("/?token=" + ctx.api_token);
        CHECK(signed_in && signed_in->status == 303 && signed_in->get_header_value("Location") == "/");
        const std::string set = signed_in ? signed_in->get_header_value("Set-Cookie") : "";
        CHECK(set.find("HttpOnly") != std::string::npos && set.find("SameSite=Strict") != std::string::npos);
        const std::string cookie = "theme=dark; " + set.substr(0, set.find(';'));
        CHECK_EQ(other.Get("/api/collections", httplib::Headers{{"Cookie", cookie}})->status, 200);
        CHECK_EQ(other.Get("/api/collections", httplib::Headers{{"Cookie", cookie}, {"Origin", "http://" + host}})->status, 200);
        CHECK_EQ(other.Get("/api/collections", httplib::Headers{{"Cookie", cookie}, {"Origin", "http://127.0.0.1:1"}})->status, 403);
    }
    const char* kJson = "application/json";

    // ---- the frontend is served from the repo's real app/ directory
    auto page = cli.Get("/");
    CHECK(page && page->status == 200 && page->body.find("<html") != std::string::npos);
    CHECK(cli.Get("/css/styles.css") && cli.Get("/css/styles.css")->status == 200);
    CHECK(cli.Get("/js/app.js") && cli.Get("/js/app.js")->status == 200);
    CHECK(cli.Get("/js/nope.js")->status == 404);

    // ---- first-run setup status: idle, a task with progress, a failure, done
    auto idle = parse(cli.Get("/api/setup"));
    CHECK_EQ(idle["active"], json(false));
    fs::path partial = tmp.path() / "big.part";
    std::ofstream(partial, std::ios::binary) << "12345";
    setup.set_task("Downloading assets", "cards.sqlite3 (1 of 2)", partial);
    auto busy = parse(cli.Get("/api/setup"));
    CHECK_EQ(busy["active"], json(true));
    CHECK_EQ(busy["task"], json("Downloading assets"));
    CHECK_EQ(busy["detail"], json("cards.sqlite3 (1 of 2)"));
    CHECK_EQ(busy["bytes"], json(5));
    CHECK_EQ(busy["total"], json(0));
    setup.set_total(20);
    CHECK_EQ(parse(cli.Get("/api/setup"))["total"], json(20));
    setup.fail("could not download cards.sqlite3");
    auto failed = parse(cli.Get("/api/setup"));
    CHECK_EQ(failed["active"], json(false));
    CHECK_EQ(failed["error"], json("could not download cards.sqlite3"));
    setup.set_task("Downloading assets");
    setup.clear();
    CHECK_EQ(parse(cli.Get("/api/setup"))["active"], json(false));
    CHECK_EQ(parse(cli.Get("/api/setup"))["error"], json(""));

    // ---- collections lifecycle
    CHECK_EQ(parse(cli.Get("/api/collections")), json::array());
    CHECK_EQ(cli.Post("/api/collections", "not json", kJson)->status, 400);
    CHECK_EQ(cli.Post("/api/collections", "[1]", kJson)->status, 400);
    CHECK_EQ(cli.Post("/api/collections", "{\"name\":\"  \"}", kJson)->status, 400);
    auto created = cli.Post("/api/collections", "{\"name\":\"Main Binder\"}", kJson);
    CHECK_EQ(created->status, 201);
    std::string cid = parse(created)["id"].get<std::string>();
    CHECK(!cid.empty());
    CHECK_EQ(cli.Get("/api/collections/" + cid)->status, 200);
    CHECK_EQ(cli.Get("/api/collections/missing")->status, 404);
    CHECK_EQ(cli.Delete("/api/collections/missing")->status, 404);

    // ---- cards: add, stack, bad input, patch, remove
    const std::string card = "{\"name\":\"Lightning Bolt\",\"game\":\"mtg\",\"set\":\"M10\"}";
    CHECK_EQ(cli.Post("/api/collections/" + cid + "/cards", "{\"game\":\"mtg\"}", kJson)->status, 400);
    CHECK_EQ(cli.Post("/api/collections/" + cid + "/cards", "{\"name\":\"x\",\"game\":\"go\"}", kJson)->status, 400);
    CHECK_EQ(cli.Post("/api/collections/missing/cards", card, kJson)->status, 404);
    CHECK_EQ(cli.Post("/api/collections/" + cid + "/cards", card, kJson)->status, 201);
    auto stacked = parse(cli.Post("/api/collections/" + cid + "/cards", card, kJson));
    CHECK_EQ(stacked["cards"].size(), static_cast<size_t>(1));
    CHECK_EQ(stacked["cards"][0]["quantity"], json(2));
    std::string card_id = stacked["cards"][0]["id"].get<std::string>();

    auto patched = cli.Patch("/api/collections/" + cid + "/cards/" + card_id, "{\"quantity\":7,\"condition\":\"Damaged\"}", kJson);
    CHECK_EQ(patched->status, 200);
    CHECK_EQ(parse(patched)["cards"][0]["quantity"], json(7));
    CHECK_EQ(cli.Patch("/api/collections/" + cid + "/cards/" + card_id, "{}", kJson)->status, 400);
    auto removed = parse(cli.Patch("/api/collections/" + cid + "/cards/" + card_id, "{\"quantity\":0}", kJson));
    CHECK_EQ(removed["cards"].size(), static_cast<size_t>(0));

    // ---- sync routes: export this device's state, and apply a merged result back
    auto sync_before = parse(cli.Get("/api/sync/state"));
    CHECK_EQ(sync_before["collections"].size(), static_cast<size_t>(1));
    CHECK_EQ(sync_before["collections"][0]["id"], json(cid));
    CHECK(sync_before["collections"][0]["updated"].is_number());
    CHECK_EQ(cli.Post("/api/sync/apply", "[1]", kJson)->status, 400);
    // nesting deep enough to overflow the stack is refused before it is parsed
    const std::string deep = "{\"collections\":[{\"id\":\"d\",\"name\":\"d\",\"cards\":" + std::string(20000, '[') + std::string(20000, ']') + "}]}";
    CHECK_EQ(cli.Post("/api/sync/apply", deep, kJson)->status, 400);
    json remote = {{"id", "remote1"}, {"name", "From another device"}, {"updated", 99}, {"cards", json::array()}};
    auto applied = parse(cli.Post("/api/sync/apply", json{{"collections", json::array({remote})}, {"expect", json::object()}}.dump(), kJson));
    CHECK_EQ(applied["applied"], json::array({"remote1"}));
    CHECK_EQ(cli.Get("/api/collections/remote1")->status, 200);

    // ---- open-url: only this project's release downloads, and nothing is launched in the test
    std::vector<std::string> opened;
    ctx.open_url = [&](const std::string& url) {
        opened.push_back(url);
        return true;
    };
    const std::string asset = "https://github.com/MurderBot1/Cards/releases/download/v1.0.5/Binder-linux.zip";
    CHECK_EQ(cli.Post("/api/open-url", json{{"url", asset}}.dump(), kJson)->status, 200);
    CHECK_EQ(opened.size(), static_cast<size_t>(1));
    CHECK_EQ(opened[0], asset);
    for (const char* bad : {"https://evil.example/releases/", "http://github.com/MurderBot1/Cards/releases/x",
                            "https://github.com/MurderBot1/Cards/releases/x y", "https://github.com/MurderBot1/Cards/releases/`id`",
                            "https://github.com/MurderBot1/Cards/releases/x\" ; ls", "https://github.com/MurderBot1/Cards/issues/1",
                            "https://github.com/MurderBot1/Cards-evil/releases/", "file:///etc/passwd", ""}) {
        CHECK_EQ(cli.Post("/api/open-url", json{{"url", bad}}.dump(), kJson)->status, 400);
    }
    CHECK(binder::is_release_url(asset));
    CHECK(binder::is_openable_url(asset));
    CHECK(binder::is_openable_url("https://connect.stripe.com/setup/e/acct_1ABC/xyz"));  // the seller's Stripe sign-up
    CHECK(!binder::is_release_url("https://connect.stripe.com/setup/e/acct_1ABC/xyz"));  // (but not a release, so never an update)
    for (const char* shop : {"https://checkout.stripe.com/c/pay/cs_test_a1B2", "https://www.sandbox.paypal.com/checkoutnow?token=5O190127TN364715T",
                             "https://shippo-delivery-east.s3.amazonaws.com/abc.pdf?Signature=x%2By&Expires=1", "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400",
                             "https://www.ups.com/track?tracknum=1Z999", "https://www.fedex.com/fedextrack/?trknbr=123"}) {
        CHECK(binder::is_openable_url(shop));
        CHECK(!binder::is_release_url(shop));
    }
    for (const char* bad : {"http://connect.stripe.com/setup", "https://connect.stripe.com.evil.example/x", "https://connect.stripe.coM/x",
                            "https://connect.stripe.com/x y", "https://connect.stripe.com/`id`", "https://dashboard.stripe.com/x",
                            "https://checkout.stripe.com.evil.example/x", "http://checkout.stripe.com/x", "https://www.ups.com.evil.example/x",
                            "https://tools.usps.com@evil.example/x"}) {
        CHECK(!binder::is_openable_url(bad));
    }
    CHECK(!binder::is_openable_url("https://connect.stripe.com/" + std::string(400, 'a')));  // too long
    CHECK_EQ(cli.Post("/api/open-url", json{{"url", "https://connect.stripe.com/x y"}}.dump(), kJson)->status, 400);
    CHECK(!binder::is_release_url(std::string("https://github.com/MurderBot1/Cards/releases/a\0b", 48)));  // an embedded NUL
    CHECK(!binder::is_release_url("https://github.com/MurderBot1/Cards/releases/a'b"));
    for (const char* out : {"https://github.com/MurderBot1/Cards/releases/../../../other/repo", "https://github.com/MurderBot1/Cards/releases/%2e%2E/x",
                            "https://github.com/MurderBot1/Cards/releases/./x", "https://github.com/MurderBot1/Cards/releases/..%2f..%2fx",
                            "https://github.com/MurderBot1/Cards/releases/x/.."}) {
        CHECK(!binder::is_openable_url(out));
    }
    CHECK(binder::is_release_url("https://github.com/MurderBot1/Cards/releases/download/v1.2.3/a..b.deb?x=../y"));
    CHECK_EQ(cli.Post("/api/open-url", "{}", kJson)->status, 400);
    CHECK_EQ(cli.Post("/api/open-url", json{{"url", 5}}.dump(), kJson)->status, 400);
    CHECK_EQ(opened.size(), static_cast<size_t>(1));  // none of the bad ones got through

    // ---- SHA-256 and in-app updates
    CHECK_EQ(binder::sha256_hex(""), std::string("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"));
    CHECK_EQ(binder::sha256_hex("abc"), std::string("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
    CHECK_EQ(binder::sha256_hex(std::string(1000, 'a')),
             std::string("41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3"));
    {
        std::ofstream(tmp.path() / "hashme.bin", std::ios::binary) << "abc";
        CHECK_EQ(binder::sha256_file_hex(tmp.path() / "hashme.bin"), binder::sha256_hex("abc"));
        CHECK_EQ(binder::sha256_file_hex(tmp.path() / "missing.bin"), std::string());
    }
    const std::string release = "https://github.com/MurderBot1/Cards/releases/download/v1.0.8/";
    for (const char* name : {"Binder-windows-setup.exe", "Binder-macos-arm64.dmg", "Binder-linux-amd64.deb"})
        CHECK(binder::is_update_url(release + name));
    for (const char* bad : {"Binder-windows.zip", "Binder-android-debug.apk", "../x", "Binder-linux-amd64.deb?x=1"})
        CHECK(!binder::is_update_url(release + bad));
    CHECK(!binder::is_update_url("https://github.com/MurderBot1/Cards/releases/download/latest/Binder-linux-amd64.deb"));
    CHECK(!binder::is_update_url("https://github.com/MurderBot1/Cards/releases/download/v1.0/Binder-linux-amd64.deb"));
    CHECK(!binder::is_update_url("https://github.com/MurderBot1/Cards/releases/tag/v1.0.8"));
    CHECK(!binder::is_update_url("https://evil.example/releases/download/v1.0.8/Binder-linux-amd64.deb"));
    CHECK(binder::is_sha256_hex(binder::sha256_hex("x")));
    CHECK(!binder::is_sha256_hex("abc"));

    const std::string installer = "pretend installer bytes";
    const std::string installer_url = release + "Binder-linux-amd64.deb";
    CHECK_EQ(cli.Get("/api/update/status")->status, 501);  // no updater in this context yet
    CHECK_EQ(cli.Post("/api/update/install", "{}", kJson)->status, 501);
    CHECK(binder::is_newer_version("v1.0.10", "v1.0.9"));
    CHECK(binder::is_newer_version("v2.0.0", "v1.99.99"));
    CHECK(!binder::is_newer_version("v1.0.8", "v1.0.8"));
    CHECK(!binder::is_newer_version("v1.0.07", "v1.0.7"));
    CHECK(!binder::is_newer_version("v1.0.7", "v1.0.8"));
    CHECK(!binder::is_newer_version("v1.0.9", "dev"));
    // a forged request can't put an older (or the same) release back, and a development build installs nothing
    for (const char* current : {"v1.0.8", "v1.0.9", "dev"}) {
        binder::Updater::Hooks old_hooks;
        old_hooks.current_version = current;
        old_hooks.make_transport = [&] { return std::make_unique<FakeTransport>(installer); };
        binder::Updater refuses(tmp.path() / "refused", old_hooks);
        std::string why;
        CHECK(!refuses.start_download(installer_url, binder::sha256_hex(installer), why));
        CHECK(why.find("newer") != std::string::npos);
        CHECK(!refuses.install(why));
    }
    int launched = 0, quit_calls = 0;
    fs::path launched_file;
    binder::Updater::Hooks update_hooks;
    update_hooks.public_keys = {};  // the unsigned flow, whatever key this build was given (signing: test_update_signature)
    update_hooks.current_version = "v0.0.1";
    update_hooks.make_transport = [&] { return std::make_unique<FakeTransport>(installer); };
    update_hooks.launch = [&](const fs::path& file, std::string&) {
        ++launched;
        launched_file = file;
        return true;
    };
    update_hooks.quit = [&] { ++quit_calls; };
    binder::Updater updater(tmp.path() / "update", update_hooks);
    ctx.updater = &updater;
    auto wait_for_update = [&](const char* state) {
        json st;
        for (int i = 0; i < 200; ++i) {
            st = parse(cli.Get("/api/update/status"));
            if (st["state"] == json(state)) break;
            std::this_thread::sleep_for(std::chrono::milliseconds(25));
        }
        return st;
    };
    CHECK_EQ(parse(cli.Get("/api/update/status"))["state"], json("idle"));
    CHECK_EQ(cli.Post("/api/update/install", "{}", kJson)->status, 409);  // nothing downloaded yet
    CHECK_EQ(cli.Post("/api/update/download", json{{"url", "https://evil.example/x.exe"}, {"sha256", binder::sha256_hex(installer)}}.dump(), kJson)->status, 400);
    CHECK_EQ(cli.Post("/api/update/download", json{{"url", installer_url}}.dump(), kJson)->status, 400);  // no checksum
    CHECK_EQ(cli.Post("/api/update/download", json{{"url", installer_url}, {"sha256", "nothex"}}.dump(), kJson)->status, 400);
    // a download that doesn't match its checksum is thrown away, never installed
    CHECK_EQ(cli.Post("/api/update/download", json{{"url", installer_url}, {"sha256", binder::sha256_hex("other")}}.dump(), kJson)->status, 202);
    auto bad_update = wait_for_update("error");
    CHECK_EQ(bad_update["state"], json("error"));
    CHECK(bad_update["error"].get<std::string>().find("checksum") != std::string::npos);
    CHECK_EQ(cli.Post("/api/update/install", "{}", kJson)->status, 409);
    CHECK(!fs::exists(tmp.path() / "update" / "Binder-linux-amd64.deb"));
    // a good one downloads, then installs once: the installer is started and the app asked to quit
    CHECK_EQ(cli.Post("/api/update/download", json{{"url", installer_url}, {"sha256", binder::sha256_hex(installer)}}.dump(), kJson)->status, 202);
    auto good_update = wait_for_update("ready");
    CHECK_EQ(good_update["state"], json("ready"));
    CHECK_EQ(good_update["version"], json("v1.0.8"));
    CHECK_EQ(good_update["bytes"], json(installer.size()));
    CHECK_EQ(good_update["total"], json(installer.size()));
    CHECK_EQ(launched, 0);
    CHECK_EQ(cli.Post("/api/update/install", "{}", kJson)->status, 200);
    CHECK_EQ(launched, 1);
    CHECK_EQ(quit_calls, 1);
    CHECK_EQ(launched_file.filename().string(), std::string("Binder-linux-amd64.deb"));
    CHECK_EQ(cli.Post("/api/update/install", "{}", kJson)->status, 409);  // already handed over
    CHECK_EQ(launched, 1);
    ctx.updater = nullptr;

    // ---- saving an export into the Downloads folder
    {
        CHECK_EQ(cli.Post("/api/save-file", json{{"name", "Mine.csv"}, {"content", "a,b\n"}}.dump(), kJson)->status, 501);  // no folder set
        ctx.save_dir = tmp.path() / "Downloads";
        auto saved = cli.Post("/api/save-file", json{{"name", "My Binder.csv"}, {"content", "Count,Name\r\n1,Bolt\r\n"}}.dump(), kJson);
        CHECK_EQ(saved->status, 200);
        CHECK_EQ(parse(saved)["name"], json("My Binder.csv"));
        std::ifstream in(tmp.path() / "Downloads" / "My Binder.csv", std::ios::binary);
        std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
        CHECK_EQ(text, std::string("Count,Name\r\n1,Bolt\r\n"));
        auto again = cli.Post("/api/save-file", json{{"name", "My Binder.csv"}, {"content", "x"}}.dump(), kJson);
        CHECK_EQ(parse(again)["name"], json("My Binder (2).csv"));  // never replaces a file
        for (const char* bad : {"../escape.csv", "a/b.csv", "a\\b.csv", ".hidden.csv", "notcsv.txt", ".csv", "", "x:y.csv", "con\x01trol.csv"})
            CHECK_EQ(cli.Post("/api/save-file", json{{"name", bad}, {"content", "x"}}.dump(), kJson)->status, 400);
        CHECK_EQ(cli.Post("/api/save-file", json{{"name", "ok.csv"}}.dump(), kJson)->status, 400);  // no content
        CHECK(!fs::exists(tmp.path() / "escape.csv"));
        ctx.save_dir.clear();
    }

    // ---- settings
    CHECK_EQ(parse(cli.Get("/api/settings"))["theme"], json("dark"));
    auto settings = parse(cli.Put("/api/settings", "{\"theme\":\"light\",\"minImageQuality\":\"high\"}", kJson));
    CHECK_EQ(settings["theme"], json("light"));
    CHECK_EQ(settings["fontSize"], json("medium"));
    CHECK_EQ(cli.Put("/api/settings", "[]", kJson)->status, 400);

    // ---- detection mode: the setting reaches the engine (from the PUT on), and the corner model downloads on demand
    {
        CHECK_EQ(engine.detection_mode, std::string("card"));  // the default, applied when the routes were registered
        CHECK_EQ(parse(cli.Get("/api/detection"))["mode"], json("card"));
        cli.Put("/api/settings", "{\"detectionMode\":\"corner\"}", kJson);
        CHECK_EQ(engine.detection_mode, std::string("corner"));
        CHECK_EQ(parse(cli.Get("/api/detection"))["mode"], json("corner"));
        CHECK_EQ(cli.Put("/api/settings", "{\"detectionMode\":\"sideways\"}", kJson)->status, 400);  // not a mode: refused
        CHECK_EQ(engine.detection_mode, std::string("corner"));
        CHECK_EQ(store.detection_mode(), std::string("corner"));

        // a build with nothing to download with: the status says so and the download route answers 501
        auto none = parse(cli.Get("/api/detection"))["corner_model"];
        CHECK_EQ(none["available"], json(false));
        CHECK_EQ(none["installed"], json(false));
        CHECK_EQ(cli.Post("/api/detection/corner-model", "", kJson)->status, 501);

        // a service with no transport (a build that can't download) still sees a model someone put in the data directory
        {
            const fs::path placed = tmp.path() / "placed";
            binder::ModelDownloads offline(placed, nullptr);
            ctx.models = &offline;
            auto missing = parse(cli.Get("/api/detection"))["corner_model"];
            CHECK_EQ(missing["available"], json(false));
            CHECK_EQ(missing["installed"], json(false));
            CHECK_EQ(cli.Post("/api/detection/corner-model", "", kJson)->status, 501);
            fs::create_directories(placed);
            std::ofstream(placed / "corner_detector.onnx", std::ios::binary) << "x";
            auto there = parse(cli.Get("/api/detection"))["corner_model"];
            CHECK_EQ(there["available"], json(false));
            CHECK_EQ(there["installed"], json(true));
            ctx.models = nullptr;
        }

        // with a download service: GET says what is missing, POST starts the download, and the model lands in the data directory
        std::string asked;
        const fs::path models_dir = tmp.path() / "models";
        binder::ModelDownloads downloads(models_dir, [&asked] { return std::make_unique<RecordingTransport>(asked, "ONNX-BYTES"); },
                                         [&engine] { ++engine.model_reloads; }, {}, "https://example.test/assets/");
        ctx.models = &downloads;
        auto before = parse(cli.Get("/api/detection"))["corner_model"];
        CHECK_EQ(before["available"], json(true));
        CHECK_EQ(before["installed"], json(false));
        CHECK_EQ(before["state"], json("idle"));
        auto started = cli.Post("/api/detection/corner-model", "", kJson);
        CHECK(started->status == 202 || started->status == 200);  // 200 only if the (instant) download has already finished
        for (int i = 0; i < 200 && !parse(cli.Get("/api/detection"))["corner_model"]["installed"].get<bool>(); ++i)
            std::this_thread::sleep_for(std::chrono::milliseconds(25));
        auto after = parse(cli.Get("/api/detection"))["corner_model"];
        CHECK_EQ(after["installed"], json(true));
        CHECK_EQ(asked, std::string("https://example.test/assets/corner_detector.onnx"));
        for (int i = 0; i < 200 && parse(cli.Get("/api/detection"))["corner_model"]["state"] != json("idle"); ++i)
            std::this_thread::sleep_for(std::chrono::milliseconds(25));
        CHECK_EQ(parse(cli.Get("/api/detection"))["corner_model"]["state"], json("idle"));
        CHECK_EQ(engine.model_reloads, 1);                                   // the engine was told to look for it
        std::ifstream landed(models_dir / "corner_detector.onnx", std::ios::binary);
        std::string content((std::istreambuf_iterator<char>(landed)), std::istreambuf_iterator<char>());
        CHECK_EQ(content, std::string("ONNX-BYTES"));
        CHECK(!fs::exists(models_dir / "corner_detector.onnx.part"));        // no half-written file left behind
        CHECK_EQ(cli.Post("/api/detection/corner-model", "", kJson)->status, 200);  // already there: nothing to do
        CHECK_EQ(engine.model_reloads, 1);

        // a failed download is reported, leaves nothing behind, and can be retried
        std::string asked2;
        const fs::path failing_dir = tmp.path() / "failing";
        int attempts = 0;
        binder::ModelDownloads failing(failing_dir, [&] { ++attempts; return std::make_unique<RecordingTransport>(asked2, "", 404); });
        ctx.models = &failing;
        CHECK_EQ(cli.Post("/api/detection/corner-model", "", kJson)->status, 202);
        for (int i = 0; i < 200 && parse(cli.Get("/api/detection"))["corner_model"]["state"] != json("error"); ++i)
            std::this_thread::sleep_for(std::chrono::milliseconds(25));
        auto failed = parse(cli.Get("/api/detection"))["corner_model"];
        CHECK_EQ(failed["state"], json("error"));
        CHECK_EQ(failed["installed"], json(false));
        CHECK(failed["error"].is_string() && failed["error"].get<std::string>().find("404") != std::string::npos);
        CHECK(!fs::exists(failing_dir / "corner_detector.onnx") && !fs::exists(failing_dir / "corner_detector.onnx.part"));
        cli.Post("/api/detection/corner-model", "", kJson);  // retry
        for (int i = 0; i < 200 && attempts < 2; ++i) std::this_thread::sleep_for(std::chrono::milliseconds(25));
        CHECK_EQ(attempts, 2);
        for (int i = 0; i < 200 && parse(cli.Get("/api/detection"))["corner_model"]["state"] != json("error"); ++i)
            std::this_thread::sleep_for(std::chrono::milliseconds(25));
        // a newer upload on the release replaces the model that is there, and the engine is told to load it
        const fs::path updating_dir = tmp.path() / "updating";
        fs::create_directories(updating_dir);
        std::ofstream(updating_dir / "corner_detector.onnx", std::ios::binary) << "OLD";
        std::string asked3;
        std::atomic<int> reloads{0};
        binder::ModelDownloads updating(
            updating_dir,
            [&asked3] {
                // one body for both requests: it parses as the release listing, and is then the "model" itself
                return std::make_unique<RecordingTransport>(asked3, R"({"assets":[{"name":"corner_detector.onnx","id":2,"size":99}]})");
            },
            [&reloads] { ++reloads; }, {}, "https://example.test/assets/");
        updating.update_corner_model("https://example.test/release");
        for (int i = 0; i < 200 && reloads == 0; ++i) std::this_thread::sleep_for(std::chrono::milliseconds(25));
        CHECK_EQ(reloads.load(), 1);
        CHECK_EQ(asked3, std::string("https://example.test/assets/corner_detector.onnx"));
        CHECK(fs::file_size(updating_dir / "corner_detector.onnx") > 3);

        ctx.models = nullptr;
        cli.Put("/api/settings", "{\"detectionMode\":\"card\"}", kJson);
    }

    // ---- search goes through the engine (query trimmed, game passed through)
    auto found = parse(cli.Get("/api/search?game=mtg&q=%20bolt%20"));
    CHECK_EQ(found[0]["name"], json("Lightning Bolt"));
    CHECK_EQ(engine.last_search_game, std::string("mtg"));
    CHECK_EQ(engine.last_search_query, std::string("bolt"));
    CHECK_EQ(engine.last_search_limit, 30);  // paging: the defaults...
    CHECK_EQ(engine.last_search_offset, 0);
    cli.Get("/api/search?game=mtg&q=bolt&limit=40&offset=80");
    CHECK_EQ(engine.last_search_limit, 40);
    CHECK_EQ(engine.last_search_offset, 80);
    cli.Get("/api/search?game=mtg&q=bolt&limit=5000&offset=-3");  // ...are clamped, and junk falls back to them
    CHECK_EQ(engine.last_search_limit, 100);
    CHECK_EQ(engine.last_search_offset, 0);
    cli.Get("/api/search?game=mtg&q=bolt&limit=abc&offset=");
    CHECK_EQ(engine.last_search_limit, 30);
    CHECK_EQ(engine.last_search_offset, 0);
    cli.Get("/api/search?game=mtg&q=bolt&limit=0");
    CHECK_EQ(engine.last_search_limit, 1);

    // ---- the back of a double-faced card
    CHECK_EQ(parse(cli.Get("/api/card-back?uid=mtg-dfc"))["image"], json("http://x/back.jpg"));
    CHECK_EQ(parse(cli.Get("/api/card-back?uid=mtg-plain"))["image"], json(""));
    CHECK_EQ(parse(cli.Get("/api/card-back"))["image"], json(""));

    // ---- detect / scan: multipart upload plumbing
    httplib::UploadFormDataItems no_image = {{"game", "mtg", "", ""}};
    CHECK_EQ(cli.Post("/api/detect", no_image)->status, 400);
    CHECK_EQ(cli.Post("/api/scan", no_image)->status, 400);

    httplib::UploadFormDataItems frame = {{"image", "JPEGBYTES", "f.jpg", "image/jpeg"}};
    auto det = cli.Post("/api/detect", frame);
    CHECK_EQ(det->status, 200);
    CHECK_EQ(engine.last_image, std::string("JPEGBYTES"));
    CHECK_EQ(parse(det)["bbox"].size(), static_cast<size_t>(4));

    httplib::UploadFormDataItems scan = {{"image", "JPEGBYTES", "f.jpg", "image/jpeg"}, {"game", "pokemon", "", ""}};
    auto scanned = cli.Post("/api/scan", scan);
    CHECK_EQ(scanned->status, 200);
    CHECK_EQ(parse(scanned)["name"], json("Lightning Bolt"));
    CHECK_EQ(engine.last_scan_game, std::string("pokemon"));
    CHECK_EQ(engine.last_min_blur, 90.0);  // minImageQuality was just set to "high"

    httplib::UploadFormDataItems bad_game = {{"image", "x", "f.jpg", "image/jpeg"}, {"game", "digimon", "", ""}};
    cli.Post("/api/scan", bad_game);
    CHECK_EQ(engine.last_scan_game, std::string(""));  // unknown game isn't passed as a hint

    cli.Put("/api/settings", "{\"minImageQuality\":\"low\"}", kJson);
    cli.Post("/api/scan", scan);
    CHECK_EQ(engine.last_min_blur, 15.0);

    httplib::UploadFormDataItems blurry = {{"image", "blurry", "f.jpg", "image/jpeg"}};
    CHECK_EQ(cli.Post("/api/scan", blurry)->status, 400);  // engine's status flows through unchanged
    CHECK_EQ(binder::min_blur_score_for("medium"), 40.0);
    CHECK_EQ(binder::min_blur_score_for("nonsense"), 40.0);

    // the old LoginServer bridge is gone
    CHECK_EQ(cli.Post("/api/auth/login", "{\"username\":\"alice\",\"password\":\"pw\"}", kJson)->status, 404);


    // ---- delete
    auto del = cli.Delete("/api/collections/" + cid);
    CHECK_EQ(del->status, 200);
    CHECK_EQ(parse(del)["deleted"], json(true));

    server.stop();
    t.join();
    return cardtest::finish("binder_api");
}
