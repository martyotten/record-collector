# Record Collector: notes for Claude Code

A private web app for managing a vinyl record collection. The page is plain
HTML, CSS and JS in `app/` (no framework, no build step); the functions are in
`api/` (Node 22, Azure Functions v4); data is in Azure Table storage (records,
wish list) and Blob storage (covers); secrets are in Azure Key Vault. Hosted on
Azure Static Web Apps (Free plan). `mcp/` is a separate Function App that lets
the Claude app look things up, add, move and edit records (never delete them;
Azure enforces that in `infra/mcp-roles.bicep`); `scripts/azure/09-mcp-publish.sh` publishes it,
not GitHub. Infrastructure is code in `infra/` (Bicep)
and `scripts/azure/`; see `docs/azure.md`. The site spec is `openspec/specs/`.
Tests: `npm ci --prefix api && npm ci --prefix mcp && node --test tests/*.test.js`.

## Deploys

Every push to `main` deploys to Azure through GitHub Actions; pull requests get a
preview site. Work on a branch, open a pull request, and leave merging to the owner.
Create or change Azure resources only through `infra/` and `scripts/azure/`, and
show the what-if preview to the owner before applying.

## The Anthropic API key

The key lives in Key Vault and the Static Web App's app settings, and is used
only in `api/src/lib/claude.js`. Never add a key field to the page, never return
the key or any setting from an API, and never commit a key or put one in a
template. New Claude features go through a new function in `api/`.

## Required rules

These are not optional, whatever the size of the build.

1. **The person starts Grill Me and OpenSpec.** `/grill-me`, `/openspec-explore`,
   `/openspec-propose`, `/openspec-apply-change` and `/openspec-archive-change` are
   started by the person typing them. Do not run them on your own initiative, and do
   not imitate them (for example, by asking interview questions "in the style of"
   Grill Me). If one of them would help, suggest that the person type it.
2. **Stop after the proposal.** After `/openspec-propose`, stop. Summarize the
   proposal and tasks, and wait for the person to approve the build before writing
   any code or running `/openspec-apply-change`.
3. **Review before every PR.** Before opening any pull request, run the built-in
   `/code-review` and `/security-review` on the branch, fix what they find (or say
   why not), and include their results in the PR description.
4. **End with a log.** Finish every build with a short log listing which skills
   and commands actually ran (invoked through the Skill tool or typed by the
   person), and which planned ones did not. Do not list a skill whose ideas you
   only followed.

## Workflow: plan, spec, build

For any change bigger than a typo:

1. **Plan:** the person types `/grill-me` in a fresh conversation (plan mode off)
   and describes the idea. Claude asks numbered rounds of questions, each with a
   recommended answer, until every decision is settled. It writes no files.
2. **Spec:** the person types `/openspec-propose <the settled idea>` (or
   `/openspec-explore` first if the idea is still fuzzy). It writes a change folder
   under `openspec/changes/` with `proposal.md`, `design.md`, `tasks.md` and spec
   deltas. Then stop (rule 2).
3. **Build:** once approved, the person types `/openspec-apply-change`. While
   building, invoke the matching agent-skills below through the Skill tool:
   `frontend-ui-engineering` for any page or style change,
   `accessibility-engineering` before finishing UI work, `performance-optimization`
   for images, fonts or load time, `incremental-implementation` for multi-file
   work, and `test-driven-development` for any change in behavior.
4. **Finish:** run `/code-review` and `/security-review` (rule 3), open a PR, post
   the log (rule 4). After it merges, the person types `/openspec-archive-change`
   so `openspec/specs/` describes the app as it now is.

Small fixes can skip steps 1 and 2. Rules 3 and 4 still apply.

## Installed skills (`.claude/skills/`)

- Grill Me (mattpocock/skills, MIT): `grill-me`, `grilling`
- OpenSpec 2.3 (Fission-AI, MIT), core profile: `openspec`, `openspec-explore`,
  `openspec-propose`, `openspec-apply-change`, `openspec-update-change`,
  `openspec-sync-specs`, `openspec-archive-change`
- agent-skills (addyosmani, MIT), subset: `frontend-ui-engineering`,
  `accessibility-engineering`, `performance-optimization`,
  `incremental-implementation`, `test-driven-development`.
  `code-review-and-quality` and `security-and-hardening` are left out because the
  built-in `/code-review` and `/security-review` cover them.

Versions are pinned in `skills-lock.json`. Update with `npx skills update -p`, and
OpenSpec with `openspec update` (needs Node 22.20+; set `OPENSPEC_TELEMETRY=0` to
turn off its anonymous usage stats).
