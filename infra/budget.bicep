// A monthly cost budget on the whole subscription, with email alerts.
//
// Budgets are free. This one is $5 a month: the Static Web App is free and
// storage plus Key Vault cost cents, so it emails you if actual spend passes
// $2.50 (50%), which would mean something unplanned is costing money, and
// again if Azure forecasts the month will go over $5. A budget only warns; it
// never stops anything. Budgets cover the whole subscription, so this one also
// sees anything else billed there (Headwaters, for example).
//
// Claude usage is billed by Anthropic, not Azure: set a spend limit in the
// Claude Console (Settings > Limits).

targetScope = 'subscription'

@description('Name of the budget, shown in Cost Management.')
param budgetName string = 'record-collector-monthly'

@description('Monthly budget in your billing currency.')
@minValue(1)
param amount int = 5

@description('Where the alerts go.')
param contactEmail string

@description('First day of the current month; budgets must start on the first of a month.')
param startDate string = '${utcNow('yyyy-MM')}-01'

resource budget 'Microsoft.Consumption/budgets@2023-11-01' = {
  name: budgetName
  properties: {
    category: 'Cost'
    amount: amount
    timeGrain: 'Monthly'
    timePeriod: {
      startDate: startDate
    }
    notifications: {
      overHalf: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 50
        thresholdType: 'Actual'
        contactEmails: [
          contactEmail
        ]
      }
      forecastOverBudget: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 100
        thresholdType: 'Forecasted'
        contactEmails: [
          contactEmail
        ]
      }
    }
  }
}
