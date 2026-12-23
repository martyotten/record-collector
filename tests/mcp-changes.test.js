// The MCP server's tools that look an album up, add, move and edit, and the
// storage functions behind them. See mcp-server.js for the fakes.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { server, row, azureError, lostConnection, mcp, OWNER, TABLES_URL, BLOBS_URL } = require("./mcp-server.js");

const store = () => require(path.join(mcp, "src/lib/collection.js"));
const CHANGING = ["add_album", "edit_album", "move_to_collection"];

// ---------- The internet, faked ----------

const json = (body) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const image = (bytes) => new Response(bytes, { headers: { "content-type": "image/jpeg" } });
const never = (_, { signal } = {}) => new Promise((_resolve, reject) => {
  const open = setTimeout(() => {}, 5000); // like a real connection, keeps Node running
  signal?.addEventListener("abort", () => { clearTimeout(open); reject(signal.reason); });
});
const PASTEL = { id: "mb1", score: 100, title: "Pastel Blues", "primary-type": "Album", "first-release-date": "1965-10-01", "artist-credit": [{ name: "Nina Simone" }], tags: [{ name: "jazz", count: 5 }] };

// Answers by host. Anything not given finds nothing.
function web({ musicbrainz = () => json({ "release-groups": [] }), archive = () => new Response("", { status: 404 }), itunes = () => json({ results: [] }), deezer = () => json({ data: [] }), pictures = () => new Response("", { status: 404 }) } = {}) {
  const hosts = { "musicbrainz.org": musicbrainz, "coverartarchive.org": archive, "itunes.apple.com": itunes, "api.deezer.com": deezer };
  return async (url, options) => (hosts[new URL(url).hostname] ?? pictures)(url, options);
}
const foundOnMusicBrainz = () => json({ "release-groups": [PASTEL] });
const foundOnItunes = () => json({ results: [{ artistName: "Nina Simone", collectionName: "Pastel Blues", artworkUrl100: "https://is1-ssl.mzstatic.com/a/100x100bb.jpg" }] });

const wished = (more) => row("wishlist", "Nina Simone", "Pastel Blues", { year: "1965", genre: "Jazz", notes: "for Dad", ...more });
const owned = (more) => row("records", "Nina Simone", "Pastel Blues", { year: "1965", genre: "Jazz", notes: "", ...more });
const strip = ({ artist, album, year, genre, notes }) => ({ artist, album, year, genre, notes });

// ---------- The tools ----------

test("there are seven tools, and only three change anything", () => {
  const names = server().tools.map((t) => t.toolName).sort();
  assert.deepEqual(names, ["add_album", "check_album", "collection_overview", "edit_album", "look_up_album", "move_to_collection", "search_records"]);
  assert.deepEqual(names.filter((n) => /^(add|edit|move|save|update|delete|remove)/.test(n)), CHANGING);
});

