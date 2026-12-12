// "Do I already own this?" Album titles and artist names are written many
// ways ("The Beatles" / "Beatles, The", "Abbey Road (Remastered)"), so both
// sides are reduced to a plain key before comparing.
"use strict";

function normalize(text) {
  let s = String(text || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // accents
    .toLowerCase()
    .replace(/&/g, " and ");
  s = s.replace(/\s*[([][^)\]]*(remaster|deluxe|edition|reissue|mono|stereo|anniversary|expanded|version)[^)\]]*[)\]]/g, " ");
  s = s.replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^the /, "").replace(/, the$/, "").replace(/ the$/, "");
  return s;
}

function sameAlbum(a, b) {
  return normalize(a.artist) === normalize(b.artist) && normalize(a.album) === normalize(b.album);
}

// Records in `collection` that match `item` (artist + album).
function findMatches(collection, item) {
  if (!item || !item.artist || !item.album) return [];
  return collection.filter((r) => sameAlbum(r, item));
}

module.exports = { normalize, sameAlbum, findMatches };
