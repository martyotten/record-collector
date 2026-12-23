// Looking up, adding, moving and editing one album. `store` is collection.js.
// Like lookups.js, each returns { answer, ... }: a look-up gives a count for
// the log, a change gives how it went.
"use strict";

const crypto = require("node:crypto");
const { InputError, TABLE, text, read } = require("./lookups");
const { clean, findMatches, normalize, lookupAlbum, searchStoreCovers, fetchCoverImage } = require("./shared");

const COVER_MS = 15_000; // for finding and downloading a cover, in all
const REQUEST_MS = 8_000; // for any one request of that

const NAMES = { collection: "collection", wishlist: "wish list" };
const CLEARABLE = ["year", "genre", "notes"];

// A change that failed. The message is for Claude; the cause is for the log.
class ChangeError extends Error {}

// ---------- What Claude sent ----------
// Azure passes true on as "True" and a list as JSON text. A blank counts as
// not given.

function flag(args, name) {
  const v = String(args[name] ?? "").trim().toLowerCase();
  if (v === "" || v === "false") return false;
  if (v === "true") return true;
  throw new InputError(`${name} must be true or false.`);
}

function fieldsToClear(args) {
  let given = args.clear ?? [];
  if (typeof given === "string") {
    try {
      given = JSON.parse(given);
    } catch {
      given = given.split(",");
    }
  }
  const names = [given].flat().map((n) => String(n).trim()).filter(Boolean);
  if (names.some((n) => !CLEARABLE.includes(n))) throw new InputError("clear can only hold year, genre or notes.");
  return names;
}

function listName(args) {
  const list = text(args, "list");
  if (!Object.hasOwn(TABLE, list)) throw new InputError("list must be collection or wishlist.");
  return list;
}

function checked(details, options) {
  const { value, error } = clean("records", details, options); // both lists have the same rules
  if (error) throw new InputError(error);
  return value;
}

// ---------- Finding the one item that was meant ----------

const sameText = (a, b) => a.trim().normalize("NFC").toLowerCase() === b.trim().normalize("NFC").toLowerCase();

async function findItem(store, list, args) {
  const id = text(args, "id");
  // Ids are also file names, so nothing but an id gets through.
  if (!/^[\w-]{1,100}$/.test(id)) throw new InputError("Give the id that search_records or check_album returned.");
  const found = await store.getItem(TABLE[list], id);
  if (!found) throw new InputError(`That item is no longer on the ${NAMES[list]}, or the id is for the other list. Search again.`);
  if (!sameText(found.item.artist, text(args, "artist")) || !sameText(found.item.album, text(args, "album"))) {
    throw new InputError("The id and the artist and album don't match. Search again and use the id, artist and album of the same result.");
  }
  return found;
}

// ---------- Saving ----------

// Says whether anything was saved. Azure answering 4xx means it wasn't.
// Anything else, like a dropped connection, leaves it open.
async function save(change) {
  try {
    await change();
  } catch (cause) {
    if (cause instanceof InputError) throw cause;
    const refused = cause.statusCode >= 400 && cause.statusCode < 500 && cause.statusCode !== 408;
    throw new ChangeError(
      refused
        ? "Nothing was saved. The server wasn't able to save it. This is a problem with the server, not with the details."
        : "The connection dropped, so this may or may not have been saved. Use check_album or search_records to check before trying again.",
      { cause }
    );
  }
}

const stopped = (reason, matches) => ({ answer: { saved: false, reason, ...(matches && { matches }) }, outcome: "stopped" });
const ANYWAY = "Only if the owner says they want it anyway, call again with allowDuplicate true.";

function newItem(details) {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), ...details, createdAt: now, updatedAt: now };
}

// ---------- Tools ----------

