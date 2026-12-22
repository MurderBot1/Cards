#include "cardhttp/guard.hpp"

#include <algorithm>
#include <cctype>
#include <random>

namespace cardhttp {

namespace {

std::string lower(std::string s) {
    for (char& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    return s;
}

std::string trim(const std::string& s) {
    auto b = s.find_first_not_of(" \t"), e = s.find_last_not_of(" \t");
    return b == std::string::npos ? "" : s.substr(b, e - b + 1);
}

std::string header(const Request& r, const char* name) {
    auto it = r.headers.find(name);
    return it == r.headers.end() ? std::string() : it->second;
}

bool starts_with(const std::string& s, const std::string& prefix) { return s.compare(0, prefix.size(), prefix) == 0; }

bool ends_with(const std::string& s, const std::string& suffix) {
    return s.size() >= suffix.size() && s.compare(s.size() - suffix.size(), suffix.size(), suffix) == 0;
}

// Compares in time that depends only on the length of what was offered.
bool same_secret(const std::string& offered, const std::string& secret) {
    if (secret.empty()) return false;
    unsigned diff = offered.size() == secret.size() ? 0u : 1u;
    for (size_t i = 0; i < offered.size(); ++i)
        diff |= static_cast<unsigned char>(offered[i]) ^ static_cast<unsigned char>(secret[i % secret.size()]);
    return diff == 0;
}

bool cookie_has(const std::string& cookies, const std::string& name, const std::string& token) {
    for (size_t at = 0; at < cookies.size();) {
        size_t end = cookies.find(';', at);
        if (end == std::string::npos) end = cookies.size();
        std::string pair = trim(cookies.substr(at, end - at));
        if (starts_with(pair, name + "=") && same_secret(pair.substr(name.size() + 1), token)) return true;
        at = end + 1;
    }
    return false;
}

// "name:port" or "[v6]:port" -> the two parts (port empty when there isn't one). false if it's neither.
bool split_host(const std::string& value, std::string& name, std::string& port) {
    size_t colon;
    if (!value.empty() && value[0] == '[') {
        size_t close = value.find(']');
        if (close == std::string::npos) return false;
        name = value.substr(1, close - 1);
        if (close + 1 == value.size()) return !name.empty();
        if (value[close + 1] != ':') return false;
        colon = close + 1;
    } else {
        colon = value.find(':');
        name = value.substr(0, colon);
    }
    if (colon != std::string::npos) {
        port = value.substr(colon + 1);
        if (port.empty() || port.size() > 5 || port.find_first_not_of("0123456789") != std::string::npos) return false;
    }
    return !name.empty();
}

bool host_allowed(const Guard& g, const std::string& host, int port) {
    std::string name, host_port;
    if (!split_host(lower(host), name, host_port)) return false;
    if (!g.lan) return (name == "127.0.0.1" || name == "localhost") && host_port == std::to_string(port);
    if (name.find(':') != std::string::npos) return name.find_first_not_of("0123456789abcdef:.") == std::string::npos;  // IPv6
    if (name.find_first_not_of("0123456789.") == std::string::npos) return true;                                       // IPv4
    if (name.find('.') == std::string::npos || ends_with(name, ".local")) return true;  // names only this network can give
    return std::any_of(g.extra_hosts.begin(), g.extra_hosts.end(), [&](const std::string& h) { return lower(h) == name; });
}

Response refuse(int status, const std::string& message) {
    Response r = Response::json(status, "{\"error\":\"" + message + "\"}");
    r.headers["Cache-Control"] = "no-store";
    return r;
}

}  // namespace

std::string random_token() {
    static const char* hex = "0123456789abcdef";
    std::random_device random;
    std::string out;
    for (int i = 0; i < 8; ++i) {
        unsigned value = random();
        for (int shift = 28; shift >= 0; shift -= 4) out += hex[(value >> shift) & 0xf];
    }
    return out;
}

std::string token_cookie_name(int port) { return "binder_token_" + std::to_string(port); }

bool is_loopback_address(const std::string& a) { return a == "::1" || starts_with(a, "127.") || starts_with(a, "::ffff:127."); }

std::optional<Response> Guard::check(const Request& r, int port) const {
    const std::string host = header(r, "host");
    if (!host_allowed(*this, host, port)) return refuse(403, "this address isn't allowed");

    if (r.method == "GET" && r.path == "/") {
        auto offered = r.query.find("token");
        if (offered != r.query.end() && same_secret(offered->second, token)) {
            Response signed_in{303, "", "text/plain", {}};
            signed_in.headers["Location"] = "/";
            signed_in.headers["Set-Cookie"] = token_cookie_name(port) + "=" + token + "; Path=/; HttpOnly; SameSite=Strict";
            signed_in.headers["Cache-Control"] = "no-store";
            signed_in.headers["Referrer-Policy"] = "no-referrer";
            return signed_in;
        }
    }

    if (!starts_with(r.path, api_prefix)) return std::nullopt;

    // A browser names the page that made the request; only our own pages may. (Under `lan`, https is how a proxy in front
    // of the server would show up.)
    const std::string origin = lower(header(r, "origin"));
    if (!origin.empty() && origin != "http://" + lower(host) && !(lan && origin == "https://" + lower(host)))
        return refuse(403, "requests from other sites aren't allowed");

    const std::string authorization = header(r, "authorization");
    const bool bearer = starts_with(authorization, "Bearer ") && same_secret(authorization.substr(7), token);
    if (!bearer && !cookie_has(header(r, "cookie"), token_cookie_name(port), token))
        return refuse(401, "Not signed in to this Binder: open the link it printed when it started");

    if (!is_loopback_address(r.remote_addr))
        for (const auto& prefix : local_only)
            if (starts_with(r.path, prefix)) return refuse(501, "only available on the computer Binder runs on");

    if (r.method == "POST" || r.method == "PUT" || r.method == "PATCH") {
        const std::string content_type = header(r, "content-type");
        const std::string type = lower(trim(content_type.substr(0, content_type.find(';'))));
        const bool multipart = std::find(multipart_paths.begin(), multipart_paths.end(), r.path) != multipart_paths.end();
        const std::string wanted = multipart ? "multipart/form-data" : "application/json";
        if (type != wanted) return refuse(415, "the request must be " + wanted);
    }
    return std::nullopt;
}

}  // namespace cardhttp
