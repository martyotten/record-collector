// The names and region used by main.bicep, in one place.
// adminPrincipalId is passed by scripts/azure/03-deploy.sh (your own object id).
using './main.bicep'

param siteName = 'swa-record-collector'
param location = 'centralus'
param adminPrincipalId = readEnvironmentVariable('ADMIN_PRINCIPAL_ID', '')
