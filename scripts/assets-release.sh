#!/usr/bin/env bash
# The workflows' side of scripts/sign-assets-manifest.sh: fetches the signed list from the "Assets" release, and signs,
# uploads or checks it there. Needs gh (GH_TOKEN, GH_REPO). Does nothing while no update key is configured.
#
#   scripts/assets-release.sh publish <file>...   # sign and upload a list that names these files (needs UPDATE_SIGNING_KEY);
#                                                 # run it before uploading the files themselves
#   scripts/assets-release.sh verify <file>...    # these downloaded files are on the signed list
#   scripts/assets-release.sh verify-release      # what is on the release now is on the signed list
set -euo pipefail

mode=$1
shift
here=$(dirname "$0")
if ! tr -d '\r' < "${UPDATE_PUBLIC_KEY_FILE:-$here/../native/binder/update_public_key.txt}" | grep -v '^[[:space:]]*#' | grep -q '[0-9A-Fa-f]'; then
  echo "No update signing key configured: the Assets files are not signed or checked"
  exit 0
fi
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT

assets=$(gh api "repos/${GH_REPO}/releases/tags/Assets" --jq '.assets[] | "\(.name) \(.digest)"' | tr -d '\r')
# (listed first, so that a download that fails is an error and not "there is no list yet")
for name in assets-manifest.txt assets-manifest.txt.sig; do
  if grep -q "^$name " <<< "$assets"; then gh release download Assets --repo "$GH_REPO" --pattern "$name" --dir "$dir"; fi
done

case $mode in
  publish)
    "$here/sign-assets-manifest.sh" sign "$dir" "$@"
    if [[ -e "$dir/assets-manifest.txt" ]]; then
      gh release upload Assets "$dir/assets-manifest.txt" "$dir/assets-manifest.txt.sig" --repo "$GH_REPO" --clobber
    fi
    ;;
  verify)
    "$here/sign-assets-manifest.sh" check "$dir" "$@"
    ;;
  verify-release)
    # the files the apps download; the corner model is optional (uploaded by hand)
    wanted=(cards.sqlite3 card-vectors.cvi dinov2_vits14.onnx ocr_det.onnx ocr_rec.onnx ocr_dict.txt)
    if grep -q "^corner_detector.onnx " <<< "$assets"; then wanted+=(corner_detector.onnx); fi
    pairs=()
    for name in "${wanted[@]}"; do
      pairs+=("$name=$(awk -v name="$name" '$1 == name { sub(/^sha256:/, "", $2); print $2 }' <<< "$assets")")
    done
    "$here/sign-assets-manifest.sh" check-digests "$dir" "${pairs[@]}"
    ;;
  *) echo "unknown mode: $mode" >&2; exit 2 ;;
esac