async function lookUpAlbum(store, args) {
  const asked = { artist: text(args, "artist"), album: text(args, "album") };
  if (!asked.artist || !asked.album) throw new InputError("Give both artist and album.");
  const [mb, items] = await Promise.all([lookupAlbum(asked).catch(() => null), read(store.listItems, Object.keys(TABLE))]);
  const details = mb?.found ? { artist: mb.artist, album: mb.album, year: mb.year, genre: mb.genre } : undefined;
  const either = new Set([...findMatches(items, asked), ...findMatches(items, details)]);
  const matches = items.filter((i) => either.has(i));
  const on = (list) => matches.some((m) => m.list === list);
  return {
    answer: { musicBrainz: mb ? (details ? "found" : "no match") : "didn't answer", ...(details && { details }), owned: on("collection"), onWishList: on("wishlist"), matches },
    count: matches.length,
  };
}

// The first cover that downloads: Cover Art Archive, then iTunes, then Deezer.
// On the site the owner picks one. Here nobody looks, so the title has to match.
// Returns null when there is none, or when time runs out.
async function findCover({ artist, album }) {
  const deadline = AbortSignal.timeout(COVER_MS);
  const limited = (url, options = {}) =>
    fetch(url, { ...options, signal: AbortSignal.any([deadline, AbortSignal.timeout(REQUEST_MS), ...(options.signal ? [options.signal] : [])]) });
  // Asked together, but a slow shop isn't waited for if the archive has one.
  const sources = [
    lookupAlbum({ artist, album }, limited).then((mb) => mb.covers).catch(() => []),
    searchStoreCovers({ artist, album }, limited).catch(() => []),
  ];
  for (const source of sources) {
    for (const { url, album: title } of await source) {
      if (deadline.aborted) return null;
      if (normalize(title) !== normalize(album)) continue;
      const bytes = await fetchCoverImage(url, limited).catch(() => null);
      if (bytes) return bytes;
    }
  }
  return null;
}

// The id is new, so if its file already exists, an earlier try got through and
// only the answer was lost.
async function saveCover(store, id, bytes) {
  try {
    await store.addCover(id, bytes);
  } catch (e) {
    if (e.statusCode !== 409) throw e;
  }
}

// The reason not to add this, as an answer, or null.
async function alreadyThere(store, list, details) {
  const matches = findMatches(await read(store.listItems, Object.keys(TABLE)), details);
  if (!matches.length) return null;
  if (matches.some((m) => m.list === "collection")) return stopped(`Nothing was saved: the owner already has this album. ${ANYWAY}`, matches);
  if (list === "wishlist") return stopped(`Nothing was saved: this is already on the wish list. ${ANYWAY}`, matches);
  return stopped("Nothing was saved: this is on the wish list. If the owner bought it, use move_to_collection with the item below. Only if they want a separate record, call again with allowDuplicate true.", matches);
}

async function addAlbum(store, args) {
  const list = listName(args);
  const details = checked(Object.fromEntries(["artist", "album", "year", "genre", "notes"].map((f) => [f, text(args, f)])));
  const allowDuplicate = flag(args, "allowDuplicate");
  const check = async () => (allowDuplicate ? null : alreadyThere(store, list, details));
  const before = await check();
  if (before) return before;
  const bytes = await findCover(details);
  const meanwhile = await check(); // finding a cover can take a while
  if (meanwhile) return meanwhile;
  const item = newItem(details);
  const hasCover = !!bytes && (await saveCover(store, item.id, bytes).then(() => true, () => false));
  await save(() => store.add(TABLE[list], hasCover ? { ...item, hasCover } : item));
  return {
    answer: { saved: true, list, item: { id: item.id, ...details }, cover: hasCover ? "saved" : "none saved; the owner can add one on the site" },
    outcome: hasCover ? "saved" : "saved without a cover",
  };
}

