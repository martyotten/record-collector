// Tests for the API handlers, with an in-memory store and a fake Claude.
// Run: npm ci --prefix api && node --test tests/*.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const api = require("../api/src/lib/api.js");
const { memoryStore } = require("../api/src/lib/store.js");
const { normalize, findMatches } = require("../api/src/lib/match.js");
const { clean } = require("../api/src/lib/schema.js");
const { lookupAlbum } = require("../api/src/lib/musicbrainz.js");

const principal = (email, roles = ["anonymous", "authenticated", "collector"]) =>
  Buffer.from(JSON.stringify({ userId: "u1", userDetails: email, userRoles: roles, identityProvider: "aad" })).toString("base64");

function req({ method = "GET", params = {}, query = {}, body, email = "me@example.com", roles } = {}) {
  const headers = new Map();
  if (email !== null) headers.set("x-ms-client-principal", principal(email, roles));
  return {
    method,
    params,
    query: new URLSearchParams(query),
    headers: { get: (k) => headers.get(k.toLowerCase()) ?? null },
    json: async () => {
      if (body === undefined) throw new Error("no body");
      return body;
    },
  };
}

const JPEG = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64");

function deps(overrides = {}) {
  return {
    store: memoryStore(),
    claude: {
      identifyCover: async () => ({ found: true, artist: "Miles Davis", album: "Kind of Blue", year: "1959", genre: "Jazz", confidence: "high" }),
      albumNotes: async () => ({ genre: "Jazz", notes: "Modal jazz landmark." }),
    },
    lookupAlbum: async (q) => ({
      found: true, ...q, year: "1959", genre: "Jazz", coverUrl: "https://coverartarchive.org/release-group/x/front-500",
      covers: [{ source: "Cover Art Archive", label: "Kind of Blue", url: "https://coverartarchive.org/release-group/x/front-500" }],
    }),
    searchStoreCovers: async () => [{ source: "iTunes", label: "Miles Davis – Kind of Blue", url: "https://is1-ssl.mzstatic.com/x/600x600bb.jpg" }],
    fetchCoverImage: async () => Buffer.from([1, 2, 3]),
    ...overrides,
  };
}

test("signed-out callers get 401, uninvited get 403", async () => {
  const d = deps();
  assert.equal((await api.recordsHandler(req({ email: null }), null, d)).status, 401);
  assert.equal((await api.recordsHandler(req({ roles: ["authenticated"] }), null, d)).status, 403);
});

test("add, list, edit and delete a record", async () => {
  const d = deps();
  const created = await api.recordsHandler(req({ method: "POST", body: { artist: "Nina Simone", album: "Pastel Blues", year: "1965" } }), null, d);
  assert.equal(created.status, 201);
  const id = created.jsonBody.id;

  const list = await api.recordsHandler(req(), null, d);
  assert.equal(list.jsonBody.items.length, 1);

  const edited = await api.recordsHandler(req({ method: "PATCH", params: { id }, body: { genre: "Jazz" } }), null, d);
  assert.equal(edited.jsonBody.genre, "Jazz");
  assert.equal(edited.jsonBody.artist, "Nina Simone");

  assert.equal((await api.recordsHandler(req({ method: "DELETE", params: { id } }), null, d)).status, 200);
  assert.equal((await api.recordsHandler(req(), null, d)).jsonBody.items.length, 0);
});

test("a second copy needs confirmation", async () => {
  const d = deps();
  await api.recordsHandler(req({ method: "POST", body: { artist: "The Beatles", album: "Abbey Road" } }), null, d);
  const dup = await api.recordsHandler(req({ method: "POST", body: { artist: "Beatles", album: "Abbey Road (2019 Remaster)" } }), null, d);
  assert.equal(dup.status, 409);
  assert.equal(dup.jsonBody.duplicates.length, 1);
  const ok = await api.recordsHandler(req({ method: "POST", body: { artist: "Beatles", album: "Abbey Road", allowDuplicate: true } }), null, d);
  assert.equal(ok.status, 201);
});

