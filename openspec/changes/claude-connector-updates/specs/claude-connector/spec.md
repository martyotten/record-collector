# Spec Delta

## ADDED Requirements

### Requirement: Limited changes
The connector SHALL be able to add and edit records and wish list items, and SHALL NOT be able to delete a record or change or delete a stored cover. It SHALL remove a wish list item only as part of moving it to the collection. Azure SHALL enforce the limits on deleting records and covers, whatever the connector's code does.

#### Scenario: Asked to delete a record
- **WHEN** the owner asks Claude to delete a record
- **THEN** no connector tool can do it and the collection is unchanged

#### Scenario: Asked to remove a wish list item
- **WHEN** the owner asks Claude to take an item off the wish list without buying it
- **THEN** no connector tool can do it and the wish list is unchanged

#### Scenario: Delete attempted with the server's identity
- **WHEN** a delete on the records table or the covers is attempted as the server's identity
- **THEN** Azure refuses it

#### Scenario: Secrets
- **WHEN** the server's identity tries to read the Key Vault
- **THEN** Azure refuses it

### Requirement: Approval before each change
Every tool that changes something SHALL be separate from the tools that only read, SHALL change one album per call, and SHALL be set in Claude to ask the owner before running it. Its description SHALL say that it changes the owner's data. The setup steps SHALL make this setting a required step, because Azure can't label the tools. The request the owner approves SHALL name the artist and album, not only an internal id.

#### Scenario: Adding an album
- **WHEN** Claude is about to add an album
- **THEN** the owner is asked first and can see the list, artist, album, year, genre and notes that will be saved

#### Scenario: Owner declines
- **WHEN** the owner declines
- **THEN** nothing is changed

#### Scenario: Several albums
- **WHEN** the owner names five albums to add
- **THEN** each is a separate change with its own approval, and one that is refused doesn't affect the others

#### Scenario: Looking something up
- **WHEN** Claude searches the collection or looks up an album's details
- **THEN** nothing is changed

### Requirement: Look up album details
The connector SHALL let Claude look up an artist and album in MusicBrainz and get its spelling, year and genre, along with any matching records and wish list items. The look-up SHALL save nothing.

#### Scenario: Found
- **WHEN** Claude looks up "nina simone", "pastel blues"
- **THEN** it gets "Nina Simone", "Pastel Blues", the year and genre MusicBrainz has, and whether the owner has it on either list

#### Scenario: Not found
- **WHEN** MusicBrainz has no match
- **THEN** the answer says so, and the album can still be added with the owner's own details

#### Scenario: MusicBrainz is down
- **WHEN** MusicBrainz doesn't answer
- **THEN** the answer says the look-up failed, which is different from finding no match, and still reports matches on the owner's lists

### Requirement: Add an album
The connector SHALL let Claude add an album to the collection or the wish list with artist and album (required), year, genre and notes, under the same limits and checks as the site. It SHALL save exactly the details it was given, and SHALL NOT fill in a missing one without saying so beforehand. The answer SHALL give the saved item.

#### Scenario: Add to the wish list
- **WHEN** Claude adds "Nina Simone – Pastel Blues", 1965, Jazz, to the wish list and the owner approves
- **THEN** the item is on the wish list on the site with those details

#### Scenario: Year unknown
- **WHEN** an album is added without a year
- **THEN** it is saved with the year blank and the answer shows that it is blank

#### Scenario: Bad year
- **WHEN** Claude adds an album with year "71"
- **THEN** nothing is saved and the answer says years must be four digits

### Requirement: Cover for an added album
When it adds an album, the connector SHALL save the first cover for that album title that can be downloaded from the sources and hosts the site allows, and SHALL say whether it did. A missing cover SHALL NOT stop the album from being saved.

#### Scenario: Cover found
- **WHEN** an added album has a cover online
- **THEN** the site shows that cover, and the owner can change it there

#### Scenario: Only another album's cover
- **WHEN** the only covers found are for other albums by the same artist
- **THEN** none is saved

#### Scenario: No cover
- **WHEN** no cover is found or none downloads in time
- **THEN** the album is saved without one and the answer says so

### Requirement: Stop before a duplicate
Using the site's matching rules, adding to the collection SHALL stop if the album is already owned, and adding to the wish list SHALL stop if it is owned or already listed. The answer SHALL say nothing was saved and show each match. It SHALL be added only when Claude calls again saying the owner wants a duplicate.

#### Scenario: Already owned
- **WHEN** the collection holds "The Beatles – Abbey Road (Remastered)" and Claude adds "Beatles", "Abbey Road"
- **THEN** nothing is saved and the answer shows the owned record

#### Scenario: Second copy wanted
- **WHEN** the owner then says they want a second copy and approves
- **THEN** a second record is saved and the first is unchanged

### Requirement: Bought from the wish list
Adding an album to the collection when it is on the wish list SHALL stop, show the wish list item, and point to moving it instead, unless the owner has asked for a separate record.

#### Scenario: Buying a wished album
- **WHEN** Claude adds "Pastel Blues" to the collection and it is on the wish list
- **THEN** nothing is saved, and the answer shows the wish list item and says to move it

### Requirement: Move to the collection
The connector SHALL let Claude move a wish list item to the collection as a record with the same artist, album, year, genre, notes and cover, and then take the item off the wish list. If the album is already owned it SHALL stop and show the match, moving the item only when told the owner wants another copy. A failure partway SHALL NOT lose the album.

#### Scenario: Move
- **WHEN** Claude moves "Nina Simone – Pastel Blues" and the owner approves
- **THEN** the site shows it in the collection with its details and cover, and no longer on the wish list

#### Scenario: Already owned
- **WHEN** the owner already has the album
- **THEN** nothing is moved and the answer shows the owned record

