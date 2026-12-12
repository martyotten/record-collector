# Record Collector on Azure

How the app is hosted on Azure, and how to build it from nothing with the
scripts in this repo. Expected bill: a few cents a month for storage and Key
Vault. Claude usage is billed separately by Anthropic.

## The pieces

| Piece | What it is | Defined in |
| --- | --- | --- |
| Resource group `rg-record-collector` | A folder for every Record Collector resource. Delete it and everything inside goes. | `scripts/azure/02-bootstrap.sh` |
| Static Web App `swa-record-collector` (Free plan) | Hosts the page worldwide with free HTTPS and runs the functions in `api/`. | `infra/main.bicep` |
| Storage account `strecords…` | Table storage: `records` and `wishlist`. Blob storage: `covers` (private). | `infra/main.bicep` |
| Key Vault `kv-records-…` | The home of the secrets: `anthropic-api-key` and `storage-connection-string`. | `infra/main.bicep` |
| App settings | The functions' private environment variables, copied from Key Vault, stored encrypted by Azure. | `scripts/azure/05-app-settings.sh` |
| Budget `record-collector-monthly` | $5 a month on the subscription; emails you past $2.50. Warns only. | `infra/budget.bicep` |
| Sign-in | Microsoft sign-in built into Static Web Apps; the `collector` role is given by invitation. | `app/staticwebapp.config.json`, `scripts/azure/06-invite-collector.sh` |
| GitHub Actions workflow | Runs the tests and deploys. Pull requests get a preview app. | `.github/workflows/azure-static-web-apps.yml` |

## Build it from nothing

You need the [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli)
and the [GitHub CLI](https://cli.github.com). Run everything from the repo root.

```bash
az login                                   # opens a browser to sign in
scripts/azure/01-check-login.sh            # right subscription? tools installed?
scripts/azure/02-bootstrap.sh              # resource group + $5 budget alert
scripts/azure/03-deploy.sh --preview       # what WOULD change (changes nothing)
scripts/azure/03-deploy.sh --apply         # create the app, storage and Key Vault
scripts/azure/04-connect-github.sh         # give GitHub Actions the deploy token
scripts/azure/05-app-settings.sh           # store your Anthropic key in Key Vault; connect the functions
scripts/azure/06-invite-collector.sh       # give your Microsoft account the collector role
```

Then re-run the latest "Deploy to Azure" workflow in GitHub Actions (or push to
`main`), open the invitation link from step 6, and sign in.

### Reading the preview

`03-deploy.sh --preview` runs `az deployment group what-if`. Each resource gets a
symbol: `+` create, `~` modify, `-` delete, `=` unchanged. Nothing changes until
you run `--apply`.

## The Anthropic API key

The old app asked you to paste a key into the browser. This one never does:

1. **You give the key once**, to `scripts/azure/05-app-settings.sh`, which
   reads it without echoing it and stores it in Key Vault as
   `anthropic-api-key`. Only you (Key Vault Secrets Officer, granted by
   `infra/main.bicep`) can read or change it.
2. **The script copies it** into the Static Web App's app setting
   `ANTHROPIC_API_KEY`. App settings are encrypted by Azure and visible only to
   the functions and to people with access to the Azure resource.
3. **Only the functions use it.** The page sends a photo to `/api/identify` or
   a title to `/api/notes`; `api/src/lib/claude.js` calls Claude and returns
   just the answer. The key never reaches the browser.

Why copy instead of linking? Static Web Apps can read Key Vault directly
(through a managed identity) only on the Standard plan (about $9 a month), and
even then not from managed functions, which would also need a separate
Function App. The Free plan plus a copy keeps the bill at nearly zero with Key
Vault still the single source of truth.

**Rotating the key:** create a new key in the Claude Console, run
`scripts/azure/05-app-settings.sh --rotate`, then delete the old key in the
Console. **Limiting spend:** set a monthly limit in the Claude Console.

## How the parts fit

- **Sign-in.** Every page and `/api/*` route requires the `collector` role
  (`app/staticwebapp.config.json`). Signed-out visitors go to Microsoft sign-in;
  signed-in accounts without the role get a "private" page. Each handler
  checks the role again (`api/src/lib/auth.js`).
- **Data.** Every row's partition key is the signed-in email, so each invited
  person has a separate collection (`api/src/lib/store.js`).
- **Covers.** You choose each record's cover: your scan photo, an upload, or
  one found online (Cover Art Archive via MusicBrainz, iTunes, Deezer; all free,
  no keys). The chosen image is saved in the private `covers` container and
  served only through `/api/covers/{id}`. The server only downloads from those
  image hosts (`api/src/lib/covers.js`).
- **MusicBrainz.** `/api/lookup` calls MusicBrainz with a User-Agent naming
  the app and its address (`MUSICBRAINZ_CONTACT`), as MusicBrainz asks.

## Useful commands

```bash
az resource list -g rg-record-collector -o table
az staticwebapp show -n swa-record-collector -g rg-record-collector --query defaultHostname -o tsv
az staticwebapp appsettings list -n swa-record-collector -g rg-record-collector --query 'properties | keys(@)'   # names only
az staticwebapp users list -n swa-record-collector -g rg-record-collector -o table
```

Function logs: Azure portal > swa-record-collector > Functions. Detailed logs
need Application Insights, which isn't set up.

## Starting over

`scripts/azure/99-teardown.sh` deletes the resource group, collection
included (it asks you to type its name first). The budget survives.

## Bringing records over from the old app

The old app kept records in Firebase. An import isn't built yet; it's a good
first job for `/grill-me` and `/openspec-propose`.