test("collections are private to each person", async () => {
  const d = deps();
  await api.recordsHandler(req({ method: "POST", body: { artist: "A", album: "B" } }), null, d);
  const other = await api.recordsHandler(req({ email: "someone@else.com" }), null, d);
  assert.equal(other.jsonBody.items.length, 0);
});

test("wish list warns when you already own it", async () => {
  const d = deps();
  await api.recordsHandler(req({ method: "POST", body: { artist: "Prince", album: "Purple Rain" } }), null, d);
  const res = await api.wishlistHandler(req({ method: "POST", body: { artist: "prince", album: "purple rain", notes: "x" } }), null, d);
  assert.equal(res.status, 409);
  const forced = await api.wishlistHandler(req({ method: "POST", body: { artist: "Prince", album: "Purple Rain", allowDuplicate: true } }), null, d);
  assert.equal(forced.status, 201);
});

test("a wish list item keeps year, genre and notes", async () => {
  const d = deps();
  const res = await api.wishlistHandler(req({ method: "POST", body: { artist: "Nina Simone", album: "Pastel Blues", year: "1965", genre: "Jazz", notes: "Philips" } }), null, d);
  assert.equal(res.status, 201);
  assert.equal(res.jsonBody.year, "1965");
  assert.equal(res.jsonBody.genre, "Jazz");
  assert.equal(res.jsonBody.notes, "Philips");
});

test("a wish list item rejects a two-digit year", async () => {
  const d = deps();
  const res = await api.wishlistHandler(req({ method: "POST", body: { artist: "Nina Simone", album: "Pastel Blues", year: "71" } }), null, d);
  assert.equal(res.status, 400);
  assert.equal(res.jsonBody.error, "year must be four digits, like 1971.");
});

test("a wish list item stores a cover from an online address or an upload", async () => {
  const d = deps();
  const fromUrl = await api.wishlistHandler(req({ method: "POST", body: { artist: "A", album: "Url", coverUrl: "https://coverartarchive.org/release-group/x/front-500" } }), null, d);
  assert.equal(fromUrl.jsonBody.hasCover, true);
  const served = await api.coverHandler(req({ params: { id: fromUrl.jsonBody.id } }), null, d);
  assert.equal(served.status, 200);

  const up = await api.wishlistHandler(req({ method: "POST", body: { artist: "A", album: "Up", coverData: JPEG } }), null, d);
  assert.equal(up.jsonBody.hasCover, true);
});

test("a wish list cover that can't be downloaded gives a wish list warning", async () => {
  const d = deps({ fetchCoverImage: async () => null });
  const res = await api.wishlistHandler(req({ method: "POST", body: { artist: "A", album: "B", coverUrl: "https://coverartarchive.org/x" } }), null, d);
  assert.equal(res.status, 201);
  assert.equal(res.jsonBody.warning, "Added to your wish list, but that cover couldn't be downloaded.");
});

test("removing a wish list item deletes its cover", async () => {
  const d = deps();
  const item = await api.wishlistHandler(req({ method: "POST", body: { artist: "A", album: "B", coverData: JPEG } }), null, d);
  const id = item.jsonBody.id;
  assert.equal((await api.wishlistHandler(req({ method: "DELETE", params: { id } }), null, d)).status, 200);
  assert.equal((await api.coverHandler(req({ params: { id } }), null, d)).status, 404);
});

test("got it moves a wish list item and its cover into the collection", async () => {
  const d = deps();
  const wish = await api.wishlistHandler(req({ method: "POST", body: { artist: "Nina Simone", album: "Pastel Blues", year: "1965", genre: "Jazz", notes: "Philips", coverData: JPEG } }), null, d);
  const wishId = wish.jsonBody.id;

  const res = await api.wishlistGotHandler(req({ method: "POST", params: { id: wishId }, body: {} }), null, d);
  assert.equal(res.status, 201);
  const { record, removed } = res.jsonBody;
  assert.equal(removed, wishId);
  assert.notEqual(record.id, wishId);
  assert.deepEqual(
    { artist: record.artist, album: record.album, year: record.year, genre: record.genre, notes: record.notes, hasCover: record.hasCover },
    { artist: "Nina Simone", album: "Pastel Blues", year: "1965", genre: "Jazz", notes: "Philips", hasCover: true }
  );

  const records = await api.recordsHandler(req(), null, d);
  assert.equal(records.jsonBody.items.length, 1);
  assert.equal((await api.coverHandler(req({ params: { id: record.id } }), null, d)).status, 200);
  assert.equal((await api.wishlistHandler(req(), null, d)).jsonBody.items.length, 0);
  assert.equal((await api.coverHandler(req({ params: { id: wishId } }), null, d)).status, 404);
});

