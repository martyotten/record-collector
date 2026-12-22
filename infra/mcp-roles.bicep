// What the MCP server's identity may do. A file of its own because the names
// below include the identity's id: if the app is ever deleted and rebuilt it
// gets a new identity, and Azure won't move an old assignment to it.

targetScope = 'resourceGroup'

@description('The Function App\'s managed identity.')
param principalId string

param collectionStorageName string
param runtimeStorageName string

resource collectionStorage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: collectionStorageName
}

resource collectionTables 'Microsoft.Storage/storageAccounts/tableServices@2023-05-01' existing = {
  parent: collectionStorage
  name: 'default'
}

resource recordsTable 'Microsoft.Storage/storageAccounts/tableServices/tables@2023-05-01' existing = {
  parent: collectionTables
  name: 'records'
}

resource wishlistTable 'Microsoft.Storage/storageAccounts/tableServices/tables@2023-05-01' existing = {
  parent: collectionTables
  name: 'wishlist'
}

resource runtimeStorage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: runtimeStorageName
}

var tableDataReader = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '76199698-9eea-4c19-bc75-cec21354c6b6')
var blobDataOwner = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b')

resource readRecords 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: recordsTable
  name: guid(recordsTable.id, principalId, tableDataReader)
  properties: {
    roleDefinitionId: tableDataReader
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}

resource readWishlist 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: wishlistTable
  name: guid(wishlistTable.id, principalId, tableDataReader)
  properties: {
    roleDefinitionId: tableDataReader
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}

// Write access, but only to the app's own storage account.
resource runtimeAccess 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: runtimeStorage
  name: guid(runtimeStorage.id, principalId, blobDataOwner)
  properties: {
    roleDefinitionId: blobDataOwner
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}
