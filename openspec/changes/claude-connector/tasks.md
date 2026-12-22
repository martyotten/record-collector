# Tasks

Stage 1 is groups 1 to 3 and is one pull request. Group 4 is the gate. Stage 2 is groups 5 and 6, a second pull request, and needs the "Ask my collection" search code on `main`.

## 1. Stage 1: test server

- [x] 1.1 Create `mcp/` (`package.json`, `host.json` with the MCP extension settings, example local settings) and verify `npm ci --prefix mcp` succeeds
- [x] 1.2 Write a failing test in `tests/mcp.test.js` that the server registers exactly one tool, `connection_check`, which returns "Connected" and reads no storage. Add the tool and verify the test passes
- [x] 1.3 Add `npm ci --prefix mcp` to the GitHub Actions workflow and `.claude/CLAUDE.md` test command, and verify the workflow's test step passes on the pull request

## 2. Stage 1: Azure resources and sign-in

- [x] 2.1 Write `infra/mcp.bicep` (Flex Consumption app and plan, managed identity, its own storage account, Application Insights with a daily limit, table-scoped reader roles). Verify `az bicep build` passes and a test confirms the only roles on the collection's storage are Storage Table Data Reader on the two tables
- [x] 2.2 Write `infra/mcp-auth.bicep` (401 when signed out, one allowed person, one allowed client, published scope). Verify `az bicep build` passes and a test finds all four settings
- [x] 2.3 Write failing tests in `tests/scripts.test.js` for `07-mcp-deploy.sh`, then the script. Verify `--preview` changes nothing, a missing resource group stops it, and running `--apply` again after `08` keeps the owner and scope settings
- [x] 2.4 Write failing tests for `08-mcp-signin.sh`, then the script: preview, both registrations, secret to Key Vault, owner confirmation, `--rotate`. Verify a refused server address stops it with the `AADSTS`/Graph message and advice, re-running makes no duplicates, and the secret is never in a command's arguments or in the output
- [x] 2.5 Write failing tests for `09-mcp-publish.sh`, then the script. Verify it publishes nothing when sign-in is off, or when the allowed person, allowed client, owner setting or published scope is missing
- [x] 2.6 Extend `99-teardown.sh` to remove both registrations and verify with a test using the fake `az`

## 3. Stage 1: documentation

- [x] 3.1 Add the connector to `docs/azure.md`: the pieces, scripts `07` to `09`, adding it in Claude, reading the secret from Key Vault, renewing it, disconnecting, and what each sign-in error means. Verify every script and setting it names exists

## 4. Gate: does sign-in work?

- [ ] 4.1 With the owner's go-ahead, have them run `07` and `08` with `--preview`, review the output together, then `--apply`, then `09`. Verify a request with no token gets 401 and that the published sign-in details name the exact server URL
- [ ] 4.2 Have the owner add the connector on claude.ai. Verify Claude runs `connection_check` there and in the phone app, and again at least two hours later
- [ ] 4.3 Verify that a second Microsoft account is refused, or, if the owner has none to test with, that a token from another client is refused and the allowed list holds only the owner
- [ ] 4.4 Record the outcome in `design.md`. If any check fails, stop and ask the owner to choose between a domain and dropping the change. Do not start group 5

## 5. Stage 2: look-ups

- [x] 5.1 Confirm the shared search on `main` is a plain function over a list of records and covers this spec's filters. Extend it with tests if not, and verify the site's tests still pass
- [x] 5.2 Write failing tests for `mcp/src/lib/collection.js`, then the module. Verify it reads only the `COLLECTION_OWNER` rows, exports no write function, and reports a storage failure as an error rather than an empty list
- [x] 5.3 Write failing tests for `search_records` from the spec's search, limits and bad-year scenarios, then the tool. Verify they pass
- [x] 5.4 Write failing tests for `check_album` from the spec's scenarios, then the tool. Verify they pass
- [x] 5.5 Write failing tests for `collection_overview`, then the tool. Verify they pass
- [x] 5.6 Remove `connection_check`. Verify a test finds exactly the three read tools and that logs contain no search text or record contents
- [x] 5.7 Make `09` package `match.js` and the shared search module. Verify with a test that the unpacked package loads on its own, and add the three tools and the "run `09` again after search changes" note to `docs/azure.md`

## 6. Stage 2: check with real records

- [ ] 6.1 Have the owner run `09`. Verify in Claude that the record count matches the site, an owned album is found, a wish list item is found, and a request to add a record changes nothing
- [ ] 6.2 Verify in Azure that the app's identity holds only the two reader roles on the collection's storage, and that Application Insights shows no search text or record contents

## Workflow follow-up

- Before each pull request, run `/code-review` and `/security-review`, fix what they find, and put the results in the description.
- The owner merges each pull request. End each build with the skills log.
- After stage 2 merges, the owner types `/openspec-archive-change`.
