// Checks on the templates for the MCP server: what it may read, and who may
// call it. The scripts run Azure's own validation; these catch a rule being
// loosened by accident.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", "infra", f), "utf8").replace(/^\s*\/\/.*$/gm, "");

const ROLES = {
  "76199698-9eea-4c19-bc75-cec21354c6b6": "Storage Table Data Reader",
  "b7e6dc6d-f1e8-4753-8033-0f4f37a45b1c": "Storage Blob Data Owner",
};

test("the server's identity can only read the two collection tables", () => {
  assert.doesNotMatch(read("mcp.bicep"), /roleAssignments@/);
  const bicep = read("mcp-roles.bicep");
  const assignments = [...bicep.matchAll(/roleAssignments@[^{]*\{([\s\S]*?)\n\}/g)].map(([, body]) => ({
    scope: body.match(/scope: (\w+)/)[1],
    role: body.match(/roleDefinitionId: (\w+)/)[1],
  }));
  const roleNames = Object.fromEntries([...bicep.matchAll(/var (\w+) = subscriptionResourceId\('Microsoft\.Authorization\/roleDefinitions', '([^']+)'\)/g)].map(([, name, id]) => [name, ROLES[id]]));
  assert.deepEqual(
    assignments.map((a) => `${a.scope}: ${roleNames[a.role]}`).sort(),
    ["recordsTable: Storage Table Data Reader", "runtimeStorage: Storage Blob Data Owner", "wishlistTable: Storage Table Data Reader"],
  );
});

test("a rebuilt app gets new role assignments, because its identity is new", () => {
  const bicep = read("mcp-roles.bicep");
  const names = [...bicep.matchAll(/name: guid\(([^)]*)\)/g)].map((m) => m[1]);
  assert.equal(names.length, 3);
  for (const n of names) assert.match(n, /principalId/);
});

test("the server holds no storage key and its logs are capped", () => {
  const bicep = read("mcp.bicep");
  assert.doesNotMatch(bicep, /listKeys|AccountKey|vaults/);
  assert.match(bicep, /allowSharedKeyAccess: false/);
  assert.match(bicep, /dailyQuotaGb: json\('0\.1'\)/);
});

test("the settings the sign-in script fills in are declared, so a redeploy can carry them", () => {
  const bicep = read("mcp.bicep");
  assert.match(bicep, /COLLECTION_OWNER: collectionOwner/);
  assert.match(bicep, /WEBSITE_AUTH_PRM_DEFAULT_WITH_SCOPES: signInScope/);
});

test("signed-out callers get 401, and only one person using one client gets in", () => {
  const bicep = read("mcp-auth.bicep");
  assert.match(bicep, /requireAuthentication: true/);
  assert.match(bicep, /unauthenticatedClientAction: 'Return401'/);
  assert.match(bicep, /allowedApplications: \[\s*claudeClientId\s*\]/);
  assert.match(bicep, /identities: \[\s*ownerObjectId\s*\]/);
  assert.doesNotMatch(bicep, /excludedPaths/);
});
