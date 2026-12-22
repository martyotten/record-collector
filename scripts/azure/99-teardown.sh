#!/usr/bin/env bash
# Delete the whole resource group and everything in it, collection included.
# The budget lives on the subscription and is kept. The Key Vault stays
# recoverable for 7 days (soft delete); to rebuild sooner with the same name:
#   az keyvault purge --name <vault>
set -euo pipefail
source "$(dirname "$0")/config.sh"

echo "This deletes $RESOURCE_GROUP and every resource in it: the app, your records, covers and the vault."
read -r -p "Type the resource group name to confirm: " answer
if [ "$answer" != "$RESOURCE_GROUP" ]; then
  echo "Not confirmed; nothing deleted."
  exit 1
fi

# The MCP server's sign-in registrations live in your Microsoft directory, not
# in the resource group. Find them before deleting anything.
claude_id=$(registration_id "$MCP_CLAUDE_NAME")
connector_id=$(registration_id "$MCP_CONNECTOR_NAME")

exists=$(az group exists --name "$RESOURCE_GROUP") || die "Couldn't check whether $RESOURCE_GROUP exists. Nothing deleted."
if [ "$exists" = "true" ]; then
  az group delete --name "$RESOURCE_GROUP" --yes
fi
for id in $claude_id $connector_id; do az ad app delete --id "$id"; done
echo "Deleted."
