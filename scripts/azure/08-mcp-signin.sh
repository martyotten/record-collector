#!/usr/bin/env bash
# Step 8: set up sign-in for the MCP server, so that only you, signing in
# through Claude, can use it.
#
#   scripts/azure/08-mcp-signin.sh --preview   show what would change
#   scripts/azure/08-mcp-signin.sh --apply     make the changes
#   scripts/azure/08-mcp-signin.sh --rotate    replace the secret Claude signs in with (it lasts 12 months)
#
# It makes two registrations in Microsoft Entra, your account's directory:
#   "Record Collector connector" stands for the server. Its ID is the server's
#      exact address, because Claude asks Microsoft to sign you in to that address.
#   "Record Collector: Claude" stands for Claude. Claude proves it is this
#      application with a secret, kept in Key Vault and never shown here.
# Then it tells the Function App to accept only your account, and only through
# that second registration (infra/mcp-auth.bicep).
#
# Safe to re-run: it reuses the registrations and the secret.
set -euo pipefail
source "$(dirname "$0")/config.sh"

mode="${1:-}"
case "$mode" in --preview|--apply|--rotate) ;; *) echo "Usage: $0 --preview|--apply|--rotate" >&2; exit 2 ;; esac

CLAUDE_CALLBACK="https://claude.ai/api/mcp/auth_callback"   # where Claude's docs say to send people back to
SCOPE_NAME="Collection.Read"
SCOPE_ID="5b0c3c0e-6a86-4d0b-9c39-2f1f0b6e7a51"             # any fixed GUID; unique within the registration

# What Microsoft shows about the permission. SCOPE_NAME and SCOPE_ID stay as
# they are: changing them would mean adding the connector in Claude again.
SCOPE_TITLE="Look up and update your records"
SCOPE_ABOUT="Lets Claude look things up in your record collection and wish list, and add, move and edit albums. It can't delete records."

# ---------- Look everything up before changing anything ----------
app=$(mcp_app_name) || die "Couldn't list the Function Apps in $RESOURCE_GROUP."
[ -n "$app" ] || die "The MCP Function App doesn't exist yet. Run: scripts/azure/07-mcp-deploy.sh --apply"
host=$(mcp_hostname) || die "Couldn't read $app's address."
[ -n "$host" ] || die "$app has no address yet. Run: scripts/azure/07-mcp-deploy.sh --apply"
server_url="https://$host/runtime/webhooks/mcp"
scope="$server_url/$SCOPE_NAME"

vault=$(vault_name) || die "Couldn't list Key Vaults in $RESOURCE_GROUP."
[ -n "$vault" ] || die "No Key Vault in $RESOURCE_GROUP. Run: scripts/azure/03-deploy.sh --apply"
connector_id=$(registration_id "$MCP_CONNECTOR_NAME")
claude_id=$(registration_id "$MCP_CLAUDE_NAME")

# Makes a new secret, which replaces any old one, and stores it in Key Vault.
# It is piped, so it never appears on screen or in the process list.
save_new_secret() {
  local secret
  secret=$(az ad app credential reset --id "$1" --display-name claude-connector --years 1 --only-show-errors --query password -o tsv) \
    || die "Couldn't create a secret for \"$MCP_CLAUDE_NAME\"."
  [ -n "$secret" ] || die "Microsoft returned an empty secret for \"$MCP_CLAUDE_NAME\". Nothing saved."
  printf '%s' "$secret" | az keyvault secret set --vault-name "$vault" --name "$MCP_SECRET_NAME" \
    --file /dev/stdin --content-type text/plain --query name -o tsv >/dev/null \
    || die "Couldn't save the new secret in $vault. Run: scripts/azure/08-mcp-signin.sh --rotate"
}

show_claude_details() {
  echo "In Claude: Customize > Connectors > Add custom connector, with your own OAuth client:"
  echo "  Server address  $server_url"
  echo "  Client ID       $1"
  echo "  Client secret   copy it to the clipboard on a Mac with:"
  echo "    az keyvault secret show --vault-name $vault --name $MCP_SECRET_NAME --query value -o tsv | tr -d '\\n' | pbcopy"
}

