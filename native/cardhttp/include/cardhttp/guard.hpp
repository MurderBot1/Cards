// Who may talk to the server. The backend listens on a local port, which every web page the user visits, every
// other app and account on the device (and, when serving the LAN, every machine on it) can reach. These are the
// checks that keep them out; no sockets or files here, so they are tested on their own.
#pragma once

#include <map>
#include <optional>
#include <string>
#include <vector>

#include "cardhttp/server.hpp"

namespace cardhttp {

struct Guard {
    // The per-launch secret every request under `api_prefix` must carry, as the cookie set by opening
    // "/?token=<token>" or as "Authorization: Bearer <token>". An empty token matches nothing.
    std::string token;
    std::string api_prefix = "/api/";
    // false: served on loopback only, so Host must be 127.0.0.1:<port> or localhost:<port>. true: served to the
    // network, so any IP address, a dot-less or .local name, or one of `extra_hosts` (any port). Never an ordinary DNS
    // name, which is what a DNS rebinding attack arrives with.
    bool lan = false;
    std::vector<std::string> extra_hosts;
    // API paths that take multipart/form-data; every other POST, PUT and PATCH must be application/json.
    std::vector<std::string> multipart_paths;
    // API path prefixes that act on this computer itself (open a browser, write a file, update the app), answered
    // with 501 "not available" to anyone who isn't on it.
    std::vector<std::string> local_only;

    // A refusal to send instead of handling `request` on a server bound to `port`, or nothing to let it through.
    // Also answers the sign-in address, "GET /?token=<token>": sets the cookie and redirects to "/".
    std::optional<Response> check(const Request& request, int port) const;
};

// 256 bits from the system's random source, as hex.
std::string random_token();

// The name of the sign-in cookie. Cookies aren't separated by port, so the port is part of the name.
std::string token_cookie_name(int port);

bool is_loopback_address(const std::string& remote_addr);

}  // namespace cardhttp
