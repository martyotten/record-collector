# Proposal

## Why

A wish list item holds only artist, album and notes. Adding one from the Wish List tab skips the album lookup. When the collector chooses "Add to wish list" on the Add, Scan or Shop review form, the year, genre and chosen cover are thrown away. So "Got it" has to look the album up again and make the collector go through the whole review form a second time for a record they already checked. The collector wants a wish list item to carry everything a record does, and "Got it" to move it into the collection in one tap.

## What Changes

- A wish list item holds the same fields as a record: artist, album, year, genre, notes and an optional stored cover.
- The Wish List tab's add form becomes the same artist and album lookup as Add. It opens the same review form (year, genre, notes, cover choice, "Write notes and genre with Claude"), with "Add to wish list" as the main action.
- "Add to wish list" on any review form (Add, Scan, Shop) keeps the year, genre and chosen cover, as well as the artist, album and notes.
- Wish list rows show the cover thumbnail, year and genre as well as artist, album and notes.
- **BREAKING (behavior):** "Got it" no longer opens the Add review form. One tap moves the item into the collection with all its details and its cover, and takes it off the wish list. If the record is already owned, the app asks first whether to add another copy.
- A new API action, `POST /api/wishlist/{id}/got`, makes the move on the server so the cover is copied, not downloaded again.
- Removing a wish list item also deletes its cover.
- Items saved before this change (artist, album and notes only) keep working. "Got it" moves them as they are, and the collector can add a year, genre or cover later from Collection.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `wish-list`: items hold full record details and a cover. Adding uses the lookup and review form. Rows show the extra details. "Got it" moves the item straight into the collection after a duplicate check. Removing an item deletes its cover.
- `add-records`: "Review before saving" now says that adding to the wish list keeps every field and the chosen cover.

## Impact

- `api/src/lib/schema.js`: wish list fields become the same as record fields.
- `api/src/lib/api.js`: cover handling on POST, PATCH and DELETE applies to wish list items too. New "got it" handler.
- `api/src/functions/routes.js`: new route `wishlist/{id}/got`.
- `app/index.html`, `app/app.js`, `app/app.css`: the Wish List add form becomes a lookup plus review form, the review form gets a wish-first mode, saving to the wish list sends every field and the cover, wish list rows get richer, and "Got it" calls the new action.
- `tests/api.test.js`, `tests/site.test.js`: new tests for wish list fields and covers and for the "got it" move.
- No new dependencies and no infrastructure changes. Existing Table rows need no migration.
