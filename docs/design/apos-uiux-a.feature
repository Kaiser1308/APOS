Feature: Read-only APOS attention and evidence
  The Human can find pending decisions and inspect the exact controller evidence.
  A green gate remains distinct from Human acceptance and recorded risks.

  Scenario: Inspect evidence and return to the same Goal
    Given a verified Goal awaits Human outcome and has a declared risk
    When I open that Goal from Needs you
    And inspect a package check and its delivery log
    And return to the check
    Then the same Goal and expanded check remain selected
    And a refused log never displays unverified content

  Scenario: Find a Goal and inspect its requirement source
    Given Goals held by Human, Lead and Done include an archived Goal
    When I filter Goals by holder and search for an outcome
    And inspect the matching Goal and its recorded source version
    And return to the filtered list
    Then my filter and search are preserved
    And the requirement plan and archived Goals remain accessible

  Scenario: Keep the current evidence when asynchronous reads overlap
    Given a previous Goal read is still pending
    When I open another Goal and read its evidence
    And the previous read finishes
    Then the current Goal evidence remains selected
    And a failed refresh labels last-good data as stale
    And incomplete journal data never produces a complete plan

  Scenario: Read continuous history after a latest-page refresh
    Given a Goal has more recorded events than one history page
    When new events arrive while I inspect its Overview
    And I open Timeline and load older events to the beginning
    Then every event is reachable without reopening the Goal
    And a page requested before the refresh cannot replace the current history window

  Scenario: Keep a source reader's original Goal return point
    Given I open a source document from a scrolled Goal
    When I read multiple source versions and return to the Goal
    Then the original Goal scroll and initiating source control are restored
    And a late response for a previous version cannot replace the selected version

  Scenario: Find an unreadable Goal requiring inspection
    Given the partial snapshot includes an unreadable Goal without a recorded holder
    When I find Goals in the Human attention group
    Then the unreadable Goal remains visible with its integrity failure
    And no holder or approval authority is invented for it
