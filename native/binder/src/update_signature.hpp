// Verifies the signed list of a release's installers (BUILDING.md, "Signed updates"). A release carries
// update-manifest.txt:
//
//   binder-update 1
//   version v1.2.3
//   <sha256 hex>  <file name>          (sha256sum's format, one line per installer)
//
// and update-manifest.txt.sig, an RSA PKCS#1 v1.5 SHA-256 signature of those bytes
// (`openssl dgst -sha256 -sign key.pem`). The public key (the RSA modulus in hex; the exponent is 65537) is compiled into
// the app from native/binder/update_public_key.txt. Verification only handles public values, so it needs no constant-time
// arithmetic and no crypto library.
#pragma once

#include <string>
#include <vector>

namespace binder {

inline constexpr const char* kUpdateManifestName = "update-manifest.txt";
inline constexpr const char* kUpdateSignatureName = "update-manifest.txt.sig";

// The public keys this build trusts; empty when it was built without one, and then updates aren't signature-checked.
std::vector<std::string> pinned_update_keys();

// True when `signature` (raw bytes) is a valid signature of `message` under one of `keys`.
bool verify_update_signature(const std::vector<std::string>& keys, const std::string& message, const std::string& signature);

// The SHA-256 (lower-case hex) the manifest lists for `file` in release `version`; "" if the manifest is for another
// version or format, or doesn't list the file exactly once. Call it only on a manifest whose signature verified.
std::string manifest_sha256(const std::string& manifest, const std::string& version, const std::string& file);

}  // namespace binder
