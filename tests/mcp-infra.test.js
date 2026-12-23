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
  "b7e6dc6d-f1e8-4753-8033-0f276bb0955b": "Storage Blob Data Owner",
};

// Every `resource x 'Type@version' = { ... }` in a file.
const resources = (bicep, type) => [...bicep.matchAll(new RegExp(`resource (\\w+) '[^']*/${type}@[^']*' = \\{([\\s\\S]*?)\\n\\}`, "g"))].map(([, name, body]) => ({ name, body }));

const TABLES = "Microsoft.Storage/storageAccounts/tableServices/tables/entities/";
const BLOBS = "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/";

test("the custom roles allow adding and editing, one removal and adding covers, and nothing else", () => {
  const roles = Object.fromEntries(resources(read("mcp-roles.bicep"), "roleDefinitions").map(({ body }) => {
    for (const none of ["actions", "notActions", "notDataActions"]) assert.match(body, new RegExp(`\\n\\s+${none}: \\[\\]`), none);
    assert.match(body, /assignableScopes: \[\s*resourceGroup\(\)\.id\s*\]/);
    assert.match(body, /type: 'CustomRole'/);
    const [, list] = body.match(/dataActions: \[([^\]]*)\]/);
    return [body.match(/roleName: '([^']+)'/)[1], [...list.matchAll(/'([^']+)'/g)].map((m) => m[1])];
  }));
  assert.deepEqual(roles, {
    "Record Collector: add and edit": [`${TABLES}add/action`, `${TABLES}update/action`],
    "Record Collector: take off the wish list": [`${TABLES}delete`],
    "Record Collector: add covers": [`${BLOBS}read`, `${BLOBS}add/action`],
  });
});

test("the server's identity has these roles on these things, so it can't delete records or covers", () => {
  assert.doesNotMatch(read("mcp.bicep"), /roleAssignments@/);
  const bicep = read("mcp-roles.bicep");
  const names = Object.fromEntries([...bicep.matchAll(/var (\w+) = subscriptionResourceId\('Microsoft\.Authorization\/roleDefinitions', (?:'([^']+)'|(\w+)\.name)\)/g)]
    .map(([, name, builtIn, custom]) => [name, builtIn ? ROLES[builtIn] : custom]));
  assert.deepEqual(
    resources(bicep, "roleAssignments").map(({ body }) => `${body.match(/scope: (\w+)/)[1]}: ${names[body.match(/roleDefinitionId: (\w+)/)[1]]}`).sort(),
    [
      "coversContainer: addCoversRole",
      "recordsTable: Storage Table Data Reader",
      "recordsTable: addAndEditRole",
      "runtimeStorage: Storage Blob Data Owner",
      "wishlistTable: Storage Table Data Reader",
      "wishlistTable: addAndEditRole",
      "wishlistTable: takeOffRole",
    ],
  );
});

test("a rebuilt app gets new role assignments, because its identity is new", () => {
  const bicep = read("mcp-roles.bicep");
  const assignments = resources(bicep, "roleAssignments");
  assert.equal(assignments.length, 7);
  for (const { body } of assignments) assert.match(body, /name: guid\([^)]*principalId[^)]*\)/);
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

test("the server is told where covers are and how to introduce itself to MusicBrainz", () => {
  const bicep = read("mcp.bicep");
  assert.match(bicep, /COLLECTION_BLOBS_URL: collectionStorage\.properties\.primaryEndpoints\.blob/);
  assert.match(bicep, /MUSICBRAINZ_CONTACT: 'https:\/\/\$\{site\.properties\.defaultHostname\}'/);
  assert.match(bicep, /resource site 'Microsoft\.Web\/staticSites@[^']*' existing = \{\s*name: 'swa-record-collector'/);
});

test("signed-out callers get 401, and only one person using one client gets in", () => {
  const bicep = read("mcp-auth.bicep");
  assert.match(bicep, /requireAuthentication: true/);
  assert.match(bicep, /unauthenticatedClientAction: 'Return401'/);
  assert.match(bicep, /allowedApplications: \[\s*claudeClientId\s*\]/);
  assert.match(bicep, /identities: \[\s*ownerObjectId\s*\]/);
  assert.doesNotMatch(bicep, /excludedPaths/);
});
