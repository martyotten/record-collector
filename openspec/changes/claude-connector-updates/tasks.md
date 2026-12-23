# Tasks

Groups 1 to 5 are one pull request. Group 6 needs the owner, after it merges.

## 1. Shared rules

- [x] 1.1 Move `coverBlobName` to `api/src/lib/cover-name.js` and use it in `store.js`. Verify the existing site tests pass unchanged
- [x] 1.2 Write a failing test in `tests/covers.test.js` or `tests/api.test.js` that a MusicBrainz request that never answers is given up on, then add the time limit to `musicbrainz.js`. Verify it passes
- [x] 1.3 Load `schema.js`, `musicbrainz.js`, `covers.js` and `cover-name.js` through `mcp/src/lib/shared.js`, and pack them in `09-mcp-publish.sh`. Extend the test that the unpacked package loads nothing from the repo, and verify it passes

## 2. Labels that make Claude ask

- [x] 2.1 Find out whether `app.mcpTool` can publish `readOnlyHint` and `destructiveHint`: run `mcp/` locally with Azure Functions Core Tools and read `tools/list`, trying `metadata` first. Record the result and the evidence in `design.md`. If a local run isn't possible, record that and leave the answer to 6.3
- [x] 2.2 If they can be set, write a failing test that every reading tool has `readOnlyHint` and every changing tool has `destructiveHint`, then add them to the tool registration helper. Verify the test passes. If not, verify that `docs/azure.md` makes the "ask every time" setting a required step

## 3. Tools

- [x] 3.1 Write failing tests that `search_records` and `check_album` return each item's `id` and that logs don't, then add it. Verify they pass
- [x] 3.2 Write failing tests for new functions in `mcp/src/lib/collection.js`: adding never replaces a row, editing sends only changed fields with the version that was read, only the wish list has a removal, a cover is never replaced, and only the owner's rows and files are touched. Add the functions and the `@azure/storage-blob` dependency. Verify they pass
- [x] 3.3 Write failing tests for `look_up_album` (found, not found, MusicBrainz down, matches on both lists), then the tool. Verify they pass and that nothing is written
- [x] 3.4 Write failing tests for `add_album`: both lists, exact details saved, bad year, duplicates on each list, already on the wish list, `allowDuplicate`, first cover failing and the second used, no cover, and covers running out of time. Then add the tool. Verify they pass
- [x] 3.5 Write failing tests for `move_to_collection`: details and cover carried over, already owned, `allowDuplicate`, id and name that don't match, item gone, cover copy failing, and removal failing. Then add the tool. Verify they pass, and that no failure loses the album
- [x] 3.6 Write failing tests for `edit_album`: each field on both lists, old and new values, blanks ignored, `clear`, notes added and replaced, notes too long, renaming into a duplicate, editing one of two copies, id and name that don't match, and a change made at the same time. Then add the tool. Verify they pass
- [x] 3.7 Write failing tests for refused saves, lost connections and logs without album details, then the handling. Verify they pass
- [x] 3.8 Update the tool descriptions, `host.json` (instructions and version) and the test that there are exactly three read-only tools. Verify a test finds the seven tools and no text saying the connector can't change anything

## 4. Azure permissions, scripts and documentation

- [x] 4.1 Write failing tests in `tests/mcp-infra.test.js` for the exact actions and scopes of the three custom roles, including that nothing allows deleting from `records` or deleting or replacing covers. Then update `infra/mcp-roles.bicep`. Verify they pass and `az bicep build` succeeds
- [x] 4.2 Add `COLLECTION_BLOBS_URL` and `MUSICBRAINZ_CONTACT` to `infra/mcp.bicep`. Verify with a test and `az bicep build`
- [x] 4.3 Update the permission wording in `08-mcp-signin.sh` and show it in `--preview`. Verify with tests that the scope's name and id are unchanged and that running it again keeps both registrations and the secret
- [x] 4.4 Make `99-teardown.sh` remove the three custom roles. Verify with a test using the fake `az`, including when they don't exist
- [x] 4.5 Update `docs/azure.md` and the connector's line in `.claude/CLAUDE.md`: the new tools, what the connector can and can't do, how to make Claude ask every time, the upgrade order `07`, `08`, `09`, and which shared files need `09` again. Verify every script, setting and role it names exists

## 5. Site

- [x] 5.1 Reload both lists on return in `app/app.js`, with the exceptions in the spec. Verify in a local browser run: a record added elsewhere appears; the tab, search and opened rows stay; an open dialog, review form or typed text prevents it; a failed reload changes nothing; and a save during a reload isn't undone
- [x] 5.2 Run the full test suite and verify it passes

## 6. Go live, with the owner

- [ ] 6.1 Have the owner run `07 --preview` and review the roles together, then `--apply`. Verify in Azure that the connector's identity has only the reader roles and the three custom roles on the collection's storage, and none that can delete records
- [ ] 6.2 Have the owner run `08 --preview`, `08 --apply` and `09`. Verify `09` reports a 401 without sign-in and that Claude still answers a look-up without reconnecting
- [ ] 6.3 Before any change is approved, have the owner ask Claude to add a test album and decline. Verify Claude asked, showed the details, and saved nothing. If it doesn't ask, set the changing tools to ask every time and repeat. If it still doesn't, stop
- [ ] 6.4 Have the owner add a test album to the wish list, add a note, move it to the collection, and try to add it again. Verify each step on the site after returning to its tab, that the cover came along, and that the last one stops as a duplicate. The owner then deletes it on the site
- [ ] 6.5 Verify in Application Insights that the logs hold no album details, and record the results in `design.md`

## Workflow follow-up

- Before the pull request, run `/code-review` and `/security-review`, fix what they find, and put the results in the description.
- The owner merges. End the build with the skills log.
- Archive `claude-connector` first, then this change. The owner types `/openspec-archive-change` for each.
