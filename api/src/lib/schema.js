// What a record and a wish list item may hold, and the checks applied to
// everything the browser sends before it is saved.
"use strict";

const LIMITS = { artist: 200, album: 200, year: 4, genre: 100, notes: 4000 };

// A wish list item holds the same details as a record, so "Got it" can move
// it into the collection as it is.
const RECORD = { required: ["artist", "album"], fields: ["artist", "album", "year", "genre", "notes"] };
const KINDS = { records: RECORD, wishlist: RECORD };

// Returns { value } with only known, trimmed fields, or { error }.
// partial: true for PATCH, where missing fields are left as they are.
function clean(kind, body, { partial = false } = {}) {
  const spec = KINDS[kind];
  if (!spec) return { error: "Unknown collection." };
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Send a JSON object." };
  const value = {};
  for (const f of spec.fields) {
    if (!(f in body)) continue;
    const raw = body[f] === null || body[f] === undefined ? "" : body[f];
    if (typeof raw !== "string" && typeof raw !== "number") return { error: `${f} must be text.` };
    const v = String(raw).trim();
    if (v.length > LIMITS[f]) return { error: `${f} is too long (at most ${LIMITS[f]} characters).` };
    value[f] = v;
  }
  if (value.year && !/^\d{4}$/.test(value.year)) return { error: "year must be four digits, like 1971." };
  for (const f of spec.required) {
    if (partial && !(f in value)) continue;
    if (!value[f]) return { error: `${f} is required.` };
  }
  return { value };
}

module.exports = { clean, KINDS, LIMITS };
