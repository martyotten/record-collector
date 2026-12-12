#!/usr/bin/env bash
# Step 1: make sure the Azure CLI is signed in to the right subscription.
# Changes nothing in Azure.
set -euo pipefail
source "$(dirname "$0")/config.sh"

step "Azure CLI version"
az version --query '"azure-cli"' -o tsv

step "Signed-in account and subscription"
# A subscription is the billing account that resources are charged to.
# If this is the wrong one: az account set --subscription "<name or id>"
az account show --query '{subscription:name, id:id, user:user.name, tenant:tenantId}' -o table

step "Bicep tool (turns infra/*.bicep into Azure requests)"
az bicep version 2>/dev/null || az bicep install

step "Resource providers the scripts use"
# A subscription must "register" a service before first use. Free, and only once.
for ns in Microsoft.Web Microsoft.Storage Microsoft.KeyVault Microsoft.Consumption; do
  state=$(az provider show --namespace "$ns" --query registrationState -o tsv 2>/dev/null || echo Unknown)
  echo "$ns: $state"
  if [ "$state" != "Registered" ]; then
    az provider register --namespace "$ns" --wait
    echo "$ns: Registered"
  fi
done

step "GitHub CLI (used by script 04 to save the deploy token)"
if command -v gh >/dev/null; then gh auth status || echo "Run: gh auth login"; else echo "Not installed; script 04 needs it: https://cli.github.com"; fi

echo
echo "Ready. Next: scripts/azure/02-bootstrap.sh"
