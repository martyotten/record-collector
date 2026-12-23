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

resource collectionBlobs 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' existing = {
  parent: collectionStorage
  name: 'default'
}

resource coversContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' existing = {
  parent: collectionBlobs
  name: 'covers'
}

resource runtimeStorage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: runtimeStorageName
}

var tableDataReader = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '76199698-9eea-4c19-bc75-cec21354c6b6')
var blobDataOwner = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b')

// ---------- Custom roles ----------
// Azure's own "contributor" roles can also delete records, so these three allow
// only what the connector does. They can be used only inside this resource
// group. They belong to the directory, so 99-teardown.sh removes them.

resource addAndEditRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(resourceGroup().id, 'addAndEditRole')
  properties: {
    roleName: 'Record Collector: add and edit'
    description: 'Add and change rows in a table, but not delete them.'
    type: 'CustomRole'
    permissions: [
      {
        actions: []
        notActions: []
        dataActions: [
          'Microsoft.Storage/storageAccounts/tableServices/tables/entities/add/action'
          'Microsoft.Storage/storageAccounts/tableServices/tables/entities/update/action'
        ]
        notDataActions: []
      }
    ]
    assignableScopes: [
      resourceGroup().id
    ]
  }
}

resource takeOffRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(resourceGroup().id, 'takeOffRole')
  properties: {
    roleName: 'Record Collector: take off the wish list'
    description: 'Delete rows in a table. Only ever given on the wish list.'
    type: 'CustomRole'
    permissions: [
      {
        actions: []
        notActions: []
        dataActions: [
          'Microsoft.Storage/storageAccounts/tableServices/tables/entities/delete'
        ]
        notDataActions: []
      }
    ]
    assignableScopes: [
      resourceGroup().id
    ]
  }
}

resource addCoversRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(resourceGroup().id, 'addCoversRole')
  properties: {
    roleName: 'Record Collector: add covers'
    description: 'Read cover files and add new ones, but not replace or delete them.'
    type: 'CustomRole'
    permissions: [
      {
        actions: []
        notActions: []
        dataActions: [
          'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read'
          'Microsoft.Storage/storageAccounts/blobServices/containers/blobs/add/action'
        ]
        notDataActions: []
      }
    ]
    assignableScopes: [
      resourceGroup().id
    ]
  }
}

var addAndEdit = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', addAndEditRole.name)
var takeOff = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', takeOffRole.name)
var addCovers = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', addCoversRole.name)

// ---------- Who may do what ----------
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

resource editRecords 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: recordsTable
  name: guid(recordsTable.id, principalId, addAndEdit)
  properties: {
    roleDefinitionId: addAndEdit
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}

resource editWishlist 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: wishlistTable
  name: guid(wishlistTable.id, principalId, addAndEdit)
  properties: {
    roleDefinitionId: addAndEdit
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}

resource takeOffWishlist 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: wishlistTable
  name: guid(wishlistTable.id, principalId, takeOff)
  properties: {
    roleDefinitionId: takeOff
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}

resource saveCovers 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: coversContainer
  name: guid(coversContainer.id, principalId, addCovers)
  properties: {
    roleDefinitionId: addCovers
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}

// Full access, but only to the app's own storage account.
resource runtimeAccess 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: runtimeStorage
  name: guid(runtimeStorage.id, principalId, blobDataOwner)
  properties: {
    roleDefinitionId: blobDataOwner
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}
