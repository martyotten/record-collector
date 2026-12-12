# claude-proxy Specification

## Purpose

Defines how the app uses Claude without the collector ever handling the Anthropic API key.

## Requirements

### Requirement: The key stays on the server
The Anthropic API key SHALL be stored only in Azure Key Vault (secret `anthropic-api-key`) and in the Static Web App's encrypted app setting `ANTHROPIC_API_KEY`, copied from the vault by `scripts/azure/05-app-settings.sh`. It SHALL NOT appear in the repo, in templates, in the page, in any API response, or in a browser setting, and the app SHALL have no field for entering a key.

#### Scenario: Browser traffic
- **WHEN** the collector uses every feature
- **THEN** the browser only ever calls the app's own `/api` and no request or response contains the key

#### Scenario: Key not set up
- **WHEN** `ANTHROPIC_API_KEY` is missing
- **THEN** `/api/identify` and `/api/notes` answer 503 saying to run `scripts/azure/05-app-settings.sh`, and the rest of the app works

#### Scenario: Rotating the key
- **WHEN** the owner runs `scripts/azure/05-app-settings.sh --rotate` with a new key
- **THEN** the vault and the app setting both hold the new key

### Requirement: Two Claude calls, structured answers
The functions SHALL call Claude (model `claude-opus-5-5` unless `CLAUDE_MODEL` says otherwise) only for cover identification (`/api/identify`, image plus prompt) and album notes (`/api/notes`, artist, album and year), each with a JSON schema for the answer, server-side refusal fallbacks enabled, and a declined request reported as a 422 rather than a crash.

#### Scenario: Identification answer
- **WHEN** a photo is identified
- **THEN** the answer has `found`, `artist`, `album`, `year`, `genre` and `confidence`, plus the matching `owned` and `wished` items from the caller's own data

### Requirement: Input limits
`/api/identify` SHALL accept only JPEG, PNG, WebP or GIF images under 4 MB, and every text field SHALL be length-checked before any Claude call.

#### Scenario: Oversized photo
- **WHEN** a photo over 4 MB is sent
- **THEN** the API answers 400 without calling Claude