// Copies first and removes last, so a failure partway can't lose the album.
async function moveToCollection(store, args) {
  const allowDuplicate = flag(args, "allowDuplicate");
  const { item: wish, hasCover, version } = await findItem(store, "wishlist", args);
  if (!allowDuplicate) {
    const matches = findMatches(await read(store.listItems, ["collection"]), wish);
    if (matches.length) return stopped(`Nothing was moved: the owner already has this album. ${ANYWAY}`, matches);
  }
  const { id, ...details } = wish;
  const record = newItem(checked(details));
  if (hasCover) {
    try {
      await saveCover(store, record.id, await store.getCover(id));
    } catch (cause) {
      throw new ChangeError("Nothing was moved: its cover couldn't be copied. Try again in a minute, or use \"Got it\" on the site.", { cause });
    }
    record.hasCover = true;
  }
  await save(() => store.add("records", record));

  const answer = { saved: true, list: "collection", item: { ...details, id: record.id }, offWishList: true };
  try {
    await store.takeOffWishList(id, version);
  } catch (cause) {
    if (cause.statusCode !== 404) {
      // Not a ChangeError: the album was saved.
      answer.offWishList = false;
      answer.warning = "It was added to the collection but may still be on the wish list. The owner can remove it there on the site. Don't move it again.";
      return { answer, outcome: "saved, still on the wish list", cause };
    }
  }
  return { answer, outcome: "saved" };
}

// The new value of each field that was mentioned.
function wantedChanges(args, old) {
  const given = { artist: text(args, "newArtist"), album: text(args, "newAlbum"), year: text(args, "year"), genre: text(args, "genre"), notes: text(args, "replaceNotes") };
  const more = text(args, "addToNotes");
  if (more && given.notes) throw new InputError("Use addToNotes or replaceNotes, not both.");
  if (more) given.notes = old.notes ? `${old.notes}\n${more}` : more;
  const wanted = Object.fromEntries(Object.entries(given).filter(([, value]) => value));
  for (const field of fieldsToClear(args)) {
    if (field in wanted) throw new InputError(`${field} can't be both cleared and set.`);
    wanted[field] = "";
  }
  if (!Object.keys(wanted).length) throw new InputError("Say what to change.");
  return checked(wanted, { partial: true });
}

async function editAlbum(store, args) {
  const list = listName(args);
  const allowDuplicate = flag(args, "allowDuplicate");
  const { item: old, version } = await findItem(store, list, args);
  const wanted = wantedChanges(args, old);
  const changed = {};
  for (const field of ["artist", "album", "year", "genre", "notes"]) {
    if (field in wanted && wanted[field] !== String(old[field])) changed[field] = { old: old[field], new: wanted[field] };
  }
  if (!Object.keys(changed).length) return stopped("Nothing to save: it already says that.");
  const values = Object.fromEntries(Object.entries(changed).map(([field, value]) => [field, value.new]));

  if ((changed.artist || changed.album) && !allowDuplicate) {
    const others = (await read(store.listItems, list === "wishlist" ? Object.keys(TABLE) : [list])).filter((i) => i.id !== old.id);
    const before = findMatches(others, old); // a copy it already matched is no news
    const matches = findMatches(others, { ...old, ...values }).filter((m) => !before.includes(m));
    if (matches.length) return stopped(`Nothing was saved: with that name it would be the same album as the one below. ${ANYWAY}`, matches);
  }

  await save(() =>
    store.edit(TABLE[list], old.id, version, { ...values, updatedAt: new Date().toISOString() }).catch((e) => {
      if (e.statusCode === 412) throw new InputError("It was changed somewhere else in the meantime, and that change was kept. Search for it again, then retry.");
      if (e.statusCode === 404) throw new InputError(`That item is no longer on the ${NAMES[list]}.`);
      throw e;
    })
  );
  return { answer: { saved: true, list, id: old.id, artist: values.artist ?? old.artist, album: values.album ?? old.album, changed }, outcome: "saved" };
}

module.exports = { ChangeError, lookUpAlbum, addAlbum, moveToCollection, editAlbum };
