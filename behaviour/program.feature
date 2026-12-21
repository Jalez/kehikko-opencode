@world:program
Feature: Work with OpenCode

  @UC-OPENCODE-6
  Scenario: Start and resume the selected conversation
    Given a new OpenCode conversation
    When I start Auth
    Then the initial launch uses the OpenCode start arguments
    When I reopen the recorded conversation
    Then the launch selects its exact session

  @UC-OPENCODE-6
  Scenario: Prepare without changing the project
    Given a new OpenCode conversation
    When the host requests a read-only launch
    Then the launch uses the OpenCode read-only controls

  @UC-OPENCODE-7
  Scenario: Follow the turn through a request for help
    Given a new OpenCode conversation
    When OpenCode reports activity, a request and the end of the turn
    Then the conversation works, needs me and finishes in order

  @UC-OPENCODE-9
  Scenario: Read the invocation rule for a manual skill
    Given a module offers a manual skill
    When the session notes list it
    Then I see the command and who may invoke it

  @UC-OPENCODE-7
  Scenario: Recognise an active terminal without following a session in its brief
    Given a new OpenCode conversation
    When OpenCode resumes with a prompt mentioning another session
    Then only the resumed conversation is running

  @UC-OPENCODE-10
  Scenario: Choose another conversation and control context
    Given the introduction is open beside a build conversation
    When I inspect the conversation menu
    Then I can switch, start or disconnect and inspect the notes
    And I can compact while clearing requires confirmation

  @UC-OPENCODE-11
  Scenario: Connect an unplaced conversation
    Given a new conversation, not connected yet
    When I inspect the footer
    Then the footer offers copy-here

  @UC-OPENCODE-11
  Scenario: Recover after the project moves
    Given the session ended, its folder renamed
    When I inspect the footer
    Then the footer offers restart-moved and dismiss-moved and resume

  @UC-OPENCODE-12
  Scenario: Inspect a failed installation and retry
    Given nothing connected, the program missing
    When I inspect the footer
    Then the footer offers install-log and try-again

  @UC-OPENCODE-8
  Scenario: Apply the project model and agent
    Given a provider and model selected for the project
    When I select the build agent
    Then both choices reach OpenCode

  @UC-OPENCODE-8
  Scenario: Ask before editing or running commands
    Given I choose to be asked first
    When OpenCode prepares its session permissions
    Then edits and shell commands ask for permission

  @UC-OPENCODE-10
  Scenario: Read the meter after a cached response
    Given the plugin reports a hundred thousand token window
    When the response includes cached and fresh tokens
    Then the context meter shows twenty percent
