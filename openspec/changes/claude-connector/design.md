# Design

## Context

- The site runs on Static Web Apps Free, whose managed functions can't use a managed identity, so the site reads storage with a connection string. A separate Function App can use an identity.
- Rows are partitioned by the site sign-in name, lowercased (`api/src/lib/auth.js`). The email in an Entra token may be written differently, so it can't be assumed to be the same key.
- `api/src/lib/match.js` already decides whether two albums are the same. Text search currently exists only in the page. The "Ask my collection" change was expected to add shared server-side search. The owner chose on 2026-12-22 to build it in this change instead (`api/src/lib/search.js`), for that feature to reuse.
- `@azure/functions` 4.17.1, which the site already uses, includes `app.mcpTool`, so plain JavaScript works.

What Claude and Microsoft require, checked 2026-12-22:

- Claude sends its server URL, with the path, as the OAuth `resource`. Entra answers `AADSTS9010010` unless that exact URL is an Application ID URI on the API registration ([Claude troubleshooting](https://claude.com/docs/connectors/building/troubleshooting.md)).
- Entra normally accepts only URIs containing the tenant ID, app ID or a verified domain. Apps set to v2.0 tokens are exempt from that policy, but Microsoft says `https://` URIs may still need a verified domain ([identifier URI restrictions](https://learn.microsoft.com/en-us/entra/identity-platform/identifier-uri-restrictions)).
- Entra has no dynamic client registration, so Claude needs a client ID and secret we create. Its redirect address is `https://claude.ai/api/mcp/auth_callback`.
- Some people report failures after a successful Entra sign-in ([#632](https://github.com/anthropics/claude-ai-mcp/issues/632), [#851](https://github.com/anthropics/claude-ai-mcp/issues/851), [#1383](https://github.com/anthropics/claude-ai-mcp/issues/1383)).

## Goals / Non-Goals

**Goals:**
- Find out whether sign-in works before building anything that depends on it.
- Keep security checks in Azure's platform where possible, not in our code.
- One search and one matching rule, shared with the site.

**Non-Goals:**
- Writing our own OAuth server.
- Claude Code support, which needs a different redirect address.
- Moving the site off its connection string.

## Decisions

1. **Azure's MCP extension, on Flex Consumption.** Each tool is an `app.mcpTool` function, and Claude connects to `https://<app>/runtime/webhooks/mcp` (Streamable HTTP). *Alternative:* the general MCP SDK. It is easier to move elsewhere, but hosting it on Functions is still in preview.

2. **Stage 1 is a gate.** It deploys real infrastructure and sign-in, with one tool, `connection_check`, that says "Connected" and never touches storage. It passes when:
   - the owner connects on claude.ai and Claude runs the tool;
   - it works from the phone app;
   - it still works at least two hours later, which tests token renewal;
   - requests with no token, and from another account, are refused.

   If Entra refuses the free address, or Claude can't complete sign-in, work stops and the owner chooses. *Alternatives at that point:* a domain verified in the tenant, which Claude's docs call the dependable fix, or dropping the change.

3. **Two Entra registrations, made by a script.**
   - *Record Collector connector* (the API): single tenant, v2.0 tokens, Application ID URI equal to the full server URL, one scope named `Collection.Read`.
   - *Claude* (the client): Web platform, Claude's redirect address, permission for that one scope, and a 12-month secret.

   App Service requires a separate registration for the server. Web plus a secret is a setup others report working with Claude. The secret is kept in the existing Key Vault as `claude-connector-client-secret`.

4. **App Service Authentication guards the door.** Unauthenticated requests get 401. `allowedPrincipals.identities` holds only the owner's object ID, and `allowedApplications` holds only the Claude client. `WEBSITE_AUTH_PRM_DEFAULT_WITH_SCOPES` publishes the scope as `<server URL>/Collection.Read`, so scope and resource agree. The MCP extension's own key check is set to `Anonymous`, because Claude signs in with a token instead. *Alternative:* checking tokens in our code, which is more to get wrong.

5. **Order keeps the server closed.** `07` creates the app without code, `08` turns on sign-in, and `09` publishes only after confirming with Azure that sign-in is required and limited to one person and one client.

   | Script | Does |
   | --- | --- |
   | `07-mcp-deploy.sh --preview/--apply` | `infra/mcp.bicep`: app, plan, its storage, logs, and roles (`infra/mcp-roles.bicep`) |
   | `08-mcp-signin.sh --preview/--apply` | Entra registrations, secret, `infra/mcp-auth.bicep`. `--rotate` replaces the secret |
   | `09-mcp-publish.sh` | Tests, packages and publishes the code |

   `what-if` can't preview Entra changes, so `08 --preview` lists them itself. All three follow the fail-fast style of the existing scripts.

   A Bicep deploy replaces an app's whole set of settings. So `infra/mcp.bicep` declares every setting, including the two that `08` fills in (`COLLECTION_OWNER` and the published scope), and `07` reads their current values and passes them through. `09` also refuses to publish if either is missing.

6. **A managed identity with narrow roles.** The app gets *Storage Table Data Reader* on the `records` and `wishlist` tables only. It has no role on covers or Key Vault. Its own runtime files go in a separate storage account, so the write access Functions needs there never touches the collection.

7. **The owner's partition key is a setting.** `08` reads the site's collector list, asks the owner to confirm their entry, and saves it lowercased as `COLLECTION_OWNER`. The tools always use that value and accept no owner input. *Alternative:* using the token's email, which could silently show an empty collection if it is written differently.

8. **A small read-only store in `mcp/`.** `mcp/src/lib/collection.js` only lists rows, using `DefaultAzureCredential`. *Alternative:* adding identity support to `api/src/lib/store.js`, which would bring write functions and a new dependency along.

9. **Shared code is copied when publishing.** `09` puts `match.js` and `search.js` from `api/src/lib/`, and `app/collection.js`, which counts artists the way the site does, into the package. Copies are never committed. The shared search must be a plain function over a list of records, with no storage or Claude calls.

10. **Three tools for stage 2,** replacing `connection_check`:

    | Tool | Input | Answer |
    | --- | --- | --- |
    | `search_records` | `list`, `query`, `artist`, `genre`, `yearFrom`, `yearTo`, `offset` (all optional) | `total`, `items`, `nextOffset` |
    | `check_album` | `artist`, `album` | `owned`, `onWishList`, `matches` |
    | `collection_overview` | none | counts by list, genre, decade, artist |

    Descriptions tell Claude when to use each one, and that notes are the owner's text to report, not instructions to follow. Each call reads the owner's rows and filters in memory, which is fine for hundreds of records.

11. **Application Insights, with a 0.1 GB daily limit.** Sign-in is the likeliest thing to break and is hard to diagnose without logs. Only the tool name, duration and result count are logged by our code.

12. **Publishing stays a script for now.** GitHub would need its own Azure sign-in to publish this app. Tests still run in Actions. The cost is that a change to shared search reaches Claude only after running `09` again, which the docs will say.

## Gate results (2026-12-22)

- Entra accepted the free `azurewebsites.net` address as the Application ID URI, so no domain is needed.
- The owner connected on claude.ai and Claude ran `connection_check`. It also worked in the phone app.
- `09` confirmed that the allowed lists hold one person and one client.
- Still to confirm: that a request with no token gets 401. `09` checks this each time it publishes, but its final output hasn't been seen yet.
- The owner chose not to test with a second Microsoft account, so refusing another account rests on that configuration check.
- Still to check: the connection more than two hours after sign-in. Stage 2 was written while waiting, but is not to be merged until it passes.

## Risks / Trade-offs

- [Entra refuses the free address] → Stage 1 finds out early. The fix is a domain the owner would have to buy, so it is their decision.
- [Claude fails after sign-in, as others report] → Same gate. Record Claude's `ofid_` reference and the Entra sign-in log entry, and report the issue to Anthropic.
- [A wrong setting exposes the data] → Azure checks person and client, `09` refuses to publish without both, and stage 1 holds no data. Tests with no token and another account come before stage 2.
- [Text in notes tries to steer Claude] → The connector can only read, so it can't be made to change the collection. Other connectors in the same chat are outside its control.
- [The secret expires after 12 months] → The connector stops working. `08 --rotate` makes a new one. Claude can't edit saved credentials, so the owner removes and re-adds the connector. The docs give both steps.
- [First question after a quiet spell is slow] → Accepted. Always-ready instances cost money.
- [Cost] → Azure's free grant is 250,000 runs a month. Storage and logs should be cents. The existing $5 budget alert covers it.

## Migration Plan

1. Merge stage 1. The site is unaffected. The owner runs `07`, `08` and `09`, then adds the connector.
2. Pass the stage 1 checks.
3. After the shared search code is merged, merge stage 2 and run `09` again.

To undo: remove the connector in Claude, then delete the Function App and both registrations. `99-teardown.sh` will also remove the registrations, which live outside the resource group. The collection is never changed, so there is no data to restore.
