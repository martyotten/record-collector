// The MCP server that Claude connects to (mcp/). Registrations go through the
// real @azure/functions, which rejects malformed tools, and are recorded.
// Needs: npm ci --prefix mcp
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const mcp = path.join(__dirname, "..", "mcp");

function registeredTools() {
  const tools = [];
  const loaded = [];
  const realLoad = Module._load;
  const { app } = require(path.join(mcp, "node_modules/@azure/functions"));
  const mcpTool = (name, options) => {
    app.mcpTool(name, options);
    tools.push({ name, ...options });
  };
  Module._load = function (request, ...rest) {
    loaded.push(request);
    if (request === "@azure/functions") return { app: { mcpTool } };
    return realLoad.call(this, request, ...rest);
  };
  try {
    const dir = path.join(mcp, "src/functions");
    for (const f of fs.readdirSync(dir)) {
      const file = path.join(dir, f);
      delete require.cache[file];
      require(file);
    }
  } finally {
    Module._load = realLoad;
  }
  return { tools, loaded };
}

test("stage 1 has one tool, which says Connected", async () => {
  const { tools } = registeredTools();
  assert.deepEqual(tools.map((t) => t.toolName), ["connection_check"]);
  assert.match(tools[0].description, /connect/i);
  assert.equal(await tools[0].handler({}, {}), "Connected");
});

test("stage 1 has no way to reach storage", () => {
  const { loaded } = registeredTools();
  assert.deepEqual(loaded.filter((r) => /storage|data-tables|identity|store/.test(r)), []);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(mcp, "package.json"), "utf8")).dependencies), ["@azure/functions"]);
});

test("the server leaves sign-in to App Service, so the MCP key check is off", () => {
  const host = JSON.parse(fs.readFileSync(path.join(mcp, "host.json"), "utf8"));
  assert.equal(host.extensions.mcp.system.webhookAuthorizationLevel, "Anonymous");
});
