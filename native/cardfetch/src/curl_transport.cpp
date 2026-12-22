#include <curl/curl.h>

#include <fstream>
#include <memory>
#include <mutex>

#include "cardfetch/curl_transport.hpp"

namespace fs = std::filesystem;

namespace cardfetch {

namespace {

void global_init() {
    static std::once_flag once;
    std::call_once(once, [] { curl_global_init(CURL_GLOBAL_DEFAULT); });
}

struct Easy {
    CURL* h;
    curl_slist* headers = nullptr;
    Easy() : h(curl_easy_init()) {
        if (!h) throw Error("could not initialise libcurl");
    }
    ~Easy() {
        curl_slist_free_all(headers);
        curl_easy_cleanup(h);
    }
    Easy(const Easy&) = delete;
    Easy& operator=(const Easy&) = delete;
};

// Where a body goes, and how much more of it is accepted (returning 0 makes libcurl abandon the transfer). Counted
// here, after libcurl has undone any gzip encoding, so a small compressed body can't expand past the limit either.
struct Sink {
    std::string* text = nullptr;
    std::ofstream* file = nullptr;
    unsigned long long left = 0;
    bool too_big = false;
};
size_t write_body(char* data, size_t size, size_t n, void* user) {
    auto* sink = static_cast<Sink*>(user);
    const size_t bytes = size * n;
    if (bytes > sink->left) {
        sink->too_big = true;
        return 0;
    }
    sink->left -= bytes;
    if (sink->text) {
        sink->text->append(data, bytes);
        return bytes;
    }
    sink->file->write(data, static_cast<std::streamsize>(bytes));
    return *sink->file ? bytes : 0;
}

// Passes the expected body size on to Transport::on_download_size once libcurl knows it (and again if it changes).
struct SizeReport {
    const std::function<void(unsigned long long)>* callback;
    curl_off_t last = 0;
};
int report_size(void* user, curl_off_t dltotal, curl_off_t, curl_off_t, curl_off_t) {
    auto* r = static_cast<SizeReport*>(user);
    if (dltotal > 0 && dltotal != r->last) {
        r->last = dltotal;
        if (*r->callback) (*r->callback)(static_cast<unsigned long long>(dltotal));
    }
    return 0;
}

// Shared by both entry points: the URL, redirects, the stall/connect timeouts and the default headers.
void configure(Easy& e, const std::string& url, int timeout_seconds, const std::string& user_agent, bool allow_http) {
    curl_easy_setopt(e.h, CURLOPT_URL, url.c_str());
    curl_easy_setopt(e.h, CURLOPT_FOLLOWLOCATION, 1L);
    curl_easy_setopt(e.h, CURLOPT_MAXREDIRS, 10L);
    // https only, for the address given and for every redirect: no downgrade, no file:// or other schemes
#if LIBCURL_VERSION_NUM >= 0x075500
    curl_easy_setopt(e.h, CURLOPT_PROTOCOLS_STR, allow_http ? "http,https" : "https");
    curl_easy_setopt(e.h, CURLOPT_REDIR_PROTOCOLS_STR, allow_http ? "http,https" : "https");
#else
    const long protocols = allow_http ? (CURLPROTO_HTTP | CURLPROTO_HTTPS) : CURLPROTO_HTTPS;
    curl_easy_setopt(e.h, CURLOPT_PROTOCOLS, protocols);
    curl_easy_setopt(e.h, CURLOPT_REDIR_PROTOCOLS, protocols);
#endif
    curl_easy_setopt(e.h, CURLOPT_CONNECTTIMEOUT, static_cast<long>(timeout_seconds));
    // not CURLOPT_TIMEOUT: that bounds the *whole* transfer, which would cut off the multi-hundred-MB bulk files.
    // Abort instead when fewer than 1 byte/s arrives for `timeout_seconds`.
    curl_easy_setopt(e.h, CURLOPT_LOW_SPEED_LIMIT, 1L);
    curl_easy_setopt(e.h, CURLOPT_LOW_SPEED_TIME, static_cast<long>(timeout_seconds));
    curl_easy_setopt(e.h, CURLOPT_NOSIGNAL, 1L);  // required for multithreaded use with timeouts
    curl_easy_setopt(e.h, CURLOPT_ACCEPT_ENCODING, "");  // transparently handle Content-Encoding: gzip/deflate
    curl_easy_setopt(e.h, CURLOPT_USERAGENT, user_agent.c_str());
    e.headers = curl_slist_append(e.headers, (std::string("Accept: ") + kAccept).c_str());
    curl_easy_setopt(e.h, CURLOPT_HTTPHEADER, e.headers);
}

}  // namespace

CurlTransport::CurlTransport(std::string user_agent, bool allow_http)
    : user_agent_(std::move(user_agent)), allow_http_(allow_http) {
    global_init();
}

Response CurlTransport::get(const std::string& url, int timeout_seconds) {
    Easy e;
    configure(e, url, timeout_seconds, user_agent_, allow_http_);
    Response r;
    Sink sink;
    sink.text = &r.body;
    sink.left = max_body_bytes;
    curl_easy_setopt(e.h, CURLOPT_WRITEFUNCTION, write_body);
    curl_easy_setopt(e.h, CURLOPT_WRITEDATA, &sink);
    CURLcode rc = curl_easy_perform(e.h);
    if (sink.too_big) throw Error("response from " + url + " is too large");
    if (rc != CURLE_OK) throw Error("request to " + url + " failed: " + curl_easy_strerror(rc));
    curl_easy_getinfo(e.h, CURLINFO_RESPONSE_CODE, &r.status);
    return r;
}

long CurlTransport::get_to_file(const std::string& url, int timeout_seconds, const fs::path& dest) {
    Easy e;
    configure(e, url, timeout_seconds, user_agent_, allow_http_);
    if (dest.has_parent_path()) fs::create_directories(dest.parent_path());
    std::ofstream out(dest, std::ios::binary | std::ios::trunc);
    if (!out) throw Error("could not write " + dest.u8string());
    Sink sink;
    sink.file = &out;
    sink.left = max_file_bytes;
    curl_easy_setopt(e.h, CURLOPT_WRITEFUNCTION, write_body);
    curl_easy_setopt(e.h, CURLOPT_WRITEDATA, &sink);
    SizeReport size_report{&on_download_size};
    curl_easy_setopt(e.h, CURLOPT_NOPROGRESS, 0L);
    curl_easy_setopt(e.h, CURLOPT_XFERINFOFUNCTION, report_size);
    curl_easy_setopt(e.h, CURLOPT_XFERINFODATA, &size_report);
    CURLcode rc = curl_easy_perform(e.h);
    out.close();
    std::error_code ec;
    if (sink.too_big) {
        fs::remove(dest, ec);
        throw Error("download from " + url + " is too large");
    }
    if (rc != CURLE_OK) {
        fs::remove(dest, ec);
        throw Error("request to " + url + " failed: " + curl_easy_strerror(rc));
    }
    long status = 0;
    curl_easy_getinfo(e.h, CURLINFO_RESPONSE_CODE, &status);
    if (!is_success(status)) fs::remove(dest, ec);
    return status;
}

}  // namespace cardfetch
