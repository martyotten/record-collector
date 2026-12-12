# Record Collector

A private web app for managing a vinyl record collection, hosted on Azure.

- **Scan:** photograph a cover; Claude identifies the album and you confirm it.
- **Add:** type an artist and album; MusicBrainz fills in the year, genre and cover art.
- **Collection:** covers, search, genre filter and sorting; edit or delete any record.
- **Notes:** one click has Claude write short collector's notes and a genre.
- **Wish list:** keep a list, get warned about records you already own, share it by text, email or clipboard.
- **Shop mode:** in a store, photograph a record to see at once whether you own it.

**You never paste an API key into the app.** The Anthropic key lives in Azure
Key Vault and the app's server-side settings; the page talks only to the
app's own `/api`, which calls Claude. See [docs/azure.md](docs/azure.md#the-anthropic-api-key).

## Where things are

| Path | What |
| --- | --- |
| `app/` | The page: `index.html`, `app.js`, `app.css`, and `staticwebapp.config.json` (sign-in rules, headers) |
| `api/` | Azure Functions: records, wish list, covers, identify (Claude), notes (Claude), lookup (MusicBrainz) |
| `infra/` | Bicep: Static Web App, storage account, Key Vault, budget |
| `scripts/azure/` | Numbered setup scripts, run in order |
| `tests/` | `node --test` tests for the API |
| `openspec/specs/` | **The site spec**: what the app does, as requirements and scenarios |
| `.claude/` | `CLAUDE.md` rules and skills: **Grill Me** and **OpenSpec** |

## Set it up

See [docs/azure.md](docs/azure.md). In short, with the Azure and GitHub CLIs:

```bash
az login
scripts/azure/01-check-login.sh
scripts/azure/02-bootstrap.sh
scripts/azure/03-deploy.sh --preview
scripts/azure/03-deploy.sh --apply
scripts/azure/04-connect-github.sh
scripts/azure/05-app-settings.sh       # asks for your Anthropic key once, stores it in Key Vault
scripts/azure/06-invite-collector.sh   # gives your Microsoft account access
```

## Changing it: plan, spec, build

This repo uses the same workflow as Headwaters (details in `.claude/CLAUDE.md`):

1. Type `/grill-me` in Claude Code and describe the idea. Claude interviews you
   in numbered rounds until every decision is settled.
2. Type `/openspec-propose <the idea>`. Claude writes a change proposal under
   `openspec/changes/` and stops for your approval.
3. Type `/openspec-apply-change` to build it, then review the pull request.
4. After merging, type `/openspec-archive-change` so the spec stays current.

## Run it locally

```bash
npm ci --prefix api
cp api/local.settings.example.json api/local.settings.json   # add your key there to try Claude locally
npm start      # Static Web Apps CLI: http://localhost:4280, with a fake sign-in screen
npm test
```

Locally, `STORAGE_CONNECTION_STRING=memory` keeps records in memory only. On
the fake sign-in screen, add the role `collector`.
