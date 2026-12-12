// Who is calling? Static Web Apps signs people in itself and passes the
// result to the functions in the x-ms-client-principal header (base64 JSON).
// Outside callers can't forge it: Azure replaces it on every request.
"use strict";

const COLLECTOR_ROLE = "collector";

function principal(request) {
  const raw = request.headers.get("x-ms-client-principal");
  if (!raw) return null;
  try {
    const p = JSON.parse(Buffer.from(raw, "base64").toString("utf8"));
    if (!p || !p.userId || !Array.isArray(p.userRoles)) return null;
    return p;
  } catch {
    return null;
  }
}

// Returns { ownerId } for an invited collector, or { status, message } to refuse.
// Each person's records are keyed by their sign-in email, lowercased, so two
// invited people never see each other's collections.
function requireCollector(request) {
  const p = principal(request);
  if (!p) return { status: 401, message: "Please sign in." };
  if (!p.userRoles.includes(COLLECTOR_ROLE)) return { status: 403, message: "This account hasn't been invited to Record Collector." };
  const ownerId = String(p.userDetails || "").trim().toLowerCase();
  if (!ownerId) return { status: 403, message: "This account has no email address." };
  return { ownerId };
}

module.exports = { principal, requireCollector, COLLECTOR_ROLE };
