# access Specification

## Purpose

Defines who can use Record Collector and how each person's data is kept apart. The app spends the owner's Claude credit, so nothing in it is reachable without an invitation.

## Requirements

### Requirement: Only invited collectors get in
Every page and every `/api` route SHALL require the `collector` role, given by a Static Web Apps invitation (`scripts/azure/06-invite-collector.sh`). Sign-in SHALL use Microsoft accounts; GitHub and Twitter sign-in SHALL be switched off. Only `/403.html`, `/app.css` and `/favicon.svg` MAY be served without sign-in.

#### Scenario: Signed-out visitor
- **WHEN** a signed-out visitor opens any page
- **THEN** they are redirected to Microsoft sign-in

#### Scenario: Signed in but not invited
- **WHEN** a signed-in account without the `collector` role opens the app or calls `/api`
- **THEN** it gets the "This collection is private" page or a 403 JSON error

### Requirement: Handlers check the role again
Each API handler SHALL check the `x-ms-client-principal` header for the `collector` role itself, in addition to the routing rules, and SHALL answer 401 when signed out and 403 when not invited.

#### Scenario: Header missing
- **WHEN** a request reaches a handler without a client principal
- **THEN** the handler answers 401 with `{ "error": "Please sign in." }`

### Requirement: Each collection is private
Records, wish list items and covers SHALL be stored under the signed-in person's email, lowercased, as the Table storage partition key and as a hashed prefix of the cover blob name. No request SHALL read or change another person's data.

#### Scenario: Two collectors
- **WHEN** two invited people each add records
- **THEN** each sees only their own records, wish list and covers

### Requirement: Locked-down headers
All responses SHALL carry a Content Security Policy that allows scripts, styles and connections only from the app itself, images only from the app, `data:`/`blob:` URLs and the cover hosts (Cover Art Archive, Internet Archive, iTunes, Deezer), and SHALL forbid framing. Pages SHALL be marked `noindex`.

#### Scenario: No inline script
- **WHEN** the page loads
- **THEN** all script comes from `/app.js` and no inline script or style is needed
