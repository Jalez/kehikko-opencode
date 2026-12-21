@UC-OPENCODE-2
@world:security
Feature: A module's edit guard holds a conversation's edits
  A module on the kehikko may refuse edits in a main checkout. The session's plugin asks the module before every
  edit OpenCode makes (edit, write, patch), and OpenCode's tool fails with that module's words for one in the
  project's main checkout; edits in a worktree, or outside any checkout, go through.

  Background:
    Given the project is a git repository with a worktree "fix-login"
    And a module on the kehikko refuses edits in a main checkout: "Work in a worktree: git worktree add"
    And the module started "Fix the login" in "Auth"

  Scenario: An edit in the project's main checkout is refused with the module's words
    When "Fix the login" uses edit on "src/a.ts" in the main checkout
    Then the edit is refused: "Work in a worktree: git worktree add"
    When "Fix the login" uses write on "src/a.ts" by a path relative to the main checkout
    Then the edit is refused: "Work in a worktree: git worktree add"
    When "Fix the login" uses patch on "notes.md" in the main checkout
    Then the edit is refused: "Work in a worktree: git worktree add"

  Scenario: Edits in a worktree, or outside any checkout, go through
    When "Fix the login" uses edit on "src/a.ts" in the worktree "fix-login"
    Then the edit goes through
    When "Fix the login" uses write on "note.md" outside any checkout
    Then the edit goes through
