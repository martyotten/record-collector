#!/usr/bin/env bash
# Step 3: create or update what infra/main.bicep describes: the Static Web
# App, the storage account and the Key Vault.
#
#   scripts/azure/03-deploy.sh --preview   show what would change
#   scripts/azure/03-deploy.sh --apply     make the changes
#
# The preview is Azure's "what-if": + means create, ~ means modify,
# - means delete, = means no change. Once GitHub is connected, the preview
# lists GitHub's own settings on the site (repositoryUrl, branch...) as "-"
# removals. That's what-if noise: a deploy leaves the GitHub connection working.
set -euo pipefail
source "$(dirname "$0")/config.sh"

mode="${1:-}"
case "$mode" in --preview|--apply) ;; *) echo "Usage: $0 --preview|--apply" >&2; exit 2 ;; esac

# You get permission to manage the vault's secrets (Key Vault Secrets Officer).
ADMIN_PRINCIPAL_ID="$(az ad signed-in-user show --query id -o tsv)" || die "Couldn't read your Azure account's object id. Run: az login"
[ -n "$ADMIN_PRINCIPAL_ID" ] || die "Couldn't read your Azure account's object id. Run: az login"
export ADMIN_PRINCIPAL_ID

args=(--resource-group "$RESOURCE_GROUP" --name record-collector-main
      --template-file infra/main.bicep --parameters infra/main.bicepparam)

if [ "$mode" = "--preview" ]; then
  step "Preview: infra/main.bicep"
  az deployment group what-if "${args[@]}"
  echo
  echo "Nothing changed. To apply: $0 --apply"
else
  step "Deploying: infra/main.bicep"
  az deployment group create "${args[@]}" \
    --query 'properties.outputs.{site:siteName.value, address:defaultHostname.value, storage:storageName.value, vault:vaultName.value}' -o table
  echo
  echo "Next: scripts/azure/04-connect-github.sh"
fi
