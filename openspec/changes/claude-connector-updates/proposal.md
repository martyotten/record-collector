# Proposal

## Why

The collector can ask Claude about their records, but has to open the site to change anything. They want to say "I just bought Pastel Blues" or "note that the sleeve is torn" in the Claude app and have the real collection updated, without risking the collection.

## What Changes

- Claude can **look up** an album's spelling, year and genre in MusicBrainz, so the collector approves exactly what will be saved.
- Claude can **add** an album to the collection or wish list. The first cover found online is saved with it.
- Claude can **move** a wish list item to the collection, with its details and cover.
- Claude can **edit** artist, album, year, genre and notes in either list. New notes go after the old ones unless the collector asks to replace them. The answer shows old and new values.
- Every change handles one album and asks for approval first.
- Adding, moving or renaming stops when it would create a duplicate, shows the match, and continues only if the collector says so. Adding something that is on the wish list to the collection points Claude to the move instead.
- Azure lets the connector add and edit, but **not delete from the collection**. Its only removal is taking a wish list item off the list when it moves.
- The site reloads its lists when the collector returns to its tab, unless they are in the middle of a form.
- The connector's sign-in stays the same. Its descriptions no longer say it can't change anything.

Not in this change: deleting, choosing or changing covers, saving photos from a chat, changing several albums in one call, a history of changes, a duplicate check when editing on the site, and a separate sign-in permission for changes.

All of this was settled in two rounds of Grill Me questions on 2026-12-23. The smaller choices made while writing the plan are in `design.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `claude-connector`: no longer read-only. Adds look-up, add, move and edit, with approval, duplicate checks and limits on what the connector can remove. Search and check results also identify each item, so Claude can say which one to change.
- `collection`: the site reloads its lists when the collector returns to the tab.

`claude-connector` isn't in `openspec/specs/` yet, because the change that created it hasn't been archived. **Archive `claude-connector` before archiving this change.** Building doesn't have to wait for that.

## Impact

- `mcp/`: four new tools, a module that writes, updated descriptions, and one new dependency, `@azure/storage-blob`, which the site already uses.
- `api/src/lib/`: the connector shares the site's field checks, MusicBrainz look-up and cover search. The rule for naming cover files moves to a small file both can use. The site's API behaves as before.
- `infra/mcp-roles.bicep` and `infra/mcp.bicep`: three small custom Azure roles and two new settings. The roles need a preview and the owner's approval before they are applied.
- `scripts/azure/`: `08` gets new permission wording, `09` packs more shared files, and `99` removes the custom roles.
- `app/app.js`: reloading on return.
- `docs/azure.md` and tests.
- Delivered as one pull request. Then the owner runs `07`, `08` and `09`. No new Azure resources that cost money, and the Anthropic API key isn't used.
