@UC-OPENCODE-5
Feature: Disconnect and reconnect a conversation

  Scenario: Recover the same session after disconnecting it
    Given the space "Auth" whose own conversation is "Plan the login"
    When I disconnect the own conversation in Auth
    Then Auth has no owner and the disconnected session is kept
    And the program still has "Plan the login"
    When I reconnect the detached session as the own conversation
    And the person opens "Auth"
    Then "Plan the login" is on screen
