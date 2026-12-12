# collection Specification

## Purpose

Defines how the collection is shown, searched and edited.

## Requirements

### Requirement: Record fields
A record SHALL hold artist and album (required, up to 200 characters each), year (four digits, optional), genre (up to 100), notes (up to 4,000) and an optional cover image, plus created and updated times. Unknown fields sent by the browser SHALL be ignored.

#### Scenario: Bad year
- **WHEN** a record is saved with year "71"
- **THEN** the API answers 400 "year must be four digits, like 1971."

### Requirement: Collection view
The Collection tab SHALL show every record as a card with its cover (or a placeholder), album, artist, year and genre, and the header SHALL show the total record count. It SHALL offer a text search across artist, album, genre, notes and year, a genre filter built from the genres in the collection, and sorting by artist (grouped under artist headings), album, year or recently added. Sorting by album, year or recently added shows one ungrouped grid. When a search or filter matches nothing, it SHALL say so.

#### Scenario: Grouped by artist
- **WHEN** the collection is sorted by "Artist (grouped)", the default
- **THEN** records appear under one heading per artist with its record count, artists A–Z and each artist's albums A–Z, ignoring case, accents and a leading "The" (so "The Beatles" files under B), and differently written names of one artist ("Prince", "prince") share a heading

#### Scenario: Search
- **WHEN** the collector types "blue" in the search box
- **THEN** only records whose artist, album, genre, notes or year contain "blue" are shown

#### Scenario: Empty collection
- **WHEN** the collection has no records
- **THEN** a message suggests scanning a cover or adding one by name

### Requirement: Edit and delete
Opening a card SHALL show the review form for that record, where the collector can change any field, keep the current cover, find covers online, upload one or remove it, regenerate notes with Claude, save changes, or delete the record after confirming. Deleting a record SHALL delete its cover.

#### Scenario: Delete
- **WHEN** the collector deletes a record and confirms
- **THEN** the record and its cover are removed and the count goes down by one

### Requirement: Covers are stored, not linked
Covers SHALL be stored in the app's own Blob storage, from a photo sent by the browser or by fetching the chosen online cover at save time, and served only through `/api/covers/{id}` to the record's owner. The server SHALL fetch only HTTPS addresses on `coverartarchive.org`, `*.mzstatic.com` (iTunes) or `*.dzcdn.net` (Deezer), with no user name, password or port; SHALL accept a redirect only to those hosts or `*.archive.org`; and SHALL store only image responses up to 5 MB.

#### Scenario: Other address
- **WHEN** a save names a cover address on any other host
- **THEN** no fetch is made and the record is saved without a cover
