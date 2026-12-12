#!/usr/bin/env bash
# Step 6: give a Microsoft account the "collector" role, which the whole app
# needs.
#
# Static Web Apps lets anyone sign in with a Microsoft account, but only
# accounts with the collector role can open the app or call /api
# (app/staticwebapp.config.json). Without this gate, anyone could spend your
# Claude credit. This creates a one-time invitation link: open it, sign in
# with the invited account, and the role is yours. Each invited person gets
# their own separate collection. The Free plan allows up to 25 invited users.
#
# Optional: COLLECTOR_EMAIL=friend@example.com scripts/azure/06-invite-collector.sh
set -euo pipefail
source "$(dirname "$0")/config.sh"

email="${COLLECTOR_EMAIL:-$(az account show --query user.name -o tsv)}"
domain="${DOMAIN:-$(az staticwebapp show --name "$SITE_NAME" --resource-group "$RESOURCE_GROUP" --query defaultHostname -o tsv)}"

step "Inviting $email as a collector on $domain"
az staticwebapp users invite --name "$SITE_NAME" --resource-group "$RESOURCE_GROUP" \
  --authentication-provider aad --user-details "$email" --roles collector \
  --domain "$domain" --invitation-expiration-in-hours 24 \
  --query invitationUrl -o tsv
echo
echo "Open the link above within 24 hours and sign in as $email."
echo "Who has which role: az staticwebapp users list -n $SITE_NAME -g $RESOURCE_GROUP -o table"
