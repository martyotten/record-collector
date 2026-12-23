#!/usr/bin/env bash
# Step 7: create or update the Function App for the MCP server, which lets the
# Claude app look things up in your collection and update it (infra/mcp.bicep).
#
#   scripts/azure/07-mcp-deploy.sh --preview   show what would change
#   scripts/azure/07-mcp-deploy.sh --apply     make the changes
#
# The app starts with no code and no sign-in. 08 sets up sign-in, and 09
# publishes the code only once sign-in is on. Safe to re-run at any time: it
# keeps the settings that 08 filled in.
set -euo pipefail
source "$(dirname "$0")/config.sh"

mode="${1:-}"
case "$mode" in --preview|--apply) ;; *) echo "Usage: $0 --preview|--apply" >&2; exit 2 ;; esac

az group show --name "$RESOURCE_GROUP" --query name -o tsv >/dev/null \
  || die "Resource group $RESOURCE_GROUP not found. Run scripts/azure/02-bootstrap.sh and 03-deploy.sh --apply first."

regions=$(az functionapp list-flexconsumption-locations --query '[].name' -o tsv) \
  || die "Couldn't list the regions that offer Flex Consumption."
grep -qx "$LOCATION" <<<"$regions" \
  || die "$LOCATION doesn't offer the Flex Consumption plan. Regions that do: $(tr '\n' ' ' <<<"$regions")"

app=$(mcp_app_name) || die "Couldn't list the Function Apps in $RESOURCE_GROUP."
owner="" scope=""
if [ -n "$app" ]; then
  owner=$(mcp_setting "$app" COLLECTION_OWNER) || die "Couldn't read $app's settings, so stopping before a deploy could erase them."
  scope=$(mcp_setting "$app" WEBSITE_AUTH_PRM_DEFAULT_WITH_SCOPES) || die "Couldn't read $app's settings, so stopping before a deploy could erase them."
fi

if [ "$mode" = "--preview" ]; then
  step "Preview: infra/mcp.bicep"
  deploy_mcp what-if "$owner" "$scope"
  echo
  echo "Nothing changed. Check the roles above against \"What it can do\" in docs/azure.md."
  echo "To apply: $0 --apply"
else
  step "Deploying: infra/mcp.bicep"
  deploy_mcp create "$owner" "$scope" 'properties.outputs.serverUrl.value'
  echo
  echo "The address above is for Claude, but nothing answers there yet."
  echo "Next: scripts/azure/08-mcp-signin.sh --preview"
fi
