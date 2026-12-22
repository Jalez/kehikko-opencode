@UC-OPENCODE-4
@world:security
Feature: A conversation is placed only by the person or by Kehikot
  Only Kehikot's own server may find a conversation or file it under a space through the module, and it never takes
  one filed under another space. /kehikot-here believes only a conversation OpenCode says is running, in a
  project Kehikot holds. A conversation speaks only with its own key.

  Scenario: Only Kehikot may file a conversation through the module
    Given a conversation "Draft the docs" filed under no space
    When a caller with no pass from Kehikot asks the module to file "Draft the docs" under "Auth"
    Then it is refused as forbidden
    When another module asks the module to file "Draft the docs" under "Auth"
    Then it is refused as forbidden
    When a caller with a pass Kehikot did not mint asks the module to file "Draft the docs" under "Auth"
    Then it is refused as forbidden
    And "Draft the docs" is filed under no space
    When Kehikot asks the module to file "Draft the docs" under "Auth"
    Then "Draft the docs" is filed under "Auth"

  Scenario: Only Kehikot may ask which conversations worked on a change
    When a caller with no pass from Kehikot asks the module which conversations worked on a change
    Then it is refused as forbidden

  Scenario: Kehikot never takes a conversation filed under another space
    Given a conversation "Plan the login" filed under "Auth"
    When Kehikot asks the module to file "Plan the login" under "Docs"
    Then the module answers that it is elsewhere
    And "Plan the login" is filed under "Auth"

  Scenario: /kehikot-here refuses a conversation nothing has seen
    Given the person has "Auth" on screen
    And a conversation "Draft the docs" that OpenCode does not list, and no project has a record of
    When "Draft the docs" types /kehikot-here
    Then it is told: "does not list this conversation as running, and no Kehikot project has its record, so nothing was assigned"
    And "Draft the docs" is filed under no space

  Scenario: /kehikot-here refuses a conversation in a folder Kehikot does not hold
    Given the person has "Auth" on screen
    And OpenCode runs "Draft the docs" in the project
    When "Draft the docs" types /kehikot-here in a folder Kehikot does not hold as a project
    Then it is told: "which is not a project in Kehikot, so nothing was assigned"
    And "Draft the docs" is filed under no space

  Scenario: A conversation cannot send a message as another by giving its key
    Given "Plan the login" and "Draft the docs", two conversations the module launched in "Auth" and "Docs"
    When "Plan the login" sends a message giving the key of "Draft the docs"
    Then the message is sent as "Plan the login"
