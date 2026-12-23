// The MCP server that Claude connects to (mcp/). Registrations go through the
// real @azure/functions, which rejects malformed tools, and are recorded.
// Table storage is a fake that serves the rows a test sets up.
// Needs: npm ci --prefix mcp
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { groupByArtist } = require("../app/collection.js");

const mcp = path.join(__dirname, "..", "mcp");
const OWNER = "me@example.com";

const row = (list, artist, album, more = {}, owner = OWNER) => ({ list, partitionKey: owner, rowKey: `${artist}/${album}`, artist, album, ...more });
const ROWS = [
  row("records", "The Beatles", "Abbey Road (Remastered)", { year: "1969", genre: "Rock" }),
  row("records", "Beatles", "Help!", { year: "1965", genre: "Rock" }),
  row("records", "Miles Davis", "Kind of Blue", { year: "1959", genre: "Jazz", notes: "original Philips pressing" }),
  row("records", "Unknown Trio", "Untitled", {}),
  row("wishlist", "John Coltrane", "Blue Train", { year: "1958", genre: "Jazz" }),
  row("records", "Someone Else", "Not Yours", { genre: "Jazz" }, "other@example.com"),
];

// Loads mcp/src fresh with a fake Table storage. Returns the registered tools,
// a call() that runs one as Claude would, the log, and what storage was asked.
function server({ rows = ROWS, owner = OWNER, fail = false } = {}) {
  const tools = [];
  const logs = [];
  const queries = [];
  const realLoad = Module._load;
  const { app } = require(path.join(mcp, "node_modules/@azure/functions"));
  class TableClient {
    constructor(url, table, credential) {
      Object.assign(this, { url, table, credential });
    }
    async *listEntities({ queryOptions }) {
      queries.push({ url: this.url, table: this.table, credential: this.credential, ...queryOptions });
      if (fail) throw new Error("AuthorizationPermissionMismatch https://secret-host.table.core.windows.net");
      const wanted = /^PartitionKey eq '(.*)'$/.exec(queryOptions.filter)[1].replace(/''/g, "'");
      for (const { list, ...r } of rows) if (list === this.table && r.partitionKey === wanted) yield r;
    }
  }
  class DefaultAzureCredential {}
  const mcpTool = (name, options) => {
    app.mcpTool(name, options);
    tools.push({ name, ...options });
  };
  Module._load = function (request, ...rest) {
    if (request === "@azure/functions") return { app: { mcpTool } };
    if (request === "@azure/data-tables") return { TableClient, odata: realLoad.call(this, request, ...rest).odata };
    if (request === "@azure/identity") return { DefaultAzureCredential };
    return realLoad.call(this, request, ...rest);
  };
  for (const f of Object.keys(require.cache)) if (f.startsWith(path.join(mcp, "src"))) delete require.cache[f];
  process.env.COLLECTION_TABLES_URL = "https://strecords.table.core.windows.net/";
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
    const out = await tools.find((t) => t.toolName === toolName).handler({}, context(args));
    try { return JSON.parse(out); } catch { return out; }
  };
  return { tools, call, logs, queries };
}

test("there are exactly three tools, and they say they only read", () => {
  const { tools } = server();
  assert.deepEqual(tools.map((t) => t.toolName).sort(), ["check_album", "collection_overview", "search_records"]);
  for (const t of tools) assert.doesNotMatch(t.toolName, /add|edit|save|delete|update/);
});

test("the store offers nothing but reading", () => {
  server();
  assert.deepEqual(Object.keys(require(path.join(mcp, "src/lib/collection.js"))), ["listItems"]);
});

test("the server leaves sign-in to App Service, so the MCP key check is off", () => {
  const host = JSON.parse(fs.readFileSync(path.join(mcp, "host.json"), "utf8"));
  assert.equal(host.extensions.mcp.system.webhookAuthorizationLevel, "Anonymous");
});

// ---------- Whose records ----------

test("only the owner's rows are asked for, with the server's own identity", async () => {
  const s = server();
  const r = await s.call("search_records", { genre: "Jazz", list: "both" });
  assert.deepEqual(r.items.map((i) => i.album), ["Blue Train", "Kind of Blue"]);
  for (const q of s.queries) {
    assert.equal(q.filter, `PartitionKey eq '${OWNER}'`);
    assert.equal(q.credential.constructor.name, "DefaultAzureCredential");
    assert.equal(q.url, "https://strecords.table.core.windows.net/");
  }
});

test("a quote in the owner's address can't change the query", async () => {
  const s = server({ owner: "o'neil@example.com" });
  await s.call("search_records");
  assert.equal(s.queries[0].filter, "PartitionKey eq 'o''neil@example.com'");
});

