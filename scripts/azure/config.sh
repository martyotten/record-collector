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
