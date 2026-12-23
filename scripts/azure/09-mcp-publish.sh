#!/usr/bin/env bash
# Step 9: publish the MCP server's code (mcp/) to its Function App.
#
# First it asks Azure whether sign-in is on and limited to one person and one
# application, and publishes nothing if it isn't. Run it again after any change
# in mcp/ or to a file the server shares with the site (the shared_files list
# below): unlike the site, the server isn't published by GitHub.
set -euo pipefail
source "$(dirname "$0")/config.sh"

command -v node >/dev/null && command -v npm >/dev/null \
  || die "This step needs Node.js 22 or newer: https://nodejs.org/en/download (or: brew install node). Then open a new terminal and run this again. Nothing published."

fix="Nothing published. Run: scripts/azure/08-mcp-signin.sh --apply"

app=$(mcp_app_name) || die "Couldn't list the Function Apps in $RESOURCE_GROUP."
[ -n "$app" ] || die "The MCP Function App doesn't exist yet. Run: scripts/azure/07-mcp-deploy.sh --apply"
host=$(mcp_hostname) || die "Couldn't read $app's address."
[ -n "$host" ] || die "$app has no address yet. Run: scripts/azure/07-mcp-deploy.sh --apply"
server_url="https://$host/runtime/webhooks/mcp"

step "Checking sign-in on $app"
subscription=$(az account show --query id -o tsv) || die "Not signed in. Run: az login"
az rest --method get --url "https://management.azure.com/subscriptions/$subscription/resourceGroups/$RESOURCE_GROUP/providers/Microsoft.Web/sites/$app/config/authsettingsV2?api-version=2024-04-01" \
  | node scripts/azure/check-mcp-signin.js || die "Sign-in isn't set up safely (see above). $fix"
for name in COLLECTION_OWNER WEBSITE_AUTH_PRM_DEFAULT_WITH_SCOPES; do
  value=$(mcp_setting "$app" "$name") || die "Couldn't read $app's settings. Nothing published."
  [ -n "$value" ] || die "The $name setting is missing. $fix"
done
echo "Only one person, using one application, can get in."

step "Testing and packaging mcp/"
npm ci --prefix mcp --no-audit --no-fund
node --test tests/mcp.test.js tests/mcp-changes.test.js
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/app"
cp -R mcp/host.json mcp/package.json mcp/package-lock.json mcp/src "$work/app/"
# Code shared with the site (mcp/src/lib/shared.js). Only the package gets copies.
shared_files=(api/src/lib/{match,search,schema,musicbrainz,covers,cover-name}.js app/collection.js)
mkdir "$work/app/src/shared"
cp "${shared_files[@]}" "$work/app/src/shared/"
# From inside the folder: on a Mac it is behind a symlink, which npm's --prefix can't handle.
(cd "$work/app" && npm ci --omit=dev --no-audit --no-fund)
(cd "$work/app" && zip -qr "$work/mcp.zip" .)

step "Publishing to $app"
echo "This takes a few minutes."
# After publishing, the CLI checks the app's health without signing in, and
# sign-in turns it away. That one complaint is expected; anything else isn't.
if ! az functionapp deployment source config-zip --name "$app" --resource-group "$RESOURCE_GROUP" --src "$work/mcp.zip" -o none 2>&1 | tee "$work/publish.log"; then
  grep -q "Deployment was successful" "$work/publish.log" || die "Publishing failed (see above)."
  echo "Published. The \"unhealthy\" message only means sign-in turned the CLI's own check away."
fi

step "Checking that $app refuses callers who aren't signed in"
status=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 -X POST "$server_url" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}') || status="no answer"
case "$status" in
  401) echo "It answered 401, as it should." ;;
  403) die "Published, but got 403, which usually means the app is stopped. Start it with: az functionapp start --name $app --resource-group $RESOURCE_GROUP" ;;
  # Any other answer from the server itself means the call got past sign-in.
  2*|4*) die "It answered $status WITHOUT sign-in. Take it offline now:
  az functionapp stop --name $app --resource-group $RESOURCE_GROUP" ;;
  *) die "Published, but expected a 401 and got: $status. Wait a minute and run this again." ;;
esac
echo
echo "Published. Claude connects to: $server_url"
echo "Before letting Claude change real records, set it to ask first: docs/azure.md, \"Make Claude ask before every change\"."
