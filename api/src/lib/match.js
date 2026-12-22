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
  const key = (drop) => s.replace(drop, " ").replace(/\s+/g, " ").trim().replace(/^the /, "").replace(/, the$/, "").replace(/ the$/, "");
  const latin = key(/[^a-z0-9 ]+/g);
  if (/[a-z]/.test(latin)) return latin; // also when the name is given in a second script
  // Names in other scripts, or all symbols like "!!!", which would come out blank.
  return key(/[^\p{L}\p{M}\p{N} ]+/gu) || s.trim();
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
