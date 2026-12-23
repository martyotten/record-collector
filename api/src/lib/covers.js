// Cover images found online, for the collector to choose from: iTunes and
// Deezer (both free, no key), alongside the Cover Art Archive covers that
// musicbrainz.js offers. Also the one place that fetches a chosen image
// server-side, so it is limited to these hosts.
"use strict";

const { normalize } = require("./match.js");

const MAX_BYTES = 5 * 1024 * 1024;
const PER_STORE = 3;

// Hosts a saved cover may come from. Cover Art Archive redirects to the
// Internet Archive, so archive.org is accepted as where a fetch ends up.
const START_HOSTS = [/^coverartarchive\.org$/, /^[a-z0-9-]+\.mzstatic\.com$/, /^[a-z0-9-]+\.dzcdn\.net$/];
const END_HOSTS = [...START_HOSTS, /^([a-z0-9-]+\.)*archive\.org$/];

function hostAllowed(url, hosts) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  return hosts.some((re) => re.test(u.hostname));
}

const isAllowedCoverUrl = (url) => hostAllowed(url, START_HOSTS);

// Same artist, allowing for "The", accents and featured artists.
function sameArtist(found, wanted) {
  const a = normalize(found);
  const b = normalize(wanted);
  return !!a && !!b && (a === b || a.includes(b) || b.includes(a));
}

async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

async function itunes({ artist, album }, fetchImpl) {
  const term = encodeURIComponent(`${artist} ${album}`);
  const data = await getJson(`https://itunes.apple.com/search?term=${term}&entity=album&limit=10`, fetchImpl);
  return (data.results || [])
    .filter((r) => r.artworkUrl100 && sameArtist(r.artistName, artist))
    .slice(0, PER_STORE)
    .map((r) => ({
      source: "iTunes",
      album: r.collectionName,
      label: `${r.artistName} – ${r.collectionName}`,
      url: r.artworkUrl100.replace(/\/\d+x\d+bb\.(jpg|png)$/, "/600x600bb.$1"),
    }));
}

async function deezer({ artist, album }, fetchImpl) {
  const q = encodeURIComponent(`${artist} ${album}`);
  const data = await getJson(`https://api.deezer.com/search/album?q=${q}&limit=10`, fetchImpl);
  return (data.data || [])
    .filter((r) => (r.cover_xl || r.cover_big) && r.artist && sameArtist(r.artist.name, artist))
    .slice(0, PER_STORE)
    .map((r) => ({ source: "Deezer", album: r.title, label: `${r.artist.name} – ${r.title}`, url: r.cover_xl || r.cover_big }));
}

// -> [{ source, album, label, url }], iTunes first. A store that fails or times out
// is skipped; the others still answer.
async function searchStoreCovers(query, fetchImpl = fetch) {
  const results = await Promise.allSettled([itunes(query, fetchImpl), deezer(query, fetchImpl)]);
  const seen = new Set();
  return results
    .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    .filter((c) => isAllowedCoverUrl(c.url) && !seen.has(c.url) && seen.add(c.url));
}

// Downloads a chosen cover. Returns the bytes, or null if the address isn't
// on the allowlist, redirects off it, isn't an image, or is too big.
// Redirects are followed by hand (at most 3) so every hop is checked before
// it is requested.
async function fetchCoverImage(url, fetchImpl = fetch) {
  if (!isAllowedCoverUrl(url)) return null;
  let current = url;
  let res;
  try {
    for (let hop = 0; ; hop++) {
      res = await fetchImpl(current, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
      if (res.status < 300 || res.status >= 400) break;
      const next = res.headers.get("location");
      if (!next || hop >= 3) return null;
      current = new URL(next, current).href;
      if (!hostAllowed(current, END_HOSTS)) return null;
    }
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const type = (res.headers.get("content-type") || "").toLowerCase();
  if (!type.startsWith("image/")) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) return null;
  return bytes;
}

module.exports = { searchStoreCovers, fetchCoverImage, isAllowedCoverUrl };
