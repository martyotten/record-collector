#!/usr/bin/env bash
# Step 4: let GitHub Actions deploy the app.
#
# Reads the Static Web App's deployment token and stores it as the GitHub
# secret AZURE_STATIC_WEB_APPS_API_TOKEN. The token is held in a variable
# only long enough to check it isn't empty; it is never printed or written to
# disk. Nothing is sent to GitHub unless Azure returned a token.
# Needs the GitHub CLI signed in (gh auth login).
set -euo pipefail
source "$(dirname "$0")/config.sh"

host=$(site_hostname)

step "Reading the deployment token for $SITE_NAME"
token=$(az staticwebapp secrets list --name "$SITE_NAME" --resource-group "$RESOURCE_GROUP" \
  --query properties.apiKey -o tsv) || die "Couldn't read the deployment token for $SITE_NAME."
[ -n "$token" ] || die "Azure returned an empty deployment token for $SITE_NAME. Nothing was saved to GitHub."

step "Saving it to GitHub ($GITHUB_REPO)"
printf '%s' "$token" | gh secret set AZURE_STATIC_WEB_APPS_API_TOKEN --repo "$GITHUB_REPO"
unset token

echo
echo "Done. The next push to main deploys to https://$host"
echo "To deploy now without a new commit: re-run the latest 'Deploy to Azure' workflow in GitHub Actions."
