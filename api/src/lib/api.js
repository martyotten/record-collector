// The request handlers behind every /api route. Each one checks the caller's
// role again (Static Web Apps already did), validates input, and returns
// { status, jsonBody } or a binary body. Dependencies are passed in so the
// tests can use an in-memory store and a fake Claude.
"use strict";

const { requireCollector } = require("./auth.js");
const { clean } = require("./schema.js");
const { findMatches } = require("./match.js");
const { newId } = require("./store.js");

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const json = (status, body) => ({ status, jsonBody: body, headers: { "Cache-Control": "no-store" } });
const fail = (status, message) => json(status, { error: message });

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

// "data:image/jpeg;base64,...." or bare base64 -> { mediaType, base64, bytes }
function decodeImage(input, fallbackType = "image/jpeg") {
  if (typeof input !== "string" || !input) return null;
  let mediaType = fallbackType;
  let base64 = input;
  const m = /^data:(image\/[a-z+]+);base64,(.*)$/s.exec(input);
  if (m) [, mediaType, base64] = m;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64)) return null;
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) return null;
  return { mediaType, base64: bytes.toString("base64"), bytes };
}

// Wraps a handler: sign-in check, then turns thrown errors into JSON.
function guarded(fn) {
  return async (request, context, deps) => {
    const who = requireCollector(request);
    if (who.status) return fail(who.status, who.message);
    try {
      return await fn(request, who.ownerId, deps);
    } catch (e) {
      if (context && context.error) context.error(e);
      return fail(e.status || 500, e.status ? e.message : "Something went wrong. Try again.");
    }
  };
}

const sortByArtist = (a, b) =>
  a.artist.localeCompare(b.artist, undefined, { sensitivity: "base" }) ||
  a.album.localeCompare(b.album, undefined, { sensitivity: "base" });

// /api/records/{id?} and /api/wishlist/{id?}
function collectionHandler(kind) {
  return guarded(async (request, ownerId, { store, fetchCoverImage }) => {
    const id = request.params && request.params.id;
    const method = request.method;

    if (method === "GET" && !id) {
      const items = await store.list(kind, ownerId);
      return json(200, { items: items.sort(sortByArtist) });
    }
    if (method === "GET") {
      const item = await store.get(kind, ownerId, id);
      return item ? json(200, item) : fail(404, "Not found.");
    }

    if (method === "POST" && !id) {
      const body = await readJson(request);
      const { value, error } = clean(kind, body);
      if (error) return fail(400, error);
      const allowDuplicate = body.allowDuplicate === true;

      // Owning it already? Ask before adding a second copy (records) or
      // wishing for something already on the shelf (wish list).
      const owned = findMatches(await store.list("records", ownerId), value);
      if (owned.length && !allowDuplicate) {
        return json(409, {
          error: kind === "records" ? "You already own this record." : "This record is already in your collection.",
          duplicates: owned,
        });
      }
      if (kind === "wishlist" && !allowDuplicate) {
        const wished = findMatches(await store.list("wishlist", ownerId), value);
        if (wished.length) return json(409, { error: "This is already on your wish list.", duplicates: wished });
      }

      const now = new Date().toISOString();
      const item = { id: newId(), ...value, createdAt: now, updatedAt: now };
      let warning;
      const cover = await coverFrom(body, fetchCoverImage);
      if (cover) {
        await store.putCover(ownerId, item.id, cover, "image/jpeg");
        item.hasCover = true;
      } else if (body.coverUrl) {
        warning = COVER_WARNINGS[kind];
      }
      await store.put(kind, ownerId, item);
      return json(201, warning ? { ...item, warning } : item);
    }

    if (method === "PATCH" && id) {
      const existing = await store.get(kind, ownerId, id);
      if (!existing) return fail(404, "Not found.");
      const body = await readJson(request);
      const { value, error } = clean(kind, body, { partial: true });
      if (error) return fail(400, error);
      const item = { ...existing, ...value, updatedAt: new Date().toISOString() };
      let warning;
      if (body.removeCover === true) {
        await store.removeCover(ownerId, id);
        item.hasCover = false;
      }
      const cover = await coverFrom(body, fetchCoverImage);
      if (cover) {
        await store.putCover(ownerId, id, cover, "image/jpeg");
        item.hasCover = true;
      } else if (body.coverUrl) {
        warning = COVER_WARNINGS[kind];
      }
      await store.put(kind, ownerId, item);
      return json(200, warning ? { ...item, warning } : item);
    }

    if (method === "DELETE" && id) {
      const removed = await store.remove(kind, ownerId, id);
      await store.removeCover(ownerId, id);
      return removed ? json(200, { deleted: id }) : fail(404, "Not found.");
    }

    return fail(405, "Not allowed.");
  });
}

