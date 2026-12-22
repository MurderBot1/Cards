#include <atomic>
#include <fstream>
#include <thread>
#include <vector>

#include <httplib.h>

#include "cardhttp/guard.hpp"
#include "cardhttp/paths.hpp"
#include "cardhttp/server.hpp"
#include "cardtest.hpp"

namespace fs = std::filesystem;
using cardhttp::Request;
using cardhttp::Response;

static void write(const fs::path& p, const std::string& s) {
    fs::create_directories(p.parent_path());
    std::ofstream(p, std::ios::binary) << s;
}

int main() {
    cardtest::TempDir tmp;
    write(tmp.path() / "site" / "index.html", "<h1>home</h1>");
    write(tmp.path() / "site" / "css" / "a.css", "body{}");
    write(tmp.path() / "site" / "js" / "a.js", "var a;");
    write(tmp.path() / "secret.txt", "top secret");

    cardhttp::Server server;
    std::vector<cardhttp::AccessLogEntry> log;
    std::mutex log_mu;
    server.on_access([&](const cardhttp::AccessLogEntry& e) {
        std::lock_guard<std::mutex> l(log_mu);
        log.push_back(e);
    });

    server.route("GET", "/api/hello", [](const Request& r) {
        auto it = r.query.find("name");
        return Response::json(200, "{\"hello\":\"" + (it == r.query.end() ? std::string("world") : it->second) + "\"}");
    });
    server.route("GET", "/api/collections/<id>/cards/<card_id>", [](const Request& r) {
        return Response::json(200, "{\"id\":\"" + r.params.at("id") + "\",\"card\":\"" + r.params.at("card_id") + "\"}");
    });
    server.route("POST", "/api/echo", [](const Request& r) { return Response::json(201, r.body); });
    server.route("PATCH", "/api/patch/<x>", [](const Request& r) { return Response::json(200, r.method + ":" + r.params.at("x")); });
    server.route("PUT", "/api/put", [](const Request& r) { return Response::json(200, r.method); });
    server.route("DELETE", "/api/del/<x>", [](const Request& r) { return Response::json(200, r.method + ":" + r.params.at("x")); });
    server.route("POST", "/api/upload", [](const Request& r) {
        auto f = r.files.find("image");
        if (f == r.files.end()) return Response::json(400, "{\"error\":\"image is required\"}");
        auto g = r.form.find("game");
        return Response::json(200, f->second.filename + "|" + f->second.content_type + "|" +
                                       std::to_string(f->second.data.size()) + "|" + (g == r.form.end() ? "" : g->second));
    });
    server.route("GET", "/api/boom", [](const Request&) -> Response { throw std::runtime_error("kaboom \"quoted\""); });
    server.serve_file("/", tmp.path() / "site" / "index.html");
    server.serve_directory("/css", tmp.path() / "site" / "css");
    server.serve_directory("/js", tmp.path() / "site" / "js");

    int port = server.bind_any_port("127.0.0.1");
    CHECK(port > 0);
    if (port <= 0) return cardtest::finish("cardhttp");
    std::thread t([&] { server.listen_after_bind(); });
    for (int i = 0; i < 200 && !server.is_running(); ++i) std::this_thread::sleep_for(std::chrono::milliseconds(10));
    CHECK(server.is_running());

    httplib::Client cli("127.0.0.1", port);

    // ---- JSON routes, query strings, path params
    auto r = cli.Get("/api/hello");
    CHECK(r);
    if (r) {
        CHECK_EQ(r->status, 200);
        CHECK_EQ(r->body, std::string("{\"hello\":\"world\"}"));
        CHECK(r->get_header_value("Content-Type").find("application/json") != std::string::npos);
    }
    r = cli.Get("/api/hello?name=Ada");
    CHECK(r && r->body == "{\"hello\":\"Ada\"}");
    r = cli.Get("/api/collections/abc123/cards/def456");
    CHECK(r && r->body == "{\"id\":\"abc123\",\"card\":\"def456\"}");
    r = cli.Get("/api/collections/abc123/cards/");  // missing segment -> no route
    CHECK(r && r->status == 404);

    // ---- every method + request body
    r = cli.Post("/api/echo", "{\"a\":1}", "application/json");
    CHECK(r && r->status == 201 && r->body == "{\"a\":1}");
    r = cli.Patch("/api/patch/q7", "{}", "application/json");
    CHECK(r && r->body == "PATCH:q7");
    r = cli.Put("/api/put", "{}", "application/json");
    CHECK(r && r->body == "PUT");
    r = cli.Delete("/api/del/z9");
    CHECK(r && r->body == "DELETE:z9");

    // ---- multipart upload (binary-safe) + form fields
    std::string blob("\x89PNG\0\1\2\xff", 8);
    httplib::UploadFormDataItems items = {
        {"image", blob, "card.png", "image/png"},
        {"game", "mtg", "", ""},
    };
    r = cli.Post("/api/upload", items);
    CHECK(r && r->status == 200);
    if (r) CHECK_EQ(r->body, std::string("card.png|image/png|8|mtg"));
    httplib::UploadFormDataItems no_file = {{"game", "mtg", "", ""}};
    r = cli.Post("/api/upload", no_file);
    CHECK(r && r->status == 400);

    // ---- bodies are limited: over the limit is 413, and one that doesn't say its size is 411 (never read unbounded)
    {
        cardhttp::Server limited;
        limited.set_max_body(1000);
        limited.route("POST", "/api/echo", [](const Request& q) { return Response::json(201, q.body); });
        int small_port = limited.bind_any_port("127.0.0.1");
        std::thread ts([&] { limited.listen_after_bind(); });
        for (int i = 0; i < 200 && !limited.is_running(); ++i) std::this_thread::sleep_for(std::chrono::milliseconds(10));
        httplib::Client sc("127.0.0.1", small_port);
        auto ok = sc.Post("/api/echo", std::string(1000, 'a'), "application/json");
        CHECK(ok && ok->status == 201);
        auto big = sc.Post("/api/echo", std::string(1001, 'a'), "application/json");
        CHECK(big && big->status == 413);
        httplib::Client chunked("127.0.0.1", small_port);
        auto c = chunked.Post(
            "/api/echo",
            [](size_t, httplib::DataSink& sink) {
                const std::string piece(4096, 'a');
                sink.write(piece.data(), piece.size());
                sink.done();
                return true;
            },
            "application/json");
        CHECK(!c || c->status == 411);  // (the client may see the connection close before it has sent everything)
        limited.stop();
        ts.join();
    }

    // ---- handler exceptions become a JSON 500 instead of killing the server
    r = cli.Get("/api/boom");
    CHECK(r && r->status == 500);
    if (r) {
        CHECK_EQ(r->body, std::string("{\"error\":\"internal error\"}"));   // the exception's text stays on the server
        CHECK(r->get_header_value("Content-Type").find("application/json") != std::string::npos);
    }
    r = cli.Get("/api/hello");  // still alive
    CHECK(r && r->status == 200);

    // ---- static files: index, css, js, MIME types, 404s, traversal
    r = cli.Get("/");
    CHECK(r && r->status == 200 && r->body == "<h1>home</h1>");
    if (r) CHECK(r->get_header_value("Content-Type").find("text/html") != std::string::npos);
    r = cli.Get("/css/a.css");
    CHECK(r && r->status == 200 && r->body == "body{}");
    if (r) CHECK(r->get_header_value("Content-Type").find("text/css") != std::string::npos);
    r = cli.Get("/js/a.js");
    CHECK(r && r->status == 200);
    if (r) CHECK(r->get_header_value("Content-Type").find("javascript") != std::string::npos);
    r = cli.Get("/js/missing.js");
    CHECK(r && r->status == 404);
    // path traversal: raw and percent-encoded, must never reach ../secret.txt
    for (const char* evil : {"/css/../../secret.txt", "/css/%2e%2e/%2e%2e/secret.txt", "/css/..%2f..%2fsecret.txt"}) {
        httplib::Headers h;
        auto e = cli.Get(evil);
        CHECK(e);
        if (e) {
            CHECK(e->status != 200);
            CHECK(e->body.find("top secret") == std::string::npos);
        }
    }

    // Paths that mean something to the filesystem are refused before it is asked: on Windows a UNC path would be
    // contacted (with the user's credentials) just by being resolved.
    for (const char* rel : {"a.css", "sub/a.css", "a..b.css", ".hidden", "with space.js"})
        CHECK(cardhttp::is_safe_relative_path(rel));
    for (const std::string& rel : {std::string(R"(\\attacker\share\x)"), std::string("//attacker/share/x"), std::string("/etc/passwd"),
                                   std::string("C:/Windows/win.ini"), std::string("C:x"), std::string(R"(sub\..\..\secret.txt)"),
                                   std::string(".."), std::string("sub/../a.css"), std::string("a.css/.."), std::string("a\0b", 3),
                                   std::string()})
        CHECK(!cardhttp::is_safe_relative_path(rel));
    for (const char* evil : {"/css/%5C%5Cattacker%5Cshare%5Cx", "/css/%2F%2Fattacker%2Fshare%2Fx", "/js/C%3A%5CWindows%5Cwin.ini",
                             "/css/%5C..%5C..%5Csecret.txt", "/css/a.css%00"}) {
        auto e = cli.Get(evil);
        CHECK(e && e->status == 404);
    }

    // ---- the guard (who may call): the parts a loopback connection can't show
    {
        cardhttp::Guard guard;
        guard.token = "secret-token-0123456789";
        guard.lan = true;
        guard.extra_hosts = {"Binder.Example.Net"};
        guard.multipart_paths = {"/api/scan"};
        guard.local_only = {"/api/open-url", "/api/update/"};
        auto call = [&](const std::string& path, const std::string& remote, const std::string& host, const std::string& method = "GET") {
            Request q;
            q.method = method;
            q.path = path;
            q.remote_addr = remote;
            q.headers = {{"host", host}, {"authorization", "Bearer " + guard.token}, {"content-type", "application/json; charset=utf-8"}};
            auto refusal = guard.check(q, 5000);
            return refusal ? refusal->status : 200;
        };
        for (const char* host : {"192.168.1.20:5000", "127.0.0.1:5000", "localhost:8080", "[fe80::1]:5000", "mypc:5000", "mypc.local:5000",
                                 "binder.example.net"})
            CHECK_EQ(call("/api/hello", "192.168.1.9", host), 200);
        for (const char* host : {"attacker.example:5000", "127.0.0.1.attacker.example:5000", "", "a:b:c", "[::1"})
            CHECK_EQ(call("/api/hello", "192.168.1.9", host), 403);
        // acting on the computer Binder runs on: only from that computer
        for (const char* path : {"/api/open-url", "/api/update/install"}) {
            CHECK_EQ(call(path, "192.168.1.9", "192.168.1.20:5000", "POST"), 501);
            CHECK_EQ(call(path, "127.0.0.1", "127.0.0.1:5000", "POST"), 200);
        }
        CHECK_EQ(call("/api/scan", "127.0.0.1", "127.0.0.1:5000", "POST"), 415);  // takes multipart only

        guard.lan = false;
        CHECK_EQ(call("/api/hello", "127.0.0.1", "127.0.0.1:5000"), 200);
        CHECK_EQ(call("/api/hello", "127.0.0.1", "LocalHost:5000"), 200);
        for (const char* host : {"127.0.0.1:5001", "127.0.0.1", "192.168.1.20:5000", "mypc:5000", "attacker.example:5000"})
            CHECK_EQ(call("/api/hello", "127.0.0.1", host), 403);

        guard.token.clear();  // no token configured lets nobody in
        CHECK_EQ(call("/api/hello", "127.0.0.1", "127.0.0.1:5000"), 401);

        const std::string a = cardhttp::random_token(), b = cardhttp::random_token();
        CHECK(a.size() == 64 && a != b && a.find_first_not_of("0123456789abcdef") == std::string::npos);
    }

    // ---- access log: method, path, query, status, caller, duration
    {
        std::lock_guard<std::mutex> l(log_mu);
        bool saw_query = false, saw_404 = false, saw_500 = false;
        for (auto& e : log) {
            if (e.path == "/api/hello" && e.query_string == "name=Ada" && e.status == 200 && e.method == "GET") {
                saw_query = true;
                CHECK(e.duration_ms >= 0);
                CHECK_EQ(e.remote_addr, std::string("127.0.0.1"));
            }
            if (e.path == "/js/missing.js" && e.status == 404) saw_404 = true;
            if (e.path == "/api/boom" && e.status == 500) saw_500 = true;
        }
        CHECK(saw_query);
        CHECK(saw_404);
        CHECK(saw_500);
    }

    // ---- stop() ends listen()
    server.stop();
    t.join();
    CHECK(!server.is_running());

    // ---- binding a port that's taken fails cleanly
    cardhttp::Server a, b;
    int p = a.bind_any_port("127.0.0.1");
    CHECK(p > 0);
    std::thread ta([&] { a.listen_after_bind(); });
    for (int i = 0; i < 200 && !a.is_running(); ++i) std::this_thread::sleep_for(std::chrono::milliseconds(10));
    CHECK(!b.listen("127.0.0.1", p));
    CHECK(!b.bind("127.0.0.1", p));  // the two-step form reports it too
    a.stop();
    ta.join();

    // bind() to a specific port, then serve on it
    int free_port;
    {
        cardhttp::Server probe;
        free_port = probe.bind_any_port("127.0.0.1");
    }  // released again
    cardhttp::Server c;
    c.route("GET", "/x", [](const Request&) { return Response::json(200, "{\"x\":1}"); });
    CHECK(free_port > 0);
    CHECK(c.bind("127.0.0.1", free_port));
    std::thread tc([&] { c.listen_after_bind(); });
    for (int i = 0; i < 200 && !c.is_running(); ++i) std::this_thread::sleep_for(std::chrono::milliseconds(10));
    httplib::Client cc("127.0.0.1", free_port);
    auto rc = cc.Get("/x");
    CHECK(rc && rc->status == 200 && rc->body == "{\"x\":1}");
    c.stop();
    tc.join();

    return cardtest::finish("cardhttp");
}
