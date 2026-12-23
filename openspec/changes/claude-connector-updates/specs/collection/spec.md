# Spec Delta

## ADDED Requirements

### Requirement: Reload on return
When the collector returns to the site's browser tab, the site SHALL reload the collection and wish list, so changes made elsewhere appear. It SHALL NOT reload while a form is in use in the tab being shown, and SHALL always keep what was entered in a form. The current tab, search, filter, sorting and opened artist rows SHALL stay as they were. If the reload fails, the lists already shown SHALL stay.

#### Scenario: Album added from Claude
- **WHEN** the collector adds an album through Claude and returns to the site's tab
- **THEN** the album and the new record count appear without refreshing the page

#### Scenario: In the middle of a form
- **WHEN** the collector returns to the tab with the edit dialog or an unsaved review form open, or with text typed in an add form
- **THEN** nothing reloads and what they entered is kept

#### Scenario: A form left in another tab
- **WHEN** the collector left an unsaved form in the Scan tab, went to the Collection tab, and returns to the site
- **THEN** the lists reload and the form keeps what they entered

#### Scenario: Offline
- **WHEN** the reload fails
- **THEN** the lists stay as they were, with no error in the way

#### Scenario: Save during a reload
- **WHEN** the collector saves, moves or removes something while a reload is under way
- **THEN** the older reloaded list doesn't undo what they see