test("with no owner set, Claude is told it failed, not that there are no records", async () => {
  const s = server({ owner: null });
  assert.match(await s.call("search_records"), /couldn't read the collection/i);
  assert.equal(s.queries.length, 0);
});

// ---------- search_records ----------

test("searching by genre gives records from the collection and no wish list items", async () => {
  const r = await server().call("search_records", { genre: "Jazz" });
  assert.equal(r.total, 1);
  assert.deepEqual(r.items, [{ list: "collection", artist: "Miles Davis", album: "Kind of Blue", year: "1959", genre: "Jazz", notes: "original Philips pressing" }]);
  assert.equal("nextOffset" in r, false);
});

test("the wish list can be searched alone", async () => {
  const r = await server().call("search_records", { list: "wishlist" });
  assert.deepEqual(r.items.map((i) => [i.list, i.album]), [["wishlist", "Blue Train"]]);
});

test("pressing details in notes are found", async () => {
  const r = await server().call("search_records", { query: "Philips" });
  assert.equal(r.items[0].notes, "original Philips pressing");
});

test("a search that matches nothing is an empty list, not an error", async () => {
  assert.deepEqual(await server().call("search_records", { query: "zzz" }), { total: 0, items: [] });
});

test("161 matches come 50 at a time, each exactly once", async () => {
  const rows = Array.from({ length: 161 }, (_, i) => row("records", `Artist ${i % 7}`, `Album ${i}`));
  const s = server({ rows });
  const seen = [];
  let offset;
  for (let page = 0; page < 10; page++) {
    const r = await s.call("search_records", offset === undefined ? {} : { offset });
    assert.equal(r.total, 161);
    assert.ok(r.items.length <= 50);
    seen.push(...r.items.map((i) => i.album));
    offset = r.nextOffset;
    if (offset === undefined) break;
  }
  assert.equal(seen.length, 161);
  assert.equal(new Set(seen).size, 161);
});

test("long notes are whole in a small result, and shortened and marked in a bigger one", async () => {
  const long = "x".repeat(2000);
  const make = (n) => server({ rows: Array.from({ length: n }, (_, i) => row("records", "A", `B${i}`, { notes: long })) });
  const small = await make(5).call("search_records");
  assert.ok(small.items.every((i) => i.notes === long && !("notesShortened" in i)));
  const big = await make(6).call("search_records");
  assert.ok(big.items.every((i) => i.notes.length <= 501 && i.notesShortened === true));
});

test("shortening never cuts an emoji in half", async () => {
  const rows = Array.from({ length: 6 }, (_, i) => row("records", "A", `B${i}`, { notes: "a" + "🎵".repeat(600) }));
  const r = await server({ rows }).call("search_records");
  assert.ok(r.items[0].notes.isWellFormed());
});

test("bad input gets an explanation Claude can act on, and storage isn't read", async () => {
  const s = server();
  for (const [args, says] of [
    [{ yearFrom: 71 }, /four digits/],
    [{ yearTo: "71" }, /four digits/],
    [{ yearFrom: 1980, yearTo: 1970 }, /yearFrom/],
    [{ list: "loans" }, /collection, wishlist or both/],
    [{ offset: -1 }, /offset/],
    [{ offset: 1.5 }, /offset/],
    [{ query: { a: 1 } }, /query must be text/],
  ]) {
    assert.match(await s.call("search_records", args), says, JSON.stringify(args));
  }
  assert.equal(s.queries.length, 0);
});

test("nulls and blanks count as not given", async () => {
  const r = await server().call("search_records", { query: null, artist: "", yearFrom: null, offset: null, list: "" });
  assert.equal(r.total, 4);
});

// ---------- check_album ----------

test("an album owned under a different spelling is found", async () => {
  const r = await server().call("check_album", { artist: "Beatles", album: "Abbey Road" });
  assert.equal(r.owned, true);
  assert.equal(r.onWishList, false);
  assert.deepEqual(r.matches.map((m) => [m.list, m.album]), [["collection", "Abbey Road (Remastered)"]]);
});

test("an album that is only wished for says so", async () => {
  const r = await server().call("check_album", { artist: "John Coltrane", album: "Blue Train" });
  assert.equal(r.owned, false);
  assert.equal(r.onWishList, true);
});

test("every copy is returned", async () => {
  const rows = [row("records", "A", "B", { notes: "first" }), row("records", "The A", "B (Reissue)", { notes: "second" }), row("wishlist", "A", "B")];
  const r = await server({ rows }).call("check_album", { artist: "A", album: "B" });
  assert.equal(r.matches.length, 3);
});

test("check_album needs both names", async () => {
  for (const args of [{ artist: "A" }, { album: "B" }, { artist: " ", album: "B" }, {}]) {
    assert.match(await server().call("check_album", args), /both artist and album/);
  }
});

// ---------- collection_overview ----------

test("the overview counts match the site", async () => {
  const r = await server().call("collection_overview");
  const mine = ROWS.filter((x) => x.list === "records" && x.partitionKey === OWNER);
  assert.equal(r.records, mine.length);
  assert.equal(r.artists, groupByArtist(mine).length);
  assert.equal(r.wishListItems, 1);
  assert.deepEqual(r.byGenre, [{ genre: "Rock", records: 2 }, { genre: "Jazz", records: 1 }, { genre: "No genre", records: 1 }]);
  assert.deepEqual(r.byDecade, [{ decade: "1950s", records: 1 }, { decade: "1960s", records: 2 }, { decade: "No year", records: 1 }]);
  assert.deepEqual(r.topArtists[0], { artist: "The Beatles", records: 2 });
});

test("an empty collection is zeros, not an error", async () => {
  const r = await server({ rows: [] }).call("collection_overview");
  assert.equal(r.records, 0);
  assert.deepEqual(r.byGenre, []);
});

// ---------- Failures and logs ----------

test("a storage failure is reported as one, without internal details", async () => {
  for (const tool of ["search_records", "collection_overview"]) {
    const out = await server({ fail: true }).call(tool);
    assert.match(out, /couldn't read the collection/i);
    assert.doesNotMatch(out, /secret-host|Authorization/);
  }
});

test("logs hold the tool, time and count, and nothing searched for or found", async () => {
  const s = server();
  await s.call("search_records", { query: "Philips" });
  await s.call("check_album", { artist: "Miles Davis", album: "Kind of Blue" });
  await s.call("collection_overview");
  await s.call("search_records", { list: "Philips" });
  const text = s.logs.join("\n");
  assert.match(text, /search_records \d+ ms, 1 result/);
  assert.doesNotMatch(text, /philips|miles|blue|jazz|example\.com/i);
});
