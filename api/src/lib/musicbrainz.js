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

// -> { found, artist, album, year, genre, coverUrl, covers, mbid }
async function lookupAlbum({ artist, album }, fetchImpl = fetch, timeoutMs = 10_000) {
  const query = `artist:${quote(artist)} AND releasegroup:${quote(album)}`;
  const url = `${MB}?query=${encodeURIComponent(query)}&fmt=json&limit=5`;
  let data;
  try {
    const res = await fetchImpl(url, { headers: { "User-Agent": userAgent(), Accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`${res.status}`);
    data = await res.json();
  } catch (cause) {
    throw Object.assign(new Error("MusicBrainz didn't answer. Try again in a moment.", { cause }), { status: 502 });
  }
  const groups = (data["release-groups"] || []).filter((g) => (g.score || 0) >= 80);
  const best = groups.find((g) => g["primary-type"] === "Album") || groups[0];
  if (!best) return { found: false, covers: [] };
  // The best match first, then up to two more, so a reissue's art is offered too.
  const covers = [best, ...groups.filter((g) => g !== best)].slice(0, 3).map((g) => ({
    source: "Cover Art Archive",
    album: g.title,
    label: g.title + (g["first-release-date"] ? ` (${g["first-release-date"].slice(0, 4)})` : ""),
    url: `${CAA}${g.id}/front-500`,
  }));
  const credit = (best["artist-credit"] || []).map((c) => c.name + (c.joinphrase || "")).join("");
  return {
    found: true,
    artist: credit || artist,
    album: best.title || album,
    year: (best["first-release-date"] || "").slice(0, 4),
    genre: pickGenre(best),
    coverUrl: covers[0].url,
    covers,
    mbid: best.id,
  };
}

module.exports = { lookupAlbum, pickGenre };
