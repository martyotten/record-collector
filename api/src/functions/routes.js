// Registers every /api route with Azure Functions. Static Web Apps only lets
// the "collector" role reach /api/* (staticwebapp.config.json), and each
// handler checks again.
"use strict";

const { app } = require("@azure/functions");
const api = require("../lib/api.js");
const { getStore } = require("../lib/store.js");
const claude = require("../lib/claude.js");
const { lookupAlbum } = require("../lib/musicbrainz.js");
const { searchStoreCovers, fetchCoverImage } = require("../lib/covers.js");

// Built on first use, so a missing setting becomes a clear 503 instead of a
// function that fails to start.
const deps = {
  get store() {
    return getStore();
  },
  claude,
  lookupAlbum,
  searchStoreCovers,
  fetchCoverImage,
};

const route = (name, path, methods, handler) =>
  app.http(name, {
    route: path,
    methods,
    authLevel: "anonymous", // sign-in is enforced by Static Web Apps and the handler
    handler: async (request, context) => {
      try {
        return await handler(request, context, deps);
      } catch (e) {
        context.error(e);
        return { status: e.status || 500, jsonBody: { error: e.status ? e.message : "Something went wrong." } };
      }
    },
  });

route("records", "records/{id?}", ["GET", "POST", "PATCH", "DELETE"], api.recordsHandler);
route("wishlist", "wishlist/{id?}", ["GET", "POST", "PATCH", "DELETE"], api.wishlistHandler);
route("wishlist-got", "wishlist/{id}/got", ["POST"], api.wishlistGotHandler);
route("covers", "covers/{id}", ["GET"], api.coverHandler);
route("identify", "identify", ["POST"], api.identifyHandler);
route("notes", "notes", ["POST"], api.notesHandler);
route("lookup", "lookup", ["GET"], api.lookupHandler);
