// The scripts that set up the MCP server (07 to 09, and teardown), run against
// a fake `az` that records every call. A fake that forgets a case answers
// nothing, so each test lists what Azure would say.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const HOST = "func-records-mcp-abc.azurewebsites.net";
const URL = `https://${HOST}/runtime/webhooks/mcp`;
const SECRET = "s3cret-value";

// cases: [glob matched against the arguments, bash to run], first match wins.
function run(script, args, cases, { input = "", bins = {}, env: extra = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fakebin-"));
  const log = path.join(dir, "calls.log");
  const body = cases.map(([glob, bash]) => `  ${glob}) ${bash} ;;`).join("\n");
  const fake = (name, code) => fs.writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\necho "${name} $*" >> "${log}"\n${code}\n`, { mode: 0o755 });
  fake("az", `case "$*" in\n${body}\n  *) : ;;\nesac`);
  for (const [name, code] of Object.entries(bins)) fake(name, code);
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAKE_DIR: dir, ...extra };
  if (extra.PATH) env.PATH = `${dir}:${extra.PATH}`;
  delete env.NODE_TEST_CONTEXT; // so a test run inside a script reports normally
  const r = spawnSync("bash", [path.join(root, "scripts/azure", script), ...args], { env, encoding: "utf8", input });
  const file = (name) => (fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), "utf8") : "");
  return { status: r.status, out: r.stdout + r.stderr, calls: file("calls.log"), file };
}

const WRITES = /deployment group create|ad app (create|update|delete)|ad sp create|credential reset|secret set|appsettings set|config-zip|--method (PATCH|POST|PUT|patch|post|put)/;

// ---------- 07 ----------

const app07 = [
  ['"group show"*', "echo rg"],
  ['"functionapp list-flexconsumption-locations"*', "echo centralus"],
  ['"functionapp list "*', "echo func-records-mcp-abc"],
  ['*"appsettings list"*COLLECTION_OWNER*', "echo me@example.com"],
  ['*"appsettings list"*WEBSITE_AUTH_PRM*', `echo ${URL}/Collection.Read`],
];

test("07 --preview changes nothing", () => {
  const r = run("07-mcp-deploy.sh", ["--preview"], app07);
  assert.equal(r.status, 0, r.out);
  assert.match(r.calls, /deployment group what-if .*infra\/mcp\.bicep/);
  assert.doesNotMatch(r.calls, WRITES);
});

test("07 stops when the resource group is missing", () => {
  const r = run("07-mcp-deploy.sh", ["--apply"], [['"group show"*', "exit 3"]]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /02-bootstrap\.sh/);
  assert.doesNotMatch(r.calls, WRITES);
});

test("07 stops when the region has no Flex Consumption", () => {
  const r = run("07-mcp-deploy.sh", ["--apply"], [['"group show"*', "echo rg"], ['"functionapp list-flexconsumption-locations"*', "echo eastus"]]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /Flex Consumption/);
  assert.doesNotMatch(r.calls, WRITES);
});

test("07 --apply after 08 keeps the owner and scope settings", () => {
  const r = run("07-mcp-deploy.sh", ["--apply"], app07);
  assert.equal(r.status, 0, r.out);
  const create = r.calls.split("\n").find((l) => l.includes("deployment group create"));
  assert.match(create, /collectionOwner=me@example\.com/);
  assert.ok(create.includes(`signInScope=${URL}/Collection.Read`), create);
});

test("07 stops rather than wipe settings it can't read", () => {
  const r = run("07-mcp-deploy.sh", ["--apply"], [...app07.slice(0, 3), ['*"appsettings list"*', "exit 1"]]);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.calls, WRITES);
});

// ---------- 08 ----------

// A first run: the app exists, nothing is registered, the vault has no secret.
const fresh08 = [
  ['"functionapp list-flexconsumption-locations"*', "echo centralus"],
  ['"functionapp list "*defaultHostName*', `echo ${HOST}`],
  ['"functionapp list "*', "echo func-records-mcp-abc"],
  ['*"appsettings list"*', "echo"],
  ['"account show"*', "echo tenant-1"],
  ['"ad signed-in-user show"*', "echo owner-oid"],
  ['"keyvault list"*', "echo kv-records-abc"],
  ['"keyvault secret list"*', "echo 0"],
  ['"keyvault secret set"*', 'cat > "$FAKE_DIR/vault"'],
  ['"staticwebapp users list"*', "printf 'Me@Example.com\\nfriend@example.com\\n'"],
  ['"ad app list"*', ":"],
  ['"ad app create"*connector*', "echo api-id"],
  ['"ad app create"*Claude*', "echo claude-id"],
  ['"ad app credential reset"*', `echo ${SECRET}`],
  ['"ad sp list"*', ":"],
];
const with08 = (...overrides) => [...overrides, ...fresh08];

test("08 --preview changes nothing and lists what it would register", () => {
  const r = run("08-mcp-signin.sh", ["--preview"], fresh08);
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.calls, WRITES);
  assert.match(r.out, /Record Collector connector/);
  assert.match(r.out, /Record Collector: Claude/);
  assert.ok(r.out.includes(URL));
});

test("08 stops when 07 hasn't run", () => {
  const r = run("08-mcp-signin.sh", ["--apply"], [['"functionapp list "*', ":"]]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /07-mcp-deploy\.sh --apply/);
  assert.doesNotMatch(r.calls, WRITES);
});

test("08 --apply registers both apps and limits access to the owner and Claude", () => {
  const r = run("08-mcp-signin.sh", ["--apply"], fresh08, { input: "me@example.com\n" });
  assert.equal(r.status, 0, r.out);
  assert.match(r.calls, /ad app create .*Record Collector connector.*--requested-access-token-version 2/);
  assert.ok(r.calls.includes(`--identifier-uris ${URL}`));
  assert.match(r.calls, /ad app create .*--web-redirect-uris https:\/\/claude\.ai\/api\/mcp\/auth_callback/);
  const auth = r.calls.split("\n").find((l) => l.includes("deployment group create") && l.includes("mcp-auth.bicep"));
  assert.match(auth, /connectorClientId=api-id/);
  assert.match(auth, /claudeClientId=claude-id/);
  assert.match(auth, /ownerObjectId=owner-oid/);
  const settings = r.calls.split("\n").find((l) => l.includes("deployment group create") && l.includes("infra/mcp.bicep"));
  assert.match(settings, /collectionOwner=me@example\.com/);
  assert.ok(settings.includes(`signInScope=${URL}/Collection.Read`));
});

test("08 puts the secret in Key Vault and nowhere else", () => {
  const r = run("08-mcp-signin.sh", ["--apply"], fresh08, { input: "me@example.com\n" });
  assert.equal(r.file("vault"), SECRET);
  assert.ok(!r.calls.includes(SECRET), "secret in a command's arguments");
  assert.ok(!r.out.includes(SECRET), "secret in the output");
});

test("08 stops with advice when Microsoft refuses the server's address", () => {
  const refused = with08(['"ad app update"*--identifier-uris*', 'echo "Values of IdentifierUris property must use a verified domain" >&2; exit 1']);
  const r = run("08-mcp-signin.sh", ["--apply"], refused, { input: "me@example.com\n" });
  assert.notEqual(r.status, 0);
  assert.match(r.out, /must use a verified domain/);
  assert.match(r.out, /domain/);
  assert.doesNotMatch(r.calls, /deployment group create|credential reset|ad app create .*Claude/);
});

test("08 stops when the owner isn't one of the site's collectors", () => {
  const r = run("08-mcp-signin.sh", ["--apply"], fresh08, { input: "someone@else.com\n" });
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.calls, WRITES);
});

const registered = [
  ['"ad app list"*connector*', "echo api-id"],
  ['"ad app list"*Claude*', "echo claude-id"],
  ['"ad app show"*', "echo scope-id"],
  ['"ad sp list"*', "echo sp-id"],
  ['"keyvault secret list"*', "echo 1"],
  ['*"appsettings list"*COLLECTION_OWNER*', "echo me@example.com"],
];

test("08 run again makes no duplicates, keeps the secret and doesn't ask again", () => {
  const r = run("08-mcp-signin.sh", ["--apply"], with08(...registered));
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.calls, /ad app create|ad sp create|credential reset|secret set/);
  assert.match(r.calls, /collectionOwner=me@example\.com/);
});

test("08 run again changes the wording, not the permission, so Claude needn't reconnect", () => {
  const preview = run("08-mcp-signin.sh", ["--preview"], with08(...registered));
  assert.doesNotMatch(preview.calls, WRITES);
  const apply = run("08-mcp-signin.sh", ["--apply"], with08(...registered));
  const patch = JSON.parse(apply.calls.split("--body ")[1].split("\naz ")[0]);
  const [scope, ...more] = patch.api.oauth2PermissionScopes;
  assert.equal(more.length, 0);
  assert.equal(scope.value, "Collection.Read");
  assert.equal(scope.id, "5b0c3c0e-6a86-4d0b-9c39-2f1f0b6e7a51");
  for (const who of ["admin", "user"]) {
    assert.match(scope[`${who}ConsentDescription`], /add/);
    assert.match(scope[`${who}ConsentDescription`], /can't delete/);
    assert.doesNotMatch(scope[`${who}ConsentDescription`], /can't change anything/);
    for (const text of [scope[`${who}ConsentDisplayName`], scope[`${who}ConsentDescription`]]) assert.ok(preview.out.includes(text), text);
  }
});

test("08 makes a new secret when Claude's registration is new, even if the vault has an old one", () => {
  const r = run("08-mcp-signin.sh", ["--apply"], with08(['"keyvault secret list"*', "echo 1"]), { input: "me@example.com\n" });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.file("vault"), SECRET);
});

test("08 picks up where a run that stopped early left off", () => {
  // The server's registration was made, but not its permission.
  const r = run("08-mcp-signin.sh", ["--apply"], with08(['"ad app list"*connector*', "echo api-id"]), { input: "me@example.com\n" });
  assert.equal(r.status, 0, r.out);
  const patches = r.calls.split("--method PATCH").slice(1);
  assert.equal(patches.length, 2);
  assert.match(patches[0], /"preAuthorizedApplications": \[\]/);
  assert.match(patches[1], /"preAuthorizedApplications": \[\{"appId": "claude-id"/);
});

test("08 stops if two registrations share a name", () => {
  const r = run("08-mcp-signin.sh", ["--apply"], with08(['"ad app list"*', "printf 'a\\nb\\n'"]), { input: "me@example.com\n" });
  assert.notEqual(r.status, 0);
  assert.match(r.out, /more than one/i);
  assert.doesNotMatch(r.calls, WRITES);
});

test("08 --rotate replaces only the secret", () => {
  const r = run("08-mcp-signin.sh", ["--rotate"], with08(...registered));
  assert.equal(r.status, 0, r.out);
  assert.equal(r.file("vault"), SECRET);
  assert.doesNotMatch(r.calls, /deployment group create|ad app create|ad app update/);
  assert.match(r.out, /remove the connector/i);
});

test("08 --rotate stops when nothing is registered yet", () => {
  const r = run("08-mcp-signin.sh", ["--rotate"], fresh08);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.calls, WRITES);
});

// ---------- 09 ----------

const GOOD = { platform: { enabled: true }, globalValidation: { requireAuthentication: true, unauthenticatedClientAction: "Return401" }, identityProviders: { azureActiveDirectory: { enabled: true, validation: { defaultAuthorizationPolicy: { allowedApplications: ["claude-id"], allowedPrincipals: { identities: ["owner-oid"] } } } } } };
const bins09 = { npm: ":", curl: "echo 401" };

function publish(auth, { owner = "me@example.com", scope = `${URL}/Collection.Read`, bins = bins09, zip = 'while [ "$1" != "--src" ]; do shift; done; cp "$2" "$FAKE_DIR/package.zip"', env = {} } = {}) {
  return run("09-mcp-publish.sh", [], [
    ['"functionapp list "*defaultHostName*', `echo ${HOST}`],
    ['"functionapp list "*', "echo func-records-mcp-abc"],
    ['"account show"*', "echo sub-1"],
    ['*"appsettings list"*COLLECTION_OWNER*', `echo "${owner}"`],
    ['*"appsettings list"*WEBSITE_AUTH_PRM*', `echo "${scope}"`],
    ['"rest "*authsettingsV2*', `echo '${JSON.stringify({ properties: auth })}'`],
    ['*config-zip*', zip],
  ], { bins, env });
}
const change = (fn) => { const a = structuredClone(GOOD); fn(a); return a; };

const refusals = {
  "sign-in is off": change((a) => { a.platform.enabled = false; }),
  "sign-in was never set up": {},
  "signed-out callers are let through": change((a) => { a.globalValidation.requireAuthentication = false; }),
  "signed-out callers aren't answered 401": change((a) => { a.globalValidation.unauthenticatedClientAction = "AllowAnonymous"; }),
  "a path skips sign-in": change((a) => { a.globalValidation.excludedPaths = ["/runtime"]; }),
  "no person is named": change((a) => { a.identityProviders.azureActiveDirectory.validation.defaultAuthorizationPolicy.allowedPrincipals = {}; }),
  "two people are named": change((a) => { a.identityProviders.azureActiveDirectory.validation.defaultAuthorizationPolicy.allowedPrincipals.identities.push("x"); }),
  "a group is allowed": change((a) => { a.identityProviders.azureActiveDirectory.validation.defaultAuthorizationPolicy.allowedPrincipals.groups = ["g"]; }),
  "no client is named": change((a) => { a.identityProviders.azureActiveDirectory.validation.defaultAuthorizationPolicy.allowedApplications = []; }),
  "another provider is on": change((a) => { a.identityProviders.gitHub = { enabled: true, registration: { clientId: "x" } }; }),
};
for (const [why, auth] of Object.entries(refusals)) {
  test(`09 publishes nothing when ${why}`, () => {
    const r = publish(auth);
    assert.notEqual(r.status, 0);
    assert.match(r.out, /08-mcp-signin\.sh --apply/);
    assert.doesNotMatch(r.calls, WRITES);
  });
}

test("09 publishes nothing when the owner or scope setting is missing", () => {
  for (const r of [publish(GOOD, { owner: "" }), publish(GOOD, { scope: "" })]) {
    assert.notEqual(r.status, 0);
    assert.match(r.out, /08-mcp-signin\.sh --apply/);
    assert.doesNotMatch(r.calls, WRITES);
  }
});

test("09 publishes the server, without local settings, once sign-in is right", () => {
  const r = publish(GOOD);
  assert.equal(r.status, 0, r.out);
  assert.match(r.calls, /config-zip/);
  const files = r.file("package.zip");
  assert.match(files, /host\.json/);
  assert.match(files, /src\/functions\/tools\.js/);
  assert.doesNotMatch(files, /local\.settings/);
  assert.ok(r.out.includes(URL));
});

// A Mac's temp folder is reached through a symlink, and npm 11 refuses to
// install into a --prefix like that ("Missing: app@ from lock file").
test("09 packages the server when the temp folder is behind a symlink, as on a Mac", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "symlinked-"));
  fs.mkdirSync(path.join(dir, "real"));
  fs.symlinkSync(path.join(dir, "real"), path.join(dir, "link"));
  const npm = `while [ $# -gt 0 ]; do
  if [ "$1" = "--prefix" ] && [ "$(cd "$2" && pwd -L)" != "$(cd "$2" && pwd -P)" ]; then echo "npm error Missing: app@ from lock file" >&2; exit 1; fi
  shift
done`;
  const r = publish(GOOD, { bins: { ...bins09, npm }, env: { TMPDIR: path.join(dir, "link") } });
  assert.equal(r.status, 0, r.out);
  assert.match(r.calls, /config-zip/);
});

test("09 asks for Node, not for sign-in to be redone, when Node isn't installed", () => {
  const r = publish(GOOD, { env: { PATH: "/usr/bin:/bin" } });
  assert.notEqual(r.status, 0);
  assert.match(r.out, /needs Node/);
  assert.doesNotMatch(r.out, /08-mcp-signin/);
  assert.doesNotMatch(r.calls, WRITES);
});

test("09 packages everything the server needs to run on its own", () => {
  const r = publish(GOOD, { zip: 'while [ "$1" != "--src" ]; do shift; done; unzip -q "$2" -d "$FAKE_DIR/unpacked"; echo "$FAKE_DIR" > "$FAKE_DIR/where"' });
  assert.equal(r.status, 0, r.out);
  const app = path.join(r.file("where").trim(), "unpacked");
  fs.symlinkSync(path.join(root, "mcp/node_modules"), path.join(app, "node_modules"));
  const load = spawnSync(process.execPath, ["-e", 'require("./src/functions/tools.js"); console.log(Object.keys(require("./src/lib/shared.js")).join()); console.log(Object.keys(require.cache).filter((f) => !f.includes("node_modules")).join("\\n"))'], { cwd: app, encoding: "utf8" });
  assert.equal(load.status, 0, load.stderr);
  const names = load.stdout.split("\n")[0].split(",");
  for (const n of ["findMatches", "searchRecords", "groupByArtist", "clean", "lookupAlbum", "searchStoreCovers", "fetchCoverImage", "coverBlobName"]) assert.ok(names.includes(n), n);
  assert.ok(!load.stdout.includes(root), "loads nothing from the repo");
});

test("09 raises the alarm if the published server answers without sign-in", () => {
  for (const code of [200, 400, 404, 406]) {
    const r = publish(GOOD, { bins: { ...bins09, curl: `echo ${code}` } });
    assert.notEqual(r.status, 0);
    assert.match(r.out, /functionapp stop/, String(code));
  }
});

test("09 asks for a retry, not a shutdown, when the server isn't up yet", () => {
  const r = publish(GOOD, { bins: { ...bins09, curl: "echo 503" } });
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.out, /functionapp stop/);
});

test("09 carries on when only Azure's own health check is turned away by sign-in", () => {
  const r = publish(GOOD, { zip: 'echo "ERROR: Deployment was successful but the app appears to be unhealthy." >&2; exit 1' });
  assert.equal(r.status, 0, r.out);
  assert.match(r.calls, /^curl /m);
});

test("09 stops when publishing really fails", () => {
  const r = publish(GOOD, { zip: 'echo "ERROR: Zip deployment failed." >&2; exit 1' });
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.calls, /^curl /m);
});

// ---------- 99 ----------

const group = ['"group exists"*', "echo true"];

test("99 removes both registrations, which live outside the resource group", () => {
  const r = run("99-teardown.sh", [], [group, ...registered], { input: "rg-record-collector\n" });
  assert.equal(r.status, 0, r.out);
  assert.match(r.calls, /ad app delete --id api-id/);
  assert.match(r.calls, /ad app delete --id claude-id/);
});

test("99 deletes nothing unless confirmed, and copes with no registrations", () => {
  assert.doesNotMatch(run("99-teardown.sh", [], registered, { input: "no\n" }).calls, /delete/);
  const r = run("99-teardown.sh", [], [group], { input: "rg-record-collector\n" });
  assert.equal(r.status, 0, r.out);
  assert.match(r.calls, /group delete/);
  assert.doesNotMatch(r.calls, /ad app delete/);
});

test("99 deletes nothing if the registrations can't be told apart", () => {
  const r = run("99-teardown.sh", [], [group, ['"ad app list"*', "printf 'a\\nb\\n'"]], { input: "rg-record-collector\n" });
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.calls, /delete/);
});

test("99 can finish the job when the resource group is already gone", () => {
  const r = run("99-teardown.sh", [], [['"group exists"*', "echo false"], ...registered], { input: "rg-record-collector\n" });
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.calls, /group delete/);
  assert.match(r.calls, /ad app delete --id claude-id/);
});

const customRoles = [
  // Azure leaves these roles' names out here, so only the ids can be relied on.
  ['"role assignment list"*', "printf '/s/roleDefinitions/role-1\\t/a/1\\n/s/roleDefinitions/someone-elses\\t/a/x\\n/s/roleDefinitions/role-3\\t/a/2\\n'"],
  ['"role definition list"*', "printf 'role-1\\nrole-2\\nrole-3\\n'"],
];

test("99 removes the custom roles, uses first, while the resource group still exists", () => {
  const r = run("99-teardown.sh", [], [group, ...customRoles], { input: "rg-record-collector\n" });
  assert.equal(r.status, 0, r.out);
  const steps = r.calls.split("\n").filter((l) => /delete/.test(l)).map((l) => l.replace(/^az /, ""));
  assert.match(steps[0], /^role assignment delete --ids \/a\/1 \/a\/2$/);
  assert.deepEqual(steps.slice(1, 4).map((l) => l.match(/^role definition delete --name (\S+) --resource-group rg-record-collector/)[1]), ["role-1", "role-2", "role-3"]);
  assert.match(steps[4], /^group delete/);
  assert.match(r.calls, /role definition list .*Record Collector: /);
  assert.doesNotMatch(r.calls, /roleDefinitionName/);
});

test("99 copes when there are no custom roles, and deletes nothing if it can't look", () => {
  const none = run("99-teardown.sh", [], [group], { input: "rg-record-collector\n" });
  assert.equal(none.status, 0, none.out);
  assert.doesNotMatch(none.calls, /role \w+ delete/);
  const blind = run("99-teardown.sh", [], [group, ['"role "*', "exit 1"]], { input: "rg-record-collector\n" });
  assert.notEqual(blind.status, 0);
  assert.doesNotMatch(blind.calls, /delete/);
});

test("99 keeps the resource group when a custom role can't be removed yet, so it can be run again", () => {
  const r = run("99-teardown.sh", [], [group, ['"role definition delete"*', "exit 1"], ...customRoles], { input: "rg-record-collector\n" });
  assert.notEqual(r.status, 0);
  assert.match(r.out, /run this again/);
  assert.doesNotMatch(r.calls, /group delete/);
});
