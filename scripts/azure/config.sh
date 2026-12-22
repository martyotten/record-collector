# Shared settings for the Azure scripts. Each script reads this file first.
# Change a name here, not in the scripts.

RESOURCE_GROUP="rg-record-collector"   # the "folder" that holds every Record Collector resource
LOCATION="centralus"                   # Azure region closest to Minnesota
SITE_NAME="swa-record-collector"       # the Static Web App (must match infra/main.bicepparam)
GITHUB_REPO="martyotten/record-collector"

# Run every script from the repo root, wherever it was started from.
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

step() { printf '\n==> %s\n' "$*"; }

# The Key Vault's name is unique per resource group, so look it up.
vault_name() { az keyvault list --resource-group "$RESOURCE_GROUP" --query "[0].name" -o tsv; }

die() { echo "ERROR: $*" >&2; exit 1; }

# Prints the Static Web App's address, or stops the script with a clear
# message if the site hasn't been created yet (03-deploy.sh --apply).
site_hostname() {
  local host
  host=$(az staticwebapp show --name "$SITE_NAME" --resource-group "$RESOURCE_GROUP" --query defaultHostname -o tsv) \
    || die "Static Web App $SITE_NAME not found in $RESOURCE_GROUP. Run: scripts/azure/03-deploy.sh --apply"
  [ -n "$host" ] || die "Static Web App $SITE_NAME has no address yet. Run: scripts/azure/03-deploy.sh --apply"
  printf '%s' "$host"
}

# ---------- The MCP server (07 to 09) ----------

# Names of its two Entra registrations. They live in your Microsoft tenant, not
# in the resource group, so scripts find them by these exact names.
MCP_CONNECTOR_NAME="Record Collector connector"   # stands for the server
MCP_CLAUDE_NAME="Record Collector: Claude"        # stands for Claude, which signs you in
MCP_SECRET_NAME="claude-connector-client-secret"  # Key Vault secret Claude signs in with

# Name and address of the MCP Function App, or nothing if 07 hasn't created it.
mcp_app_name() { az functionapp list --resource-group "$RESOURCE_GROUP" --query "[?starts_with(name, 'func-records-mcp-')].name" -o tsv; }
mcp_hostname() { az functionapp list --resource-group "$RESOURCE_GROUP" --query "[?starts_with(name, 'func-records-mcp-')].defaultHostName" -o tsv; }

# mcp_setting APP NAME: one app setting's value, or nothing if it isn't set.
mcp_setting() { az functionapp config appsettings list --name "$1" --resource-group "$RESOURCE_GROUP" --query "[?name=='$2'].value" -o tsv; }

# registration_id NAME: the client id of the Entra registration with exactly
# this name, or nothing. Stops if there are several, rather than guess.
registration_id() {
  local ids
  ids=$(az ad app list --display-name "$1" --query "[?displayName=='$1'].appId" -o tsv) \
    || die "Couldn't look up the \"$1\" registration in Microsoft Entra."
  [ "$(printf '%s' "$ids" | grep -c .)" -le 1 ] \
    || die "There is more than one Entra registration named \"$1\". Delete the extras at https://entra.microsoft.com (App registrations), then run this again."
  printf '%s' "$ids"
}

# deploy_mcp what-if|create OWNER SCOPE: infra/mcp.bicep, always with both
# settings, because a deploy replaces every setting the app has.
deploy_mcp() {
  az deployment group "$1" --resource-group "$RESOURCE_GROUP" --name record-collector-mcp \
    --template-file infra/mcp.bicep \
    --parameters "location=$LOCATION" "collectionOwner=$2" "signInScope=$3" \
    ${4:+--query "$4"} ${4:+-o tsv}
}
