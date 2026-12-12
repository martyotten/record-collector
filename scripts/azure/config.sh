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
