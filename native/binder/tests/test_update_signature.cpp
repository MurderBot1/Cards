// The signed installer list the in-app updater checks (update_signature.hpp, BUILDING.md "Signed updates"), and the
// updater refusing anything the list doesn't vouch for.
#include <chrono>
#include <fstream>
#include <map>
#include <thread>

#include "asset_check.hpp"
#include "cardtest.hpp"
#include "sha256.hpp"
#include "update_signature.hpp"
#include "updater.hpp"

namespace fs = std::filesystem;

namespace {

// A throwaway key pair made with scripts/setup-update-signing.sh, and the manifest scripts/sign-update-manifest.sh
// signed with it; the private half was deleted.
const std::string kKey =
    "9E80E8637D1A7F21C5C128BE0AE2C86787AB30C8933D3243EEAD3580E7022F739B556882B4CB85F8FFD4F5CEE07ABA17"
    "4DF7155823C886FB6AE41C03A2AD21603987678EC351DDC0A5E0988BFED7393CB8C335A63070EAB984A6484B094AA326"
    "B289ACAC8800970B7B3B8285B0DABFFF89C12AF508581205DDB20328D5791A959C2E304DC761C36748358052CC84697D"
    "9F0465E6497E5C1F143553730C20F87936C70A56BE1E62C98BCB77A072BCBAE0B4E7BBF68992FC1DA57565ECEA139B72"
    "FCDC4B5594F8DB788F943E3694697677BCB19B873EA86371C99F3C8DFD02A62E69EF2B6B18DBC5CB9259E05C8C0D0DDB"
    "95FB40A3F633C20918C4A202BDD92750AE8C37E3FA3CCE67CAF06DD9602F37067496A44C617D94251E8D4D8FABB7C357"
    "3104B5A600B894DF80D438EA5D7C06ECB435F8DF31D3B7218A67C637283AB19D267B177B1DA509BADCC4298E058A9F21"
    "814257FD04A37285891059AFA3115868DB8CB95EDF0ACA25CBD2CEFE48E0AE6F5EFA1BF9AF401A4E0B0952F578A92DE1";
const std::string kManifest =
    "binder-update 1\n"
    "version v1.0.8\n"
    "d9298a10d1b0735837dc4bd85dac641b0f3cef27a47e5d53a54f2f3f5b2fcffa  Binder-android-debug.apk\n"
    "fd457cb0aa33f24c9cf8b27f4f370f41beaf6c0ba0dcc4df8ac645df24b7e03c  Binder-linux-amd64.deb\n";
const std::string kSignatureHex =
    "5b83d27dad307646bb83e4ac34930497b6ced4436122ea145a27482a81e9a84851527c0a11387421d0cf690d9bef02dd"
    "71e2edeacd4786a197e57d6debb5d7b9971a967cdc4a7695826238b466d3ee15f9910f76ecabc4580c6c28d55638df6d"
    "ebee7ca2f5b16c1db56f5cf1bb43e1b2d42c2f5138d86db29fb7ca5003ac103ec957e433ec4998314b69a53893620e22"
    "3ad2df53adea2a98d59ad51f0d1dbb67f95b9b0c8af9a8f53265cbae08859d5021094bb902b6ac390d7bd066ea9fa15c"
    "8cd1803d6c8f43984426919b2fdb9378d6a0f873703446bad1a6c2717ccdda4e9478096247d1c2b55aae3bc72b3a86d7"
    "55fe51dc37173944d01aee2d29ed5f517819576bc524cbe00464d92c0ec2a30112efec9af1e520710f2eb0a9527e8815"
    "c99ccaf639b2357ace2f6054b4201d7d129aa494766b5268e607d08eb0eee11f1649d7ca9acfbb17aa0b6bdb5dd0bee1"
    "4fe6aabc7ac10f4c6ac1c4ff5289917e489ced800ff5d9ce33dec3dcd2dae069a5f8cdbc4c643674480a106b780c056f";

// Another throwaway pair, and the list scripts/sign-assets-manifest.sh signed with it for a file holding "ONNX-BYTES".
const std::string kAssetsKey =
    "99785ABCE740D7EA9BB2C66B4FEAC8F0B8F615FFDBCB8ACFD9E78CD434EE07E77CAA9E263AE6282CCDA4143C4AA75426"
    "9531B17E27C3086D89C47B19FB452E0EA34A990C7BF2574D381D56AF8F782BA2CB3CA9551C4D79BE950E17D3489FE4D1"
    "E4F7F3041BC83247E5AF81A6DE2AFD8CB080C9FAEBEF7A970A335F8D44E1FB732034433DEE2129AE7B6267D0F9AFE893"
    "859EC49674CFC495E249F59B40326A7EC6BB50265158123F85044F649E958F9617D5CB34842A4633ED0E7D6F4BFBC45A"
    "5C19F12C2324EDEDC8893547BB33F04BB558D817717A5A4E6D01A1BA2E5AFD90CDDCDDAADC83198455C8E6A574A28C0E"
    "7F755ECA99AFF4F46080B5EDE069E169";
const std::string kAssetsManifest =
    "binder-assets 1\n"
    "7f4585928b750e2552d46a1512922a1924d5e9a12322229b4dd62dde12548ad7  corner_detector.onnx\n";
const std::string kAssetsSignatureHex =
    "24cae3bb28290c00c73e0311ab663787ea1b9153e821ab790272b647b031982200d761986baef4f4c778f2ceedc9ab7d"
    "853b930c19ecda1de23899394f66c1afd6fcd218d27ada014c555b4c3a0673f4f57ada7a6559375954c83d08678813fb"
    "53652541795abdff618a8885f2d74b55f8db4c79fb5b2a8fbc15d9c8b06ce72fe930bde7cb7e92785610b09febe1a9ed"
    "8ab2c63d5e9e5cae9586f4e9afd5d1f70e2eb769c6e4f38d89f367817461135b7ce2a8d0d768e573c8b79dcfe7e67d5f"
    "fbc2e56eb09c543bd7f722e5f5201353c566a783a74e3988c0cebf3baa70f85f2b6d2e5a2169c824405716a2d787ef0b"
    "4af7f7ed846296379c4f78649edc1af9";

std::string unhex(const std::string& hex) {
    std::string out;
    for (size_t i = 0; i + 1 < hex.size(); i += 2) out += static_cast<char>(std::stoi(hex.substr(i, 2), nullptr, 16));
    return out;
}

// Serves the files of a release by name; anything else is a 404.
class ReleaseTransport : public cardfetch::Transport {
public:
    explicit ReleaseTransport(std::map<std::string, std::string> files) : files_(std::move(files)) {}
    cardfetch::Response get(const std::string&, int) override { return {404, ""}; }
    long get_to_file(const std::string& url, int, const fs::path& dest) override {
        auto it = files_.find(url.substr(url.rfind('/') + 1));
        if (it == files_.end()) return 404;
        std::ofstream(dest, std::ios::binary) << it->second;
        return 200;
    }

private:
    std::map<std::string, std::string> files_;
};

// Downloads the Linux installer of `tag` from a release holding `files`; the state it ends in.
binder::Updater::Status download(const fs::path& dir, const std::map<std::string, std::string>& files, const std::string& tag,
                                 const std::vector<std::string>& keys) {
    binder::Updater::Hooks hooks;
    hooks.make_transport = [&] { return std::make_unique<ReleaseTransport>(files); };
    hooks.public_keys = keys;
    hooks.current_version = "v0.0.1";
    binder::Updater updater(dir, hooks);
    std::string error;
    const std::string url = "https://github.com/MurderBot1/Cards/releases/download/" + tag + "/Binder-linux-amd64.deb";
    // the digest a page would pass: GitHub's for whatever is in the release now
    CHECK(updater.start_download(url, binder::sha256_hex(files.at("Binder-linux-amd64.deb")), error));
    for (int i = 0; i < 1000 && updater.status().state == "downloading"; ++i) std::this_thread::sleep_for(std::chrono::milliseconds(10));
    return updater.status();
}

}  // namespace