test("got it on an older item without a cover moves what it has", async () => {
  const d = deps();
  const wish = await api.wishlistHandler(req({ method: "POST", body: { artist: "A", album: "B", notes: "n" } }), null, d);
  const res = await api.wishlistGotHandler(req({ method: "POST", params: { id: wish.jsonBody.id }, body: {} }), null, d);
  assert.equal(res.status, 201);
  assert.equal(res.jsonBody.record.notes, "n");
  assert.notEqual(res.jsonBody.record.hasCover, true);
});

test("got it on an owned record asks first and changes nothing", async () => {
  const d = deps();
  const wish = await api.wishlistHandler(req({ method: "POST", body: { artist: "Prince", album: "Purple Rain" } }), null, d);
  await api.recordsHandler(req({ method: "POST", body: { artist: "Prince", album: "Purple Rain" } }), null, d);

  const res = await api.wishlistGotHandler(req({ method: "POST", params: { id: wish.jsonBody.id }, body: {} }), null, d);
  assert.equal(res.status, 409);
  assert.equal(res.jsonBody.error, "You already own this record.");
  assert.equal((await api.recordsHandler(req(), null, d)).jsonBody.items.length, 1);
  assert.equal((await api.wishlistHandler(req(), null, d)).jsonBody.items.length, 1);
});

test("got it with allowDuplicate adds another copy", async () => {
  const d = deps();
  const wish = await api.wishlistHandler(req({ method: "POST", body: { artist: "Prince", album: "Purple Rain" } }), null, d);
  await api.recordsHandler(req({ method: "POST", body: { artist: "Prince", album: "Purple Rain" } }), null, d);

  const res = await api.wishlistGotHandler(req({ method: "POST", params: { id: wish.jsonBody.id }, body: { allowDuplicate: true } }), null, d);
  assert.equal(res.status, 201);
  assert.equal((await api.recordsHandler(req(), null, d)).jsonBody.items.length, 2);
  assert.equal((await api.wishlistHandler(req(), null, d)).jsonBody.items.length, 0);
});

test("got it on a missing item is a 404 and adds nothing", async () => {
  const d = deps();
  const res = await api.wishlistGotHandler(req({ method: "POST", params: { id: "nope" }, body: {} }), null, d);
  assert.equal(res.status, 404);
  assert.equal((await api.recordsHandler(req(), null, d)).jsonBody.items.length, 0);
});

test("got it needs the collector role and only reaches your own list", async () => {
  const d = deps();
  const wish = await api.wishlistHandler(req({ method: "POST", body: { artist: "A", album: "B" } }), null, d);
  const id = wish.jsonBody.id;
  assert.equal((await api.wishlistGotHandler(req({ method: "POST", params: { id }, email: null }), null, d)).status, 401);
  assert.equal((await api.wishlistGotHandler(req({ method: "POST", params: { id }, body: {}, email: "someone@else.com" }), null, d)).status, 404);
});

test("got it keeps the record when the wish list item can't be removed", async () => {
  const d = deps();
  const wish = await api.wishlistHandler(req({ method: "POST", body: { artist: "A", album: "B" } }), null, d);
  const store = d.store;
  d.store = { ...store, remove: async (kind, ...rest) => { if (kind === "wishlist") throw new Error("table down"); return store.remove(kind, ...rest); } };
  const res = await api.wishlistGotHandler(req({ method: "POST", params: { id: wish.jsonBody.id }, body: {} }), null, d);
  assert.equal(res.status, 201);
  assert.match(res.jsonBody.warning, /wish list/);
  assert.equal(res.jsonBody.removed, undefined);
  assert.equal((await api.recordsHandler(req(), null, d)).jsonBody.items.length, 1);
});

