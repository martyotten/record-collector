// Loads the MCP server (mcp/src) with a fake Azure and a fake internet, for
// mcp.test.js and mcp-changes.test.js. Registrations go through the real
// @azure/functions, which rejects malformed tools, and are recorded.
// Needs: npm ci --prefix mcp
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { coverBlobName } = require("../api/src/lib/cover-name.js");

const mcp = path.join(__dirname, "..", "mcp");
const OWNER = "me@example.com";
const TABLES_URL = "https://strecords.table.core.windows.net/";
const BLOBS_URL = "https://strecords.blob.core.windows.net/";
const SELECT = { PartitionKey: "partitionKey", RowKey: "rowKey" }; // Azure wants capitals, the SDK answers without

let made = 0;
const row = (list, artist, album, more = {}, owner = OWNER) => ({ list, partitionKey: owner, rowKey: `id-${++made}`, artist, album, ...more });

const azureError = (statusCode, code = "Refused") => Object.assign(new Error(`${code} ${TABLES_URL}`), { name: "RestError", statusCode, code });
const lostConnection = () => Object.assign(new Error(`socket hang up ${TABLES_URL}`), { name: "RestError", code: "ECONNRESET" });

// rows:   what the tables hold. `list` is the table's name.
// covers: { "id": "bytes" } of the owner's saved covers.
// fail:   { operation: error }, for list, get, create, update, delete, upload, download.
// before: { operation: function }, run just before one, as if by someone else.
// web:    fetch(url, options) for MusicBrainz and the cover sites.
// Returns the tools, call() to run one as Claude would, and everything the
// fakes saw: logs, queries, writes, clients, and the rows and covers themselves.
function server({ rows = [], covers = {}, owner = OWNER, fail = {}, before = {}, web } = {}) {
  const tools = [];
  const logs = [];
  const queries = [];
  const writes = [];
  const clients = [];
  const fetched = [];
  let version = 0;
  const table = rows.map((r) => ({ ...r, etag: `v${++version}` }));
  const blobs = new Map(Object.entries(covers).map(([id, bytes]) => [coverBlobName(owner ?? "", id), Buffer.from(bytes)]));

  const step = (operation) => {
    before[operation]?.(table);
    if (fail[operation]) throw fail[operation];
  };

  class TableClient {
    constructor(url, name, credential, options) {
      Object.assign(this, { url, name, credential, options });
      clients.push(this);
    }
    find(partitionKey, rowKey) {
      return table.find((r) => r.list === this.name && r.partitionKey === partitionKey && r.rowKey === rowKey);
    }
    async *listEntities({ queryOptions }) {
      queries.push({ url: this.url, table: this.name, credential: this.credential, ...queryOptions });
      step("list");
      const wanted = /^PartitionKey eq '(.*)'$/.exec(queryOptions.filter)[1].replace(/''/g, "'");
      const names = queryOptions.select.map((n) => SELECT[n] ?? n);
      for (const r of table) if (r.list === this.name && r.partitionKey === wanted) yield Object.fromEntries(names.filter((n) => n in r).map((n) => [n, r[n]]));
    }
    async getEntity(partitionKey, rowKey) {
      step("get");
      const found = this.find(partitionKey, rowKey);
      if (!found) throw azureError(404, "ResourceNotFound");
      const { list, ...entity } = found;
      return entity;
    }
    async createEntity(entity) {
      writes.push({ operation: "create", table: this.name, entity, client: this });
      step("create");
      if (this.find(entity.partitionKey, entity.rowKey)) throw azureError(409, "EntityAlreadyExists");
      table.push({ list: this.name, ...entity, etag: `v${++version}` });
    }
    async updateEntity(entity, mode, { etag } = {}) {
      writes.push({ operation: "update", table: this.name, entity, mode, etag, client: this });
      step("update");
      const found = this.find(entity.partitionKey, entity.rowKey);
      if (!found) throw azureError(404, "ResourceNotFound");
      if (etag !== found.etag) throw azureError(412, "UpdateConditionNotSatisfied");
      Object.assign(found, entity, { etag: `v${++version}` });
    }
    async deleteEntity(partitionKey, rowKey, { etag } = {}) {
      writes.push({ operation: "delete", table: this.name, rowKey, etag, client: this });
      step("delete");
      const found = this.find(partitionKey, rowKey);
      if (!found) throw azureError(404, "ResourceNotFound");
      if (etag !== found.etag) throw azureError(412, "UpdateConditionNotSatisfied");
      table.splice(table.indexOf(found), 1);
    }
  }
  class BlobServiceClient {
    constructor(url, credential) {
      Object.assign(this, { url, credential });
    }
    getContainerClient(container) {
      return {
        getBlockBlobClient: (name) => ({
          downloadToBuffer: async () => {
            step("download");
            if (!blobs.has(name)) throw azureError(404, "BlobNotFound");
            return blobs.get(name);
          },
          upload: async (bytes, length, { conditions, blobHTTPHeaders } = {}) => {
            writes.push({ operation: "upload", url: this.url, container, name, length, type: blobHTTPHeaders?.blobContentType, conditions });
            step("upload");
            if (conditions?.ifNoneMatch === "*" && blobs.has(name)) throw azureError(409, "BlobAlreadyExists");
            blobs.set(name, bytes);
          },
        }),
      };
    }
  }
  class DefaultAzureCredential {}

  const realLoad = Module._load;
  const { app } = require(path.join(mcp, "node_modules/@azure/functions"));
  const mcpTool = (name, options) => {
    app.mcpTool(name, options);
    tools.push({ name, ...options });
  };
  Module._load = function (request, ...rest) {
    if (request === "@azure/functions") return { app: { mcpTool } };
    if (request === "@azure/data-tables") return { TableClient, odata: realLoad.call(this, request, ...rest).odata };
    if (request === "@azure/storage-blob") return { BlobServiceClient };
    if (request === "@azure/identity") return { DefaultAzureCredential };
    return realLoad.call(this, request, ...rest);
  };
  for (const f of Object.keys(require.cache)) if (f.startsWith(path.join(mcp, "src"))) delete require.cache[f];
  process.env.COLLECTION_TABLES_URL = TABLES_URL;
  process.env.COLLECTION_BLOBS_URL = BLOBS_URL;
  if (owner === null) delete process.env.COLLECTION_OWNER;
  else process.env.COLLECTION_OWNER = owner;
  try {
    const dir = path.join(mcp, "src/functions");
    for (const f of fs.readdirSync(dir)) require(path.join(dir, f));
  } finally {
    Module._load = realLoad;
  }

  const context = (args) => ({
    triggerMetadata: { mcptoolargs: args },
    ...Object.fromEntries(["log", "info", "warn", "error"].map((k) => [k, (...a) => logs.push(a.map(String).join(" "))])),
  });
  const call = async (toolName, args = {}) => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      fetched.push(String(url));
      if (!web) throw new TypeError("fetch failed");
      return web(String(url), options);
    };
    try {
      const out = await tools.find((t) => t.toolName === toolName).handler({}, context(args));
      try { return JSON.parse(out); } catch { return out; }
    } finally {
      globalThis.fetch = realFetch;
    }
  };
  // What a table or cover holds now.
  const items = (list) => table.filter((r) => r.list === list && r.partitionKey === owner);
  const cover = (id) => blobs.get(coverBlobName(owner, id))?.toString() ?? null;
  return { tools, call, logs, queries, writes, clients, fetched, table, items, cover };
}

module.exports = { server, row, azureError, lostConnection, mcp, OWNER, TABLES_URL, BLOBS_URL };
