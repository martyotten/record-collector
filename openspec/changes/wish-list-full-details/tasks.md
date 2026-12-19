# Tasks

## 1. Wish list items hold full details and a cover (API)

- [x] 1.1 Write failing tests in `tests/api.test.js`: a wish list POST keeps year, genre and notes and rejects year "71" with 400; a POST with `coverUrl` or `coverData` stores a cover (`hasCover: true`, served by `/api/covers/{id}`); DELETE removes the cover. Verify they fail with `node --test tests/api.test.js`
- [x] 1.2 Make `KINDS.wishlist.fields` the same as records in `api/src/lib/schema.js`, and remove the records-only guards on cover handling in `collectionHandler` (POST, PATCH, DELETE). Verify 1.1 passes and the existing record and wish list tests still pass

## 2. "Got it" moves an item into the collection (API)

- [x] 2.1 Write failing tests for `wishlistGotHandler`: moving an item with a cover creates a record (new id, same fields, `hasCover`, cover bytes readable under the record id), removes the item and its cover, and answers 201; an owned match answers 409 and changes nothing; `allowDuplicate: true` moves it anyway; a missing id answers 404; signed-out callers get 401. Verify they fail
- [x] 2.2 Add `wishlistGotHandler` to `api/src/lib/api.js` (load, duplicate check, save record with copied cover, then delete item and cover, with a warning if that delete fails) and register `wishlist-got` at `wishlist/{id}/got` (POST) in `api/src/functions/routes.js`. Verify 2.1 passes, and that `tests/site.test.js` still finds every route behind the collector role

## 3. Adding to the wish list uses lookup and the review form (page)

- [x] 3.1 Give `reviewForm` a `primary: "wish"` option that puts "Add to wish list" first as the main button, and make `saveWish` send every field plus `coverFields()`. Check that the Add, Scan and Shop review forms are unchanged apart from the wish list now keeping year, genre and cover
- [x] 3.2 Replace the Wish List tab form in `app/index.html` with artist, album and "Look up album", plus a `#wish-review` container. In `app/app.js`, run `lookup()` and open `reviewForm` with `primary: "wish"`, then reset the form and close the review after adding. Check by hand on the preview site, or with the local Playwright run, that looking up "Nina Simone – Pastel Blues" opens the form with year, genre and covers, and that adding it lists it
- [x] 3.3 Show wish list rows with a cover thumbnail or placeholder, "Artist – Album", a year and genre line, and notes, reusing the collection's album-row styles in `app/app.css`. Verify an older item with only artist, album and notes still shows correctly
- [x] 3.4 Add a test in `tests/site.test.js` that the Wish List tab has a "Look up album" form and no notes-only form, and that `app.js` posts to `wishlist/{id}/got`. Verify it passes

## 4. "Got it" in one tap (page)

- [x] 4.1 Rewrite `gotIt` to call `POST /api/wishlist/{id}/got`, confirm and retry with `allowDuplicate` on 409, update `state.records` and `state.wishlist`, redraw, and show "Moved “Album” to your collection." (or the warning) in `#wish-status`. Verify by hand that the item leaves the list, appears in Collection with its cover, and that declining the duplicate prompt leaves it on the list with "Not moved."

## 5. Finish

- [x] 5.1 Run `npm ci --prefix api && node --test tests/*.test.js` and verify every test passes
- [x] 5.2 Run the accessibility check (labels, focus after "Got it" and after adding, status announcements) on the Wish List tab and fix what it finds

## Workflow follow-up

- Run `/code-review` and `/security-review` on the branch, fix what they find, and put their results in the PR description.
- Open the PR, try the preview site, and merge when the owner says so.
- After merge, the owner types `/openspec-archive-change` so `openspec/specs/` matches the app.
