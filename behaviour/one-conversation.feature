@UC-OPENCODE-1
Feature: One conversation per space
  Opening a space opens its one conversation, and never another.
  Runs Root starts in a space leave it by themselves once they end done.
  Any other conversation the space holds is said in the Inbox, and has a Delete that asks once.

  Scenario: A historical task leaves the current personal conversation available
    Given the space "Auth" whose own conversation is "Plan the login"
    And Root started a run "Fix the tests" in "Auth"
    When the person opens "Auth"
    Then "Plan the login" is on screen
    And "Auth" lists "Plan the login" and "Fix the tests"

  Scenario: A legacy last open cannot decide ownership
    Given the space "Auth" whose own conversation is "Plan the login"
    And "Draft the docs" was connected to "Auth" from elsewhere
    And an older release left "Draft the docs" as the last open in "Auth"
    When the person opens "Auth"
    Then "Choose a conversation" is on screen

  Scenario: A run that ends done leaves the space by itself, and is not said in the Inbox
    Given the space "Auth" whose own conversation is "Plan the login"
    And Root started a run "Fix the tests" in "Auth"
    And "Fix the tests" is working
    Then "Auth" lists "Plan the login" and "Fix the tests"
    When "Fix the tests" ends its turn done
    And the module writes its record
    Then "Auth" lists only "Plan the login"
    And no Inbox item says "Auth" has other conversations
    And the program still has "Fix the tests"

  Scenario: A run waiting for the person stays until it is answered
    Given the space "Auth" whose own conversation is "Plan the login"
    And Root started a run "Fix the tests" in "Auth"
    When "Fix the tests" ends its turn waiting for the person
    And the module writes its record
    Then "Auth" lists "Plan the login" and "Fix the tests"

  Scenario: Another conversation of the space is said in the Inbox, and deleted after one question
    Given the space "Auth" whose own conversation is "Plan the login"
    And "Draft the docs" was connected to "Auth" from elsewhere
    Then the Inbox says "Auth has 1 other conversation besides its own"
    And the item names "Draft the docs" as "idle"
    When the person presses Delete beside "Draft the docs" in "Auth"
    Then they are asked once, with what is lost: "Delete “Draft the docs”? It leaves this space"
    And "Auth" lists "Plan the login" and "Draft the docs"
    When they confirm Delete for "Draft the docs" in "Auth"
    Then they are told it was deleted
    And they are told "Left on disk"
    And "Auth" lists only "Plan the login"
    And no Inbox item says "Auth" has other conversations

  Scenario: Delete is refused while the conversation is working
    Given the space "Auth" whose own conversation is "Plan the login"
    And "Draft the docs" was connected to "Auth" from elsewhere
    And "Draft the docs" is working
    When the person presses Delete beside "Draft the docs" in "Auth"
    Then Delete is refused: "is working"
    And "Auth" lists "Plan the login" and "Draft the docs"

  Scenario: Choosing one legacy chat preserves histories and rejects a stale choice
    Given the space "Auth" whose own conversation is "Plan the login"
    And "Draft the docs" was connected to "Auth" from elsewhere
    When the person keeps "Draft the docs" in "Auth"
    Then "Auth" lists only "Draft the docs"
    And the program still has "Plan the login"
    When the person opens "Auth"
    Then "Draft the docs" is on screen

  Scenario: Concurrent opens share a resume and a missing transcript never starts a fresh chat
    Given the space "Auth" whose own conversation is "Plan the login"
    When two windows reopen "Auth" together after a restart
    Then "Auth" lists only "Plan the login"

  Scenario: A multi-space history without an explicit home never receives sleeping delivery
    Given the space "Auth" whose own conversation is "Plan the login"
    When the person replaces the owner of "Auth" beside a multi-space history
    Then the program still has "Legacy"

  Scenario: Disconnect from a historical listing cannot detach a chat in another space
    Given the space "Auth" whose own conversation is "Plan the login"
    When an old window tries to disconnect the moved chat from "Auth"
    Then "Elsewhere" lists only "Plan the login"

  Scenario: A failed record write prevents a launch and a failed launch leaves the space free
    Given the space "Auth" whose own conversation is "Plan the login"
    When two windows retry "Docs" after a storage failure and a failed launch
    Then "Auth" lists only "Plan the login"

  Scenario: A real session id handoff is durable before another event can read the record
    Given the space "Auth" whose own conversation is "Original"
    When the program carries "Original" on as "Continued" in "Auth"
    Then "Auth" lists only "Continued"
    And the program still has "Original"

  Scenario: A real session id handoff cannot take a conversation from another space
    Given the space "Auth" whose own conversation is "Original"
    And the space "Docs" whose own conversation is "Existing"
    When the program tries to carry "Original" on as "Existing" across spaces
    Then "Auth" lists only "Original"
    And "Docs" lists only "Existing"

  Scenario: A terminal switch to another space cannot carry the original token
    Given the space "Auth" whose own conversation is "Original"
    And the space "Docs" whose own conversation is "Existing"
    When the terminal switches from "Original" to "Existing" without a handoff
    Then "Auth" lists only "Original"
    And "Docs" lists only "Existing"

  Scenario: Disconnect a stale conversation after a failed restore without losing its history
    Given the space "Auth" whose own conversation is "Plan the login"
    When the person disconnects the stale conversation in "Auth"
    Then the program still has "Plan the login"
