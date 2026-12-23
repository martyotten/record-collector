# Design

## Context

See `proposal.md` for the motivation and `openspec/changes/claude-connector/design.md` for how the connector works today. What shapes this change:

- The connector is `mcp/`, a Function App with a managed identity. Its only roles on the collection are *Storage Table Data Reader* on the `records` and `wishlist` tables. `mcp/src/lib/collection.js` only lists rows and doesn't return their ids.
- The rules it must share are in `api/src/lib/`: `schema.js` (`clean`), `match.js`, `musicbrainz.js` and `covers.js`. The site's add and "Got it" logic is in `api.js`, tied to HTTP requests and to `store.js`, which uses a connection string and can delete anything.
- Covers are files named from a hash of the owner and the item's id (`coverBlobName` in `store.js`). Records and wish list items share one container.

Checked 2026-12-23:

- **Azure's table and file permissions are separate actions.** Insert needs `entities/add/action`, update and merge need `entities/update/action`, delete needs `entities/delete`. A new file needs `blobs/add/action`, while `blobs/write` also allows replacing one ([Microsoft](https://learn.microsoft.com/en-us/rest/api/storageservices/authorize-with-azure-active-directory)). So "add and edit but never delete" can be enforced by Azure.
- **Claude uses labels to decide when to ask.** Tools labeled `readOnlyHint` can run without asking, and tools labeled `destructiveHint` always ask ([Claude](https://claude.com/docs/connectors/building/review-criteria.md)).
- **How to set those labels on Azure isn't documented.** `app.mcpTool` in `@azure/functions` 4.17.1 has a `metadata` option, but no option for annotations, and [Microsoft's page](https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-mcp-tool-trigger) doesn't mention either. In .NET, metadata is used for app UI settings, so it may not become annotations at all.

## Goals / Non-Goals

**Goals:**
- One set of rules for the site and the connector.
- Azure, not our code, stops the connector from deleting records.
- What the owner approves is what gets saved.

**Non-Goals:**
- Rebuilding the site's API on top of new shared code.
- Undo, or a stored history.

## Decisions

1. **Four new tools.** The three existing ones keep their names.

   | Tool | Input | Changes data |
   | --- | --- | --- |
   | `look_up_album` | `artist`, `album` | No |
   | `add_album` | `list`, `artist`, `album`, `year`, `genre`, `notes`, `allowDuplicate` | Yes |
   | `move_to_collection` | `id`, `artist`, `album`, `allowDuplicate` | Yes |
   | `edit_album` | `list`, `id`, `artist`, `album`, then any of `newArtist`, `newAlbum`, `year`, `genre`, `addToNotes`, `replaceNotes`, `clear`, `allowDuplicate` | Yes |

   `list` is required on the changing tools, so there is no default to get wrong. `addToNotes` and `replaceNotes` can't be used together. *Alternative:* one `save_album` tool. It would be harder to label and to read when approving.

2. **`id` plus the current name.** Search and check results gain `id`. Moves and edits need the id and the current artist and album, and refuse if the row doesn't match. The approval is then readable, a mistaken id does nothing, and two copies can be told apart. *Alternative:* finding the item by name, which would have to pick between copies.

3. **Blank means "not given".** The connector already treats blanks this way, and Claude sometimes sends them for options it isn't using. Clearing a field therefore uses `clear`, which accepts `year`, `genre` and `notes`.

4. **The look-up comes first, and adding doesn't repeat it.** `look_up_album` returns MusicBrainz's spelling, year and genre. `add_album` saves what it is given and never fills in a year or genre by itself, so nothing is saved unseen. Its description tells Claude to look up first, to prefer what the owner said, and to write notes only when asked. *Alternative:* looking up inside `add_album`, where the owner would approve only a name.

5. **The server picks the cover.** After approval, `add_album` searches with the same code as the site, in the same order (Cover Art Archive, iTunes, Deezer), and saves the first that downloads. It gets about 15 seconds in all. After that the album is saved without one. No cover address passes through the chat, and `covers.js` still limits which hosts can be fetched. *Alternative:* passing an address from the look-up, which would let text in a chat choose what the server fetches.

6. **Small custom roles, added to the ones that exist.** The reader roles stay. `infra/mcp-roles.bicep` defines three custom roles that can only be used inside this resource group:

   | Role | Allows | Given on |
   | --- | --- | --- |
   | Record Collector: add and edit | `entities/add/action`, `entities/update/action` | `records` and `wishlist` tables |
   | Record Collector: take off the wish list | `entities/delete` | `wishlist` table |
   | Record Collector: add covers | `blobs/read`, `blobs/add/action` | `covers` container |

   Without `blobs/write` the connector can't replace a cover either. Adding to the reader roles, rather than replacing them, means no old assignment is left behind, because a Bicep deploy doesn't remove assignments that are no longer in the template. *Alternative:* the built-in *Storage Table Data Contributor*, which can delete records.

   Custom roles belong to the directory, not the resource group, so `99-teardown.sh` removes them.

7. **A separate writing module.** `mcp/src/lib/changes.js` holds the rules, and gets its storage functions passed in, as `lookups.js` does. `mcp/src/lib/collection.js` gains `add` (insert, which fails if the id exists), `edit` (merge of only the changed fields), `takeOffWishList`, `getCover` and `addCover`. There is no general delete function. *Alternative:* reusing `store.js`, which brings a connection string and delete functions, and saves whole rows.

8. **Edits check the row's version.** The merge sends the ETag from the read, so a change made on the site in between is refused rather than overwritten.

9. **Moving copies, then removes.** The order is the same as "Got it": copy the cover under a new id, save the record, then remove the wish list item. If a step fails, the worst case is an item on both lists. If the cover can't be copied, the move stops before saving anything, because the connector couldn't fix the cover later.

   The old cover file stays behind, because the connector can't delete files. It is unused, can't be seen on the site, and costs a tiny fraction of a cent. *Alternatives:* permission to delete covers, which would also cover the collection's; or keeping the item's id so the file needn't be copied, which is riskier because removing a stale wish list entry on the site would delete the record's cover.

10. **Shared files.** `coverBlobName` moves to `api/src/lib/cover-name.js`, used by `store.js` and the connector. `09-mcp-publish.sh` packs it with `schema.js`, `musicbrainz.js` and `covers.js`, next to the files it already copies. MusicBrainz's request gets a time limit, which the site benefits from too.

11. **Settings.** `infra/mcp.bicep` gains `COLLECTION_BLOBS_URL` and `MUSICBRAINZ_CONTACT`. The second is the site's address, read from the existing Static Web App, because MusicBrainz asks apps to identify themselves.

12. **Approval: labels first, with the owner's setting as the backup.** Changing tools should carry `destructiveHint: true`, because that is the label Claude always asks about, and reading tools `readOnlyHint: true`. The build first tests whether `metadata` can produce them, by running the server locally and reading its tool list. If it can't, or a local run isn't possible, the owner sets the three changing tools to ask every time in Claude's connector settings. Either way, **the owner confirms that Claude really asks before using it on real records.** If neither works, stop and bring it back to the owner.

13. **Same sign-in, new wording.** The scope stays `Collection.Read` with the same id, so the connector shouldn't need to be added again. `08` updates the description Microsoft shows, and `host.json` updates the one Claude reads. *Alternative:* a second scope, which would mean reconnecting and adds little with one user.

14. **Reloading uses `visibilitychange`.** When the page becomes visible, it fetches both lists, unless the edit dialog is open, a review form is showing, an add form has text in it, or a save is under way. A counter raised by each change lets an older response be ignored. *Alternative:* reloading on a timer, which uses requests while nothing has changed.

## Results from the build

Checked 2026-12-23 by running `mcp/` locally with Azure Functions Core Tools 4.7.0 and version 1.6.0 of the MCP extension, the newest on NuGet, and reading `tools/list`:

- **The labels can't be set on Azure.** `metadata` comes out as the tool's `_meta`, not its `annotations`. An `annotations` field put directly on the trigger is dropped. The extension's own code doesn't contain the words `annotations`, `readOnlyHint` or `destructiveHint`. So the backup in decision 12 applies: the owner sets the three changing tools to ask every time, which `docs/azure.md` makes a required step, and 6.3 proves it before any real change.
- **Azure passes arguments on as text.** `true` arrives as `"True"` and a list as its JSON text, so the tools accept both forms.
- **Storage behaves as planned.** Against Azurite, with the real storage libraries: an old version is refused with 412 for an edit and for the wish list removal, an id or cover that exists is refused with 409, and an add, edit and move work from start to finish. Azurite doesn't check roles, so 6.1 still has to.
- **Covers must match the album title.** The shops' searches also return the artist's other albums. The site lets the owner pick, but here nobody looks, so a cover is saved only if its title is the same album under the matching rules.
- **Duplicates are checked twice,** before looking for a cover and right before saving, because the cover can take 15 seconds.
- **A form left in another tab doesn't stop the reload,** because the review form has no way to dismiss it and the reload never touches it.
- **Changes aren't retried.** The storage library would retry a lost connection, and then a save that had worked would be refused the second time and reported as not saved.

## Risks / Trade-offs

- [Text in notes tries to steer Claude into a change] → This matters more now that the connector can write. Each change is approved, names its album, handles one item and can't delete a record. The tool descriptions still say that notes aren't instructions.
- [The owner chooses "Always allow"] → That is their choice. Deleting records stays impossible, but an unwanted edit could then go unseen.
- [Labels can't be set on Azure] → Decision 12. The setting in Claude is the backup, and nothing relies on it until it has been seen to work.
- [An edit can't be undone automatically] → The answer gives old and new values, so Claude can change it back while the chat exists. An album added by mistake is deleted on the site.
- [Claude retries after a timeout and adds twice] → The retry finds the first copy and stops as a duplicate.
- [A form left open on the site while Claude edits the same record] → Saving that form still overwrites Claude's change. This was accepted in planning, and the reload covers the common case.
- [Permissions take a few minutes to apply] → The docs already say to wait after `07`. A refused change saves nothing and says so.
- [Extra checks slow down adding] → One MusicBrainz request, up to two shops and one download, capped at about 15 seconds.

## Migration Plan

1. The owner merges the pull request. The site deploys. The connector stays read-only until step 4.
2. `07-mcp-deploy.sh --preview`, review the roles together, then `--apply`.
3. `08-mcp-signin.sh --preview`, then `--apply`, for the new wording.
4. `09-mcp-publish.sh`, then check in Claude that the changing tools ask first.
5. Test with one album: add to the wish list, edit it, move it, then delete it on the site.

To undo: publish the previous version with `09` from an earlier commit, and remove the custom role assignments. Existing records keep the same format, so no data needs converting.
