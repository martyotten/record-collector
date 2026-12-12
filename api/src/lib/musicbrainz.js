// Album lookup for manual entry: MusicBrainz for the year and genre tags, and
// the Cover Art Archive for the front cover. Both are free and need no key.
// MusicBrainz asks every app to identify itself in the User-Agent and to keep
// to about one request a second; one lookup is one request.
"use strict";

const MB = "https://musicbrainz.org/ws/2/release-group/";
const CAA = "https://coverartarchive.org/release-group/";

function userAgent() {
  const contact = process.env.MUSICBRAINZ_CONTACT || "https://github.com";
  return `RecordCollector/1.0 ( ${contact} )`;
}

const quote = (s) => `"${String(s).replace(/["\\]/g, " ").trim()}"`;

function pickGenre(group) {
  const tags = (group.tags || []).slice().sort((a, b) => (b.count || 0) - (a.count || 0));
  const top = tags[0] && tags[0].name;
  return top ? top.replace(/\b\w/g, (c) => c.toUpperCase()) : "";
}

// -> { found, artist, album, year, genre, coverUrl, mbid }
async function lookupAlbum({ artist, album }, fetchImpl = fetch) {
  const query = `artist:${quote(artist)} AND releasegroup:${quote(album)}`;
  const url = `${MB}?query=${encodeURIComponent(query)}&fmt=json&limit=5`;
  const res = await fetchImpl(url, { headers: { "User-Agent": userAgent(), Accept: "application/json" } });
  if (!res.ok) throw Object.assign(new Error("MusicBrainz didn't answer. Try again in a moment."), { status: 502 });
  const data = await res.json();
  const groups = (data["release-groups"] || []).filter((g) => (g.score || 0) >= 80);
  const best = groups.find((g) => g["primary-type"] === "Album") || groups[0];
  if (!best) return { found: false };
  const credit = (best["artist-credit"] || []).map((c) => c.name + (c.joinphrase || "")).join("");
  return {
    found: true,
    artist: credit || artist,
    album: best.title || album,
    year: (best["first-release-date"] || "").slice(0, 4),
    genre: pickGenre(best),
    coverUrl: `${CAA}${best.id}/front-500`,
    mbid: best.id,
  };
}

// Only Cover Art Archive images are fetched server-side, so this can't be
// used to make the function fetch arbitrary addresses.
function isCoverArtUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "coverartarchive.org" && /^\/release(-group)?\/[0-9a-f-]{36}\/front(-\d+)?$/.test(u.pathname);
  } catch {
    return false;
  }
}

async function fetchCoverArt(url, fetchImpl = fetch) {
  if (!isCoverArtUrl(url)) return null;
  const res = await fetchImpl(url, { headers: { "User-Agent": userAgent() }, redirect: "follow" });
  if (!res.ok) return null;
  const type = res.headers.get("content-type") || "";
  if (!type.startsWith("image/")) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > 5 * 1024 * 1024) return null;
  return bytes;
}

module.exports = { lookupAlbum, fetchCoverArt, isCoverArtUrl, pickGenre };
