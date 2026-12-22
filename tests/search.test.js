// The shared record search (api/src/lib/search.js), used by the MCP server
// and meant for any later server-side search.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { searchRecords } = require("../api/src/lib/search");
const { sameAlbum } = require("../api/src/lib/match");

const RECORDS = [
  { id: "1", artist: "Miles Davis", album: "Kind of Blue", year: "1959", genre: "Jazz", notes: "original Philips pressing" },
  { id: "2", artist: "The Beatles", album: "Abbey Road (Remastered)", year: "1969", genre: "Rock", notes: "" },
  { id: "3", artist: "Björk", album: "Début", year: "1993", genre: "Electronic" },
  { id: "4", artist: "Simon & Garfunkel", album: "Bookends", year: "1968", genre: "Folk Rock" },
  { id: "5", artist: "坂本龍一", album: "千のナイフ", year: "", genre: "" },
  { id: "6", artist: "!!!", album: "Louden Up Now", year: "2004", genre: "Dance-Punk" },
  { id: "7", artist: "The The", album: "Soul Mining", year: "1983", genre: "New Wave" },
];
const ids = (filters) => searchRecords(RECORDS, filters).map((r) => r.id).join("");

test("no filters returns everything, and leaves the list alone", () => {
  const before = structuredClone(RECORDS);
  assert.equal(searchRecords(RECORDS).length, RECORDS.length);
  assert.equal(ids({ text: "", artist: " ", genre: "" }), "1234567");
  assert.deepEqual(RECORDS, before);
});

test("text matches artist, album, genre, notes and year, as on the site", () => {
  assert.equal(ids({ text: "miles" }), "1");
  assert.equal(ids({ text: "abbey" }), "2");
  assert.equal(ids({ text: "electronic" }), "3");
  assert.equal(ids({ text: "Philips" }), "1");
  assert.equal(ids({ text: "1969" }), "2");
  assert.equal(ids({ text: "nothing like this" }), "");
});

test("words may come from different fields, in any order", () => {
  assert.equal(ids({ text: "kind of blue miles davis" }), "1");
  assert.equal(ids({ text: "miles abbey" }), "");
});

test("case, accents, punctuation and 'the' don't matter", () => {
  assert.equal(ids({ text: "BJORK debut" }), "3");
  assert.equal(ids({ artist: "beatles" }), "2");
  assert.equal(ids({ artist: "Beatles, The" }), "2");
  assert.equal(ids({ text: "simon and garfunkel" }), "4");
  assert.equal(ids({ text: "simon garfunkel" }), "4");
});

test("names that are all 'the', symbols or another script still work", () => {
  assert.equal(ids({ artist: "The The" }), "27"); // only "the" to go on
  assert.equal(ids({ artist: "!!!" }), "6");
  assert.equal(ids({ artist: "坂本" }), "5");
  assert.equal(ids({ text: "???" }), "");
});

test("artist looks only at the artist", () => {
  assert.equal(ids({ artist: "blue" }), "");
});

test("genre matches whole words, so Rock finds Folk Rock but Pop wouldn't find Popular", () => {
  assert.equal(ids({ genre: "rock" }), "24");
  assert.equal(ids({ genre: "roc" }), "");
  assert.equal(ids({ genre: "dance punk" }), "6");
});

test("a year range includes both ends and leaves out records with no year", () => {
  assert.equal(ids({ yearFrom: 1959, yearTo: 1969 }), "124");
  assert.equal(ids({ yearFrom: "1993" }), "36");
  assert.equal(ids({ yearTo: 1960 }), "1");
});

test("filters combine", () => {
  assert.equal(ids({ genre: "Rock", yearTo: 1968 }), "4");
});

test("albums in another script, or named in symbols, only match themselves", () => {
  const a = { artist: "坂本龍一", album: "千のナイフ" };
  assert.equal(sameAlbum(a, { ...a }), true);
  assert.equal(sameAlbum(a, { artist: "細野晴臣", album: "はらいそ" }), false);
  assert.equal(sameAlbum({ artist: "!!!", album: "!!!" }, { artist: "???", album: "..." }), false);
  assert.equal(sameAlbum({ artist: "!!!", album: "As If" }, { artist: "!!!", album: "As If" }), true);
  assert.equal(sameAlbum({ artist: "Beatles, The", album: "Abbey Road" }, { artist: "The Beatles", album: "Abbey Road (Remastered)" }), true);
});

test("the same album still matches when one copy also gives its name in another script", () => {
  assert.equal(sameAlbum({ artist: "Miles Davis", album: "Kind of Blue" }, { artist: "Miles Davis", album: "Kind of Blue (カインド・オブ・ブルー)" }), true);
  assert.equal(sameAlbum({ artist: "Ryuichi Sakamoto", album: "B-2 Unit" }, { artist: "坂本龍一 Ryuichi Sakamoto", album: "B-2 Unit" }), true);
});

test("initials find that artist, not everyone with those letters", () => {
  const list = ["R.E.M.", "The Jimi Hendrix Experience", "Marvin Gaye", "N.W.A", "J.J. Cale", "AC/DC", "Mike Oldfield"].map((artist) => ({ artist, album: "x" }));
  const artists = (artist) => searchRecords(list, { artist }).map((r) => r.artist);
  assert.deepEqual(artists("R.E.M."), ["R.E.M."]);
  assert.deepEqual(artists("REM"), ["R.E.M."]);
  assert.deepEqual(artists("n.w.a."), ["N.W.A"]);
  assert.deepEqual(artists("JJ Cale"), ["J.J. Cale"]);
  assert.deepEqual(artists("AC/DC"), ["AC/DC"]);
  assert.deepEqual(artists("mi"), ["Mike Oldfield"]);
});
