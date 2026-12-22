// The tools Claude can call. App Service Authentication checks who is calling
// before any of this runs (infra/mcp-auth.bicep), which is why host.json turns
// off the MCP extension's own key.
"use strict";

const { app } = require("@azure/functions");

app.mcpTool("connectionCheck", {
  toolName: "connection_check",
  description: "Checks that Claude can connect to Record Collector. Use it when asked to test the connection. It returns no records.",
  toolProperties: [],
  handler: async () => "Connected",
});
