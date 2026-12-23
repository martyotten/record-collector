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
  # The MCP server's custom roles (infra/mcp-roles.bicep) also outlive the group,
  # and Azure can only find them while it exists. A role in use can't be deleted.
  roles=$(az role definition list --resource-group "$RESOURCE_GROUP" --custom-role-only true \
    --query "[?starts_with(roleName, 'Record Collector: ')].name" -o tsv) || die "Couldn't list the custom roles. Nothing deleted."
  # Matched by id: Azure may leave these roles' names out of this list.
  assignments=$(az role assignment list --all --query "[].[roleDefinitionId, id]" -o tsv) \
    || die "Couldn't list who has the custom roles. Nothing deleted."
  uses=""
  while read -r used_role use; do
    if [ -n "$use" ] && grep -qxF -- "${used_role##*/}" <<<"$roles"; then uses="$uses $use"; fi
  done <<<"$assignments"
  again="Your records are still there. Wait a minute and run this again."
  # shellcheck disable=SC2086 # one id per word
  [ -z "$uses" ] || az role assignment delete --ids $uses || die "Couldn't take back the custom roles. $again"
  for role in $roles; do
    az role definition delete --name "$role" --resource-group "$RESOURCE_GROUP" --custom-role-only true || die "Couldn't delete a custom role. $again"
  done
  az group delete --name "$RESOURCE_GROUP" --yes
fi
for id in $claude_id $connector_id; do az ad app delete --id "$id"; done
echo "Deleted."
