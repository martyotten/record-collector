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

### Requirement: Choose a cover
Every review form SHALL show a "Cover" choice as a group of thumbnails, one radio button each, and the collector SHALL pick exactly one: their scan photo (shrunk to 600 px) when the record came from Scan or Shop, covers found online, an uploaded photo, the current cover when editing, or "No cover". Online covers SHALL come from `/api/lookup`: the Cover Art Archive covers of up to three MusicBrainz matches, then up to three each from iTunes and Deezer for the same artist. A cover that fails to load SHALL be dropped from the choices. A "Find covers online" action SHALL search again with the artist and album currently in the form, and "Upload a photo" SHALL add the collector's own image as a choice.

#### Scenario: Scan keeps the photo
- **WHEN** Claude identifies a scanned cover
- **THEN** the review form offers "Your photo" first and selected, followed by the covers found online and "No cover"

#### Scenario: Add by name offers online covers
- **WHEN** the collector looks up an album by name
- **THEN** the covers found online are offered with the first one selected, and the collector can pick another, upload one, or choose "No cover"

#### Scenario: Cover can't be downloaded
- **WHEN** the chosen online cover can't be fetched at save time
- **THEN** the record is saved without a cover and the collector is told to try another from Edit

### Requirement: Add by name
The Add tab SHALL take an artist and album (both required) and a "Look up album" action that queries MusicBrainz through `/api/lookup` for the year and top genre tag, along with cover choices (see Choose a cover). With no match the collector SHALL still be able to fill in the details by hand.

#### Scenario: Lookup found
- **WHEN** the collector looks up an album MusicBrainz knows
- **THEN** the review form opens with the canonical artist and title, year, genre and cover choices

#### Scenario: Lookup not found
- **WHEN** MusicBrainz has no match scoring 80 or more
- **THEN** the review form opens with just the typed artist and album, plus any iTunes or Deezer covers

### Requirement: Review before saving
Every add SHALL pass through a review form where the collector can edit artist, album, year (four digits), genre and notes, choose the cover, ask Claude to write notes and genre, and then save to the collection or add to the wish list instead. Adding to the wish list SHALL keep every field and the chosen cover, just as saving to the collection does.

#### Scenario: Notes from Claude
- **WHEN** the collector chooses "Write notes and genre with Claude"
- **THEN** `/api/notes` returns two to four sentences of notes and a genre, which fill the form for editing

#### Scenario: Wish for a scanned record
- **WHEN** the collector scans a cover, keeps "Your photo" as the cover and chooses "Add to wish list"
- **THEN** the wish list item has the scanned artist, album, year and genre, and the photo as its cover

### Requirement: Duplicate check
Saving a record the collector already owns SHALL be refused with a 409 listing the owned copies, and the app SHALL ask whether to add another copy. Matching SHALL ignore case, accents, a leading or trailing "The", "&" versus "and", punctuation, and edition words in brackets such as "(Remastered)".

#### Scenario: Already owned
- **WHEN** the collector saves "Beatles – Abbey Road (2019 Remaster)" while owning "The Beatles – Abbey Road"
- **THEN** the app warns that they own it and adds a second copy only if they confirm
