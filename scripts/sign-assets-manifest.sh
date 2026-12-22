#!/usr/bin/env bash
# The signed list of the files on the "Assets" release (card catalog, vector index, scanner models), which apps with an
# update key check every download against (BUILDING.md, "Signed updates"). Run by the workflows; also by hand to sign
# the release the first time.
#
#   UPDATE_SIGNING_KEY="$(cat update-signing.key)" scripts/sign-assets-manifest.sh sign <dir> <file>...
#   scripts/sign-assets-manifest.sh check <dir> <file>...                 # the files are listed
#   scripts/sign-assets-manifest.sh check-digests <dir> <name=sha256>...  # likewise, from hashes
#
# <dir> holds assets-manifest.txt and assets-manifest.txt.sig as they are on the release now (empty the first time);
# `sign` rewrites them, keeping the entries of files not named and, for a named one, the hash it replaces (so an app
# downloading during an upload accepts either). The existing list must carry a valid signature. With no key in
# native/binder/update_public_key.txt (or $UPDATE_PUBLIC_KEY_FILE) nothing is signed or checked.
set -euo pipefail

[[ $# -ge 3 ]] || { echo "usage: $0 sign|check|check-digests <dir> <file or name=sha256>..." >&2; exit 2; }
mode=$1
dir=$2
shift 2
keys_file=${UPDATE_PUBLIC_KEY_FILE:-"$(dirname "$0")/../native/binder/update_public_key.txt"}
keys=$(tr -d '\r' < "$keys_file" | grep -v '^[[:space:]]*#' | tr -d ' \t' | grep . | tr 'a-f' 'A-F' || true)
if [[ -z "$keys" ]]; then
  echo "No update signing key configured: the Assets files are not signed or checked"
  exit 0
fi

manifest="$dir/assets-manifest.txt"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

fail() { echo "::error::$*" >&2; exit 1; }
hash_of() { sha256sum < "$1" | cut -c1-64; }

# Whether the list in <dir> is signed by any of the public keys (made into a PEM from its modulus).
signed() {
  local modulus
  while read -r modulus; do
    printf '%s\n' 'asn1=SEQUENCE:info' '[info]' 'algorithm=SEQUENCE:alg' 'key=BITWRAP,SEQUENCE:rsa' \
      '[alg]' 'id=OID:rsaEncryption' 'parameter=NULL' '[rsa]' "n=INTEGER:0x$modulus" 'e=INTEGER:65537' > "$work/pub.cnf"
    openssl asn1parse -genconf "$work/pub.cnf" -noout -out "$work/pub.der" > /dev/null
    openssl pkey -pubin -inform DER -in "$work/pub.der" -out "$work/pub.pem"
    if openssl dgst -sha256 -verify "$work/pub.pem" -signature "$manifest.sig" "$manifest" > /dev/null 2>&1; then return 0; fi
  done <<< "$keys"
  return 1
}

if [[ -e "$manifest" || -e "$manifest.sig" ]]; then
  [[ -e "$manifest" && -e "$manifest.sig" ]] && signed ||
    fail "the Assets list is not signed with a key in $keys_file (to start it over, delete it and sign every file again)"
  [[ "$(head -n 1 "$manifest")" == "binder-assets 1" ]] || fail "unknown format: $manifest"
fi

case $mode in
  check | check-digests)
    [[ -e "$manifest" ]] || fail "the Assets release has no signed list yet (BUILDING.md, 'Signed updates')"
    for arg in "$@"; do
      if [[ $mode == check ]]; then name=$(basename "$arg"); hash=$(hash_of "$arg"); else name=${arg%%=*}; hash=${arg#*=}; fi
      grep -qxF "$hash  $name" "$manifest" || fail "$name does not match the signed Assets list"
    done
    echo "All $# files match the signed Assets list"
    ;;
  sign)
    [[ -n "${UPDATE_SIGNING_KEY:-}" ]] ||
      fail "$keys_file has a public key but the UPDATE_SIGNING_KEY secret is missing, so apps would refuse these files"
    (umask 077; printf '%s\n' "$UPDATE_SIGNING_KEY" | tr -d '\r' > "$work/key.pem")
    modulus=$(openssl rsa -in "$work/key.pem" -noout -modulus | tr -d '\r' | sed 's/^Modulus=//' | tr 'a-f' 'A-F')
    grep -qx "$modulus" <<< "$keys" || fail "the UPDATE_SIGNING_KEY secret does not match any public key in $keys_file"

    : > "$work/entries"
    [[ ! -e "$manifest" ]] || tail -n +2 "$manifest" > "$work/entries"
    for file in "$@"; do
      name=$(basename "$file")
      hash=$(hash_of "$file")
      previous=$(awk -v name="$name" -v hash="$hash" '$2 == name && $1 != hash { print; exit }' "$work/entries")
      awk -v name="$name" '$2 != name' "$work/entries" > "$work/kept"
      { cat "$work/kept"; echo "$hash  $name"; [[ -z "$previous" ]] || echo "$previous"; } > "$work/entries"
    done
    { echo "binder-assets 1"; cat "$work/entries"; } > "$work/manifest"
    openssl dgst -sha256 -sign "$work/key.pem" -out "$manifest.sig" "$work/manifest"
    cp "$work/manifest" "$manifest"
    signed || fail "the new signature does not verify"
    echo "Signed $manifest"
    cat "$manifest"
    ;;
  *) fail "unknown mode: $mode" ;;
esac