test("nothing Claude reads says the connector can't change anything, and it is told to ask first", () => {
  const { mcp: host } = JSON.parse(fs.readFileSync(path.join(mcp, "host.json"), "utf8")).extensions;
  const { tools } = server();
  for (const text of [host.instructions, ...tools.map((t) => t.description)]) assert.doesNotMatch(text, /cannot change|can't change anything|read-only/i);
  assert.match(host.instructions, /approv/i);
  assert.notEqual(host.serverVersion, "1.1.0");
  for (const t of tools) assert.equal(/^Changes the owner's/.test(t.description), CHANGING.includes(t.toolName), t.toolName);
});

test("tools that change something require the artist and album, and which item or list", () => {
  const required = Object.fromEntries(server().tools.map((t) => [t.toolName, t.toolProperties.filter((p) => p.isRequired).map((p) => p.propertyName)]));
  assert.deepEqual(required.add_album, ["list", "artist", "album"]);
  assert.deepEqual(required.move_to_collection, ["id", "artist", "album"]);
  assert.deepEqual(required.edit_album, ["list", "id", "artist", "album"]);
});

// ---------- Storage ----------

test("the store has one removal, for the wish list, and none for records or covers", () => {
  server();
  assert.deepEqual(Object.keys(store()).sort(), ["add", "addCover", "edit", "getCover", "getItem", "listItems", "takeOffWishList"]);
});

test("adding never replaces a row", async () => {
  const s = server({ rows: [owned()] });
  const [mine] = s.items("records");
  await assert.rejects(store().add("records", { id: mine.rowKey, artist: "X", album: "Y" }), { statusCode: 409 });
  assert.equal(s.items("records")[0].artist, "Nina Simone");
});

test("editing merges only the changed fields into the version that was read", async () => {
  const s = server({ rows: [owned({ hasCover: true })] });
  const id = s.items("records")[0].rowKey;
  const { version, hasCover } = await store().getItem("records", id);
  assert.equal(hasCover, true);
  await store().edit("records", id, version, { year: "1966" });
  const [w] = s.writes;
  assert.deepEqual([w.mode, w.etag, w.entity], ["Merge", version, { partitionKey: OWNER, rowKey: id, year: "1966" }]);
  await assert.rejects(store().edit("records", id, version, { year: "1967" }), { statusCode: 412 });
});

test("a saved cover is never replaced", async () => {
  const s = server({ covers: { a: "old" } });
  await assert.rejects(store().addCover("a", Buffer.from("new")), { statusCode: 409 });
  assert.equal(s.cover("a"), "old");
  await store().addCover("b", Buffer.from("new"));
  assert.equal(s.cover("b"), "new");
  assert.deepEqual([s.writes[1].url, s.writes[1].container, s.writes[1].type], [BLOBS_URL, "covers", "image/jpeg"]);
});

test("only the owner's rows and covers can be reached", async () => {
  const theirs = row("records", "Nina Simone", "Pastel Blues", {}, "other@example.com");
  const s = server({ rows: [theirs] });
  assert.equal(await store().getItem("records", theirs.rowKey), null);
  const r = await s.call("edit_album", { list: "collection", id: theirs.rowKey, artist: "Nina Simone", album: "Pastel Blues", year: "1999" });
  assert.match(r, /no longer/i);
  assert.equal(s.writes.length, 0);
  for (const id of ["../other/x", "a/b", "x'y"]) assert.match(await s.call("move_to_collection", { id, artist: "A", album: "B" }), /id/);
});

test("changes use the server's identity and aren't retried, which could hide that they worked", async () => {
  const s = server({ web: web() });
  await s.call("add_album", { list: "collection", artist: "A", album: "B" });
  const [{ client }] = s.writes;
  assert.equal(client.credential.constructor.name, "DefaultAzureCredential");
  assert.equal(client.url, TABLES_URL);
  assert.equal(client.options.retryOptions.maxRetries, 0);
});

// ---------- look_up_album ----------

test("a look-up gives MusicBrainz's spelling, year and genre, and what the owner has", async () => {
  const s = server({ rows: [owned(), wished()], web: web({ musicbrainz: foundOnMusicBrainz }) });
  const r = await s.call("look_up_album", { artist: "nina simone", album: "pastel blues" });
  assert.equal(r.musicBrainz, "found");
  assert.deepEqual(r.details, { artist: "Nina Simone", album: "Pastel Blues", year: "1965", genre: "Jazz" });
  assert.deepEqual([r.owned, r.onWishList, r.matches.length], [true, true, 2]);
  assert.equal(s.writes.length, 0);
});

test("a look-up also checks the lists for MusicBrainz's spelling", async () => {
  const s = server({ rows: [owned()], web: web({ musicbrainz: foundOnMusicBrainz }) });
  const r = await s.call("look_up_album", { artist: "Nina Simon", album: "Pastel Blue" });
  assert.equal(r.owned, true);
  assert.equal(r.matches.length, 1);
});

test("no match and MusicBrainz being down are told apart, and both still check the lists", async () => {
  const args = { artist: "Nina Simone", album: "Pastel Blues" };
  const none = await server({ rows: [owned()], web: web() }).call("look_up_album", args);
  const down = await server({ rows: [owned()], web: web({ musicbrainz: () => new Response("", { status: 503 }) }) }).call("look_up_album", args);
  assert.equal(none.musicBrainz, "no match");
  assert.equal(down.musicBrainz, "didn't answer");
  for (const r of [none, down]) {
    assert.equal(r.owned, true);
    assert.equal("details" in r, false);
  }
});

test("a look-up needs both names", async () => {
  assert.match(await server().call("look_up_album", { artist: "A" }), /both artist and album/);
});

// ---------- add_album ----------

const ADD = { list: "wishlist", artist: "Nina Simone", album: "Pastel Blues", year: "1965", genre: "Jazz", notes: "for Dad" };

for (const [list, table] of [["wishlist", "wishlist"], ["collection", "records"]]) {
  test(`an album is added to the ${list} with exactly the details given`, async () => {
    const s = server({ web: web({ musicbrainz: () => json({ "release-groups": [{ ...PASTEL, title: "Other", "first-release-date": "1999" }] }) }) });
    const r = await s.call("add_album", { ...ADD, list });
    assert.equal(r.saved, true);
    assert.equal(r.list, list);
    const [saved] = s.items(table);
    assert.deepEqual(strip(saved), strip(ADD));
    assert.equal(saved.rowKey, r.item.id);
    assert.deepEqual(strip(r.item), strip(ADD));
    assert.match(saved.rowKey, /^[0-9a-f-]{36}$/);
    assert.ok(!Number.isNaN(Date.parse(saved.createdAt)) && saved.createdAt === saved.updatedAt);
    assert.equal(s.table.length, 1);
  });
}

test("a missing year stays blank, even when MusicBrainz has one, and the answer shows it", async () => {
  const s = server({ web: web({ musicbrainz: foundOnMusicBrainz }) });
  const r = await s.call("add_album", { list: "collection", artist: "Nina Simone", album: "Pastel Blues" });
  assert.equal(r.item.year, "");
  assert.equal(s.items("records")[0].year, "");
});

test("bad details save nothing and say why", async () => {
  const s = server({ web: web() });
  for (const [args, says] of [
    [{ year: "71" }, /four digits/],
    [{ list: "" }, /list must be collection or wishlist/],
    [{ list: "both" }, /list must be collection or wishlist/],
    [{ artist: " " }, /artist is required/],
    [{ album: undefined }, /album is required/],
    [{ notes: "x".repeat(4001) }, /4000/],
    [{ allowDuplicate: "maybe" }, /allowDuplicate/],
  ]) {
    const out = await s.call("add_album", { ...ADD, ...args });
    assert.match(out, says);
    assert.match(out, /Nothing was saved/);
  }
  assert.equal(s.writes.length, 0);
});

test("adding an owned album stops on either list and shows the record", async () => {
  const mine = row("records", "The Beatles", "Abbey Road (Remastered)");
  for (const list of ["collection", "wishlist"]) {
    const s = server({ rows: [mine], web: web() });
    const r = await s.call("add_album", { list, artist: "Beatles", album: "Abbey Road" });
    assert.equal(r.saved, false);
    assert.match(r.reason, /already/i);
    assert.deepEqual(r.matches.map((m) => m.id), [mine.rowKey]);
    assert.equal(s.writes.length + s.fetched.length, 0);
  }
});

test("adding to the wish list stops when it is already there", async () => {
  const s = server({ rows: [wished()], web: web() });
  const r = await s.call("add_album", ADD);
  assert.equal(r.saved, false);
  assert.match(r.reason, /wish list/);
  assert.equal(s.writes.length, 0);
});

test("adding a wished album to the collection points to moving it", async () => {
  const wish = wished();
  const s = server({ rows: [wish], web: web() });
  const r = await s.call("add_album", { ...ADD, list: "collection" });
  assert.equal(r.saved, false);
  assert.match(r.reason, /move_to_collection/);
  assert.equal(r.matches[0].id, wish.rowKey);
  assert.equal(s.writes.length, 0);
});

test("allowDuplicate adds a second copy, however Azure passes it on", async () => {
  for (const yes of [true, "True", "true"]) {
    const s = server({ rows: [owned()], web: web() });
    const r = await s.call("add_album", { ...ADD, list: "collection", allowDuplicate: yes });
    assert.equal(r.saved, true);
    assert.equal(s.items("records").length, 2);
  }
  for (const no of [false, "False", "", null]) {
    const s = server({ rows: [owned()], web: web() });
    assert.equal((await s.call("add_album", { ...ADD, list: "collection", allowDuplicate: no })).saved, false);
  }
});

test("the first cover that downloads is saved, archive first", async () => {
  const both = { musicbrainz: foundOnMusicBrainz, itunes: foundOnItunes, pictures: () => image("from itunes") };
  const s = server({ web: web({ ...both, archive: () => image("from archive") }) });
  const r = await s.call("add_album", ADD);
  assert.equal(r.cover, "saved");
  assert.equal(s.cover(r.item.id), "from archive");
  assert.equal(s.items("wishlist")[0].hasCover, true);

  const second = server({ web: web(both) });
  const r2 = await second.call("add_album", ADD);
  assert.equal(second.cover(r2.item.id), "from itunes");
});

test("another album's cover is never saved, because nobody gets to check it", async () => {
  const other = { ...PASTEL, id: "mb2", title: "Wild Is the Wind" };
  const s = server({
    web: web({
      musicbrainz: () => json({ "release-groups": [other] }),
      archive: () => image("wrong"),
      itunes: () => json({ results: [{ artistName: "Nina Simone", collectionName: "Little Girl Blue", artworkUrl100: "https://is1-ssl.mzstatic.com/wrong/100x100bb.jpg" }] }),
      deezer: () => json({ data: [{ artist: { name: "Nina Simone" }, title: "The Best Of", cover_xl: "https://cdn-images.dzcdn.net/wrong.jpg" }, { artist: { name: "Nina Simone" }, title: "Pastel Blues (Remastered)", cover_xl: "https://cdn-images.dzcdn.net/right.jpg" }] }),
      pictures: (url) => image(url.includes("right") ? "right" : "wrong"),
    }),
  });
  const r = await s.call("add_album", ADD);
  assert.equal(s.cover(r.item.id), "right");
});

test("an album added while the cover was being found isn't added twice", async () => {
  const s = server({ web: web({ musicbrainz: foundOnMusicBrainz, archive: () => { s.table.push({ ...wished(), etag: "x" }); return image("front"); } }) });
  const r = await s.call("add_album", ADD);
  assert.equal(r.saved, false);
  assert.equal(s.items("wishlist").length, 1);
  assert.equal(s.writes.length, 0);
});

test("a cover that was stored, but whose answer got lost, counts as saved", async () => {
  const taken = { fail: { upload: azureError(409, "BlobAlreadyExists") } }; // what the retry is told
  const added = server({ ...taken, web: web({ musicbrainz: foundOnMusicBrainz, archive: () => image("front") }) });
  assert.equal((await added.call("add_album", ADD)).cover, "saved");
  const wish = wished({ hasCover: true });
  const moved = server({ ...taken, rows: [wish], covers: { [wish.rowKey]: "front" } });
  assert.equal((await moved.call("move_to_collection", move(wish))).saved, true);
  assert.equal(moved.items("records")[0].hasCover, true);
});

test("an album is saved without a cover when none is found, or it can't be stored", async () => {
  for (const options of [
    { web: web() },
    { web: undefined },
    { web: web({ musicbrainz: foundOnMusicBrainz, archive: () => image("x") }), fail: { upload: azureError(403) } },
  ]) {
    const s = server(options);
    const r = await s.call("add_album", ADD);
    assert.equal(r.saved, true);
    assert.match(r.cover, /none/);
    assert.equal(s.items("wishlist").length, 1);
    assert.equal("hasCover" in s.items("wishlist")[0], false);
  }
});

test("a cover site that never answers doesn't hold up the others or the album", async (t) => {
  // AbortSignal.timeout can't be mocked with the test clock, so shorten it.
  const real = AbortSignal.timeout;
  t.after(() => { AbortSignal.timeout = real; });
  const asked = [];
  AbortSignal.timeout = (ms) => { asked.push(ms); return real.call(AbortSignal, ms / 100); };

  const slowStores = server({ web: web({ musicbrainz: foundOnMusicBrainz, archive: () => image("from archive"), itunes: never, deezer: never }) });
  assert.equal((await slowStores.call("add_album", ADD)).cover, "saved");

  const allSlow = server({ web: never });
  const r = await allSlow.call("add_album", ADD);
  assert.equal(r.saved, true);
  assert.match(r.cover, /none/);
  assert.ok(Math.max(...asked) <= 15_000);
});

// ---------- move_to_collection ----------

const move = (wish, more) => ({ id: wish.rowKey, artist: wish.artist, album: wish.album, ...more });

test("moving carries the details and cover over, then takes the item off the wish list", async () => {
  const wish = wished({ hasCover: true });
  const s = server({ rows: [wish], covers: { [wish.rowKey]: "front" } });
  const r = await s.call("move_to_collection", move(wish));
  assert.equal(r.saved, true);
  assert.equal(r.offWishList, true);
  const [record] = s.items("records");
  assert.deepEqual(strip(record), strip(wish));
  assert.equal(record.hasCover, true);
  assert.notEqual(record.rowKey, wish.rowKey);
  assert.equal(s.cover(record.rowKey), "front");
  assert.equal(s.items("wishlist").length, 0);
  assert.deepEqual(s.writes.map((w) => w.operation), ["upload", "create", "delete"]);
});

test("moving an owned album stops, unless another copy is wanted", async () => {
  const wish = wished();
  const s = server({ rows: [wish, owned()] });
  const r = await s.call("move_to_collection", move(wish));
  assert.equal(r.saved, false);
  assert.deepEqual(r.matches.map((m) => m.list), ["collection"]);
  assert.equal(s.writes.length, 0);
  assert.equal((await s.call("move_to_collection", move(wish, { allowDuplicate: "True" }))).saved, true);
  assert.equal(s.items("records").length, 2);
  assert.equal(s.items("wishlist").length, 0);
});

test("a move with an id and name that don't match, or an item that's gone, changes nothing", async () => {
  const wish = wished();
  const other = row("wishlist", "John Coltrane", "Blue Train");
  const s = server({ rows: [wish, other] });
  assert.match(await s.call("move_to_collection", { ...move(wish), id: other.rowKey }), /don't match/);
  assert.match(await s.call("move_to_collection", { ...move(wish), id: "gone" }), /no longer/i);
  assert.match(await s.call("move_to_collection", { artist: "A", album: "B" }), /id/);
  assert.equal(s.writes.length, 0);
});

test("a cover that can't be read or copied stops the move before anything is saved", async () => {
  for (const options of [{ fail: { download: azureError(403) } }, { fail: { upload: lostConnection() } }, { covers: {} }]) {
    const wish = wished({ hasCover: true });
    const s = server({ rows: [wish], covers: { [wish.rowKey]: "front" }, ...options });
    const out = await s.call("move_to_collection", move(wish));
    assert.match(out, /Nothing was moved/);
    assert.match(out, /cover/);
    assert.equal(s.items("records").length, 0);
    assert.equal(s.items("wishlist").length, 1);
  }
});

test("a move whose record can't be saved leaves the wish list alone", async () => {
  const wish = wished();
  const refused = server({ rows: [wish], fail: { create: azureError(403) } });
  assert.match(await refused.call("move_to_collection", move(wish)), /Nothing was saved/);
  assert.equal(refused.items("wishlist").length, 1);
  const lost = server({ rows: [wish], fail: { create: lostConnection() } });
  assert.match(await lost.call("move_to_collection", move(wish)), /may or may not/);
  assert.equal(lost.items("wishlist").length, 1);
});

test("when the item can't be taken off the wish list, the answer says it is on both", async () => {
  const wish = wished();
  const editedMeanwhile = { before: { delete: (table) => { table.find((r) => r.rowKey === wish.rowKey).etag = "newer"; } } };
  for (const options of [{ fail: { delete: azureError(403) } }, { fail: { delete: lostConnection() } }, editedMeanwhile]) {
    const s = server({ rows: [wish], ...options });
    const r = await s.call("move_to_collection", move(wish));
    assert.equal(r.saved, true);
    assert.equal(r.offWishList, false);
    assert.match(r.warning, /site/);
    assert.equal(s.items("records").length, 1);
  }
});

test("an item that left the wish list by itself during the move counts as moved", async () => {
  const wish = wished();
  const s = server({ rows: [wish], before: { delete: (table) => table.splice(table.findIndex((r) => r.rowKey === wish.rowKey), 1) } });
  assert.equal((await s.call("move_to_collection", move(wish))).offWishList, true);
});

// ---------- edit_album ----------

const editArgs = (item, more) => ({ list: item.list === "records" ? "collection" : "wishlist", id: item.rowKey, artist: item.artist, album: item.album, ...more });

for (const make of [owned, wished]) {
  test(`each field can be edited (${make.name}), giving old and new values`, async () => {
    for (const [argument, field, value] of [["newArtist", "artist", "N. Simone"], ["newAlbum", "album", "Pastel"], ["year", "year", "1966"], ["genre", "genre", "Soul"], ["replaceNotes", "notes", "new"]]) {
      const item = make({ hasCover: true });
      const s = server({ rows: [item] });
      const r = await s.call("edit_album", editArgs(item, { [argument]: value }));
      assert.equal(r.saved, true);
      assert.deepEqual(r.changed, { [field]: { old: item[field], new: value } });
      const { entity } = s.writes[0];
      assert.deepEqual(Object.keys(entity).sort(), ["partitionKey", "rowKey", "updatedAt", field].sort());
      assert.deepEqual(strip(s.items(item.list)[0]), { ...strip(item), [field]: value });
    }
  });
}

test("blanks count as not mentioned", async () => {
  const item = owned({ notes: "keep" });
  const s = server({ rows: [item] });
  const r = await s.call("edit_album", editArgs(item, { year: "1966", genre: "", newArtist: null, replaceNotes: " ", addToNotes: "", clear: "[]" }));
  assert.deepEqual(Object.keys(r.changed), ["year"]);
  assert.equal(s.items("records")[0].genre, "Jazz");
});

test("clear blanks a field, however Azure passes the list on", async () => {
  for (const clear of [["genre", "year"], '["genre","year"]', "genre, year"]) {
    const item = owned();
    const s = server({ rows: [item] });
    const r = await s.call("edit_album", editArgs(item, { clear }));
    assert.deepEqual(r.changed, { year: { old: "1965", new: "" }, genre: { old: "Jazz", new: "" } });
    assert.equal(s.items("records")[0].genre, "");
  }
});

test("edits that make no sense change nothing and say why", async () => {
  const item = owned({ notes: "old" });
  const s = server({ rows: [item] });
  for (const [args, says] of [
    [{}, /what to change/],
    [{ clear: ["artist"] }, /year, genre or notes/],
    [{ clear: ["year"], year: "1966" }, /year/],
    [{ clear: ["notes"], addToNotes: "x" }, /notes/],
    [{ addToNotes: "a", replaceNotes: "b" }, /addToNotes or replaceNotes/],
    [{ year: "66" }, /four digits/],
    [{ list: "", year: "1966" }, /list must be/],
  ]) {
    const out = await s.call("edit_album", editArgs(item, args));
    assert.match(out, says);
    assert.match(out, /Nothing was saved/);
  }
  assert.equal(s.writes.length, 0);
});

test("an edit to what is already there saves nothing", async () => {
  const item = owned();
  const s = server({ rows: [item] });
  const r = await s.call("edit_album", editArgs(item, { year: "1965" }));
  assert.equal(r.saved, false);
  assert.equal(s.writes.length, 0);
});

test("added notes go on a new line after the old ones", async () => {
  const item = owned({ notes: "original Philips pressing" });
  const s = server({ rows: [item] });
  const r = await s.call("edit_album", editArgs(item, { addToNotes: "sleeve is torn" }));
  assert.deepEqual(r.changed.notes, { old: "original Philips pressing", new: "original Philips pressing\nsleeve is torn" });
  const blank = owned();
  const s2 = server({ rows: [blank] });
  await s2.call("edit_album", editArgs(blank, { addToNotes: "first" }));
  assert.equal(s2.items("records")[0].notes, "first");
});

test("notes that would get too long are left alone", async () => {
  const item = owned({ notes: "x".repeat(3990) });
  const s = server({ rows: [item] });
  assert.match(await s.call("edit_album", editArgs(item, { addToNotes: "y".repeat(20) })), /4000/);
  assert.equal(s.writes.length, 0);
});

test("renaming into another item stops and shows it", async () => {
  const typo = row("records", "Miles Davis", "Kind of Blues");
  const right = row("records", "Miles Davis", "Kind of Blue");
  const s = server({ rows: [typo, right] });
  const r = await s.call("edit_album", editArgs(typo, { newAlbum: "Kind of Blue" }));
  assert.equal(r.saved, false);
  assert.deepEqual(r.matches.map((m) => m.id), [right.rowKey]);
  assert.equal(s.writes.length, 0);
  assert.equal((await s.call("edit_album", editArgs(typo, { newAlbum: "Kind of Blue", allowDuplicate: true }))).saved, true);
});

test("a renamed wish list item is compared with both lists, a record only with the collection", async () => {
  const typo = { artist: "Miles Davis", album: "Kind of Blues" };
  const wish = row("wishlist", typo.artist, typo.album);
  const record = row("records", typo.artist, typo.album);
  const rename = { newAlbum: "Kind of Blue" };
  const a = server({ rows: [wish, row("records", "Miles Davis", "Kind of Blue")] });
  assert.equal((await a.call("edit_album", editArgs(wish, rename))).saved, false);
  const b = server({ rows: [record, row("wishlist", "Miles Davis", "Kind of Blue")] });
  assert.equal((await b.call("edit_album", editArgs(record, rename))).saved, true);
});

test("editing one of two copies doesn't warn, even when tidying its name", async () => {
  const one = row("records", "miles davis", "Kind of Blue");
  const two = row("records", "Miles Davis", "Kind of Blue");
  const s = server({ rows: [one, two] });
  assert.equal((await s.call("edit_album", editArgs(one, { addToNotes: "mono" }))).saved, true);
  assert.equal((await s.call("edit_album", editArgs(one, { newArtist: "Miles Davis" }))).saved, true);
  assert.equal(s.items("records").find((r) => r.rowKey === two.rowKey).notes, undefined);
});

test("an edit with an id and name that don't match, or an item that's gone, changes nothing", async () => {
  const one = row("records", "The Beatles", "Abbey Road");
  const two = row("records", "The Beatles", "Abbey Road (Remastered)");
  const s = server({ rows: [one, two] });
  assert.match(await s.call("edit_album", { ...editArgs(one, { year: "1969" }), id: two.rowKey }), /don't match/);
  assert.match(await s.call("edit_album", { ...editArgs(one, { year: "1969" }), id: "gone" }), /no longer/i);
  assert.match(await s.call("edit_album", { ...editArgs(one, { year: "1969" }), list: "wishlist" }), /no longer/i);
  assert.equal(s.writes.length, 0);
});

test("a change made on the site at the same time is kept", async () => {
  const item = owned();
  const s = server({ rows: [item], before: { update: (table) => Object.assign(table[0], { notes: "from the site", etag: "newer" }) } });
  const out = await s.call("edit_album", editArgs(item, { addToNotes: "from Claude" }));
  assert.match(out, /Nothing was saved/);
  assert.match(out, /again/);
  assert.equal(s.items("records")[0].notes, "from the site");
});

test("an item deleted during the edit is reported as gone", async () => {
  const item = owned();
  const s = server({ rows: [item], before: { update: (table) => table.splice(0, 1) } });
  assert.match(await s.call("edit_album", editArgs(item, { year: "1966" })), /no longer/i);
});

// ---------- Failures and logs ----------

const calls = () => {
  const item = owned();
  return { rows: [item], add: ["add_album", { list: "collection", artist: "A", album: "B" }], edit: ["edit_album", editArgs(item, { year: "1966" })] };
};

test("a refused save says nothing was saved, without internal details", async () => {
  const { rows, add, edit } = calls();
  const s = server({ rows, web: web(), fail: { create: azureError(403), update: azureError(403) } });
  for (const [tool, args] of [add, edit]) {
    const out = await s.call(tool, args);
    assert.match(out, /Nothing was saved/);
    assert.match(out, /problem with the server/);
    assert.doesNotMatch(out, /windows\.net|Refused|403/);
  }
});

test("a lost connection or server error says it may have been saved, and to check", async () => {
  const { rows, add, edit } = calls();
  for (const error of [lostConnection(), azureError(500, "OperationTimedOut")]) {
    const s = server({ rows, web: web(), fail: { create: error, update: error } });
    for (const [tool, args] of [add, edit]) {
      const out = await s.call(tool, args);
      assert.match(out, /may or may not have been saved/);
      assert.match(out, /check/i);
      assert.doesNotMatch(out, /Nothing was saved|windows\.net/);
    }
  }
});

test("when the lists can't be read, a change says nothing was saved", async () => {
  const { rows, add, edit } = calls();
  const s = server({ rows, web: web(), fail: { list: lostConnection(), get: lostConnection() } });
  for (const [tool, args] of [add, edit]) assert.match(await s.call(tool, args), /Nothing was saved/);
  assert.equal(s.writes.length, 0);
});

test("logs say how a change went and nothing about the album", async () => {
  const wish = wished();
  const s = server({ rows: [wish], web: web({ musicbrainz: foundOnMusicBrainz }) });
  await s.call("look_up_album", { artist: "Nina Simone", album: "Pastel Blues" });
  await s.call("add_album", ADD);
  await s.call("move_to_collection", move(wish));
  const [record] = s.items("records");
  await s.call("edit_album", { ...editArgs(record, { addToNotes: "secret note" }), list: "collection" });
  await s.call("edit_album", { ...editArgs(record, { year: "66" }), list: "collection" });
  const failing = server({ rows: [record], fail: { update: azureError(403) } });
  await failing.call("edit_album", { ...editArgs(record, { year: "1966" }), list: "collection" });
  const text = [...s.logs, ...failing.logs].join("\n");
  assert.match(text, /look_up_album \d+ ms, 1 result/);
  assert.match(text, /add_album \d+ ms, stopped/);
  assert.match(text, /move_to_collection \d+ ms, saved/);
  assert.match(text, /edit_album \d+ ms, saved/);
  assert.match(text, /edit_album \d+ ms, bad input/);
  assert.match(text, /edit_album \d+ ms, failed: RestError 403/);
  assert.doesNotMatch(text, /nina|pastel|1965|jazz|dad|secret|example\.com|windows\.net/i);
  for (const id of [wish.rowKey, record.rowKey]) assert.ok(!text.includes(id));
});
