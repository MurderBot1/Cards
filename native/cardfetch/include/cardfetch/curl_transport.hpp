// The libcurl implementation of cardfetch::Transport.
#pragma once

#include <string>

#include "cardfetch/fetch.hpp"

namespace cardfetch {

class CurlTransport : public Transport {
public:
    // Only https is fetched; `allow_http` also lets plain http through (tests against a local server).
    explicit CurlTransport(std::string user_agent = kUserAgent, bool allow_http = false);
    Response get(const std::string& url, int timeout_seconds) override;
    long get_to_file(const std::string& url, int timeout_seconds, const std::filesystem::path& dest) override;

private:
    std::string user_agent_;
    bool allow_http_ = false;
};

}  // namespace cardfetch
