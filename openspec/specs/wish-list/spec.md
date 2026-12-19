# wish-list Specification

## Purpose

Defines the list of records the collector wants, and how they share it.

## Requirements

### Requirement: Wish list items
The Wish List tab SHALL let the collector add an item, list items sorted by artist, and remove them. An item SHALL hold the same fields as a record (see the collection spec's "Record fields"): artist and album (required), year, genre, notes and an optional stored cover, with the same limits and checks. Removing an item SHALL delete its cover.

#### Scenario: Add an item
- **WHEN** the collector adds "Nina Simone – Pastel Blues" with year 1965, genre "Jazz", the note "original Philips pressing" and a cover from the Cover Art Archive
- **THEN** it appears in the list with its cover thumbnail, year, genre and note

#### Scenario: Older item without details
- **WHEN** the list holds an item saved with only artist, album and notes
- **THEN** it is listed with a cover placeholder and no year or genre, and can still be removed or marked "Got it"

#### Scenario: Remove an item
- **WHEN** the collector removes an item that has a cover
- **THEN** the item and its cover are deleted

### Requirement: Add to the wish list by name
The Wish List tab's add form SHALL take an artist and album (both required) and a "Look up album" action that works like Add by name (see the add-records spec). It SHALL open the same review form, with year, genre, notes, cover choice and "Write notes and genre with Claude", where "Add to wish list" is the main action. With no match the collector SHALL still be able to fill in the details by hand.

#### Scenario: Lookup found
- **WHEN** the collector looks up "Nina Simone", "Pastel Blues" on the Wish List tab
- **THEN** the review form opens with MusicBrainz's year and genre and the covers found online, and "Add to wish list" adds the item with those details and the chosen cover

#### Scenario: Lookup not found
- **WHEN** MusicBrainz has no match
- **THEN** the review form opens with the typed artist and album, and the collector can fill in the rest and add it to the wish list

### Requirement: Warn when already owned or listed
Adding an item the collector already owns, or one already on the wish list, SHALL be refused with a 409 and the app SHALL ask whether to add it anyway.

#### Scenario: Already owned
- **WHEN** the collector wishes for a record in their collection
- **THEN** the app says it is already in the collection and adds it only if they confirm

### Requirement: Got it
Each item SHALL have a "Got it" action that, in one tap and with no form, moves the item into the collection as a record with the item's artist, album, year, genre, notes and cover, and then removes it from the wish list. If the collector already owns the record, the app SHALL ask whether to add another copy, and SHALL leave the item on the wish list if they decline.

#### Scenario: Bought a wished record
- **WHEN** the collector chooses "Got it" on "Nina Simone – Pastel Blues" (1965, Jazz, with a cover)
- **THEN** the record is in the collection with that year, genre, notes and cover, it is no longer on the wish list, and the app confirms the move

#### Scenario: Already owned
- **WHEN** the collector chooses "Got it" on an item they already own
- **THEN** the app says they already own it and asks whether to add another copy, moving the item only if they confirm

#### Scenario: Item already gone
- **WHEN** "Got it" is chosen on an item that no longer exists
- **THEN** the API answers 404 and nothing is added to the collection

### Requirement: Share the list
The collector SHALL be able to share the whole list as plain text ("My record wish list:" then one "• Artist – Album (notes)" line per item) by text message, email, copying to the clipboard, or the device's share sheet where the browser offers one.

#### Scenario: Copy
- **WHEN** the collector chooses Copy
- **THEN** the list text is on the clipboard and the app confirms it
