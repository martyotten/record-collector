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
az group delete --name "$RESOURCE_GROUP" --yes

# The MCP server's sign-in registrations live in your Microsoft directory, not
# in the resource group.
for name in "$MCP_CLAUDE_NAME" "$MCP_CONNECTOR_NAME"; do
  id=$(registration_id "$name")
  if [ -n "$id" ]; then az ad app delete --id "$id"; fi
done
echo "Deleted."