const COVER_WARNINGS = {
  records: "Saved, but that cover couldn't be downloaded. Try another one from Edit.",
  wishlist: "Added to your wish list, but that cover couldn't be downloaded.",
};

// POST /api/wishlist/{id}/got  { allowDuplicate? }  -> 201 { record, removed }
// "Got it": the wish list item becomes a record with a new id, its cover is
// copied across, and only then is the item removed. A failure partway leaves
// an extra wish list item, never a lost record.
const wishlistGotHandler = guarded(async (request, ownerId, { store }) => {
  const id = request.params && request.params.id;
  const wish = id ? await store.get("wishlist", ownerId, id) : null;
  if (!wish) return fail(404, "Not found.");
  const body = (await readJson(request)) || {};

  const owned = findMatches(await store.list("records", ownerId), wish);
  if (owned.length && body.allowDuplicate !== true) {
    return json(409, { error: "You already own this record.", duplicates: owned });
  }

  const now = new Date().toISOString();
  const { value, error } = clean("records", wish);
  if (error) return fail(422, `This wish list item can't be moved: ${error}`);
  const record = { id: newId(), ...value, createdAt: now, updatedAt: now };
  const cover = wish.hasCover ? await store.getCover(ownerId, wish.id) : null;
  if (cover) {
    await store.putCover(ownerId, record.id, cover.bytes, cover.contentType);
    record.hasCover = true;
  }
  await store.put("records", ownerId, record);

  try {
    await store.remove("wishlist", ownerId, wish.id);
  } catch {
    return json(201, { record, warning: "Moved to your collection, but it couldn't be taken off your wish list. Remove it by hand." });
  }
  // The item is gone either way; a cover left behind is only unused storage.
  await store.removeCover(ownerId, wish.id).catch(() => {});
  return json(201, { record, removed: wish.id });
});

// A cover arrives as a photo from the browser (coverData) or the address of a
// cover found online (coverUrl), which is fetched and stored here so the
// collection never depends on another site staying up.
async function coverFrom(body, fetchCoverImage) {
  if (body.coverData) {
    const img = decodeImage(body.coverData);
    if (!img) throw Object.assign(new Error("The cover image couldn't be read (JPEG under 4 MB)."), { status: 400 });
    return img.bytes;
  }
  if (typeof body.coverUrl === "string" && fetchCoverImage) return fetchCoverImage(body.coverUrl);
  return null;
}

// GET /api/covers/{id}
const coverHandler = guarded(async (request, ownerId, { store }) => {
  const cover = await store.getCover(ownerId, request.params.id);
  if (!cover) return fail(404, "No cover.");
  return {
    status: 200,
    body: cover.bytes,
    headers: { "Content-Type": cover.contentType, "Cache-Control": "private, max-age=86400" },
  };
});

// POST /api/identify  { image }  -> what Claude sees, plus any copies you own.
// Used by Scan (to fill the form) and Shop (to answer "do I own this?").
const identifyHandler = guarded(async (request, ownerId, { store, claude }) => {
  const body = await readJson(request);
  const img = decodeImage(body && body.image);
  if (!img) return fail(400, "Send a photo (JPEG, PNG or WebP, under 4 MB).");
  const result = await claude.identifyCover(img.base64, img.mediaType);
  const owned = result.found ? findMatches(await store.list("records", ownerId), result) : [];
  const wished = result.found ? findMatches(await store.list("wishlist", ownerId), result) : [];
  return json(200, { ...result, owned, wished });
});

// POST /api/notes  { artist, album, year? } -> { genre, notes }
const notesHandler = guarded(async (request, ownerId, { claude }) => {
  const { value, error } = clean("records", await readJson(request));
  if (error) return fail(400, error);
  return json(200, await claude.albumNotes(value));
});

// GET /api/lookup?artist=&album=  -> MusicBrainz match, cover choices from
// Cover Art Archive, iTunes and Deezer, plus copies you own. If MusicBrainz
// is down, the store covers still come back.
const lookupHandler = guarded(async (request, ownerId, { store, lookupAlbum, searchStoreCovers }) => {
  const q = request.query;
  const { value, error } = clean("wishlist", { artist: q.get("artist"), album: q.get("album") });
  if (error) return fail(400, error);
  const [mb, stores, records] = await Promise.all([
    lookupAlbum(value).catch(() => ({ found: false, covers: [] })),
    searchStoreCovers ? searchStoreCovers(value).catch(() => []) : [],
    store.list("records", ownerId),
  ]);
  const covers = [...(mb.covers || []), ...stores];
  return json(200, { ...mb, covers, owned: findMatches(records, value) });
});

module.exports = {
  recordsHandler: collectionHandler("records"),
  wishlistHandler: collectionHandler("wishlist"),
  wishlistGotHandler,
  coverHandler,
  identifyHandler,
  notesHandler,
  lookupHandler,
  decodeImage,
};
