// Reads the Function App's sign-in settings (authsettingsV2, as JSON) on
// stdin. Exits 0 only if every caller must sign in, and only one person using
// one application can get in. Used by 09-mcp-publish.sh.
"use strict";

const list = (x) => (Array.isArray(x) ? x : []);

function problems(settings) {
  const p = (settings && settings.properties) || {};
  const rules = p.globalValidation || {};
  const { azureActiveDirectory: entra = {}, customOpenIdConnectProviders: custom, ...others } = p.identityProviders || {};
  const policy = (entra.validation || {}).defaultAuthorizationPolicy || {};
  const people = policy.allowedPrincipals || {};
  const found = [];
  if (!p.platform || p.platform.enabled !== true) found.push("sign-in is off");
  if (rules.requireAuthentication !== true) found.push("callers don't have to sign in");
  if (rules.unauthenticatedClientAction !== "Return401") found.push("signed-out callers don't get a 401");
  if (list(rules.excludedPaths).length) found.push("some addresses skip sign-in");
  if (list(policy.allowedApplications).filter(Boolean).length !== 1) found.push("it doesn't name exactly one application");
  if (list(people.identities).filter(Boolean).length !== 1 || list(people.groups).length) found.push("it doesn't name exactly one person");
  // Azure lists every provider as "enabled"; only one with an id is in use.
  const inUse = Object.values(others).some((o) => o && o.registration && Object.values(o.registration).some(Boolean));
  if (inUse || Object.keys(custom || {}).length) found.push("another way to sign in is on");
  return found;
}

if (require.main === module) {
  let found;
  try {
    found = problems(JSON.parse(require("node:fs").readFileSync(0, "utf8")));
  } catch {
    found = ["the settings couldn't be read"];
  }
  for (const f of found) console.error(`  - ${f}`);
  process.exit(found.length ? 1 : 0);
}

module.exports = { problems };
