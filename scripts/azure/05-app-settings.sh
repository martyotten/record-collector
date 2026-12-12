#!/usr/bin/env bash
# Step 5: put the Anthropic API key in Key Vault, then hand the functions
# their settings.
#
# Key Vault is the one home of the secrets. Free-plan Static Web Apps can't
# read Key Vault themselves, so this copies each secret from the vault into
# the site's app settings: the functions' environment variables, stored
# encrypted by Azure and never sent to the browser. Values are piped between
# commands and never printed or written to disk.
#
#   ANTHROPIC_API_KEY          from the vault secret anthropic-api-key
#   STORAGE_CONNECTION_STRING  from the vault secret storage-connection-string (written by Bicep)
#   MUSICBRAINZ_CONTACT        the site's address, sent to MusicBrainz as its User-Agent contact
#
#   scripts/azure/05-app-settings.sh            ask for the key only if the vault has none yet
#   scripts/azure/05-app-settings.sh --rotate   replace the key (after making a new one in the Claude Console)
#
# Re-run this after any change to a secret in the vault.
set -euo pipefail
source "$(dirname "$0")/config.sh"

host=$(site_hostname)
vault=$(vault_name) || die "Couldn't list Key Vaults in $RESOURCE_GROUP."
[ -n "$vault" ] || { echo "No Key Vault in $RESOURCE_GROUP yet. Run: $(dirname "$0")/03-deploy.sh --apply" >&2; exit 1; }

has_key=$(az keyvault secret list --vault-name "$vault" --query "[?name=='anthropic-api-key'] | length(@)" -o tsv)
if [ "${1:-}" = "--rotate" ] || [ "$has_key" = "0" ]; then
  step "Saving your Anthropic API key in $vault"
  echo "Create one at https://platform.claude.com (Settings > API keys). Paste it below; it won't be shown."
  read -r -s -p "Anthropic API key: " key; echo
  case "$key" in sk-ant-*) ;; *) echo "That doesn't look like an Anthropic key (sk-ant-...). Nothing saved." >&2; exit 1 ;; esac
  # --file reads from stdin via /dev/stdin, so the key never appears in the process list.
  printf '%s' "$key" | az keyvault secret set --vault-name "$vault" --name anthropic-api-key \
    --file /dev/stdin --content-type text/plain --query name -o tsv >/dev/null
  unset key
  echo "Saved."
fi

step "Copying secrets from $vault into $SITE_NAME's app settings"
anthropic=$(az keyvault secret show --vault-name "$vault" --name anthropic-api-key --query value -o tsv) \
  || die "Couldn't read anthropic-api-key from $vault."
storage=$(az keyvault secret show --vault-name "$vault" --name storage-connection-string --query value -o tsv) \
  || die "Couldn't read storage-connection-string from $vault. Run: scripts/azure/03-deploy.sh --apply"
[ -n "$anthropic" ] || die "anthropic-api-key in $vault is empty. Run: $0 --rotate"
[ -n "$storage" ] || die "storage-connection-string in $vault is empty. Run: scripts/azure/03-deploy.sh --apply"
az staticwebapp appsettings set --name "$SITE_NAME" --resource-group "$RESOURCE_GROUP" \
  --setting-names "ANTHROPIC_API_KEY=$anthropic" "STORAGE_CONNECTION_STRING=$storage" "MUSICBRAINZ_CONTACT=https://$host" \
  --query 'properties | keys(@)' -o tsv
unset anthropic storage
echo
echo "Saved (setting names listed above; values are not shown)."
echo "Next: scripts/azure/06-invite-collector.sh"