if [ "$mode" = "--rotate" ]; then
  [ -n "$claude_id" ] || die "Sign-in isn't set up yet. Run: scripts/azure/08-mcp-signin.sh --apply"
  step "Replacing the secret for \"$MCP_CLAUDE_NAME\""
  save_new_secret "$claude_id"
  echo "Saved in $vault. The old secret no longer works."
  echo
  echo "Claude can't change a saved secret, so remove the connector in Claude and add it again."
  show_claude_details "$claude_id"
  exit 0
fi

tenant_id=$(az account show --query tenantId -o tsv) || die "Not signed in. Run: az login"
[ -n "$tenant_id" ] || die "Not signed in. Run: az login"
owner_id=$(az ad signed-in-user show --query id -o tsv) || die "Couldn't read your Azure account's object id. Run: az login"
[ -n "$owner_id" ] || die "Couldn't read your Azure account's object id. Run: az login"
owner=$(mcp_setting "$app" COLLECTION_OWNER) || die "Couldn't read $app's settings."

# deploy_signin what-if|create CONNECTOR_ID CLAUDE_ID
deploy_signin() {
  az deployment group "$1" --resource-group "$RESOURCE_GROUP" --name record-collector-mcp-auth \
    --template-file infra/mcp-auth.bicep \
    --parameters "appName=$app" "connectorClientId=$2" "claudeClientId=$3" \
                 "ownerObjectId=$owner_id" "serverUrl=$server_url" ${4:+-o "$4"}
}

if [ "$mode" = "--preview" ]; then
  step "Preview: Microsoft Entra (tenant $tenant_id)"
  echo "  $([ -n "$connector_id" ] && echo "keep  " || echo create)  \"$MCP_CONNECTOR_NAME\""
  echo "          ID $server_url, permission $SCOPE_NAME, described as:"
  echo "          $SCOPE_TITLE"
  echo "          $SCOPE_ABOUT"
  echo "  $([ -n "$claude_id" ] && echo "keep  " || echo create)  \"$MCP_CLAUDE_NAME\""
  echo "          sends you back to $CLAUDE_CALLBACK, secret kept in $vault"
  step "Preview: infra/mcp-auth.bicep"
  [ -n "$connector_id" ] && [ -n "$claude_id" ] || echo "(Client ids of zeros stand for registrations that don't exist yet.)"
  none="00000000-0000-0000-0000-000000000000"
  deploy_signin what-if "${connector_id:-$none}" "${claude_id:-$none}"
  echo
  echo "Nothing changed. To apply: $0 --apply"
  exit 0
fi

if [ -z "$owner" ]; then
  step "Whose records should Claude see?"
  collectors=$(az staticwebapp users list --name "$SITE_NAME" --resource-group "$RESOURCE_GROUP" \
    --query "[?contains(roles, 'collector')].displayName" -o tsv) || die "Couldn't list the site's collectors."
  [ -n "$collectors" ] || die "The site has no collectors yet. Run: scripts/azure/06-invite-collector.sh"
  collectors=$(tr '[:upper:]' '[:lower:]' <<<"$collectors")   # records are stored under the lowercase email
  echo "People who can use the site:"
  sed 's/^/  /' <<<"$collectors"
  read -r -p "Type yours exactly as shown: " owner || true
  owner=$(tr '[:upper:]' '[:lower:]' <<<"$owner")
  { [ -n "$owner" ] && grep -qxF -- "$owner" <<<"$collectors"; } || die "\"$owner\" isn't in that list. Nothing changed."
fi

# ---------- The registration that stands for the server ----------
step "Setting up \"$MCP_CONNECTOR_NAME\""
if [ -z "$connector_id" ]; then
  connector_id=$(az ad app create --display-name "$MCP_CONNECTOR_NAME" --sign-in-audience AzureADMyOrg \
    --requested-access-token-version 2 --query appId -o tsv) || die "Couldn't create \"$MCP_CONNECTOR_NAME\"."
  [ -n "$connector_id" ] || die "Microsoft returned no id for \"$MCP_CONNECTOR_NAME\"."
