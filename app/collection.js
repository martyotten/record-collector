// Grouping the collection by artist. Plain functions with no DOM, used by
// app.js in the browser (as window.RecordCollection) and by the tests in Node.
"use strict";

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RecordCollection = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

  // Record-shop order: case, accents, punctuation and a leading "The" don't count.
  function sortKey(text) {
    return String(text || "")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^\p{L}\p{N} ]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^the /, "");
  }
  const artistSortKey = sortKey;

  // -> [{ artist, key, records }], artists A-Z, each artist's albums A-Z.
  function groupByArtist(records) {
    const groups = new Map();
    for (const r of records) {
      const key = artistSortKey(r.artist);
      if (!groups.has(key)) groups.set(key, { key, records: [], spellings: new Map() });
      const g = groups.get(key);
      g.records.push(r);
      const name = String(r.artist || "").trim();
      g.spellings.set(name, (g.spellings.get(name) || 0) + 1);
    }
    return [...groups.values()]
      .map((g) => ({
        // Named the way most of its records spell it (ties: the first seen).
        artist: [...g.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0],
        key: g.key,
        records: g.records.sort((a, b) => collator.compare(sortKey(a.album), sortKey(b.album))),
      }))
      .sort((a, b) => collator.compare(a.key, b.key));
  }

  return { groupByArtist, artistSortKey };
});
