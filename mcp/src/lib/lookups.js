// What each tool answers. `list(kind)` reads "records" or "wishlist".
// Each returns { answer, count }; count is only for the log.
"use strict";

const { findMatches, searchRecords, groupByArtist } = require("./shared");

const PAGE = 50;
const NOTES = 500; // characters of notes per item, once there are more than
const FEW = 5; //     this many items

// A problem with what Claude sent. Its message is passed on.
class InputError extends Error {}

const TABLE = { collection: "records", wishlist: "wishlist" };

function text(args, name) {
  const v = args[name] ?? "";
  if (typeof v !== "string" && typeof v !== "number") throw new InputError(`${name} must be text.`);
  return String(v).trim();
}

function year(args, name) {
  const v = text(args, name);
  if (v && !/^\d{4}$/.test(v)) throw new InputError(`${name} is a year, and years must be four digits, like 1971.`);
  return v;
}

async function read(list, names) {
  const lists = await Promise.all(names.map((name) => list(TABLE[name])));
  return lists.flatMap((items, i) => items.map((item) => ({ list: names[i], ...item })));
}

function shorten(item) {
  if (item.notes.length <= NOTES) return item;
  const cut = item.notes.slice(0, NOTES).replace(/[\ud800-\udbff]$/, ""); // not half an emoji
  return { ...item, notes: `${cut}…`, notesShortened: true };
}

async function search(list, args) {
  const which = text(args, "list") || "collection";
  if (which !== "both" && !Object.hasOwn(TABLE, which)) throw new InputError("list must be collection, wishlist or both.");
  const filters = { text: text(args, "query"), artist: text(args, "artist"), genre: text(args, "genre"), yearFrom: year(args, "yearFrom"), yearTo: year(args, "yearTo") };
  if (filters.yearFrom && filters.yearTo && filters.yearFrom > filters.yearTo) throw new InputError("yearFrom must not be later than yearTo.");
  const offset = Number(args.offset ?? 0);
  if (!Number.isInteger(offset) || offset < 0) throw new InputError("offset must be 0 or the nextOffset from the last answer.");

  const found = searchRecords(await read(list, which === "both" ? Object.keys(TABLE) : [which]), filters);
  const sorted = groupByArtist(found).flatMap((g) => g.records); // same order every time, so pages line up
  const page = sorted.slice(offset, offset + PAGE);
  const answer = { total: sorted.length, items: page.length > FEW ? page.map(shorten) : page };
  if (offset + PAGE < sorted.length) answer.nextOffset = offset + PAGE;
  return { answer, count: sorted.length };
}

async function checkAlbum(list, args) {
  const item = { artist: text(args, "artist"), album: text(args, "album") };
  if (!item.artist || !item.album) throw new InputError("Give both artist and album.");
  const matches = findMatches(await read(list, Object.keys(TABLE)), item);
  const on = (name) => matches.some((m) => m.list === name);
  return { answer: { owned: on("collection"), onWishList: on("wishlist"), matches }, count: matches.length };
}

function countBy(items, label) {
  const counts = new Map();
  for (const i of items) counts.set(label(i), (counts.get(label(i)) || 0) + 1);
  return [...counts];
}

async function overview(list) {
  const [records, wished] = await Promise.all([list("records"), list("wishlist")]);
  const mostFirst = (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]);
  const artists = groupByArtist(records);
  const answer = {
    records: records.length,
    artists: artists.length,
    wishListItems: wished.length,
    byGenre: countBy(records, (r) => r.genre || "No genre").sort(mostFirst).map(([genre, n]) => ({ genre, records: n })),
    // "No year" sorts after the digits.
    byDecade: countBy(records, (r) => (r.year ? `${String(r.year).slice(0, 3)}0s` : "No year")).sort((a, b) => a[0].localeCompare(b[0])).map(([decade, n]) => ({ decade, records: n })),
    topArtists: artists.map((g) => [g.artist, g.records.length]).sort(mostFirst).slice(0, 10).map(([artist, n]) => ({ artist, records: n })),
  };
  return { answer, count: records.length };
}

module.exports = { InputError, TABLE, text, read, search, checkAlbum, overview };
