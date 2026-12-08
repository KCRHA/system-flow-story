#!/usr/bin/env bash
# Downloads the dashboard's current published data into public/data/ for
# local development (npm run dev). The data is public (it's what the live
# site serves), so no credentials are needed.
#
# Usage:  scripts/pull_data.sh [dashboard URL]
#   or    DASHBOARD_SITE_URL=<dashboard URL> scripts/pull_data.sh
# Defaults to the live dashboard.
set -euo pipefail

SITE="${1:-${DASHBOARD_SITE_URL:-https://kcrhasystemdashboards.z5.web.core.windows.net/system-flow}}"
SITE="${SITE%/}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/public/data"
mkdir -p "$OUT"

# The site serves gzipped JSON; --compressed has curl unzip it.
manifest="$(curl --fail --silent --show-error --compressed "$SITE/data/manifest.json")"
files="$(printf '%s' "$manifest" | python3 -c 'import json, sys; print("\n".join(json.load(sys.stdin)["files"]))')"

rm -f "$OUT"/dashboard_*.json
count=0
while IFS= read -r name; do
  [[ -n "$name" ]] || continue
  curl --fail --silent --show-error --compressed -o "$OUT/$name" "$SITE/data/$name"
  count=$((count + 1))
done <<< "$files"

generated="$(printf '%s' "$manifest" | python3 -c 'import json, sys; print(json.load(sys.stdin)["generated_at"])')"
echo "Downloaded $count files to public/data (published $generated)."
