#include "asset_check.hpp"

#include <fstream>
#include <iterator>
#include <sstream>
#include <system_error>

#include "cardcatalog/catalog.hpp"
#include "cardscan/model_source.hpp"
#include "cardvec/flat_index.hpp"
#include "sha256.hpp"

namespace fs = std::filesystem;

namespace binder {

namespace {
// The manifest or its signature; "" when it isn't there or is implausibly big.
std::string fetch_text(cardfetch::Transport& transport, const std::string& url, const fs::path& to) {
    long status = transport.get_to_file(url, 60, to);
    std::string out;
    std::error_code ec;
    const auto size = fs::file_size(to, ec);
    if (cardfetch::is_success(status) && !ec && size <= 64 * 1024) {
        std::ifstream in(to, std::ios::binary);
        out.assign(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
    }
    fs::remove(to, ec);
    return out;
}
}  // namespace

bool assets_manifest_lists(const std::string& manifest, const std::string& file, const std::string& sha256) {
    std::istringstream in(manifest);
    std::string line;
    if (sha256.size() != 64 || !std::getline(in, line) || line != "binder-assets 1") return false;
    while (std::getline(in, line))
        if (line == sha256 + "  " + file) return true;
    return false;
}

carddownload::Verify asset_verifier(std::string base_url, std::vector<std::string> keys) {
    return [base_url = std::move(base_url), keys = std::move(keys)](cardfetch::Transport& transport, const std::string& name,
                                                                    const fs::path& file) -> std::string {
        if (!keys.empty()) {
            fs::path scratch = file;
            scratch += ".manifest";
            const std::string manifest = fetch_text(transport, base_url + kAssetsManifestName, scratch);
            const std::string signature = fetch_text(transport, base_url + kAssetsSignatureName, scratch);
            if (!verify_update_signature(keys, manifest, signature)) return "the list of files isn't signed with this app's key";
            if (!assets_manifest_lists(manifest, name, sha256_file_hex(file))) return "it doesn't match the signed list of files";
        }
        try {
            if (name == cardscan::kCatalogFile) cardcatalog::check_catalog(file);
            else if (name == cardscan::kVectorIndexFile) cardvec::FlatIndexIP::check_file(file.u8string());
        } catch (const std::exception& e) {
            return e.what();
        }
        return "";
    };
}

}  // namespace binder
