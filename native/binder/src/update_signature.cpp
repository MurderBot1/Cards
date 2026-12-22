#include "update_signature.hpp"

#include <algorithm>
#include <cctype>
#include <cstdint>
#include <sstream>

#include "sha256.hpp"

namespace binder {

namespace {

// Just enough unsigned big-integer arithmetic for s^65537 mod n: little-endian 32-bit limbs.
using Big = std::vector<std::uint32_t>;

int hex_value(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

std::string from_hex(const std::string& hex) {
    if (hex.size() % 2) return "";
    std::string out;
    for (size_t i = 0; i < hex.size(); i += 2) {
        int hi = hex_value(hex[i]), lo = hex_value(hex[i + 1]);
        if (hi < 0 || lo < 0) return "";
        out += static_cast<char>(hi * 16 + lo);
    }
    return out;
}

// Big-endian bytes -> `limbs` limbs.
Big to_big(const std::string& bytes, size_t limbs) {
    Big out(limbs, 0);
    for (size_t i = 0; i < bytes.size() && i / 4 < limbs; ++i)
        out[i / 4] |= static_cast<std::uint32_t>(static_cast<unsigned char>(bytes[bytes.size() - 1 - i])) << (8 * (i % 4));
    return out;
}

bool less(const Big& a, const Big& b) {  // same length
    for (size_t i = a.size(); i-- > 0;)
        if (a[i] != b[i]) return a[i] < b[i];
    return false;
}

// a * b mod n, for a, b < n: schoolbook product, then binary long division.
Big mul_mod(const Big& a, const Big& b, const Big& n) {
    const size_t k = n.size();
    Big product(2 * k, 0);
    for (size_t i = 0; i < k; ++i) {
        std::uint64_t carry = 0;
        for (size_t j = 0; j < k; ++j) {
            std::uint64_t t = static_cast<std::uint64_t>(a[i]) * b[j] + product[i + j] + carry;
            product[i + j] = static_cast<std::uint32_t>(t);
            carry = t >> 32;
        }
        product[i + k] = static_cast<std::uint32_t>(carry);
    }
    Big r(k + 1, 0), m(n);
    m.push_back(0);
    for (size_t bit = 64 * k; bit-- > 0;) {
        for (size_t i = r.size() - 1; i > 0; --i) r[i] = (r[i] << 1) | (r[i - 1] >> 31);
        r[0] = (r[0] << 1) | ((product[bit / 32] >> (bit % 32)) & 1u);
        if (!less(r, m)) {
            std::uint64_t borrow = 0;
            for (size_t i = 0; i < r.size(); ++i) {
                std::uint64_t t = static_cast<std::uint64_t>(r[i]) - m[i] - borrow;
                r[i] = static_cast<std::uint32_t>(t);
                borrow = (t >> 32) & 1u;
            }
        }
    }
    r.pop_back();
    return r;
}

bool verify_one(const std::string& key_hex, const std::string& message, const std::string& signature) {
    std::string modulus = from_hex(key_hex);
    while (!modulus.empty() && modulus[0] == '\0') modulus.erase(0, 1);
    // 2048 to 8192 bits, odd
    if (modulus.size() < 256 || modulus.size() > 1024 || !(static_cast<unsigned char>(modulus.back()) & 1)) return false;
    if (signature.size() != modulus.size()) return false;
    const size_t limbs = (modulus.size() + 3) / 4;
    const Big n = to_big(modulus, limbs), s = to_big(signature, limbs);
    if (!less(s, n)) return false;
    Big x = s;
    for (int i = 0; i < 16; ++i) x = mul_mod(x, x, n);
    x = mul_mod(x, s, n);  // s^65537

    // what a good signature decrypts to: 00 01 FF..FF 00 || DigestInfo(SHA-256) || digest
    std::string expected = from_hex("3031300d060960864801650304020105000420") + from_hex(sha256_hex(message));
    expected.insert(0, 1, '\0');
    expected.insert(0, modulus.size() - expected.size() - 2, '\xff');
    expected.insert(0, "\x00\x01", 2);
    return x == to_big(expected, limbs);
}

}  // namespace

std::vector<std::string> pinned_update_keys() {
    std::vector<std::string> keys;
#ifdef BINDER_UPDATE_PUBLIC_KEYS
    std::stringstream all(BINDER_UPDATE_PUBLIC_KEYS);  // comma separated
    for (std::string key; std::getline(all, key, ',');)
        if (!key.empty()) keys.push_back(key);
#endif
    return keys;
}

bool verify_update_signature(const std::vector<std::string>& keys, const std::string& message, const std::string& signature) {
    return std::any_of(keys.begin(), keys.end(), [&](const std::string& k) { return verify_one(k, message, signature); });
}

std::string manifest_sha256(const std::string& manifest, const std::string& version, const std::string& file) {
    std::istringstream in(manifest);
    std::string line, found;
    if (!std::getline(in, line) || line != "binder-update 1") return "";
    if (!std::getline(in, line) || line != "version " + version) return "";
    while (std::getline(in, line)) {
        if (line.size() < 67 || line.substr(66) != file || line[64] != ' ' || (line[65] != ' ' && line[65] != '*')) continue;
        std::string hash = line.substr(0, 64);
        if (!found.empty() || from_hex(hash).empty()) return "";
        std::transform(hash.begin(), hash.end(), hash.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
        found = hash;
    }
    return found;
}

}  // namespace binder