#### Scenario: Removal fails
- **WHEN** the record is saved but the wish list item can't be removed
- **THEN** the answer says it was added and is still on the wish list, to be removed on the site

#### Scenario: Cover can't be copied
- **WHEN** the item's cover can't be read or saved
- **THEN** nothing is moved and the answer says so

### Requirement: Edit details
The connector SHALL let Claude change the artist, album, year, genre and notes of one record or wish list item, under the same limits and checks as the site. Fields not mentioned, and the cover, SHALL stay as they are. A blank value SHALL count as not mentioned, so clearing a field takes an explicit request. The answer SHALL give the old and new value of each changed field.

#### Scenario: Fix the year
- **WHEN** Claude changes a record's year from 1966 to 1965
- **THEN** only the year changes and the answer gives both values

#### Scenario: Clear the genre
- **WHEN** the owner asks for the genre to be cleared
- **THEN** it is blank and the answer gives the old genre

#### Scenario: Blank sent by mistake
- **WHEN** an edit gives a new year and an empty genre
- **THEN** the year changes and the genre is kept

### Requirement: Notes are added to, not replaced
Text added to notes SHALL go on a new line after the existing notes. The connector SHALL replace notes only when that is asked for explicitly. If the result would be over the limit for notes, nothing SHALL be saved.

#### Scenario: Add a note
- **WHEN** the notes say "original Philips pressing" and Claude adds "sleeve is torn"
- **THEN** the notes hold both, with the old text first

#### Scenario: Too long
- **WHEN** adding the text would take the notes past 4,000 characters
- **THEN** the notes are unchanged and the answer gives the limit

### Requirement: Edits that create a duplicate
When an edit changes the artist or album so that it matches another item, the connector SHALL stop and show the match, and SHALL save only when told the owner wants it anyway. A record is compared with the collection, and a wish list item with both lists.

#### Scenario: Renamed to match another record
- **WHEN** an edit would make "Kind of Blues" into "Kind of Blue" and the owner has another copy of that
- **THEN** nothing is saved and the answer shows the other record

#### Scenario: Unrelated edit to a second copy
- **WHEN** the owner has two copies and edits the notes of one
- **THEN** it is saved without a duplicate warning

### Requirement: Only the item that was meant
A move or edit SHALL name one item by its id together with its current artist and album, and SHALL change nothing if they don't belong together. The connector SHALL NOT choose between several matches. It SHALL NOT overwrite a change made elsewhere since it read the item.

#### Scenario: Two copies
- **WHEN** the owner asks to edit an album they have two copies of
- **THEN** Claude can see both, with details that tell them apart, and the connector offers no way to edit "whichever matches"

#### Scenario: Wrong id
- **WHEN** an edit gives the id of one record and the name of another
- **THEN** nothing is changed and the answer says they don't match

#### Scenario: Item is gone
- **WHEN** the item was deleted on the site
- **THEN** nothing is changed and the answer says it no longer exists

#### Scenario: Changed at the same time
- **WHEN** the item is saved on the site while Claude's edit is running
- **THEN** the site's change is kept and the answer says to read the item again and retry

### Requirement: Clear answers about failed changes
When a change fails, the answer SHALL say whether anything was saved. If that can't be known, it SHALL say to check before trying again. It SHALL NOT include internal details.

#### Scenario: Storage refuses the change
- **WHEN** Azure refuses a change
- **THEN** the answer says nothing was saved and that it is a problem with the server

#### Scenario: Connection lost
- **WHEN** the connection to storage drops during a save
- **THEN** the answer says it may or may not have been saved and to check first

## MODIFIED Requirements

### Requirement: Search records
The connector SHALL let Claude search the collection, the wish list or both by text, artist, genre and year range. Each result SHALL say which list it is from and give an id for moving or editing it, artist, album, year, genre and notes. Text search SHALL match the fields the site's own search matches.

#### Scenario: Search by genre
- **WHEN** Claude searches the collection for genre "Jazz"
- **THEN** it gets the owner's jazz records and no wish list items

#### Scenario: Nothing found
- **WHEN** a search matches nothing
- **THEN** the answer is a total of 0 and an empty list, not an error

#### Scenario: Pressing details in notes
- **WHEN** a record's notes say "original Philips pressing" and Claude searches for "Philips"
- **THEN** that record is returned with its notes

#### Scenario: Two copies
- **WHEN** a search finds two copies of one album
- **THEN** both are returned, each with its own id

### Requirement: Check an album
The connector SHALL let Claude check an artist and album against both lists, using the same matching rules as the site, and SHALL return every matching owned copy and wish list item, each with an id for moving or editing it.

#### Scenario: Owned under a different spelling
- **WHEN** the collection holds "The Beatles – Abbey Road (Remastered)" and Claude checks "Beatles", "Abbey Road"
- **THEN** the answer says it is owned and includes that record

#### Scenario: Not owned but wished for
- **WHEN** an album is on the wish list and not in the collection
- **THEN** the answer says it is not owned and is on the wish list

### Requirement: Logs hold no collection data
Logs SHALL NOT contain search text, record contents, notes, ids of records, tokens or client secrets.

#### Scenario: After a search
- **WHEN** a search has run
- **THEN** the log shows the tool name, how long it took and the number of results, and none of the text searched for or returned

#### Scenario: After a change
- **WHEN** an add, move or edit has run
- **THEN** the log shows the tool name, how long it took and whether it saved, stopped or failed, and nothing about the album

## REMOVED Requirements

### Requirement: Read-only access
**Reason**: The owner wants to update records from Claude.
**Migration**: Replaced by "Limited changes" and "Approval before each change". The connector still can't delete records or read secrets.
