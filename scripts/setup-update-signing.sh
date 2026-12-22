#!/usr/bin/env bash
# Creates the key that signs releases for the in-app updater (BUILDING.md, "Signed updates"). Run it once, on your own
# computer, from the repository root:
#
#   scripts/setup-update-signing.sh                                  # creates the key and adds its public half
#   scripts/setup-update-signing.sh --set-secret --repo OWNER/REPO   # also stores the private key with the GitHub CLI
#
# It writes the private key to update-signing.key (never commit it; back it up offline) and appends the public key to
# native/binder/update_public_key.txt (commit that once the secret is stored).
set -euo pipefail

set_secret=0
repo=""
while [[ $# -gt 0 ]]; do
  case $1 in
    --set-secret) set_secret=1 ;;
    --repo) repo=$2; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

root=$(cd "$(dirname "$0")/.." && pwd)
key="$root/update-signing.key"
public="$root/native/binder/update_public_key.txt"
if [[ -e "$key" ]]; then
  echo "$key already exists; not overwriting it" >&2
  exit 1
fi

(umask 077; openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out "$key" 2>/dev/null)
openssl rsa -in "$key" -noout -modulus | tr -d '\r' | sed 's/^Modulus=//' >> "$public"
echo "Private key: $key (back it up somewhere safe; if it is lost, installed apps can't update themselves any more)"
echo "Public key:  added to $public"

if [[ $set_secret == 1 ]]; then
  [[ -n "$repo" ]] || { echo "--set-secret needs --repo OWNER/REPO" >&2; exit 2; }
  gh secret set UPDATE_SIGNING_KEY --env update-signing --repo "$repo" < "$key"
  echo "Stored the UPDATE_SIGNING_KEY secret in the update-signing environment of $repo"
else
  echo
  echo "Next: store the whole of $key as the secret UPDATE_SIGNING_KEY in the 'update-signing' environment"
  echo "(Settings > Environments > update-signing > Add environment secret)."
fi
echo "Then commit native/binder/update_public_key.txt."
