# add-records Specification

## Purpose

Defines the two ways to add a record (photographing its cover, or typing its name) and the review step both share before anything is saved.

## Requirements

### Requirement: Scan a cover
The Scan tab SHALL let the collector take or choose a photo of an album cover. The browser SHALL shrink it to at most 1024 px on the long side and send it to `/api/identify`, where Claude returns the artist, album, original year, genre and a confidence of high, medium or low. When Claude can't identify the album it SHALL say so and suggest a better photo or adding by name, and SHALL NOT guess.

#### Scenario: Cover identified
- **WHEN** the collector photographs a recognizable cover
- **THEN** the review form opens filled with Claude's artist, album, year and genre, and confidence below high is pointed out

#### Scenario: Not identifiable
- **WHEN** Claude can't tell which album the photo shows
- **THEN** no form opens and the collector is told to retake the photo or add it by name

#### Scenario: Scan again
- **WHEN** the collector picks a new photo
- **THEN** the previous result is cleared and the new photo is identified

### Requirement: Cover art for scanned records
After a scan, the app SHALL look the album up on MusicBrainz and, when found, use the Cover Art Archive front cover as the record's cover; otherwise it SHALL use the collector's photo, shrunk to 600 px.

#### Scenario: Archive art found
- **WHEN** MusicBrainz knows the scanned album
- **THEN** the review form shows the archive cover and fills a missing year from MusicBrainz

### Requirement: Add by name
The Add tab SHALL take an artist and album (both required) and a "Look up album" action that queries MusicBrainz through `/api/lookup` for the year, top genre tag and Cover Art Archive cover. With no match the collector SHALL still be able to fill in the details by hand.

#### Scenario: Lookup found
- **WHEN** the collector looks up an album MusicBrainz knows
- **THEN** the review form opens with the canonical artist and title, year, genre and cover

#### Scenario: Lookup not found
- **WHEN** MusicBrainz has no match scoring 80 or more
- **THEN** the review form opens with just the typed artist and album

### Requirement: Review before saving
Every add SHALL pass through a review form where the collector can edit artist, album, year (four digits), genre and notes, upload or change the cover, ask Claude to write notes and genre, and then save to the collection or add to the wish list instead.

#### Scenario: Notes from Claude
- **WHEN** the collector chooses "Write notes and genre with Claude"
- **THEN** `/api/notes` returns two to four sentences of notes and a genre, which fill the form for editing

### Requirement: Duplicate check
Saving a record the collector already owns SHALL be refused with a 409 listing the owned copies, and the app SHALL ask whether to add another copy. Matching SHALL ignore case, accents, a leading or trailing "The", "&" versus "and", punctuation, and edition words in brackets such as "(Remastered)".

#### Scenario: Already owned
- **WHEN** the collector saves "Beatles – Abbey Road (2019 Remaster)" while owning "The Beatles – Abbey Road"
- **THEN** the app warns that they own it and adds a second copy only if they confirm