test("got it still reports the item removed when only its cover can't be deleted", async () => {
  const d = deps();
  const wish = await api.wishlistHandler(req({ method: "POST", body: { artist: "A", album: "B", coverData: JPEG } }), null, d);
  d.store = { ...d.store, removeCover: async () => { throw new Error("blob down"); } };
  const res = await api.wishlistGotHandler(req({ method: "POST", params: { id: wish.jsonBody.id }, body: {} }), null, d);
  assert.equal(res.status, 201);
  assert.equal(res.jsonBody.removed, wish.jsonBody.id);
  assert.equal(res.jsonBody.warning, undefined);
});

test("got it refuses a stored item that isn't a valid record and saves nothing", async () => {
  const d = deps();
  await d.store.put("wishlist", "me@example.com", { id: "bad", artist: "A", album: "" });
  const res = await api.wishlistGotHandler(req({ method: "POST", params: { id: "bad" }, body: {} }), null, d);
  assert.equal(res.status, 422);
  assert.equal((await api.recordsHandler(req(), null, d)).jsonBody.items.length, 0);
});

test("covers are stored from an upload or an online address and served back", async () => {
  const d = deps();
  const up = await api.recordsHandler(req({ method: "POST", body: { artist: "A", album: "Up", coverData: JPEG } }), null, d);
  assert.equal(up.jsonBody.hasCover, true);
  const cover = await api.coverHandler(req({ params: { id: up.jsonBody.id } }), null, d);
  assert.equal(cover.status, 200);
  assert.equal(cover.headers["Content-Type"], "image/jpeg");

  const fromUrl = await api.recordsHandler(req({ method: "POST", body: { artist: "A", album: "Url", coverUrl: "https://coverartarchive.org/release-group/x/front-500" } }), null, d);
  assert.equal(fromUrl.jsonBody.hasCover, true);

  const bad = await api.recordsHandler(req({ method: "POST", body: { artist: "A", album: "Bad", coverData: "not base64!!" } }), null, d);
  assert.equal(bad.status, 400);
});

test("identify returns Claude's answer and copies you own (shop mode)", async () => {
  const d = deps();
  await api.recordsHandler(req({ method: "POST", body: { artist: "Miles Davis", album: "Kind Of Blue" } }), null, d);
  const res = await api.identifyHandler(req({ method: "POST", body: { image: JPEG } }), null, d);
  assert.equal(res.status, 200);
  assert.equal(res.jsonBody.album, "Kind of Blue");
  assert.equal(res.jsonBody.owned.length, 1);
  assert.equal((await api.identifyHandler(req({ method: "POST", body: {} }), null, d)).status, 400);
});

test("a missing API key is a clear 503, not a crash", async () => {
  const d = deps({ claude: { identifyCover: async () => { throw Object.assign(new Error("key not set"), { status: 503 }); } } });
  const res = await api.identifyHandler(req({ method: "POST", body: { image: JPEG } }), null, d);
  assert.equal(res.status, 503);
  assert.match(res.jsonBody.error, /key/);
});

test("notes and lookup validate input", async () => {
  const d = deps();
  assert.equal((await api.notesHandler(req({ method: "POST", body: { artist: "X" } }), null, d)).status, 400);
  assert.equal((await api.notesHandler(req({ method: "POST", body: { artist: "X", album: "Y" } }), null, d)).jsonBody.genre, "Jazz");
  assert.equal((await api.lookupHandler(req({ query: { artist: "X" } }), null, d)).status, 400);
  assert.equal((await api.lookupHandler(req({ query: { artist: "X", album: "Y" } }), null, d)).jsonBody.found, true);
});

