// The only place the Anthropic API key is used. It comes from the
// ANTHROPIC_API_KEY app setting, which scripts/azure/05-app-settings.sh copies
// from Key Vault. The browser never sees it: the page sends a photo or a
// title to /api/identify or /api/notes, and this file calls Claude.
"use strict";

const Anthropic = require("@anthropic-ai/sdk");

const MODEL = () => process.env.CLAUDE_MODEL || "claude-opus-5-5";

let client;
function getClient() {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw Object.assign(new Error("The Anthropic API key isn't set up yet. Run scripts/azure/05-app-settings.sh."), { status: 503 });
  }
  return (client ||= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 60_000 }));
}

const IDENTIFY_SCHEMA = {
  type: "object",
  properties: {
    found: { type: "boolean", description: "true if the photo shows an identifiable album cover" },
    artist: { type: "string" },
    album: { type: "string" },
    year: { type: "string", description: "Four-digit original release year, or empty if unsure" },
    genre: { type: "string", description: "One or two words, e.g. 'Jazz' or 'Indie Rock'" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
  },
  required: ["found", "artist", "album", "year", "genre", "confidence"],
  additionalProperties: false,
};

const NOTES_SCHEMA = {
  type: "object",
  properties: {
    genre: { type: "string", description: "One or two words, e.g. 'Soul' or 'Post-Punk'" },
    notes: { type: "string", description: "Two to four sentences for a collector" },
  },
  required: ["genre", "notes"],
  additionalProperties: false,
};

// One structured call. Returns the parsed JSON object, or throws with a
// status the API layer can show.
async function ask({ content, schema, system, effort }) {
  const response = await getClient().beta.messages.create({
    model: MODEL(),
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default", // if a safety check declines, the API retries on a fallback model
    system,
    output_config: { effort, format: { type: "json_schema", schema } },
    messages: [{ role: "user", content }],
  });
  if (response.stop_reason === "refusal") {
    throw Object.assign(new Error("Claude declined this request."), { status: 422 });
  }
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error("Claude's answer couldn't be read. Try again."), { status: 502 });
  }
}

const ALLOWED_MEDIA = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

// Photo of a record cover -> { found, artist, album, year, genre, confidence }
async function identifyCover(imageBase64, mediaType) {
  if (!ALLOWED_MEDIA.has(mediaType)) throw Object.assign(new Error("Send a JPEG, PNG, WebP or GIF photo."), { status: 400 });
  return ask({
    system:
      "You identify vinyl record album covers from photos for a collector's catalog. " +
      "Photos may be taken in a shop, at an angle, in shrink wrap or under glare. " +
      "If you cannot tell which album it is, set found to false and leave the text fields empty rather than guessing.",
    effort: "medium",
    schema: IDENTIFY_SCHEMA,
    content: [
      { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
      { type: "text", text: "Which album is this? Give the artist, album title, original release year and genre." },
    ],
  });
}

// Artist + album -> { genre, notes }
async function albumNotes({ artist, album, year }) {
  return ask({
    system:
      "You write short, accurate liner-style notes for a record collector's catalog: why the album matters, " +
      "its sound, and one notable fact (a single, the label, the producer). No hype, no markdown. " +
      "If you don't know the album, say so plainly in the notes and give your best genre for the artist.",
    effort: "low",
    schema: NOTES_SCHEMA,
    content: [{ type: "text", text: `Artist: ${artist}\nAlbum: ${album}${year ? `\nYear: ${year}` : ""}` }],
  });
}

module.exports = { identifyCover, albumNotes, IDENTIFY_SCHEMA, NOTES_SCHEMA };
