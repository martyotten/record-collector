// Search over a list of records or wish list items. A plain function: it
// reads no storage and calls no service, so anything server-side can use it.
// The MCP server (mcp/) gets a copy when scripts/azure/09-mcp-publish.sh runs.
"use strict";

// "Björk – Début!" -> "bjork debut", "R.E.M." -> "rem". Letters of every
// script are kept.
function fold(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // accents
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/(?<![\p{L}\p{N}])(?:\p{L}\.)+\p{L}(?![\p{L}\p{N}])/gu, (initials) => initials.replaceAll(".", ""))
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

// A word matches anywhere, even inside another, as on the site. One or two
// Latin letters would then match nearly everything, so those must be a whole
// word, or start one.
function edges(w, wholeWord) {
  if (wholeWord || /^[a-z]$/.test(w)) return ` ${w} `;
  return /^[a-z]{2}$/.test(w) ? ` ${w}` : w;
}

// A test for "holds every word asked for", or null when nothing was asked.
// "the" is ignored unless it is all there is. Text with no letters or digits,
// like the band "!!!", is compared as written.
function matcher(wanted, { wholeWords = false } = {}) {
  const raw = String(wanted ?? "").trim().toLowerCase();
  if (!raw) return null;
  const all = fold(raw).split(" ").filter(Boolean);
  if (!all.length) return (values) => values.some((v) => String(v ?? "").toLowerCase().includes(raw));
  const some = all.filter((w) => w !== "the");
  const words = some.length ? some : all;
  return (values) => {
    const text = ` ${values.map(fold).join(" ")} `;
    return words.every((w) => text.includes(edges(w, wholeWords)));
  };
}

// filters, all optional:
//   text              words found anywhere in artist, album, genre, notes or year
//   artist            words found in the artist
//   genre             whole words found in the genre
//   yearFrom, yearTo  inclusive; a record with no year is left out
function searchRecords(records, { text, artist, genre, yearFrom, yearTo } = {}) {
  const inText = matcher(text);
  const inArtist = matcher(artist);
  const inGenre = matcher(genre, { wholeWords: true });
  const from = yearFrom ? Number(yearFrom) : null;
  const to = yearTo ? Number(yearTo) : null;
  return records.filter((r) => {
    if (inText && !inText([r.artist, r.album, r.genre, r.notes, r.year])) return false;
    if (inArtist && !inArtist([r.artist])) return false;
    if (inGenre && !inGenre([r.genre])) return false;
    if (from === null && to === null) return true;
    const year = Number(r.year);
    return !!year && (from === null || year >= from) && (to === null || year <= to);
  });
}

module.exports = { searchRecords };
