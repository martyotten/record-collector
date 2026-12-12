#!/usr/bin/env bash
# Step 2: create the resource group and the $5 budget alert.
# Safe to re-run: both commands leave existing resources as they are.
#
# Optional: BUDGET_EMAIL=you@example.com scripts/azure/02-bootstrap.sh
# (defaults to the email of the signed-in Azure account)
set -euo pipefail
source "$(dirname "$0")/config.sh"

step "Resource group $RESOURCE_GROUP in $LOCATION"
az group create --name "$RESOURCE_GROUP" --location "$LOCATION" \
  --tags project=record-collector managedBy=scripts \
  --query '{name:name, location:location, state:properties.provisioningState}' -o table

email="${BUDGET_EMAIL:-$(az account show --query user.name -o tsv)}"
step "Monthly \$5 budget on the subscription, alerts to $email"
az deployment sub create \
  --name record-collector-budget \
  --location "$LOCATION" \
  --template-file infra/budget.bicep \
  --parameters contactEmail="$email" \
  --query '{budget:properties.provisioningState}' -o table

echo
echo "Next: scripts/azure/03-deploy.sh --preview"
