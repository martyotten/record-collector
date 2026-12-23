// Code the site and this server share, so both follow the same rules. In the
// repo it is used where it lives. This server is published on its own, so
// scripts/azure/09-mcp-publish.sh puts copies in src/shared/.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const copies = path.join(__dirname, "../shared");
const repo = path.join(__dirname, "../../..");
const load = (file) => require(fs.existsSync(copies) ? path.join(copies, path.basename(file)) : path.join(repo, file));

module.exports = {
  ...load("api/src/lib/match.js"), // findMatches and normalize: is this the same album?
  ...load("api/src/lib/search.js"), // searchRecords
  ...load("api/src/lib/schema.js"), // clean: the checks before anything is saved
  ...load("api/src/lib/musicbrainz.js"), // lookupAlbum
  ...load("api/src/lib/covers.js"), // searchStoreCovers, fetchCoverImage
  ...load("api/src/lib/cover-name.js"), // coverBlobName
  ...load("app/collection.js"), // groupByArtist: how the site counts artists
};
