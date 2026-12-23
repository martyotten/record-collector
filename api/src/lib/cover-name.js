// The name of a cover's file. The site (store.js) and the MCP server both use
// it, so each finds the covers the other saved.
"use strict";

const crypto = require("node:crypto");

function coverBlobName(ownerId, id) {
  const owner = crypto.createHash("sha256").update(ownerId).digest("hex").slice(0, 32);
  return `${owner}/${id}.jpg`;
}

module.exports = { coverBlobName };
