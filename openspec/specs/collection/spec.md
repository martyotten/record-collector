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
The Collection tab SHALL show a summary line ("161 records · 71 artists") and SHALL offer a text search across artist, album, genre, notes and year, a genre filter built from the genres in the collection, and sorting by artist (grouped), album, year or recently added. The header SHALL show the total record count. When a search or filter matches nothing, it SHALL say so.

Sorted by artist (the default), the collection SHALL be a list of artist rows, A–Z, each with a letter badge ("#" for names starting with a digit or symbol), the artist's name and album count. Each row SHALL open and close (a native disclosure, operable by keyboard) to show that artist's albums A–Z as rows with a small cover thumbnail (or a placeholder), the title, the year and a genre tag ("No genre" when empty). Ordering SHALL ignore case, accents and a leading "The", and differently written names of one artist SHALL share a row. Rows the collector opened SHALL stay open when the list redraws; while a search or genre filter is active, every matching artist row SHALL be open. Sorting by album, year or recently added SHALL show one list of album rows that also name the artist.

#### Scenario: Grouped by artist
- **WHEN** the collector opens Collection
- **THEN** they see one collapsed row per artist ("AC/DC · 2 albums"), and opening "AC/DC" shows "Back in Black" and "Highway to Hell" with thumbnails, years and genre tags

#### Scenario: Record-shop order
- **WHEN** the collection holds "The Beatles", "Badfinger" and "10cc"
- **THEN** "10cc" comes first under "#", and "The Beatles" files under B after "Badfinger"

#### Scenario: Search
- **WHEN** the collector types "blue" in the search box
- **THEN** only records whose artist, album, genre, notes or year contain "blue" are shown, with their artist rows open

#### Scenario: Empty collection
- **WHEN** the collection has no records
- **THEN** a message suggests scanning a cover or adding one by name

### Requirement: Edit and delete
Choosing an album row SHALL show the review form for that record, where the collector can change any field, keep the current cover, find covers online, upload one or remove it, regenerate notes with Claude, save changes, or delete the record after confirming. Deleting a record SHALL delete its cover.

#### Scenario: Delete
- **WHEN** the collector deletes a record and confirms
- **THEN** the record and its cover are removed and the count goes down by one

### Requirement: Covers are stored, not linked
Covers SHALL be stored in the app's own Blob storage, from a photo sent by the browser or by fetching the chosen online cover at save time, and served only through `/api/covers/{id}` to the record's owner. The server SHALL fetch only HTTPS addresses on `coverartarchive.org`, `*.mzstatic.com` (iTunes) or `*.dzcdn.net` (Deezer), with no user name, password or port; SHALL accept a redirect only to those hosts or `*.archive.org`; and SHALL store only image responses up to 5 MB.

#### Scenario: Other address
- **WHEN** a save names a cover address on any other host
- **THEN** no fetch is made and the record is saved without a cover
