# Spec Delta

## Purpose

Defines how the owner can ask Claude about their records through a custom connector, what Claude can look up, and how the data stays private to the owner.

## ADDED Requirements

### Requirement: Only the owner can connect
The connector SHALL require Microsoft sign-in and SHALL accept only the owner's own Microsoft account, signed in through the client registered for Claude. An invitation to the site SHALL NOT give access to the connector.

#### Scenario: Owner connects
- **WHEN** the owner adds the connector in Claude and signs in with their Microsoft account
- **THEN** Claude shows the connector as connected and can list its tools

#### Scenario: No sign-in
- **WHEN** a request without a valid token reaches the connector address
- **THEN** it answers 401 with a pointer to its sign-in details, and no tool runs

#### Scenario: Someone else signs in
- **WHEN** a different Microsoft account, including one invited to the site, presents a token
- **THEN** the request is refused and no collection data is returned

#### Scenario: Token from another application
- **WHEN** the owner's account presents a token issued to a client other than the one registered for Claude
- **THEN** the request is refused

### Requirement: Closed until sign-in is set up
The connector's code SHALL NOT be published while the Function App would accept requests without sign-in.

#### Scenario: Publishing too early
- **WHEN** the publish script runs before sign-in has been set up
- **THEN** it publishes nothing and names the script to run first

### Requirement: Read-only access
The connector SHALL offer only tools that read. The identity it runs as SHALL be able to read the records and wish list tables and SHALL NOT be able to change them or read covers or stored secrets.

#### Scenario: Asked to change something
- **WHEN** the owner asks Claude to add, edit or delete a record
- **THEN** no connector tool can do it and the collection is unchanged

#### Scenario: Write attempted with the server's identity
- **WHEN** a write to the records or wish list table is attempted as the server's identity
- **THEN** Azure refuses it

### Requirement: Search records
The connector SHALL let Claude search the collection, the wish list or both by text, artist, genre and year range. Each result SHALL say which list it is from and give artist, album, year, genre and notes. Text search SHALL match the fields the site's own search matches.

#### Scenario: Search by genre
- **WHEN** Claude searches the collection for genre "Jazz"
- **THEN** it gets the owner's jazz records and no wish list items

#### Scenario: Nothing found
- **WHEN** a search matches nothing
- **THEN** the answer is a total of 0 and an empty list, not an error

#### Scenario: Pressing details in notes
- **WHEN** a record's notes say "original Philips pressing" and Claude searches for "Philips"
- **THEN** that record is returned with its notes

### Requirement: Bounded search results
A search SHALL return at most 50 items, with the total number of matches and a way to get the next ones. Notes over 500 characters SHALL be shortened and marked as shortened when a search returns more than 5 items.

#### Scenario: Many matches
- **WHEN** a search matches 161 records
- **THEN** the answer holds at most 50 items, says the total is 161, and says how to get the next page

#### Scenario: Long notes in a small result
- **WHEN** a search returns 2 records with 2,000 characters of notes each
- **THEN** both sets of notes are returned in full

### Requirement: Check an album
The connector SHALL let Claude check an artist and album against both lists, using the same matching rules as the site, and SHALL return every matching owned copy and wish list item.

#### Scenario: Owned under a different spelling
- **WHEN** the collection holds "The Beatles – Abbey Road (Remastered)" and Claude checks "Beatles", "Abbey Road"
- **THEN** the answer says it is owned and includes that record

#### Scenario: Not owned but wished for
- **WHEN** an album is on the wish list and not in the collection
- **THEN** the answer says it is not owned and is on the wish list

### Requirement: Summarize the collection
The connector SHALL let Claude get the number of records, artists and wish list items, and record counts by genre, decade and most-collected artists.

#### Scenario: Collection size
- **WHEN** the owner asks Claude how many records they have
- **THEN** the number matches the count shown on the site

### Requirement: Clear failures
Invalid tool input SHALL get a short explanation Claude can act on. A storage failure SHALL get a general "couldn't read the collection" message without internal details.

#### Scenario: Bad year
- **WHEN** Claude searches with a year of "71"
- **THEN** the answer says years must be four digits

#### Scenario: Storage unavailable
- **WHEN** the tables can't be read
- **THEN** Claude is told the collection couldn't be read, not that it is empty

### Requirement: Logs hold no collection data
Logs SHALL NOT contain search text, record contents, notes, tokens or client secrets.

#### Scenario: After a search
- **WHEN** a search has run
- **THEN** the log shows the tool name, how long it took and the number of results, and none of the text searched for or returned
