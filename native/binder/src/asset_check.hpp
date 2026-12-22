// Checks on the files downloaded from the "Assets" release (card catalog, vector index, scanner models) before any of
// them is installed. Every build checks that the two catalog files are what they claim to be. A build with an update
// key also requires the file to be listed in the release's signed manifest (BUILDING.md, "Signed updates"), made by
// scripts/sign-assets-manifest.sh:
//
//   binder-assets 1
//   <sha256 hex>  <file name>          (a name may be listed twice: the current upload and the one before it)
//
// with assets-manifest.txt.sig over those bytes, signed like the installer manifest (update_signature.hpp).
#pragma once

#include <string>
#include <vector>

#include "carddownload/download.hpp"
#include "update_signature.hpp"

namespace binder {

inline constexpr const char* kAssetsManifestName = "assets-manifest.txt";
inline constexpr const char* kAssetsSignatureName = "assets-manifest.txt.sig";

// Whether the manifest lists `file` with this SHA-256 (lower-case hex). Call it only on a verified manifest.
bool assets_manifest_lists(const std::string& manifest, const std::string& file, const std::string& sha256);

// For carddownload::Options::verify. The manifest is fetched from `base_url` (where the files come from); with no
// `keys` only the content checks are made.
carddownload::Verify asset_verifier(std::string base_url = carddownload::kDefaultBaseUrl,
                                    std::vector<std::string> keys = pinned_update_keys());

}  // namespace binder
