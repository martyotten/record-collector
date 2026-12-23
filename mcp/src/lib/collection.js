// The owner's rows in Table storage and covers in Blob storage. Rows are filed
// under the owner's site sign-in, which scripts/azure/08-mcp-signin.sh saves as
// COLLECTION_OWNER. There is no way here to delete a record or change a saved
// cover, and the server's identity couldn't anyway (infra/mcp-roles.bicep).
"use strict";

const { TableClient, odata } = require("@azure/data-tables");
const { BlobServiceClient } = require("@azure/storage-blob");
const { DefaultAzureCredential } = require("@azure/identity");
const { coverBlobName } = require("./shared");

let credential;
const identity = () => (credential ||= new DefaultAzureCredential());

// Changes aren't retried. If a save worked but its answer got lost, a retry
// would be refused, and look as if nothing had been saved.
const RETRY = { read: undefined, change: { retryOptions: { maxRetries: 0 } } };
const clients = {};
function table(kind, use = "read") {
  return (clients[`${kind} ${use}`] ||= new TableClient(process.env.COLLECTION_TABLES_URL, kind, identity(), RETRY[use]));
}

let covers;
function coverFile(id) {
  covers ||= new BlobServiceClient(process.env.COLLECTION_BLOBS_URL, identity(), { retryOptions: { maxTries: 2 } }).getContainerClient("covers");
  return covers.getBlockBlobClient(coverBlobName(owner(), id));
}

function owner() {
  if (!process.env.COLLECTION_OWNER) throw new Error("COLLECTION_OWNER is not set.");
  return process.env.COLLECTION_OWNER;
}

const toItem = ({ rowKey, artist, album, year, genre, notes }) => ({ id: rowKey, artist: artist || "", album: album || "", year: year || "", genre: genre || "", notes: notes || "" });

// kind: "records" or "wishlist".
async function listItems(kind) {
  const items = [];
  const queryOptions = { filter: odata`PartitionKey eq ${owner()}`, select: ["RowKey", "artist", "album", "year", "genre", "notes"] };
  for await (const entity of table(kind).listEntities({ queryOptions })) items.push(toItem(entity));
  return items;
}

// -> { item, hasCover, version }, or null if there is no such row. Pass the
// version back when changing it, so a change made since then isn't lost.
async function getItem(kind, id) {
  try {
    const entity = await table(kind).getEntity(owner(), id);
    return { item: toItem(entity), hasCover: entity.hasCover === true, version: entity.etag };
  } catch (e) {
    if (e.statusCode === 404) return null;
    throw e;
  }
}

// Fails if the id is taken.
async function add(kind, { id, ...details }) {
  await table(kind, "change").createEntity({ partitionKey: owner(), rowKey: id, ...details });
}

// Changes only the given fields, and only if the row is still at `version`.
async function edit(kind, id, version, changes) {
  await table(kind, "change").updateEntity({ partitionKey: owner(), rowKey: id, ...changes }, "Merge", { etag: version });
}

async function takeOffWishList(id, version) {
  await table("wishlist", "change").deleteEntity(owner(), id, { etag: version });
}

const getCover = (id) => coverFile(id).downloadToBuffer();

// Fails if the item already has a cover file.
async function addCover(id, bytes) {
  await coverFile(id).upload(bytes, bytes.length, { conditions: { ifNoneMatch: "*" }, blobHTTPHeaders: { blobContentType: "image/jpeg" } });
}

module.exports = { listItems, getItem, add, edit, takeOffWishList, getCover, addCover };
