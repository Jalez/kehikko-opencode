Feature: Say when a conversation is out of usage

  @UC-OPENCODE-14
  Scenario: Only the conversation at its limit is out of usage, until the reset OpenCode names
    Given a new conversation works beside another one
    When OpenCode reports an account limit that resets in 2 hours
    Then only that conversation is out of usage, in its own space
    And it is still said when the Inbox list is full
    When the module restarts
    Then only that conversation is out of usage, in its own space
    When 2 hours pass
    Then no conversation is out of usage

  @UC-OPENCODE-14
  Scenario: A limit with no reset is tried again after fifteen minutes
    Given a new conversation works beside another one
    When OpenCode reports a free limit and says only when it retries
    And 14 minutes pass
    And OpenCode reports a free limit and says only when it retries
    Then only that conversation is out of usage, in its own space
    When the module restarts
    And 1 minutes pass
    Then no conversation is out of usage

  @UC-OPENCODE-14
  Scenario: The next answer ends the limit
    Given a new conversation works beside another one
    When a subagent of it reports an account limit that resets in 2 hours
    And the turn stops with no answer
    Then only that conversation is out of usage, in its own space
    When OpenCode answers
    Then no conversation is out of usage
    When the module restarts
    Then no conversation is out of usage

  @UC-OPENCODE-14
  Scenario: An ordinary retry is not a usage limit
    Given a new conversation works beside another one
    When OpenCode retries because the provider is overloaded or its rate limit is short
    Then no conversation is out of usage
