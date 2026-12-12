// Record Collector on Azure: everything that lives in the resource group.
//
// Bicep describes WHAT should exist. Running it again changes only what
// differs, so it is safe to re-run. Deploy it with scripts/azure/03-deploy.sh,
// which shows a preview (what-if) before changing anything.
//
//   Static Web App   hosts the page (app/) and runs the functions (api/)
//   Storage account  Table storage for records and the wish list, Blob storage for covers
//   Key Vault        the one home of the secrets: the Anthropic API key and the
//                    storage connection string. scripts/azure/05-app-settings.sh
//                    copies them into the Static Web App's encrypted app settings,
//                    because Free-plan managed functions can't read Key Vault directly.

targetScope = 'resourceGroup'

@description('Name of the Static Web App. Azure gives it a random public address like brave-river-0123.azurestaticapps.net.')
param siteName string = 'swa-record-collector'

@description('Region for the functions, storage and vault. Pages are served from Azure\'s worldwide edge either way.')
@allowed([
  'centralus'
  'eastus2'
  'westus2'
  'westeurope'
  'eastasia'
])
param location string = 'centralus'

@description('Object id of the person who runs the scripts (az ad signed-in-user show --query id -o tsv). They get permission to set and read the vault\'s secrets.')
param adminPrincipalId string

@description('Labels on every resource, so the bill and the portal show what belongs to Record Collector.')
param tags object = {
  project: 'record-collector'
  managedBy: 'bicep'
}

// Globally unique names get a short hash of the resource group.
var suffix = take(uniqueString(resourceGroup().id), 8)
var storageName = 'strecords${suffix}' // 3-24 lowercase letters and digits
var vaultName = 'kv-records-${suffix}' // 3-24 characters

// ---------- Static Web App (Free) ----------
// 100 GB bandwidth a month, free HTTPS, managed functions. No overage charges:
// past its limits it stops serving rather than billing.
resource site 'Microsoft.Web/staticSites@2023-12-01' = {
  name: siteName
  location: location
  tags: tags
  sku: {
    name: 'Free'
    tier: 'Free'
  }
  properties: {
    // No repositoryUrl: GitHub Actions deploys with a deployment token
    // (scripts/azure/04-connect-github.sh), so Azure needs no access to GitHub.
    stagingEnvironmentPolicy: 'Enabled' // preview sites for pull requests
    allowConfigFileUpdates: true // app/staticwebapp.config.json is the source of truth
  }
}

// ---------- Storage: records, wish list, covers ----------
// Standard LRS: a few cents a month at this size. No public blob access;
// covers are only served through /api/covers, which checks sign-in.
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    accessTier: 'Hot'
    allowBlobPublicAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource tableService 'Microsoft.Storage/storageAccounts/tableServices@2023-05-01' = {
  parent: storage
  name: 'default'
}

resource recordsTable 'Microsoft.Storage/storageAccounts/tableServices/tables@2023-05-01' = {
  parent: tableService
  name: 'records'
}

resource wishlistTable 'Microsoft.Storage/storageAccounts/tableServices/tables@2023-05-01' = {
  parent: tableService
  name: 'wishlist'
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    // Deleted covers can be recovered for 7 days.
    deleteRetentionPolicy: {
      enabled: true
      days: 7
    }
  }
}

resource coversContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'covers'
  properties: {
    publicAccess: 'None'
  }
}

// ---------- Key Vault ----------
// Permissions by Azure role (RBAC), not access policies. Soft delete keeps a
// deleted secret recoverable for 7 days; purge protection is off so a
// teardown can be rebuilt with the same name.
resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: vaultName
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 7
    publicNetworkAccess: 'Enabled'
  }
}

// Key Vault Secrets Officer: read and write secrets, nothing else.
var secretsOfficerRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b86a8fe4-44ce-4948-aee5-eccb2c155cd7')

resource adminSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, adminPrincipalId, secretsOfficerRole)
  properties: {
    roleDefinitionId: secretsOfficerRole
    principalId: adminPrincipalId
    principalType: 'User'
  }
}

// The storage connection string, written by Bicep from the account's key.
// The Anthropic API key is NOT here: you put it in the vault yourself with
// scripts/azure/05-app-settings.sh, so it is never in the repo or a template.
resource storageSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: vault
  name: 'storage-connection-string'
  properties: {
    value: 'DefaultEndpointsProtocol=https;AccountName=${storage.name};AccountKey=${storage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'
    contentType: 'text/plain'
  }
}

@description('The site\'s public address.')
output defaultHostname string = site.properties.defaultHostname
output siteName string = site.name
output storageName string = storage.name
output vaultName string = vault.name
