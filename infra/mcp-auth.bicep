// Sign-in for the MCP server: who may call it. Azure checks this before any of
// our code runs (App Service Authentication). Deployed by
// scripts/azure/08-mcp-signin.sh, which creates the two Entra registrations.

targetScope = 'resourceGroup'

@description('The Function App from mcp.bicep.')
param appName string

@description('Client id of the "Record Collector connector" registration, which stands for this server.')
param connectorClientId string

@description('Client id of the "Record Collector: Claude" registration: the only application that may call.')
param claudeClientId string

@description('Object id of the owner\'s Microsoft account: the only person who may call.')
param ownerObjectId string

@description('The address Claude connects to.')
param serverUrl string

resource app 'Microsoft.Web/sites@2024-04-01' existing = {
  name: appName
}

resource signIn 'Microsoft.Web/sites/config@2024-04-01' = {
  parent: app
  name: 'authsettingsV2'
  properties: {
    platform: {
      enabled: true
    }
    globalValidation: {
      requireAuthentication: true
      unauthenticatedClientAction: 'Return401'
    }
    httpSettings: {
      requireHttps: true
    }
    identityProviders: {
      azureActiveDirectory: {
        enabled: true
        registration: {
          clientId: connectorClientId
          openIdIssuer: '${environment().authentication.loginEndpoint}${subscription().tenantId}/v2.0'
        }
        validation: {
          allowedAudiences: [
            connectorClientId
            serverUrl
          ]
          // A caller must match both lists.
          defaultAuthorizationPolicy: {
            allowedApplications: [
              claudeClientId
            ]
            allowedPrincipals: {
              identities: [
                ownerObjectId
              ]
            }
          }
        }
      }
    }
    login: {
      tokenStore: {
        enabled: false
      }
    }
  }
}