test("normalize and matching", () => {
  assert.equal(normalize("The Beatles"), "beatles");
  assert.equal(normalize("Beatles, The"), "beatles");
  assert.equal(normalize("Abbey Road (Super Deluxe Edition)"), "abbey road");
  assert.equal(normalize("Simon & Garfunkel"), "simon and garfunkel");
  assert.equal(normalize("Björk"), "bjork");
  assert.equal(findMatches([{ artist: "a", album: "b" }], { artist: "A", album: "B!" }).length, 1);
});

test("schema rejects bad input", () => {
  assert.ok(clean("records", { artist: "a" }).error);
  assert.ok(clean("records", { artist: "a", album: "b", year: "71" }).error);
  assert.ok(clean("records", { artist: "a".repeat(201), album: "b" }).error);
  assert.deepEqual(clean("records", { artist: " a ", album: "b", evil: 1 }).value, { artist: "a", album: "b" });
});

test("MusicBrainz lookup picks the best album match", async () => {
  const fake = async (url, opts) => {
    assert.match(opts.headers["User-Agent"], /^RecordCollector\//);
    return {
      ok: true,
      json: async () => ({
        "release-groups": [
          { id: "single-id", score: 100, title: "Kind of Blue", "primary-type": "Single" },
          { id: "album-id", score: 100, title: "Kind of Blue", "primary-type": "Album", "first-release-date": "1959-08-17",
            "artist-credit": [{ name: "Miles Davis" }], tags: [{ name: "jazz", count: 9 }, { name: "modal", count: 2 }] },
        ],
      }),
    };
  };
  const r = await lookupAlbum({ artist: "Miles Davis", album: "Kind of Blue" }, fake);
  assert.equal(r.mbid, "album-id");
  assert.equal(r.year, "1959");
  assert.equal(r.genre, "Jazz");
  assert.equal(r.coverUrl, "https://coverartarchive.org/release-group/album-id/front-500");
});

test("lookup offers covers from every source, archive first", async () => {
  const res = await api.lookupHandler(req({ query: { artist: "Miles Davis", album: "Kind of Blue" } }), null, deps());
  assert.deepEqual(res.jsonBody.covers.map((c) => c.source), ["Cover Art Archive", "iTunes"]);
});

test("lookup still offers store covers when MusicBrainz has no match or is down", async () => {
  const none = await api.lookupHandler(req({ query: { artist: "X", album: "Y" } }), null, deps({ lookupAlbum: async () => ({ found: false, covers: [] }) }));
  assert.equal(none.jsonBody.found, false);
  assert.equal(none.jsonBody.covers.length, 1);
  const down = await api.lookupHandler(req({ query: { artist: "X", album: "Y" } }), null, deps({ lookupAlbum: async () => { throw Object.assign(new Error("MusicBrainz didn't answer."), { status: 502 }); } }));
  assert.equal(down.status, 200);
  assert.equal(down.jsonBody.found, false);
  assert.equal(down.jsonBody.covers.length, 1);
});

test("a chosen online cover that can't be fetched saves the record with a warning", async () => {
  const d = deps({ fetchCoverImage: async () => null });
  const res = await api.recordsHandler(req({ method: "POST", body: { artist: "A", album: "B", coverUrl: "https://is1-ssl.mzstatic.com/x.jpg" } }), null, d);
  assert.equal(res.status, 201);
  assert.equal(res.jsonBody.hasCover, undefined);
  assert.match(res.jsonBody.warning, /cover/i);
});

test("editing can replace a cover with an online one or remove it", async () => {
  const d = deps();
  const { jsonBody: rec } = await api.recordsHandler(req({ method: "POST", body: { artist: "A", album: "B" } }), null, d);
  const withCover = await api.recordsHandler(req({ method: "PATCH", params: { id: rec.id }, body: { coverUrl: "https://is1-ssl.mzstatic.com/x.jpg" } }), null, d);
  assert.equal(withCover.jsonBody.hasCover, true);
  const removed = await api.recordsHandler(req({ method: "PATCH", params: { id: rec.id }, body: { removeCover: true } }), null, d);
  assert.equal(removed.jsonBody.hasCover, false);
  assert.equal((await api.coverHandler(req({ params: { id: rec.id } }), null, d)).status, 404);
});
