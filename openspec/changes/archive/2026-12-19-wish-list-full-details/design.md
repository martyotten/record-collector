# Design

## Context

- `api/src/lib/api.js` has one `collectionHandler(kind)` for records and the wish list. Cover handling (`coverFrom`, `putCover`, `removeCover`) only runs when `kind === "records"`.
- Covers are blobs named `<owner hash>/<item id>.jpg` and served by `GET /api/covers/{id}`. That route only uses the id, so a wish list item's cover is served the same way with no change.
- `schema.js` limits wish list items to `artist`, `album` and `notes`. Unknown fields are dropped, which is why the year, genre and cover from "Add to wish list" are lost today.
- In `app/app.js`, `reviewForm(container, initial, opts)` builds the shared review form. Its `saveWish` sends only artist, album and notes. `gotIt` opens Add and deletes the item after a save.
- The Wish List tab has its own small form (artist, album, notes) that posts straight to `/api/wishlist`.

## Goals / Non-Goals

**Goals:**
- Wish list items and records share one shape and the same cover handling.
- "Got it" works even if a step fails partway, and never loses the record.
- Reuse `reviewForm` and the lookup flow instead of building a second form.

**Non-Goals:**
- Editing a wish list item after it is added. The collector can remove it and add it again. This could come later through the same review form and PATCH.
- Backfilling year, genre or cover on existing wish list items.
- Changing the share text format.
- A "Got it" that opens a form first.

## Decisions

1. **One field list for both kinds.** `KINDS.wishlist.fields` becomes the same list as `records`. *Alternative:* a separate wish list schema. That was rejected because the two kinds need to stay in step if record fields grow.

2. **Cover handling for both kinds.** The `kind === "records"` guards around covers on POST, PATCH and DELETE are removed, so a wish list item stores and removes its cover exactly like a record does, including the "couldn't be downloaded" warning.

3. **A server-side move: `POST /api/wishlist/{id}/got`** with an optional `{ allowDuplicate: true }`. Steps:
   1. Load the wish list item (404 if missing).
   2. Check it against owned records with `findMatches`. If there's a match and `allowDuplicate` isn't set, answer 409 "You already own this record." with the duplicates.
   3. Build a record with a **new id**, the item's fields and new timestamps. If the item has a cover, copy the blob bytes (`getCover`, then `putCover` under the record id) and set `hasCover`. Save the record.
   4. Delete the wish list item and its cover.
   5. Answer 201 with `{ record, removed: <wish id> }`.

   *Alternatives:* (a) The browser posts to `/records` with the item's fields and then deletes the item. That would make the cover download from the original site again, or need the browser to send the image bytes. It also adds a round trip and a gap where the record has no cover. (b) Reusing the wish item's id as the record id. That would mean no blob copy, but it ties two tables' keys together, and a second copy of a record would clash. A new id plus a copy is simpler to reason about.

   The order (save the record first, then delete the item) means a failure partway leaves a duplicate, never a lost record. If deleting the item fails, the handler still answers 201 with a warning, and the item stays on the list for the collector to remove.

4. **Route.** A new Functions route `wishlist-got` at `wishlist/{id}/got` (POST only), handled by a new `wishlistGotHandler` wrapped in `guarded`. It is kept separate from `wishlist/{id?}` so that handler's method checks stay as they are.

5. **Review form gets a `primary` option.** `reviewForm(..., { primary: "wish" })` makes "Add to wish list" the first (main) button and "Save to collection" the secondary one. The default stays as it is. `saveWish` sends `values()` plus `coverFields()`, the same as `saveRecord`.

6. **Wish List tab.** The artist/album/notes form becomes an artist/album form with a "Look up album" button. On submit it runs the same lookup as Add (`lookup()`) and opens `reviewForm` in a `#wish-review` container below, with `primary: "wish"` and the online covers. After it is added, the form resets and the review closes.

7. **Wish list rows** reuse the collection's album-row look: a thumbnail (`/api/covers/{id}` when `hasCover`, otherwise the placeholder), "Artist – Album", a line with year and genre, and the notes. The "Got it" and "Remove" buttons stay as they are.

8. **"Got it" in the browser.** It disables the button, calls the new action, and on 409 uses `confirm("You already own this record. Add another copy?")` to retry with `allowDuplicate`. On success it adds the record to `state.records`, removes the item from `state.wishlist`, redraws, and shows "Moved “Album” to your collection." in `#wish-status`. If the collector declines, it shows "Not moved." and the item stays.

## Risks / Trade-offs

- [The blob copy doubles a cover's storage for a moment] → The wish list cover is deleted straight after. Covers are small (under 5 MB, usually around 100 KB).
- [Deleting the item fails after the record is saved] → The record is kept, the item stays, and the response carries a warning so the app can say "Moved, but couldn't take it off the wish list. Remove it by hand."
- [Older items move into the collection with few details] → This is expected (see the proposal). The collector can edit them from Collection, which already offers lookup of covers and Claude notes.
- [The Wish List tab gets a longer flow for a quick jot] → The collector can type the artist and album and add straight away from the review form. The lookup adds one tap and fills in the details for "Got it" later.

## Migration Plan

No data migration. Existing Table rows simply lack the new columns, and the code treats missing fields as empty. Rolling back the code leaves the extra columns in place, which the old code ignores. Wish list covers already stored stay as unused blobs until the item is removed.
