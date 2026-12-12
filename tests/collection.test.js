// Grouping the collection by artist (app/collection.js, shared with the page).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { groupByArtist, artistSortKey } = require("../app/collection.js");

const rec = (artist, album, extra = {}) => ({ artist, album, ...extra });

test("artists are alphabetical and albums are alphabetical under each", () => {
  const groups = groupByArtist([
    rec("Miles Davis", "Kind of Blue"),
    rec("Aretha Franklin", "Lady Soul"),
    rec("Miles Davis", "Bitches Brew"),
    rec("Aretha Franklin", "I Never Loved a Man the Way I Love You"),
  ]);
  assert.deepEqual(groups.map((g) => g.artist), ["Aretha Franklin", "Miles Davis"]);
  assert.deepEqual(groups[1].records.map((r) => r.album), ["Bitches Brew", "Kind of Blue"]);
});

test("a leading 'The' is ignored when ordering artists and albums, as in a record shop", () => {
  const groups = groupByArtist([rec("The Beatles", "The White Album"), rec("The Beatles", "Abbey Road"), rec("Blondie", "Parallel Lines"), rec("Aerosmith", "Toys in the Attic")]);
  assert.deepEqual(groups.map((g) => g.artist), ["Aerosmith", "The Beatles", "Blondie"]);
  assert.deepEqual(groups[1].records.map((r) => r.album), ["Abbey Road", "The White Album"]);
});

test("the same artist written differently lands in one group", () => {
  const groups = groupByArtist([rec("Prince", "1999"), rec("prince ", "Purple Rain"), rec("Björk", "Post"), rec("Bjork", "Homogenic")]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map((g) => g.records.length), [2, 2]);
});

test("the group is named the way most of its records spell it", () => {
  const groups = groupByArtist([rec("Prince", "1999"), rec("Prince", "Sign o' the Times"), rec("PRINCE", "Purple Rain")]);
  assert.equal(groups[0].artist, "Prince");
});

test("albums with numbers sort naturally and copies stay together", () => {
  const groups = groupByArtist([rec("Led Zeppelin", "Led Zeppelin IV"), rec("Chicago", "Chicago 17"), rec("Chicago", "Chicago 9"), rec("Chicago", "Chicago 9", { id: "copy2" })]);
  assert.deepEqual(groups[0].records.map((r) => r.album), ["Chicago 9", "Chicago 9", "Chicago 17"]);
});

test("artistSortKey drops 'The' and accents", () => {
  assert.equal(artistSortKey("The Beatles"), "beatles");
  assert.equal(artistSortKey("Björk"), "bjork");
});
