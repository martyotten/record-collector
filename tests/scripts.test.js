// The Azure scripts must stop, and change nothing, when a lookup fails.
// Fake `az` and `gh` commands on PATH record what was called.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");

function fakeBin({ azScript }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fakebin-"));
  const log = path.join(dir, "calls.log");
  fs.writeFileSync(path.join(dir, "az"), `#!/usr/bin/env bash\necho "az $*" >> "${log}"\n${azScript}\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "gh"), `#!/usr/bin/env bash\necho "gh $*" >> "${log}"\ncat >/dev/null\n`, { mode: 0o755 });
  return { dir, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "") };
}

function run(script, bin) {
  return spawnSync("bash", [path.join(root, "scripts/azure", script)], {
    env: { ...process.env, PATH: `${bin.dir}:${process.env.PATH}` },
    encoding: "utf8",
    input: "",
  });
}

const missingSite = 'echo "ERROR: (ResourceNotFound) not found" >&2; exit 3';

test("04 stops before touching GitHub when the site doesn't exist", () => {
  const bin = fakeBin({ azScript: missingSite });
  const r = run("04-connect-github.sh", bin);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(bin.calls(), /^gh /m);
  assert.match(r.stderr, /03-deploy\.sh --apply/);
});

test("04 stops when Azure returns an empty token", () => {
  const bin = fakeBin({ azScript: 'case "$*" in *"staticwebapp show"*) echo site.azurestaticapps.net;; *) echo "";; esac' });
  const r = run("04-connect-github.sh", bin);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(bin.calls(), /^gh /m);
});

test("04 saves the token when the site exists", () => {
  const bin = fakeBin({ azScript: 'case "$*" in *"secrets list"*) echo tok123;; *) echo site.azurestaticapps.net;; esac' });
  const r = run("04-connect-github.sh", bin);
  assert.equal(r.status, 0, r.stderr);
  assert.match(bin.calls(), /^gh secret set AZURE_STATIC_WEB_APPS_API_TOKEN/m);
});

test("05 stops before changing settings when the site doesn't exist", () => {
  const bin = fakeBin({ azScript: missingSite });
  const r = run("05-app-settings.sh", bin);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(bin.calls(), /appsettings set|secret set/);
});

test("06 stops before inviting when the site doesn't exist", () => {
  const bin = fakeBin({ azScript: missingSite });
  const r = run("06-invite-collector.sh", bin);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(bin.calls(), /users invite/);
});
