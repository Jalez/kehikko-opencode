@world:program
Feature: Work with OpenCode

  Scenario: Start and resume the selected conversation
    Given a new OpenCode conversation
    When I start Auth
    Then the initial launch uses the OpenCode start arguments
    When I reopen the recorded conversation
    Then the launch selects its exact session

  Scenario: Prepare without changing the project
    Given a new OpenCode conversation
    When the host requests a read-only launch
    Then the launch uses the OpenCode read-only controls

  Scenario: Follow the turn through a request for help
    Given a new OpenCode conversation
    When OpenCode reports activity, a request and the end of the turn
    Then the conversation works, needs me and finishes in order

  Scenario: Read the invocation rule for a manual skill
    Given a module offers a manual skill
    When the session notes list it
    Then I see the command and who may invoke it

  Scenario: Recognise an active terminal without following a session in its brief
    Given a new OpenCode conversation
    When OpenCode resumes with a prompt mentioning another session
    Then only the resumed conversation is running

  Scenario: Choose another conversation and control context
    Given the introduction is open beside a build conversation
    When I inspect the conversation menu
    Then I can switch, start or disconnect and inspect the notes
    And I can compact while clearing requires confirmation

  Scenario: Connect an unplaced conversation
    Given a new conversation, not connected yet
    When I inspect the footer
    Then the footer offers copy-here

  Scenario: Recover after the project moves
    Given the session ended, its folder renamed
    When I inspect the footer
    Then the footer offers restart-moved and dismiss-moved and resume

  Scenario: Inspect a failed installation and retry
    Given nothing connected, the program missing
    When I inspect the footer
    Then the footer offers install-log and try-again

  Scenario: Apply the project model and agent
    Given a provider and model selected for the project
    When I select the build agent
    Then both choices reach OpenCode

  Scenario: Ask before editing or running commands
    Given I choose to be asked first
    When OpenCode prepares its session permissions
    Then edits and shell commands ask for permission

  Scenario: Read the meter after a cached response
    Given the plugin reports a hundred thousand token window
    When the response includes cached and fresh tokens
    Then the context meter shows twenty percent
