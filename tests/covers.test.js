// Cover search: candidates from Cover Art Archive (via MusicBrainz), iTunes
// and Deezer, and the allowlist that limits which images the server fetches.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { searchStoreCovers, isAllowedCoverUrl, fetchCoverImage } = require("../api/src/lib/covers.js");
const { lookupAlbum } = require("../api/src/lib/musicbrainz.js");

const ok = (body) => ({ ok: true, json: async () => body });

test("iTunes and Deezer results become 600px cover candidates", async () => {
  const fake = async (url) => {
    if (url.startsWith("https://itunes.apple.com/search")) {
      assert.match(url, /entity=album/);
      return ok({ results: [{ collectionName: "Kind of Blue", artistName: "Miles Davis", artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/Music/ab/cd/100x100bb.jpg" }] });
    }
    if (url.startsWith("https://api.deezer.com/search/album")) {
      return ok({ data: [{ title: "Kind Of Blue (Legacy Edition)", artist: { name: "Miles Davis" }, cover_xl: "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg" }] });
    }
    throw new Error("unexpected " + url);
  };
  const covers = await searchStoreCovers({ artist: "Miles Davis", album: "Kind of Blue" }, fake);
  assert.deepEqual(covers.map((c) => c.source), ["iTunes", "Deezer"]);
  assert.equal(covers[0].url, "https://is1-ssl.mzstatic.com/image/thumb/Music/ab/cd/600x600bb.jpg");
  assert.match(covers[1].label, /Legacy Edition/);
});

test("one store failing still returns the other's covers", async () => {
  const fake = async (url) => {
    if (url.includes("itunes")) throw new Error("network down");
    return ok({ data: [{ title: "A", artist: { name: "B" }, cover_xl: "https://e-cdns-images.dzcdn.net/images/cover/x/1000x1000.jpg" }] });
  };
  const covers = await searchStoreCovers({ artist: "B", album: "A" }, fake);
  assert.equal(covers.length, 1);
});

test("store results for other artists are dropped", async () => {
  const fake = async (url) =>
    url.includes("itunes")
      ? ok({ results: [{ collectionName: "Blue", artistName: "Joni Mitchell", artworkUrl100: "https://is1-ssl.mzstatic.com/x/100x100bb.jpg" }] })
      : ok({ data: [] });
  const covers = await searchStoreCovers({ artist: "Miles Davis", album: "Kind of Blue" }, fake);
  assert.equal(covers.length, 0);
});

test("MusicBrainz lookup offers Cover Art Archive covers for its top matches", async () => {
  const fake = async () =>
    ok({
      "release-groups": [
        { id: "aaaaaaaa-0000-0000-0000-000000000001", score: 100, title: "Kind of Blue", "primary-type": "Album", "artist-credit": [{ name: "Miles Davis" }] },
        { id: "aaaaaaaa-0000-0000-0000-000000000002", score: 95, title: "Kind of Blue (Live)", "primary-type": "Album", "artist-credit": [{ name: "Miles Davis" }] },
      ],
    });
  const r = await lookupAlbum({ artist: "Miles Davis", album: "Kind of Blue" }, fake);
  assert.equal(r.covers.length, 2);
  assert.equal(r.covers[0].source, "Cover Art Archive");
  assert.equal(r.covers[0].url, "https://coverartarchive.org/release-group/aaaaaaaa-0000-0000-0000-000000000001/front-500");
});

test("a MusicBrainz request that never answers is given up on", async () => {
  const silent = (url, { signal } = {}) => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
  const outcome = await Promise.race([
    lookupAlbum({ artist: "A", album: "B" }, silent, 20).catch((e) => e),
    new Promise((resolve) => setTimeout(resolve, 1000, "still waiting")),
  ]);
  assert.equal(outcome.status, 502);
  assert.match(outcome.message, /MusicBrainz didn't answer/);
});

test("only covers from known image hosts can be fetched", () => {
  assert.ok(isAllowedCoverUrl("https://coverartarchive.org/release-group/1b022e01-4da6-387b-8658-8678046e4cef/front-500"));
  assert.ok(isAllowedCoverUrl("https://is1-ssl.mzstatic.com/image/thumb/Music/ab/600x600bb.jpg"));
  assert.ok(isAllowedCoverUrl("https://cdn-images.dzcdn.net/images/cover/abc/1000x1000.jpg"));
  assert.ok(isAllowedCoverUrl("https://e-cdns-images.dzcdn.net/images/cover/abc/1000x1000.jpg"));
  assert.ok(!isAllowedCoverUrl("http://is1-ssl.mzstatic.com/x.jpg"));
  assert.ok(!isAllowedCoverUrl("https://mzstatic.com.evil.example/x.jpg"));
  assert.ok(!isAllowedCoverUrl("https://evilmzstatic.com/x.jpg"));
  assert.ok(!isAllowedCoverUrl("https://user:pw@is1-ssl.mzstatic.com/x.jpg"));
  assert.ok(!isAllowedCoverUrl("https://is1-ssl.mzstatic.com:8443/x.jpg"));
  assert.ok(!isAllowedCoverUrl("https://169.254.169.254/latest"));
});

test("fetchCoverImage refuses other hosts, redirects off the allowlist, and non-images", async () => {
  let called = false;
  assert.equal(await fetchCoverImage("https://evil.example/x.jpg", async () => { called = true; }), null);
  assert.equal(called, false);

  const requested = [];
  const redirected = async (url) => {
    requested.push(url);
    return { ok: false, status: 302, headers: new Map([["location", "https://169.254.169.254/latest/meta-data"]]) };
  };
  assert.equal(await fetchCoverImage("https://is1-ssl.mzstatic.com/x.jpg", redirected), null);
  assert.deepEqual(requested, ["https://is1-ssl.mzstatic.com/x.jpg"]); // the off-list hop is never requested

  const html = async (url) => ({ ok: true, status: 200, url, headers: new Map([["content-type", "text/html"]]), arrayBuffer: async () => new ArrayBuffer(4) });
  assert.equal(await fetchCoverImage("https://is1-ssl.mzstatic.com/x.jpg", html), null);

  const img = async (url) => ({ ok: true, status: 200, url, headers: new Map([["content-type", "image/jpeg"]]), arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
  assert.deepEqual([...(await fetchCoverImage("https://is1-ssl.mzstatic.com/x.jpg", img))], [1, 2, 3]);

  // Cover Art Archive -> Internet Archive is the normal path and is followed.
  const caa = async (url) =>
    url.startsWith("https://coverartarchive.org/")
      ? { ok: false, status: 307, headers: new Map([["location", "https://ia800100.us.archive.org/x/front.jpg"]]) }
      : img(url);
  assert.equal((await fetchCoverImage("https://coverartarchive.org/release-group/1b022e01-4da6-387b-8658-8678046e4cef/front-500", caa)).length, 3);
});
