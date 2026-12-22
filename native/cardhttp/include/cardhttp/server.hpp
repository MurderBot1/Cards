// cardhttp — the HTTP server (replaces Flask): pattern routes with path
// parameters, multipart uploads, static files, an access-log hook. A thin,
// JSON-agnostic wrapper over cpp-httplib that doesn't leak it, so the library
// underneath can change without touching callers.
#pragma once

#include <filesystem>
#include <functional>
#include <map>
#include <memory>
#include <string>

namespace cardhttp {

struct UploadedFile {
    std::string filename;
    std::string content_type;
    std::string data;
};

struct Request {
    std::string method;
    std::string path;
    std::string query_string;  // without the leading '?'
    std::string remote_addr;
    std::string body;
    std::map<std::string, std::string> query;   // ?a=b
    std::map<std::string, std::string> params;  // <name> segments of the matched route pattern
    std::map<std::string, std::string> form;    // non-file fields of a multipart/form-data body
    std::map<std::string, UploadedFile> files;  // file parts, by field name
    std::map<std::string, std::string> headers;  // request headers, names lower-cased
};

struct Response {
    int status = 200;
    std::string body;
    std::string content_type = "application/json";
    std::map<std::string, std::string> headers;  // extra response headers (e.g. Location for a redirect)

    static Response json(int status, std::string body) { return {status, std::move(body), "application/json", {}}; }
};

using Handler = std::function<Response(const Request&)>;

struct Guard;  // cardhttp/guard.hpp

struct AccessLogEntry {
    std::string method, path, query_string, remote_addr;
    int status = 0;
    double duration_ms = 0;
};

class Server {
public:
    Server();
    ~Server();
    Server(const Server&) = delete;
    Server& operator=(const Server&) = delete;

    // method: GET | POST | PUT | PATCH | DELETE. pattern: "/api/collections/<id>/cards/<card_id>" —
    // each <name> matches one path segment and lands in Request::params.
    // Routes are matched in registration order.
    void route(const std::string& method, const std::string& pattern, Handler handler);

    // GET <url_prefix>/<file> -> <dir>/<file>. Paths that escape `dir` 404.
    void serve_directory(const std::string& url_prefix, const std::filesystem::path& dir);
    // GET <url_path> -> one file.
    void serve_file(const std::string& url_path, const std::filesystem::path& file);

    // Headers added to every response that doesn't set them itself. Set them before serving.
    void set_default_headers(const std::map<std::string, std::string>& headers);

    // Refuses requests the guard doesn't let through, on every route and served file, and answers its sign-in
    // address. Set it before serving.
    void set_guard(const Guard& guard);

    // The largest request body accepted (413 beyond it); 96 MiB unless changed. Set it before serving. Bodies must
    // say their size up front: chunked ones, and POST/PUT/PATCH without Content-Length, are answered 411.
    void set_max_body(size_t bytes);

    // Called after every response (any thread).
    void on_access(std::function<void(const AccessLogEntry&)> callback);

    // Blocks until stop(). Returns false if the port couldn't be bound.
    bool listen(const std::string& host, int port);
    // Two-step variants, for when something must happen between binding and serving (opening a window
    // pointed at the port, say): bind first, then listen_after_bind() blocks until stop().
    bool bind(const std::string& host, int port);  // false if the port couldn't be bound
    int bind_any_port(const std::string& host);    // the chosen port, or -1
    bool listen_after_bind();

    void stop();
    bool is_running() const;

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

}  // namespace cardhttp
