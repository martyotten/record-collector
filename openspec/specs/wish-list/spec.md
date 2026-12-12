# wish-list Specification

## Purpose

Defines the list of records the collector wants, and how they share it.

## Requirements

### Requirement: Wish list items
The Wish List tab SHALL let the collector add an item with artist and album (required) and optional notes, list items sorted by artist, and remove them.

#### Scenario: Add an item
- **WHEN** the collector adds "Nina Simone – Pastel Blues" with the note "original Philips pressing"
- **THEN** it appears in the list with its note

### Requirement: Warn when already owned or listed
Adding an item the collector already owns, or one already on the wish list, SHALL be refused with a 409 and the app SHALL ask whether to add it anyway.

#### Scenario: Already owned
- **WHEN** the collector wishes for a record in their collection
- **THEN** the app says it is already in the collection and adds it only if they confirm

### Requirement: Got it
Each item SHALL have a "Got it" action that looks the album up, opens the Add review form with the details and the item's notes, and removes the item from the wish list once the record is saved.

#### Scenario: Bought a wished record
- **WHEN** the collector chooses "Got it" and saves the record
- **THEN** the record is in the collection and no longer on the wish list

### Requirement: Share the list
The collector SHALL be able to share the whole list as plain text ("My record wish list:" then one "• Artist – Album (notes)" line per item) by text message, email, copying to the clipboard, or the device's share sheet where the browser offers one.

#### Scenario: Copy
- **WHEN** the collector chooses Copy
- **THEN** the list text is on the clipboard and the app confirms it
