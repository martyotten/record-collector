// Reads the owner's rows from Table storage. There is no way to write here,
// and the server's identity couldn't anyway (infra/mcp-roles.bicep).
"use strict";

const { TableClient, odata } = require("@azure/data-tables");
const { DefaultAzureCredential } = require("@azure/identity");

const clients = {};
let credential;
function table(kind) {
  credential ||= new DefaultAzureCredential();
  return (clients[kind] ||= new TableClient(process.env.COLLECTION_TABLES_URL, kind, credential));
}

// kind: "records" or "wishlist". Rows are filed under the owner's site
// sign-in, which scripts/azure/08-mcp-signin.sh saves as COLLECTION_OWNER.
async function listItems(kind) {
  const owner = process.env.COLLECTION_OWNER;
  if (!owner) throw new Error("COLLECTION_OWNER is not set.");
  const items = [];
  const queryOptions = { filter: odata`PartitionKey eq ${owner}`, select: ["artist", "album", "year", "genre", "notes"] };
  for await (const { artist, album, year, genre, notes } of table(kind).listEntities({ queryOptions })) {
    items.push({ artist: artist || "", album: album || "", year: year || "", genre: genre || "", notes: notes || "" });
  }
  return items;
}

module.exports = { listItems };
