#include "carddownload/download.hpp"

#include <fstream>
#include <map>
#include <sstream>

namespace fs = std::filesystem;

namespace carddownload {

std::vector<std::string> missing_files(const fs::path& data_dir, const Options& options) {
    std::vector<std::string> missing;
    for (const auto& name : options.files) {
        std::error_code ec;
        if (!fs::exists(data_dir / fs::u8path(name), ec)) missing.push_back(name);
    }
    return missing;
}

Result download_missing(cardfetch::Transport& transport, const fs::path& data_dir, const Options& options,
                        const std::function<void(const std::string&)>& log) {
    auto say = [&](const std::string& m) {
        if (log) log(m);
    };
    Result result;
    const auto todo = missing_files(data_dir, options);
    size_t number = 0;
    for (const auto& name : todo) {
        ++number;
        if (options.on_file) options.on_file(name, number, todo.size());
        const std::string url = options.base_url + name;
        const fs::path dest = data_dir / fs::u8path(name);
        fs::path part = dest;
        part += ".part";
        say("downloading " + url);
        try {
            fs::create_directories(data_dir);
            transport.on_download_size = options.on_size;
            long status = transport.get_to_file(url, options.timeout_seconds, part);
            transport.on_download_size = nullptr;
            if (!cardfetch::is_success(status)) {
                std::error_code ec;
                fs::remove(part, ec);
                throw cardfetch::Error("HTTP " + std::to_string(status));
            }
            if (options.verify) {
                const std::string refused = options.verify(transport, name, part);
                if (!refused.empty()) throw cardfetch::Error(refused);
            }
            fs::rename(part, dest);
        } catch (const std::exception& e) {
            transport.on_download_size = nullptr;
            std::error_code ec;
            fs::remove(part, ec);
            result.ok = false;
            result.error = "could not download " + name + " (" + e.what() + ")";
            say(result.error);
            return result;
        }
        result.downloaded.push_back(name);
        say("downloaded " + name);
    }
    return result;
}

namespace {

using json = nlohmann::json;

struct RemoteAsset {
    long long id = 0;
    unsigned long long size = 0;
    std::string digest;  // "sha256:<hex>", or "" when the release doesn't say
};

std::string slurp(const fs::path& p) {
    std::ifstream f(p, std::ios::binary);
    std::ostringstream o;
    o << f.rdbuf();
    return o.str();
}

std::map<std::string, long long> read_versions(const fs::path& data_dir, const Options& options) {
    std::map<std::string, long long> out;
    std::istringstream in(slurp(data_dir / fs::u8path(options.version_file)));
    std::string name;
    long long id = 0;
    while (in >> name >> id) out[name] = id;
    return out;
}

void write_versions(const fs::path& data_dir, const std::map<std::string, RemoteAsset>& remote, const Options& options) {
    std::ofstream out(data_dir / fs::u8path(options.version_file), std::ios::trunc);
    for (const auto& name : options.catalog_files) out << name << ' ' << remote.at(name).id << '\n';
}

// The release's files by name. Fetched with get_to_file because some transports (Android's) only download to a file.
std::map<std::string, RemoteAsset> list_remote(cardfetch::Transport& transport, const fs::path& data_dir, const Options& options) {
    // (named per version file: the catalog and the corner model are checked on separate threads)
    const fs::path tmp = data_dir / fs::u8path(options.version_file + ".release.part");
    std::error_code ec;
    long status = transport.get_to_file(options.release_url, 30, tmp);
    if (!cardfetch::is_success(status)) {
        fs::remove(tmp, ec);
        throw cardfetch::Error("HTTP " + std::to_string(status));
    }
    std::string body = slurp(tmp);
    fs::remove(tmp, ec);
    json doc = json::parse(body);
    std::map<std::string, RemoteAsset> out;
    if (doc.contains("assets") && doc["assets"].is_array())
        for (const auto& a : doc["assets"])
            if (a.contains("name") && a["name"].is_string() && a.contains("id") && a["id"].is_number_integer())
                out[a["name"].get<std::string>()] = {a["id"].get<long long>(),
                                                     a.contains("size") && a["size"].is_number_unsigned() ? a["size"].get<unsigned long long>() : 0ull,
                                                     a.contains("digest") && a["digest"].is_string() ? a["digest"].get<std::string>() : std::string()};
    return out;
}

}  // namespace

Refresh refresh_catalog(cardfetch::Transport& transport, const fs::path& data_dir, const Options& options,
                        const std::function<void(const std::string&)>& log) {
    auto say = [&](const std::string& m) {
        if (log) log(m);
    };
    Refresh result;
    std::vector<fs::path> parts;
    auto drop_parts = [&] {
        std::error_code ec;
        for (const auto& p : parts) fs::remove(p, ec);
    };
    try {
        for (const auto& name : options.catalog_files) {
            std::error_code ec;
            if (!fs::exists(data_dir / fs::u8path(name), ec)) return result;  // nothing to refresh yet
        }
        const auto remote = list_remote(transport, data_dir, options);
        for (const auto& name : options.catalog_files)
            if (!remote.count(name)) return result;  // the release doesn't carry it: leave things as they are

        const auto have = read_versions(data_dir, options);
        bool stale = false;
        for (const auto& name : options.catalog_files) {
            auto it = have.find(name);
            if (it != have.end()) {
                if (it->second != remote.at(name).id) stale = true;
            } else {
                std::error_code ec;
                auto size = fs::file_size(data_dir / fs::u8path(name), ec);
                if (!ec && remote.at(name).size != 0 && size != remote.at(name).size) stale = true;
                const std::string& digest = remote.at(name).digest;
                if (options.sha256 && !digest.empty() && digest != "sha256:" + options.sha256(data_dir / fs::u8path(name))) stale = true;
            }
        }
        if (!stale) {
            // up to date; remember which upload this is (first time on a device that has no record yet)
            bool recorded = true;
            for (const auto& name : options.catalog_files) recorded = recorded && have.count(name);
            if (!recorded) write_versions(data_dir, remote, options);
            return result;
        }

        say("a newer " + options.what + " is available; downloading it");
        for (const auto& name : options.catalog_files) {
            fs::path part = data_dir / fs::u8path(name);
            part += ".new";
            parts.push_back(part);
            transport.on_download_size = nullptr;
            long status = transport.get_to_file(options.base_url + name, options.timeout_seconds, part);
            if (!cardfetch::is_success(status)) throw cardfetch::Error("could not download " + name + " (HTTP " + std::to_string(status) + ")");
            if (options.verify) {
                const std::string refused = options.verify(transport, name, part);
                if (!refused.empty()) throw cardfetch::Error(name + ": " + refused);
            }
        }
        if (options.before_replace) options.before_replace();

        // swap in the pair; if the second move fails, put the first back
        std::vector<std::pair<fs::path, fs::path>> moved;  // {live, backup}
        try {
            for (size_t i = 0; i < options.catalog_files.size(); ++i) {
                fs::path live = data_dir / fs::u8path(options.catalog_files[i]);
                fs::path backup = live;
                backup += ".old";
                fs::rename(live, backup);
                moved.push_back({live, backup});
                fs::rename(parts[i], live);
            }
        } catch (...) {
            std::error_code ec;
            for (auto it = moved.rbegin(); it != moved.rend(); ++it) {
                fs::remove(it->first, ec);
                fs::rename(it->second, it->first, ec);
            }
            throw;
        }
        std::error_code ec;
        for (const auto& m : moved) fs::remove(m.second, ec);
        write_versions(data_dir, remote, options);
        result.updated = true;
        say(options.what + " updated");
    } catch (const std::exception& e) {
        drop_parts();
        result.error = "could not update the " + options.what + " (" + e.what() + ")";
        say(result.error);
    }
    return result;
}

}  // namespace carddownload
