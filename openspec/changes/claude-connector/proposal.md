# Proposal

## Why

The collector can only check their records by opening the site. They want to ask Claude, on any device, questions like "do I own Rumours?" in a record shop, and get the answer from their real data. It is also a way to learn how to build an MCP server and run it on Azure Functions with Microsoft Entra sign-in.

## What Changes

- A new, separate Azure Function App runs an MCP server that Claude connects to as a custom connector.
- Claude gets three look-up tools: search the collection and wish list, check whether an album is owned or wished for, and summarize the collection.
- The server can only read. It has no tool that changes anything, and its Azure role can't write to the collection's tables.
- Only the owner's Microsoft account can connect, even if other people are invited to the site. The app's per-person data rule stays the same.
- The work comes in two stages. Stage 1 proves the sign-in with one test tool that returns no collection data. Stage 2 adds the look-ups, and starts only if stage 1 works.
- New numbered scripts create the Function App, set up sign-in and publish the server. The first two offer a preview before changing Azure.
- `docs/azure.md` explains the pieces, setup, secret renewal, and how to disconnect.

Not in this change: adding or editing records from Claude, a pressing field, covers, access for other people, buying a domain, and publishing the server automatically from GitHub.

### Assumptions to confirm

The owner went from the first round of planning questions straight to this proposal, so the recommended answers are used here: look-ups only; collection, wish list and notes all visible to Claude; no pressing field; owner only; a personal Claude plan; sign-in test first; stop and ask before buying a domain; and Azure's MCP extension rather than the general toolkit. The owner has said the server doesn't need a friendly address.

## Capabilities

### New Capabilities

- `claude-connector`: what Claude can look up through the connector, who can connect, and the limits on its access.

### Modified Capabilities

None. The site's pages, `/api` routes and sign-in are unchanged.

## Impact

- New `mcp/` folder: the Function App's code, with its own `package.json`.
- Reuses the album matching in `api/src/lib/match.js`, and the search code from the planned "Ask my collection" change. **Stage 2 depends on that search code being merged.** Stage 1 does not.
- New `infra/mcp.bicep`, `infra/mcp-roles.bicep` and `infra/mcp-auth.bicep`, scripts `07` to `09` in `scripts/azure/`, and updates to `config.sh` and `99-teardown.sh`.
- New Azure resources: a Flex Consumption Function App and plan, a small storage account for the app's own files, Application Insights with a daily limit, and two Entra app registrations.
- New dependencies, in `mcp/` only: `@azure/functions`, `@azure/data-tables`, `@azure/identity`.
- Tests run in the existing GitHub Actions workflow.
- The server does not use the Anthropic API key. Chats count toward the owner's Claude plan.
