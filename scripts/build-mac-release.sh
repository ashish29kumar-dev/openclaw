#!/usr/bin/env bash
set -euo pipefail

# Build macOS companion app for a specific release version with hotfixes applied
#
# Usage: ./scripts/build-mac-release.sh <version>
# Example: ./scripts/build-mac-release.sh v2026.1.15

VERSION="${1:-}"
if [[ -z "$VERSION" ]]; then
  echo "Usage: $0 <version>"
  echo "Example: $0 v2026.1.6"
  exit 1
fi

# Source shared build logic
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/build-mac-release-common.sh
source "$SCRIPT_DIR/lib/build-mac-release-common.sh"

# Call shared function with hotfixes enabled
build_mac_release_worktree "$VERSION" "true"
