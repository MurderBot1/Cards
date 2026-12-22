// Checks on request paths that must happen before anything touches the filesystem.
#pragma once

#include <string>

namespace cardhttp {

// Whether a URL path below a served directory is a plain relative one: no backslash, colon or NUL, no leading slash
// and no ".." segment. On Windows merely resolving "\\server\share\x" opens a connection to that server with the
// user's credentials, so this can't wait until the path has been resolved.
inline bool is_safe_relative_path(const std::string& rel) {
    if (rel.empty() || rel[0] == '/' || rel.find_first_of(std::string("\\:\0", 3)) != std::string::npos) return false;
    for (size_t at = 0; at <= rel.size();) {
        size_t end = rel.find('/', at);
        if (end == std::string::npos) end = rel.size();
        if (rel.compare(at, end - at, "..") == 0) return false;
        at = end + 1;
    }
    return true;
}

}  // namespace cardhttp
