// Where records live. In Azure: Table storage for records and the wish list,
// Blob storage for cover images, both in one storage account
// (infra/main.bicep). Every row's partition key is the owner's email, so a
// query can only ever return that person's rows.
//
// STORAGE_CONNECTION_STRING=memory gives an in-memory store for tests and
// local runs; nothing is kept between restarts.
"use strict";

const crypto = require("node:crypto");

const TABLES = { records: "records", wishlist: "wishlist" };
const COVER_CONTAINER = "covers";

function newId() {
  return crypto.randomUUID();
}

function coverBlobName(ownerId, id) {
  const owner = crypto.createHash("sha256").update(ownerId).digest("hex").slice(0, 32);
  return `${owner}/${id}.jpg`;
}

function toItem(entity) {
  const { partitionKey, rowKey, etag, timestamp, odata, ...rest } = entity;
  for (const k of Object.keys(rest)) if (k.startsWith("odata")) delete rest[k];
  return { id: rowKey, ...rest };
}

function memoryStore() {
  const tables = { records: new Map(), wishlist: new Map() };
  const covers = new Map();
  const key = (o, id) => `${o}\u0000${id}`;
  return {
    async list(kind, ownerId) {
      return [...tables[kind].entries()]
        .filter(([k]) => k.startsWith(ownerId + "\u0000"))
        .map(([, v]) => ({ ...v }));
    },
    async get(kind, ownerId, id) {
      const v = tables[kind].get(key(ownerId, id));
      return v ? { ...v } : null;
    },
    async put(kind, ownerId, item) {
      tables[kind].set(key(ownerId, item.id), { ...item });
      return { ...item };
    },
    async remove(kind, ownerId, id) {
      return tables[kind].delete(key(ownerId, id));
    },
    async putCover(ownerId, id, bytes, contentType) {
      covers.set(coverBlobName(ownerId, id), { bytes, contentType });
    },
    async getCover(ownerId, id) {
      return covers.get(coverBlobName(ownerId, id)) || null;
    },
    async removeCover(ownerId, id) {
      covers.delete(coverBlobName(ownerId, id));
    },
  };
}

function azureStore(connectionString) {
  const { TableClient } = require("@azure/data-tables");
  const { BlobServiceClient } = require("@azure/storage-blob");
  const tableClients = {};
  const table = (kind) =>
    (tableClients[kind] ||= TableClient.fromConnectionString(connectionString, TABLES[kind]));
  const container = BlobServiceClient.fromConnectionString(connectionString).getContainerClient(COVER_CONTAINER);
  const blob = (ownerId, id) => container.getBlockBlobClient(coverBlobName(ownerId, id));
  const isNotFound = (e) => e && (e.statusCode === 404 || e.code === "ResourceNotFound" || e.code === "BlobNotFound");

  return {
    async list(kind, ownerId) {
      const out = [];
      const filter = `PartitionKey eq '${ownerId.replace(/'/g, "''")}'`;
      for await (const e of table(kind).listEntities({ queryOptions: { filter } })) out.push(toItem(e));
      return out;
    },
    async get(kind, ownerId, id) {
      try {
        return toItem(await table(kind).getEntity(ownerId, id));
      } catch (e) {
        if (isNotFound(e)) return null;
        throw e;
      }
    },
    async put(kind, ownerId, item) {
      const { id, ...rest } = item;
      await table(kind).upsertEntity({ partitionKey: ownerId, rowKey: id, ...rest }, "Replace");
      return { ...item };
    },
    async remove(kind, ownerId, id) {
      try {
        await table(kind).deleteEntity(ownerId, id);
        return true;
      } catch (e) {
        if (isNotFound(e)) return false;
        throw e;
      }
    },
    async putCover(ownerId, id, bytes, contentType) {
      await blob(ownerId, id).uploadData(bytes, { blobHTTPHeaders: { blobContentType: contentType } });
    },
    async getCover(ownerId, id) {
      try {
        const bytes = await blob(ownerId, id).downloadToBuffer();
        return { bytes, contentType: "image/jpeg" };
      } catch (e) {
        if (isNotFound(e)) return null;
        throw e;
      }
    },
    async removeCover(ownerId, id) {
      await blob(ownerId, id).deleteIfExists();
    },
  };
}

let cached;
function getStore() {
  if (cached) return cached;
  const cs = process.env.STORAGE_CONNECTION_STRING;
  if (!cs) throw Object.assign(new Error("STORAGE_CONNECTION_STRING is not set."), { status: 503 });
  cached = cs === "memory" ? memoryStore() : azureStore(cs);
  return cached;
}

module.exports = { getStore, memoryStore, newId, coverBlobName };
