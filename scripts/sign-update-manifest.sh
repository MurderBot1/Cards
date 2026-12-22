#!/usr/bin/env bash
# Signs the list of a release's installers for the in-app updater (BUILDING.md, "Signed updates"). Run by the Release
# job of .github/workflows/build.yml.
#
#   UPDATE_SIGNING_KEY="$(cat update-signing.key)" scripts/sign-update-manifest.sh <release dir> <vX.Y.Z> [public key file]
#
# With no key in the public key file the release is left unsigned (apps built from it don't check signatures). With a
# key there, signing must succeed with a matching private key, or those apps could never take the next update.
set -euo pipefail

dir=$1
tag=$2
keys_file=${3:-"$(dirname "$0")/../native/binder/update_public_key.txt"}

keys=$(tr -d '\r' < "$keys_file" | grep -v '^[[:space:]]*#' | tr -d ' \t' | grep . | tr 'a-f' 'A-F' || true)
if [[ -z "$keys" ]]; then
  if [[ -n "${UPDATE_SIGNING_KEY:-}" ]]; then
    echo "::warning::UPDATE_SIGNING_KEY is set but $keys_file has no public key, so this release is not signed (BUILDING.md, 'Signed updates')."
  else
    echo "No update signing key configured: the release is not signed"
  fi
  exit 0
fi
if [[ -z "${UPDATE_SIGNING_KEY:-}" ]]; then
  echo "::error::$keys_file has a public key but the UPDATE_SIGNING_KEY secret is missing: apps built from this commit would refuse this release and every unsigned one after it."
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
(umask 077; printf '%s\n' "$UPDATE_SIGNING_KEY" | tr -d '\r' > "$work/key.pem")
modulus=$(openssl rsa -in "$work/key.pem" -noout -modulus | tr -d '\r' | sed 's/^Modulus=//' | tr 'a-f' 'A-F')
if ! grep -qx "$modulus" <<< "$keys"; then
  echo "::error::the UPDATE_SIGNING_KEY secret does not match any public key in $keys_file"
  exit 1
fi

manifest="$dir/update-manifest.txt"
{
  echo "binder-update 1"
  echo "version $tag"
  (cd "$dir" && sha256sum Binder-* | sed 's/ \*/  /')
} > "$work/manifest"
openssl dgst -sha256 -sign "$work/key.pem" -out "$manifest.sig" "$work/manifest"
openssl rsa -in "$work/key.pem" -pubout -out "$work/pub.pem" 2>/dev/null
openssl dgst -sha256 -verify "$work/pub.pem" -signature "$manifest.sig" "$work/manifest" > /dev/null
cp "$work/manifest" "$manifest"
echo "Signed $manifest for $tag"
