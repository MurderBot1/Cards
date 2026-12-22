#include <fstream>
#include <map>

#include "carddownload/download.hpp"
#include "cardtest.hpp"

namespace fs = std::filesystem;

namespace {

std::string slurp(const fs::path& p) {
    std::ifstream f(p, std::ios::binary);
    return std::string(std::istreambuf_iterator<char>(f), {});
}

class FakeTransport : public cardfetch::Transport {
public:
    std::map<std::string, std::string> pages;  // url -> body; anything else is a 404
    std::vector<std::string> requested;
    bool fail_mid_transfer = false;

    cardfetch::Response get(const std::string&, int) override { return {500, ""}; }
    long get_to_file(const std::string& url, int, const fs::path& dest) override {
        requested.push_back(url);
        auto it = pages.find(url);
        if (it == pages.end()) return 404;
        std::ofstream(dest, std::ios::binary) << it->second;
        if (on_download_size) on_download_size(it->second.size());
        if (fail_mid_transfer) throw cardfetch::Error("connection reset");
        return 200;
    }
};

}  // namespace

int main() {
    cardtest::TempDir tmp;
    const fs::path data = tmp.path() / "data";
    carddownload::Options opt;
    opt.base_url = "http://x/Assets/";
    opt.files = {"a.bin", "b.bin"};

    FakeTransport t;
    t.pages["http://x/Assets/a.bin"] = "AAA";
    t.pages["http://x/Assets/b.bin"] = "BBB";

    // fetches everything that's missing, into a directory that doesn't exist yet
    CHECK_EQ(carddownload::missing_files(data, opt).size(), size_t(2));
    auto r = carddownload::download_missing(t, data, opt);
    CHECK(r.ok);
    CHECK_EQ(r.downloaded.size(), size_t(2));
    CHECK_EQ(slurp(data / "a.bin"), std::string("AAA"));
    CHECK_EQ(slurp(data / "b.bin"), std::string("BBB"));
    CHECK(!fs::exists(data / "a.bin.part"));

    // the per-file callback reports each download, in order
    {
        FakeTransport t2;
        t2.pages = t.pages;
        std::vector<std::string> seen;
        auto o2 = opt;
        o2.on_file = [&](const std::string& n, size_t i, size_t total) {
            seen.push_back(n + " " + std::to_string(i) + "/" + std::to_string(total));
        };
        std::vector<unsigned long long> sizes;
        o2.on_size = [&](unsigned long long bytes) { sizes.push_back(bytes); };
        CHECK(carddownload::download_missing(t2, tmp.path() / "other", o2).ok);
        CHECK_EQ(sizes.size(), size_t(2));
        CHECK_EQ(sizes[0], 3ull);
        CHECK(!t2.on_download_size);  // cleared once the transfers are over
        CHECK_EQ(seen.size(), size_t(2));
        CHECK_EQ(seen[0], std::string("a.bin 1/2"));
        CHECK_EQ(seen[1], std::string("b.bin 2/2"));
    }

    // a second run (and an existing user-built file) is left alone
    t.requested.clear();
    std::ofstream(data / "a.bin", std::ios::binary) << "mine";
    fs::remove(data / "b.bin");
    r = carddownload::download_missing(t, data, opt);
    CHECK(r.ok);
    CHECK_EQ(t.requested.size(), size_t(1));
    CHECK_EQ(slurp(data / "a.bin"), std::string("mine"));
    CHECK(carddownload::download_missing(t, data, opt).downloaded.empty());

    // an HTTP error leaves nothing behind and is reported
    fs::remove(data / "b.bin");
    t.pages.erase("http://x/Assets/b.bin");
    r = carddownload::download_missing(t, data, opt);
    CHECK(!r.ok);
    CHECK(r.error.find("b.bin") != std::string::npos && r.error.find("404") != std::string::npos);
    CHECK(!fs::exists(data / "b.bin") && !fs::exists(data / "b.bin.part"));

    // a transfer that dies halfway never leaves a file that looks complete
    t.pages["http://x/Assets/b.bin"] = "BBB";
    t.fail_mid_transfer = true;
    r = carddownload::download_missing(t, data, opt);
    CHECK(!r.ok);
    CHECK(!fs::exists(data / "b.bin") && !fs::exists(data / "b.bin.part"));
    t.fail_mid_transfer = false;
    CHECK(carddownload::download_missing(t, data, opt).ok);  // and the next launch retries
    CHECK_EQ(slurp(data / "b.bin"), std::string("BBB"));


    // ===================== refresh_catalog =====================
    {
        cardtest::TempDir tmp2;
        const fs::path d = tmp2.path() / "d";
        carddownload::Options o;
        o.base_url = "http://x/Assets/";
        o.release_url = "http://x/release";
        o.catalog_files = {"a.bin", "b.bin"};
        auto release = [](long long ida, unsigned long long sa, long long idb, unsigned long long sb) {
            return nlohmann::json{{"assets", {{{"name", "a.bin"}, {"id", ida}, {"size", sa}}, {{"name", "b.bin"}, {"id", idb}, {"size", sb}}, {{"name", "other"}, {"id", 9}, {"size", 1}}}}}.dump();
        };
        FakeTransport net;
        net.pages["http://x/release"] = release(1, 3, 2, 3);
        net.pages["http://x/Assets/a.bin"] = "AAA";
        net.pages["http://x/Assets/b.bin"] = "BBB";

        // nothing to refresh until both files exist, and then no request is made at all
        CHECK(!carddownload::refresh_catalog(net, d, o).updated);
        CHECK(net.requested.empty());
        fs::create_directories(d);
        std::ofstream(d / "a.bin", std::ios::binary) << "AAA";
        std::ofstream(d / "b.bin", std::ios::binary) << "BBB";

        // same sizes, no record yet: nothing downloaded, the upload is remembered
        auto r1 = carddownload::refresh_catalog(net, d, o);
        CHECK(!r1.updated && r1.error.empty());
        CHECK_EQ(net.requested.size(), size_t(1));  // just the release listing
        CHECK(fs::exists(d / "catalog-version.txt"));
        CHECK(!fs::exists(d / "assets-release.json.part"));

        // the same upload again: still nothing to do
        net.requested.clear();
        CHECK(!carddownload::refresh_catalog(net, d, o).updated);
        CHECK_EQ(net.requested.size(), size_t(1));

        // one file uploaded again: both are fetched and swapped in together, and the hook ran first
        net.pages["http://x/release"] = release(1, 3, 5, 4);
        net.pages["http://x/Assets/a.bin"] = "A2A2";
        net.pages["http://x/Assets/b.bin"] = "B2B2";
        bool hooked = false;
        auto o2 = o;
        o2.before_replace = [&] { hooked = !fs::exists(d / "a.bin.old"); };
        net.requested.clear();
        auto r2 = carddownload::refresh_catalog(net, d, o2);
        CHECK(r2.updated && r2.error.empty() && hooked);
        CHECK_EQ(slurp(d / "a.bin"), std::string("A2A2"));
        CHECK_EQ(slurp(d / "b.bin"), std::string("B2B2"));
        CHECK(!fs::exists(d / "a.bin.old") && !fs::exists(d / "a.bin.new") && !fs::exists(d / "b.bin.new"));
        net.requested.clear();
        CHECK(!carddownload::refresh_catalog(net, d, o).updated);  // and now it is current
        CHECK_EQ(net.requested.size(), size_t(1));

        // a failed download keeps the old pair and leaves nothing behind; the next launch retries
        net.pages["http://x/release"] = release(7, 3, 8, 3);
        net.pages.erase("http://x/Assets/b.bin");
        auto r3 = carddownload::refresh_catalog(net, d, o);
        CHECK(!r3.updated && !r3.error.empty());
        CHECK_EQ(slurp(d / "a.bin"), std::string("A2A2"));
        CHECK(!fs::exists(d / "a.bin.new") && !fs::exists(d / "b.bin.new"));
        net.pages["http://x/Assets/b.bin"] = "B3B";
        net.pages["http://x/Assets/a.bin"] = "A3A";
        CHECK(carddownload::refresh_catalog(net, d, o).updated);
        CHECK_EQ(slurp(d / "b.bin"), std::string("B3B"));

        // an unreachable or unreadable release changes nothing (and is not fatal)
        net.pages.erase("http://x/release");
        auto r4 = carddownload::refresh_catalog(net, d, o);
        CHECK(!r4.updated && !r4.error.empty());
        net.pages["http://x/release"] = "not json";
        CHECK(!carddownload::refresh_catalog(net, d, o).updated);
        CHECK_EQ(slurp(d / "a.bin"), std::string("A3A"));

        // a device with files but no record and a different size is treated as old
        fs::remove(d / "catalog-version.txt");
        net.pages["http://x/release"] = release(7, 3, 8, 99);
        net.pages["http://x/Assets/b.bin"] = std::string(99, 'z');
        CHECK(carddownload::refresh_catalog(net, d, o).updated);
        CHECK_EQ(fs::file_size(d / "b.bin"), 99ull);

        // no record, same size, but the release's digest differs: a new upload all the same
        fs::remove(d / "catalog-version.txt");
        net.pages["http://x/release"] = nlohmann::json{{"assets", {{{"name", "m.bin"}, {"id", 3}, {"size", 3}, {"digest", "sha256:new"}}}}}.dump();
        net.pages["http://x/Assets/m.bin"] = "NEW";
        std::ofstream(d / "m.bin", std::ios::binary) << "OLD";
        auto one = o;
        one.catalog_files = {"m.bin"};
        one.version_file = "m-version.txt";
        one.sha256 = [](const fs::path& f) { return slurp(f) == "NEW" ? std::string("new") : std::string("old"); };
        CHECK(carddownload::refresh_catalog(net, d, one).updated);
        CHECK_EQ(slurp(d / "m.bin"), std::string("NEW"));
        CHECK(fs::exists(d / "m-version.txt") && !fs::exists(d / "catalog-version.txt"));
        CHECK(!carddownload::refresh_catalog(net, d, one).updated);
    }

    return cardtest::finish("carddownload");
}
