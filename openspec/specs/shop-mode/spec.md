# shop-mode Specification

## Purpose

Defines the in-store check: photograph a record and find out at once whether it is already in the collection.

## Requirements

### Requirement: Do I own this?
The Shop tab SHALL take a photo, identify it with Claude through `/api/identify`, and show a clear verdict: "You own this" (or how many copies), or "Not in your collection", with the identified artist, album and year. It SHALL also say when the record is on the wish list, and point out confidence below high.

#### Scenario: Owned
- **WHEN** the collector photographs a record they own
- **THEN** the verdict reads "You own this" in green

#### Scenario: On the wish list
- **WHEN** the photographed record is on the wish list and not owned
- **THEN** the verdict reads "Not in your collection" and "It's on your wish list!"

### Requirement: Next steps
After a verdict the collector SHALL be able to scan another record, or add this one to the collection (or add another copy) through the review form, with their photo as the cover.

#### Scenario: Buy it
- **WHEN** the collector chooses "Add to collection"
- **THEN** the review form opens filled from the scan

### Requirement: Empty collection warning
When the collection is empty, the Shop tab SHALL warn that every record will look new.

#### Scenario: New user in a shop
- **WHEN** the collector opens Shop with no records
- **THEN** a warning suggests adding records first
