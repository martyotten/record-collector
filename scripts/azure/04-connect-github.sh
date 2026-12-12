#!/usr/bin/env bash
# Step 4: let GitHub Actions deploy the site.
#
# Reads the Static Web App's deployment token and stores it as the GitHub
# secret AZURE_STATIC_WEB_APPS_API_TOKEN. The token is piped straight from
# one CLI to the other and never printed or written to disk.
# Needs the GitHub CLI signed in (gh auth login).
set -euo pipefail
source "$(dirname "$0")/config.sh"

step "Saving the deployment token to GitHub ($GITHUB_REPO)"
az staticwebapp secrets list --name "$SITE_NAME" --resource-group "$RESOURCE_GROUP" \
    --query properties.apiKey -o tsv \
  | gh secret set AZURE_STATIC_WEB_APPS_API_TOKEN --repo "$GITHUB_REPO"

host=$(az staticwebapp show --name "$SITE_NAME" --resource-group "$RESOURCE_GROUP" --query defaultHostname -o tsv)
echo
echo "Done. The next push to main deploys to https://$host"
echo "To deploy now without a new commit: re-run the latest 'Deploy to Azure' workflow in GitHub Actions."