int main() {
    const std::vector<std::string> keys = {kKey};
    const std::string signature = unhex(kSignatureHex);

    CHECK(binder::verify_update_signature(keys, kManifest, signature));
    std::string other_key = kKey;
    other_key[10] = other_key[10] == '0' ? '1' : '0';
    CHECK(binder::verify_update_signature({other_key, kKey}, kManifest, signature));  // any pinned key will do
    CHECK(!binder::verify_update_signature({other_key}, kManifest, signature));
    CHECK(!binder::verify_update_signature({}, kManifest, signature));
    CHECK(!binder::verify_update_signature({"abcd", "zz"}, kManifest, signature));
    CHECK(!binder::verify_update_signature(keys, kManifest + " ", signature));
    CHECK(!binder::verify_update_signature(keys, kManifest, ""));
    CHECK(!binder::verify_update_signature(keys, kManifest, signature.substr(1)));
    CHECK(!binder::verify_update_signature(keys, kManifest, std::string(signature.size(), '\xff')));  // not below the modulus
    std::string flipped = signature;
    flipped.back() = static_cast<char>(flipped.back() ^ 1);
    CHECK(!binder::verify_update_signature(keys, kManifest, flipped));

    const std::string installer = "pretend installer bytes";
    const std::string digest = binder::sha256_hex(installer);
    CHECK_EQ(binder::manifest_sha256(kManifest, "v1.0.8", "Binder-linux-amd64.deb"), digest);
    CHECK_EQ(binder::manifest_sha256(kManifest, "v1.0.9", "Binder-linux-amd64.deb"), std::string());
    CHECK_EQ(binder::manifest_sha256(kManifest, "v1.0.8", "Binder-windows-setup.exe"), std::string());
    CHECK_EQ(binder::manifest_sha256(kManifest, "v1.0.8", "amd64.deb"), std::string());
    CHECK_EQ(binder::manifest_sha256("", "v1.0.8", "Binder-linux-amd64.deb"), std::string());

    cardtest::TempDir tmp;
    const fs::path dir = tmp.path() / "update";
    std::map<std::string, std::string> release = {
        {"Binder-linux-amd64.deb", installer}, {"update-manifest.txt", kManifest}, {"update-manifest.txt.sig", signature}};
    CHECK_EQ(download(dir, release, "v1.0.8", keys).state, std::string("ready"));

    auto rejected = [&](const std::map<std::string, std::string>& files, const std::string& tag) {
        auto status = download(dir, files, tag, keys);
        CHECK_EQ(status.state, std::string("error"));
        CHECK(!fs::exists(dir / "Binder-linux-amd64.deb"));
        return status.error;
    };
    auto swapped = release;
    swapped["Binder-linux-amd64.deb"] = "malware";
    CHECK(rejected(swapped, "v1.0.8").find("checksum") != std::string::npos);
    swapped["update-manifest.txt"] = "binder-update 1\nversion v1.0.8\n" + binder::sha256_hex("malware") + "  Binder-linux-amd64.deb\n";
    CHECK(rejected(swapped, "v1.0.8").find("signed") != std::string::npos);
    auto unsigned_release = release;
    unsigned_release.erase("update-manifest.txt.sig");
    CHECK(rejected(unsigned_release, "v1.0.8").find("signed") != std::string::npos);
    CHECK(rejected(release, "v9.0.0").find("signed list") != std::string::npos);  // an old release passed off as a newer one

    // ---- files from the Assets release: only what its signed list names is installed
    {
        const std::string url = "https://github.com/MurderBot1/Cards/releases/download/Assets/";
        std::map<std::string, std::string> assets = {{"corner_detector.onnx", "ONNX-BYTES"},
                                                     {"assets-manifest.txt", kAssetsManifest},
                                                     {"assets-manifest.txt.sig", unhex(kAssetsSignatureHex)}};
        carddownload::Options options;
        options.files = {"corner_detector.onnx"};
        int n = 0;
        auto fetch = [&](const std::map<std::string, std::string>& files, const std::vector<std::string>& pinned) {
            const fs::path data = tmp.path() / ("assets" + std::to_string(++n));
            ReleaseTransport transport(files);
            options.verify = binder::asset_verifier(url, pinned);
            const auto result = carddownload::download_missing(transport, data, options);
            CHECK_EQ(fs::exists(data / "corner_detector.onnx"), result.ok);
            CHECK(!fs::exists(data / "corner_detector.onnx.part"));
            return result.error;
        };
        CHECK_EQ(fetch(assets, {kAssetsKey}), std::string());
        auto swapped = assets;
        swapped["corner_detector.onnx"] = "replaced";
        CHECK(fetch(swapped, {kAssetsKey}).find("signed list of files") != std::string::npos);
        swapped["assets-manifest.txt"] = "binder-assets 1\n" + binder::sha256_hex("replaced") + "  corner_detector.onnx\n";
        CHECK(fetch(swapped, {kAssetsKey}).find("isn't signed") != std::string::npos);
        auto missing = assets;
        missing.erase("assets-manifest.txt.sig");
        CHECK(fetch(missing, {kAssetsKey}).find("isn't signed") != std::string::npos);
        // with no key configured, downloads work as before
        CHECK_EQ(fetch({{"corner_detector.onnx", "anything"}}, {}), std::string());
        CHECK(binder::assets_manifest_lists("binder-assets 1\n" + digest + "  a\n", "a", digest));
        CHECK(!binder::assets_manifest_lists("binder-update 1\n" + digest + "  a\n", "a", digest));
        CHECK(!binder::assets_manifest_lists("binder-assets 1\n" + digest + "  a\n", "b", digest));
    }

    // ---- the catalog files must be what they claim even without a key, and a bad upload leaves the old pair
    {
        const fs::path data = tmp.path() / "catalog";
        fs::create_directories(data);
        std::ofstream(data / "cards.sqlite3", std::ios::binary) << "old catalog";
        std::ofstream(data / "card-vectors.cvi", std::ios::binary) << "old index";
        const std::string url = "http://x/Assets/";
        ReleaseTransport transport({{"release", R"({"assets":[{"name":"cards.sqlite3","id":1,"size":1},{"name":"card-vectors.cvi","id":2,"size":1}]})"},
                                    {"cards.sqlite3", "not a database"},
                                    {"card-vectors.cvi", "not an index"}});
        carddownload::Options options;
        options.base_url = url;
        options.release_url = url + "release";
        options.verify = binder::asset_verifier(url, {});
        bool replaced = false;
        options.before_replace = [&] { replaced = true; };
        const auto refresh = carddownload::refresh_catalog(transport, data, options);
        CHECK(!refresh.updated && !refresh.error.empty() && !replaced);
        CHECK_EQ(fs::file_size(data / "cards.sqlite3"), static_cast<std::uintmax_t>(11));
        CHECK_EQ(fs::file_size(data / "card-vectors.cvi"), static_cast<std::uintmax_t>(9));
        CHECK(!fs::exists(data / "cards.sqlite3.new"));
    }

    // a build without a key behaves as before: the digest is all there is
    CHECK_EQ(download(dir, {{"Binder-linux-amd64.deb", installer}}, "v1.0.8", {}).state, std::string("ready"));

    return cardtest::finish("binder_update_signature");
}
