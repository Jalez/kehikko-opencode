Feature: Keep each decision until the person addresses it

  @UC-OPENCODE-13
  Scenario: Two identical questions survive an unrelated task and a wake
    Given OpenCode has asked the same question twice
    When I start another task and a report wakes the session
    Then both questions still need me
    When I answer the first question from the Inbox
    Then only the second question needs me after restart
    When I reply to the second question by code in chat
    Then both answers are recorded against their own questions
    And neither question reopens when its closure notice expires

  @UC-OPENCODE-13
  Scenario: Only the person can retire an earlier question
    Given OpenCode has asked the same question twice
    When I confirm the second question replaces the first and cancel the second
    Then the record shows the replacement and cancellation

  @UC-OPENCODE-13
  Scenario: A question sent through the agent door keeps its choices
    Given OpenCode has asked the same question twice
    When I answer a third question by choosing a saved Inbox option after restart
    Then both questions still need me

  @UC-OPENCODE-13
  Scenario: A legacy question keeps its choices and identity
    Given a legacy question with choices is followed by an identical question
    Then both questions still need me
    When I answer the first question from the Inbox
    Then only the second question needs me after restart