fi
az ad app update --id "$connector_id" --identifier-uris "$server_url" || die "Microsoft didn't accept the server's address as an ID (its message is above).
If it mentions a verified domain, the free Azure address can't be used and the server needs a domain you own.
Nothing is open to the internet. Stop here and bring that message back to Claude."

# set_connector_api PRE_AUTHORIZED: the permission, and who has it already.
set_connector_api() {
  az rest --method PATCH --url "https://graph.microsoft.com/v1.0/applications(appId='$connector_id')" \
    --headers "Content-Type=application/json" --body "{\"api\": {
      \"requestedAccessTokenVersion\": 2,
      \"oauth2PermissionScopes\": [{
        \"id\": \"$SCOPE_ID\", \"value\": \"$SCOPE_NAME\", \"type\": \"User\", \"isEnabled\": true,
        \"adminConsentDisplayName\": \"$SCOPE_TITLE\",
        \"adminConsentDescription\": \"$SCOPE_ABOUT\",
        \"userConsentDisplayName\": \"$SCOPE_TITLE\",
        \"userConsentDescription\": \"$SCOPE_ABOUT\"
      }],
      \"preAuthorizedApplications\": [$1]
    }}" || die "Couldn't set the permission on \"$MCP_CONNECTOR_NAME\"."
}
# The permission has to exist before Claude can be given it, further down.
has_scope=$(az ad app show --id "$connector_id" --query "api.oauth2PermissionScopes[?id=='$SCOPE_ID'].id" -o tsv) \
  || die "Couldn't read \"$MCP_CONNECTOR_NAME\"."
[ -n "$has_scope" ] || set_connector_api ""

# ensure_principal APP_ID: a registration works in your directory only once it
# also has a "service principal" there.
ensure_principal() {
  local found
  found=$(az ad sp list --filter "appId eq '$1'" --query '[].id' -o tsv) || die "Couldn't look up the service principal for $1."
  [ -n "$found" ] || az ad sp create --id "$1" --query id -o tsv >/dev/null || die "Couldn't create the service principal for $1."
}
ensure_principal "$connector_id"

# ---------- The registration that stands for Claude ----------
step "Setting up \"$MCP_CLAUDE_NAME\""
new_claude=""
if [ -z "$claude_id" ]; then
  claude_id=$(az ad app create --display-name "$MCP_CLAUDE_NAME" --sign-in-audience AzureADMyOrg \
    --web-redirect-uris "$CLAUDE_CALLBACK" \
    --required-resource-accesses "[{\"resourceAppId\": \"$connector_id\", \"resourceAccess\": [{\"id\": \"$SCOPE_ID\", \"type\": \"Scope\"}]}]" \
    --query appId -o tsv) || die "Couldn't create \"$MCP_CLAUDE_NAME\"."
  new_claude=yes
  [ -n "$claude_id" ] || die "Microsoft returned no id for \"$MCP_CLAUDE_NAME\"."
fi
ensure_principal "$claude_id"
set_connector_api "{\"appId\": \"$claude_id\", \"delegatedPermissionIds\": [\"$SCOPE_ID\"]}"

has_secret=$(az keyvault secret list --vault-name "$vault" --query "[?name=='$MCP_SECRET_NAME'] | length(@)" -o tsv) \
  || die "Couldn't list the secrets in $vault."
# A secret in the vault belongs to an older registration if this one is new.
if [ -n "$new_claude" ] || [ "$has_secret" = "0" ]; then save_new_secret "$claude_id"; fi

# ---------- Tell the Function App who may call ----------
step "Turning on sign-in: infra/mcp-auth.bicep"
deploy_signin create "$connector_id" "$claude_id" none
deploy_mcp create "$owner" "$scope" 'properties.provisioningState'

echo
echo "Only your Microsoft account, signing in through Claude, can use the server."
echo "Next: scripts/azure/09-mcp-publish.sh"
echo
echo "After that:"
show_claude_details "$claude_id"
