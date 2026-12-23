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
| MCP server `func-records-mcp-…` (optional) | A separate Function App that the Claude app connects to. Has its own storage account and logs. See [Your collection inside Claude](#your-collection-inside-claude). | `infra/mcp.bicep`, `infra/mcp-auth.bicep` |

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

## Your collection inside Claude

An MCP server lets the Claude app use your collection through a custom
connector. MCP (Model Context Protocol) is the standard way to give Claude
tools. This one has seven. Four only read:

| Tool | What Claude uses it for |
| --- | --- |
| `search_records` | Finding records or wish list items by words, artist, genre or years |
| `check_album` | "Do I own this?", with the same matching rules as the site |
| `collection_overview` | How many records you have, by genre, decade and artist |
| `look_up_album` | An album's spelling, year and genre from MusicBrainz, before adding it |

Three change your collection, one album at a time:

| Tool | What Claude uses it for |
| --- | --- |
| `add_album` | Adding to the collection or wish list, with the first cover it finds |
| `move_to_collection` | Moving a wish list item to the collection when you got the record |
| `edit_album` | Changing the artist, album, year, genre or notes in either list |

They stop if the album is already there, and go on only if you say so.

### Make Claude ask before every change

**Do this once, before using those three on real records.** Azure has no way to
tell Claude which tools change things, so set it in Claude. In **Customize >
Connectors**, open the connector, find the permission for each tool, and set
`add_album`, `move_to_collection` and `edit_album` to **Always ask** (older
versions say "Needs approval"). Don't choose "Always allow" for them.

Then check it: ask Claude to add an album, and decline. It should have shown you
the details first, and nothing should appear on the site.

### What it can do

It is a separate Function App because the site's Free plan can't give its
functions an identity of their own. This one has a *managed identity*, so there
is no storage password. Azure lets it do only this with the collection, whatever
its code says:

| Role | On | Allows |
| --- | --- | --- |
| Storage Table Data Reader | `records` and `wishlist` tables | Reading |
| Record Collector: add and edit | `records` and `wishlist` tables | Adding and changing rows |
| Record Collector: take off the wish list | `wishlist` table | Removing an item, once it has moved |
| Record Collector: add covers | `covers` container | Reading covers and adding new ones |

So it can't delete a record, or replace or delete a cover. Do those on the site.
The three "Record Collector" roles are custom ones, defined in
`infra/mcp-roles.bicep`. Moving an album leaves its old cover file behind, unused.

### Set it up

The last step also needs [Node.js](https://nodejs.org/en/download) 22 or newer.

```bash
scripts/azure/07-mcp-deploy.sh --preview   # what would be created
scripts/azure/07-mcp-deploy.sh --apply     # the Function App, with no code yet
scripts/azure/08-mcp-signin.sh --preview   # the sign-in setup
scripts/azure/08-mcp-signin.sh --apply     # asks which site account is yours
scripts/azure/09-mcp-publish.sh            # checks sign-in, then publishes the code
```

Then in Claude, open **Customize > Connectors > Add custom connector**, choose
to use your own OAuth client, and enter the server address and client ID that
`08` printed. Running `08-mcp-signin.sh --apply` again shows them again. Copy
the secret to the clipboard on a Mac with the command it prints, or read it from
the Key Vault secret `claude-connector-client-secret`. Sign in with the
Microsoft account you use for Azure, then ask Claude "how many records do I
have?". Once it works on the web, it works in the phone app too.

### Who can use it

Azure checks every call before our code runs (App Service Authentication). It
needs a Microsoft sign-in from **your** account, made through the "Record
Collector: Claude" registration. People you invited to the site can't use it.
`09` asks Azure for these rules each time and won't publish if they are missing
or looser.

### Changes and renewal

- **After changing `mcp/`,** run `09` again. GitHub publishes the site, not this.
  The same goes for the code it shares with the site, which `09` packs copies of:
  `app/collection.js`, and `match.js`, `search.js`, `schema.js`, `musicbrainz.js`,
  `covers.js` and `cover-name.js` in `api/src/lib/`.
- **To upgrade a connector that could only read,** run these in order, looking at
  each preview before going on. You don't need to add the connector in Claude again.

  ```bash
  scripts/azure/07-mcp-deploy.sh --preview   # the new roles and settings
  scripts/azure/07-mcp-deploy.sh --apply
  scripts/azure/08-mcp-signin.sh --preview   # the new wording of the permission
  scripts/azure/08-mcp-signin.sh --apply
  scripts/azure/09-mcp-publish.sh
  ```

  Then [make Claude ask before every change](#make-claude-ask-before-every-change).
  If Claude doesn't see the new tools, start a new chat.
- **Every 12 months** the secret expires and the connector stops working. Run
  `scripts/azure/08-mcp-signin.sh --rotate`, then remove the connector in Claude
  and add it again, because Claude can't change a saved secret.
- **To disconnect,** remove the connector in Claude. To take the server offline
  as well, run `az functionapp stop -g rg-record-collector -n <its name>`.

### When sign-in fails

| What you see | What it means |
| --- | --- |
| `08` stops with "must use a verified domain" | Microsoft won't accept the free Azure address. The server needs a domain you own. |
| `AADSTS9010010` | The address in Claude isn't exactly the one `08` printed. Check the path and that there is no `/` at the end. |
| `AADSTS7000215` or `AADSTS7000222` | The secret is wrong or has expired. Use `--rotate`. |
| `AADSTS50011` | Claude's return address isn't registered. Check the redirect address on "Record Collector: Claude" in Microsoft Entra. |
| Sign-in works, then Claude says authorization failed | Note the `ofid_…` reference Claude shows. Other people have [reported this](https://github.com/anthropics/claude-ai-mcp/issues/632). |
| "Couldn't read the collection" | Sign-in worked, but the server couldn't read storage. Check the logs. If `07` ran in the last few minutes, its permissions may not have taken effect yet. |
| "Nothing was saved… a problem with the server" | Looking things up works, but Azure refused the change. The same causes as above: check that `07 --apply` has run and wait a few minutes. |
| `07` stops with `RoleDefinitionDoesNotExist` or `PrincipalNotFound` | Azure hasn't finished creating a new role. Wait a minute and run it again. |
| 403 | You signed in with a different Microsoft account from the one that ran `08`. |

Logs: Azure portal > the Function App > Application Insights. They are capped at
0.1 GB a day and kept for 30 days.

## Useful commands

```bash
az resource list -g rg-record-collector -o table
az staticwebapp show -n swa-record-collector -g rg-record-collector --query defaultHostname -o tsv
az staticwebapp appsettings list -n swa-record-collector -g rg-record-collector --query 'properties | keys(@)'   # names only
az staticwebapp users list -n swa-record-collector -g rg-record-collector -o table
```

Site function logs: Azure portal > swa-record-collector > Functions. Detailed logs
need Application Insights, which isn't set up for the site.

## Starting over

`scripts/azure/99-teardown.sh` deletes the resource group, collection
included (it asks you to type its name first), and the MCP server's two sign-in
registrations and three custom roles. The budget survives.

## Bringing records over from the old app

The old app kept records in Firebase. An import isn't built yet; it's a good
first job for `/grill-me` and `/openspec-propose`.
