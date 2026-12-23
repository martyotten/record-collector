// The MCP server that lets Claude look things up in the collection, and add and
// edit records: a Function App of its own, separate from the site.
//
// Deploy it with scripts/azure/07-mcp-deploy.sh, which previews first. This
// file creates the app with no code and no sign-in. 08-mcp-signin.sh turns
// sign-in on (mcp-auth.bicep), and only then will 09-mcp-publish.sh add code.
//
//   Function App      runs mcp/ on the Flex Consumption plan (pay per use)
//   Managed identity  the app's own Azure account, so no storage password.
//                     mcp-roles.bicep lists what it may do: it can't delete
//                     records or replace covers
//   Storage account   the app's own files, kept apart from the collection
//   App Insights      logs, capped at 0.1 GB a day

targetScope = 'resourceGroup'

@description('Region for the app. Must offer Flex Consumption.')
param location string = resourceGroup().location

@description('Whose records Claude sees: the site sign-in email, lowercase. Filled in by 08-mcp-signin.sh.')
param collectionOwner string = ''

@description('The permission Claude asks for when signing in. Filled in by 08-mcp-signin.sh.')
param signInScope string = ''

param tags object = {
  project: 'record-collector'
  managedBy: 'bicep'
}

// The same hash as main.bicep, which names the collection's storage account.
var suffix = take(uniqueString(resourceGroup().id), 8)
var deploymentContainerName = 'deployments'

// ---------- The collection (created by main.bicep) ----------
resource collectionStorage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: 'strecords${suffix}'
}

// The site, for its address.
resource site 'Microsoft.Web/staticSites@2023-12-01' existing = {
  name: 'swa-record-collector'
}

// ---------- The app's own storage ----------
// Holds the published code and the Functions runtime's housekeeping. No keys:
// only the app's identity and you can use it.
resource runtimeStorage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'stmcp${suffix}'
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource runtimeBlobs 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: runtimeStorage
  name: 'default'
}

resource deploymentContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: runtimeBlobs
  name: deploymentContainerName
  properties: {
    publicAccess: 'None'
  }
}

// ---------- Logs ----------
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-records-mcp-${suffix}'
  location: location
  tags: tags
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: 30
    workspaceCapping: {
      dailyQuotaGb: json('0.1')
    }
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: 'appi-records-mcp-${suffix}'
  location: location
  tags: tags
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logs.id
  }
}

// ---------- The Function App ----------
resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: 'plan-records-mcp-${suffix}'
  location: location
  tags: tags
  kind: 'functionapp'
  sku: {
    name: 'FC1'
    tier: 'FlexConsumption'
  }
  properties: {
    reserved: true // Linux
  }
}

resource app 'Microsoft.Web/sites@2024-04-01' = {
  name: 'func-records-mcp-${suffix}'
  location: location
  tags: tags
  kind: 'functionapp,linux'
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      minTlsVersion: '1.2'
    }
    functionAppConfig: {
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${runtimeStorage.properties.primaryEndpoints.blob}${deploymentContainerName}'
          authentication: {
            type: 'SystemAssignedIdentity'
          }
        }
      }
      runtime: {
        name: 'node'
        version: '22'
      }
      scaleAndConcurrency: {
        instanceMemoryMB: 512
        maximumInstanceCount: 5 // plenty for one person, and a ceiling on cost
      }
    }
  }
  dependsOn: [
    deploymentContainer
  ]
}

// Every setting the app has. A deploy replaces the whole set, so a setting
// added anywhere else would be lost the next time this runs.
resource appSettings 'Microsoft.Web/sites/config@2024-04-01' = {
  parent: app
  name: 'appsettings'
  properties: {
    AzureWebJobsStorage__accountName: runtimeStorage.name
    APPLICATIONINSIGHTS_CONNECTION_STRING: insights.properties.ConnectionString
    COLLECTION_TABLES_URL: collectionStorage.properties.primaryEndpoints.table
    COLLECTION_BLOBS_URL: collectionStorage.properties.primaryEndpoints.blob
    MUSICBRAINZ_CONTACT: 'https://${site.properties.defaultHostname}' // MusicBrainz asks apps to say who they are
    COLLECTION_OWNER: collectionOwner
    WEBSITE_AUTH_PRM_DEFAULT_WITH_SCOPES: signInScope
  }
  dependsOn: [
    roles
  ]
}

// ---------- What the app's identity may do ----------
module roles 'mcp-roles.bicep' = {
  name: 'record-collector-mcp-roles'
  params: {
    principalId: app.identity.principalId
    collectionStorageName: collectionStorage.name
    runtimeStorageName: runtimeStorage.name
  }
}

output appName string = app.name
output serverUrl string = 'https://${app.properties.defaultHostName}/runtime/webhooks/mcp'
