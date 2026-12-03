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
