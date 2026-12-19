# Spec Delta

## MODIFIED Requirements

### Requirement: Review before saving
Every add SHALL pass through a review form where the collector can edit artist, album, year (four digits), genre and notes, choose the cover, ask Claude to write notes and genre, and then save to the collection or add to the wish list instead. Adding to the wish list SHALL keep every field and the chosen cover, just as saving to the collection does.

#### Scenario: Notes from Claude
- **WHEN** the collector chooses "Write notes and genre with Claude"
- **THEN** `/api/notes` returns two to four sentences of notes and a genre, which fill the form for editing

#### Scenario: Wish for a scanned record
- **WHEN** the collector scans a cover, keeps "Your photo" as the cover and chooses "Add to wish list"
- **THEN** the wish list item has the scanned artist, album, year and genre, and the photo as its cover
