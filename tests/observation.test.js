/**
 * Learning4Kids
 * Phase 1C + 1D observation integration tests.
 */

import test from "node:test";

import assert from "node:assert/strict";

import {
  ALL_SKILLS,
} from "../shared/skills.js";

import {
  calculateStatistics,
  scoreForSource,
  roundNumber,
} from "../shared/scoring.js";

import {
  OBSERVATION_VERSION,
  OBSERVATION_TYPES,
  LOG_HEADER,
  MAX_ACTIONS,
  MAX_NOTES_LENGTH,
  ObservationValidationError,
  isValidSessionDate,
  isValidSavedAt,
  asSheetText,
  hasObservation,
  prepareObservation,
  createObservationRow,
  observationSummary,
} from "../shared/observation.js";

/* ---------- Helpers ---------- */

function monthlyInput(overrides = {}) {
  return {
    source: "monthly",

    sessionDate: "2026-05-10",

    savedAt: "2026-05-10 15:30",

    type: "Match",

    skillId: "monthly.technical.passing",

    section: "Technical skills",

    skill: "Passing",

    taps: [0, 1, 2, 3],

    notes: "Good forward passes.",

    ...overrides,
  };
}

function weeklyInput(overrides = {}) {
  return {
    source: "weekly",

    sessionDate: "2026-05-10",

    savedAt: "2026-05-10 15:30",

    type: "Training",

    skillId: "weekly.decision-making",

    section: "Weekly",

    skill: "Decision-making",

    taps: [1, 2, 2, 3],

    notes: "Good decisions.",

    ...overrides,
  };
}

function observationRow(overrides = {}) {
  return createObservationRow(
    prepareObservation(
      monthlyInput(overrides)
    )
  );
}

function expectInvalid(input) {
  assert.throws(
    () => prepareObservation(input),

    (error) =>
      error instanceof ObservationValidationError &&
      error.status === 400
  );
}

/* ---------- Configuration ---------- */

test("Observation version exists", () => {
  assert.match(
    OBSERVATION_VERSION,
    /^\d+\.\d+\.\d+$/
  );
});

test("Action limit remains 2000", () => {
  assert.equal(MAX_ACTIONS, 2000);
});

test("Notes limit remains 5000 characters", () => {
  assert.equal(MAX_NOTES_LENGTH, 5000);
});

test("Weekly event types are preserved", () => {
  assert.deepEqual(
    OBSERVATION_TYPES.weekly,

    [
      "Training",
      "Match",
      "Freeplay",
    ]
  );
});

test("Monthly event types are preserved", () => {
  assert.deepEqual(
    OBSERVATION_TYPES.monthly,

    [
      "Match",
      "Training",
      "Free play",
    ]
  );
});

/* ---------- Date validation ---------- */

test("Valid session dates are accepted", () => {
  assert.equal(
    isValidSessionDate("2026-01-01"),
    true
  );

  assert.equal(
    isValidSessionDate("2026-12-31"),
    true
  );
});

test("Valid leap days are accepted", () => {
  assert.equal(
    isValidSessionDate("2024-02-29"),
    true
  );
});

test("Impossible dates are rejected", () => {
  for (const date of [
    "2025-02-29",
    "2026-02-30",
    "2026-04-31",
    "2026-13-01",
    "2026-00-01",
    "2026-01-00",
    "2026-01-32",
  ]) {
    assert.equal(
      isValidSessionDate(date),
      false,
      date
    );
  }
});

test("Malformed dates are rejected", () => {
  for (const date of [
    "",
    "01/01/2026",
    "2026-1-1",
    "2026-01",
    null,
    undefined,
    123,
  ]) {
    assert.equal(
      isValidSessionDate(date),
      false
    );
  }
});

test("Valid saved timestamps are accepted", () => {
  assert.equal(
    isValidSavedAt("2026-05-10 15:30"),
    true
  );

  assert.equal(
    isValidSavedAt("2026-05-10 23:59:59"),
    true
  );
});

test("Invalid saved timestamps are rejected", () => {
  for (const timestamp of [
    "2026-05-10 24:00",
    "2026-05-10 12:60",
    "2026-05-10 12:30:60",
    "2026-02-30 10:30",
    "invalid",
    null,
  ]) {
    assert.equal(
      isValidSavedAt(timestamp),
      false
    );
  }
});

/* ---------- Draft behavior ---------- */

test("An empty draft is not an observation", () => {
  assert.equal(
    hasObservation([], ""),
    false
  );
});

test("Whitespace-only notes are not observations", () => {
  assert.equal(
    hasObservation([], " \n   "),
    false
  );
});

test("Notes without actions are observations", () => {
  assert.equal(
    hasObservation([], "Good movement"),
    true
  );
});

test("A single zero-point action is an observation", () => {
  assert.equal(
    hasObservation([0], ""),
    true
  );
});

test("Missing notes do not invalidate actions", () => {
  assert.equal(
    hasObservation([3], undefined),
    true
  );
});

/* ---------- Observation validation ---------- */

test("Monthly observations are prepared correctly", () => {
  const observation = prepareObservation(
    monthlyInput()
  );

  assert.equal(
    observation.source,
    "monthly"
  );

  assert.equal(
    observation.skillId,
    "monthly.technical.passing"
  );

  assert.equal(
    observation.statistics.actions,
    4
  );

  assert.equal(
    observation.statistics.points,
    6
  );

  assert.equal(
    observation.statistics.percentage,
    50
  );

  assert.equal(
    observation.score,
    3
  );

  assert.equal(
    observation.notesOnly,
    false
  );
});

test("Weekly observations use the average score", () => {
  const observation = prepareObservation(
    weeklyInput()
  );

  assert.equal(
    observation.score,
    2
  );

  assert.equal(
    observation.statistics.average,
    2
  );

  assert.equal(
    observation.statistics.monthlyScore,
    4
  );
});

test("All 53 skills can create observations", () => {
  for (const skill of ALL_SKILLS) {
    const observation = prepareObservation({
      source: skill.source,

      skillId: skill.id,

      sessionDate: "2026-05-10",

      taps: [0, 1, 2, 3],
    });

    assert.equal(
      observation.skill,
      skill,
      skill.id
    );

    assert.equal(
      observation.score,

      scoreForSource(
        skill.source,
        calculateStatistics([0, 1, 2, 3])
      ),

      skill.id
    );
  }
});

test("All 53 skills support notes-only observations", () => {
  for (const skill of ALL_SKILLS) {
    const observation = prepareObservation({
      source: skill.source,

      skillId: skill.id,

      sessionDate: "2026-05-10",

      taps: [],

      notes: "Observation without actions.",
    });

    const row = createObservationRow(
      observation
    );

    assert.equal(
      observation.score,
      null,
      skill.id
    );

    assert.equal(
      observation.notesOnly,
      true,
      skill.id
    );

    assert.equal(row[8], "");
    assert.equal(row[9], "");
    assert.equal(row[10], "");
    assert.equal(row[11], "");
  }
});

test("Old save request format remains supported", () => {
  const observation = prepareObservation({
    source: "monthly",

    sessionDate: "2026-05-10",

    section: "Technical skills",

    skill: "Passing",

    taps: [3, 2, 1],
  });

  assert.equal(
    observation.skillId,
    "monthly.technical.passing"
  );
});

test("Historical aliases resolve to canonical names", () => {
  const observation = prepareObservation({
    source: "monthly",

    sessionDate: "2026-05-10",

    section: "Medspiller",

    skill: "Positionering",

    taps: [3],
  });

  assert.equal(
    observation.skillId,
    "monthly.medspiller.support-position"
  );

  assert.equal(
    observation.skill.name,
    "Support position / Positionering"
  );
});

test("Legacy draft identifiers can resolve observations", () => {
  const observation = prepareObservation({
    source: "monthly",

    sessionDate: "2026-05-10",

    legacyId: "Technical skills · Passing",

    taps: [3],
  });

  assert.equal(
    observation.skillId,
    "monthly.technical.passing"
  );
});

test("Unknown stable skill IDs are rejected", () => {
  expectInvalid(
    monthlyInput({
      skillId: "monthly.unknown",
    })
  );
});

test("An unknown ID cannot fall back to a valid name", () => {
  expectInvalid(
    monthlyInput({
      skillId: "monthly.invalid",

      skill: "Passing",
    })
  );
});

test("Cross-source skill IDs are rejected", () => {
  expectInvalid(
    monthlyInput({
      skillId: "weekly.decision-making",
    })
  );
});

test("Incorrect sections are rejected", () => {
  expectInvalid(
    monthlyInput({
      section: "Mentality",
    })
  );
});

test("Mismatched ID and skill name are rejected", () => {
  expectInvalid(
    monthlyInput({
      skill: "Shooting",
    })
  );
});

test("Ambiguous historical skill names are rejected", () => {
  expectInvalid({
    source: "monthly",

    sessionDate: "2026-05-10",

    skill: "Scanning",

    taps: [3],
  });
});

test("Invalid assessment sources are rejected", () => {
  expectInvalid(
    monthlyInput({
      source: "daily",
    })
  );

  expectInvalid(
    monthlyInput({
      source: "constructor",
    })
  );
});

test("Missing session dates are rejected", () => {
  expectInvalid(
    monthlyInput({
      sessionDate: "",
    })
  );
});

test("Invalid calendar dates are rejected", () => {
  expectInvalid(
    monthlyInput({
      sessionDate: "2026-02-30",
    })
  );
});

test("Empty observations are rejected", () => {
  expectInvalid(
    monthlyInput({
      taps: [],

      notes: "",
    })
  );
});

test("Whitespace-only observations are rejected", () => {
  expectInvalid(
    monthlyInput({
      taps: [],

      notes: "   ",
    })
  );
});

test("Notes-only requests may omit taps", () => {
  const observation = prepareObservation(
    monthlyInput({
      taps: undefined,

      notes: "Good positioning.",
    })
  );

  assert.equal(
    observation.notesOnly,
    true
  );

  assert.equal(
    observation.statistics.actions,
    0
  );
});

test("Invalid action points are rejected", () => {
  for (const invalid of [
    -1,
    4,
    1.5,
    "3",
    null,
    undefined,
  ]) {
    expectInvalid(
      monthlyInput({
        taps: [0, invalid, 3],
      })
    );
  }
});

test("Non-array action data is rejected", () => {
  expectInvalid(
    monthlyInput({
      taps: "3 2 1",
    })
  );
});

test("Exactly 2000 actions are accepted", () => {
  const observation = prepareObservation(
    monthlyInput({
      taps: Array(MAX_ACTIONS).fill(3),
    })
  );

  assert.equal(
    observation.statistics.actions,
    2000
  );

  assert.equal(
    observation.score,
    5
  );
});

test("More than 2000 actions are rejected", () => {
  expectInvalid(
    monthlyInput({
      taps: Array(MAX_ACTIONS + 1).fill(3),
    })
  );
});

test("Exactly 5000 note characters are accepted", () => {
  const observation = prepareObservation(
    monthlyInput({
      notes: "A".repeat(MAX_NOTES_LENGTH),
    })
  );

  assert.equal(
    observation.notes.length,
    MAX_NOTES_LENGTH
  );
});

test("Oversized notes are rejected rather than truncated", () => {
  expectInvalid(
    monthlyInput({
      notes: "A".repeat(MAX_NOTES_LENGTH + 1),
    })
  );
});

test("Non-text notes are rejected", () => {
  expectInvalid(
    monthlyInput({
      notes: {
        text: "Invalid",
      },
    })
  );
});

test("Invalid observation types are rejected", () => {
  expectInvalid(
    monthlyInput({
      type: 123,
    })
  );
});

test("Supplied browser scores are ignored", () => {
  const observation = prepareObservation(
    monthlyInput({
      taps: [0, 0, 0],

      score: 5,

      points: 999,

      percentage: 100,

      statistics: {
        average: 3,
      },
    })
  );

  assert.equal(
    observation.score,
    1
  );

  assert.equal(
    observation.statistics.points,
    0
  );

  assert.equal(
    observation.statistics.percentage,
    0
  );
});

test("Observation preparation copies the action array", () => {
  const input = monthlyInput();

  const observation = prepareObservation(
    input
  );

  input.taps.push(3);

  assert.equal(
    observation.taps.length,
    4
  );
});

/* ---------- Spreadsheet compatibility ---------- */

test("The original spreadsheet header is preserved", () => {
  assert.deepEqual(
    LOG_HEADER,

    [
      "Saved at",
      "Session date",
      "Type",
      "Section",
      "Skill",
      "Actions",
      "Points",
      "Max points",
      "Percentage",
      "Score",
      "Average (0–3)",
      "Variation (SD)",
      "0s",
      "1s",
      "2s",
      "3s",
      "Taps",
      "Notes",
    ]
  );
});

test("The spreadsheet header is immutable", () => {
  assert.ok(
    Object.isFrozen(LOG_HEADER)
  );
});

test("Every observation contains exactly 18 spreadsheet columns", () => {
  for (const skill of ALL_SKILLS) {
    const observation = prepareObservation({
      source: skill.source,

      skillId: skill.id,

      sessionDate: "2026-05-10",

      taps: [0, 1, 2, 3],
    });

    const row = createObservationRow(
      observation
    );

    assert.equal(
      row.length,
      LOG_HEADER.length,
      skill.id
    );

    assert.equal(
      row.length,
      18
    );
  }
});

test("Monthly rows preserve original field positions", () => {
  const row = observationRow();

  assert.deepEqual(
    row,

    [
      "2026-05-10 15:30",

      "2026-05-10",

      "'Match",

      "'Technical skills",

      "'Passing",

      4,

      6,

      12,

      50,

      3,

      1.5,

      1.12,

      1,

      1,

      1,

      1,

      "'0 1 2 3",

      "'Good forward passes.",
    ]
  );
});

test("Weekly rows preserve weekly average scores", () => {
  const observation = prepareObservation(
    weeklyInput()
  );

  const row = createObservationRow(
    observation
  );

  assert.equal(row[9], 2);

  assert.equal(row[10], 2);

  assert.equal(row[8], 66.7);
});

test("Weekly scores are rounded to two decimals", () => {
  const observation = prepareObservation(
    weeklyInput({
      taps: [0, 1, 1],
    })
  );

  const row = createObservationRow(
    observation
  );

  assert.equal(row[9], 0.67);

  assert.equal(row[10], 0.67);
});

test("Monthly score uses raw percentage before rounding", () => {
  const taps = [
    ...Array(1199).fill(3),

    ...Array(300).fill(0),
  ];

  const observation = prepareObservation(
    monthlyInput({
      taps,
    })
  );

  const row = createObservationRow(
    observation
  );

  assert.ok(
    observation.statistics.percentage < 80
  );

  assert.equal(
    observation.score,
    4
  );

  assert.equal(
    row[9],
    4
  );
});

test("Notes-only observations retain blank scoring fields", () => {
  const row = observationRow({
    taps: [],

    notes: "Good communication.",
  });

  assert.equal(row[5], 0);

  assert.equal(row[6], 0);

  assert.equal(row[7], 0);

  assert.equal(row[8], "");

  assert.equal(row[9], "");

  assert.equal(row[10], "");

  assert.equal(row[11], "");

  assert.deepEqual(
    row.slice(12, 16),
    [0, 0, 0, 0]
  );

  assert.equal(row[16], "");

  assert.equal(
    row[17],
    "'Good communication."
  );
});

test("Observed zero actions are not treated as missing scores", () => {
  const row = observationRow({
    taps: [0, 0, 0],

    notes: "",
  });

  assert.equal(row[5], 3);

  assert.equal(row[6], 0);

  assert.equal(row[7], 9);

  assert.equal(row[8], 0);

  assert.equal(row[9], 1);

  assert.equal(row[10], 0);

  assert.equal(row[11], 0);

  assert.equal(row[12], 3);
});

test("Weekly zero-point scores remain numeric zero", () => {
  const observation = prepareObservation(
    weeklyInput({
      taps: [0],
    })
  );

  const row = createObservationRow(
    observation
  );

  assert.equal(row[9], 0);

  assert.equal(row[10], 0);
});

test("Action count columns preserve order 0, 1, 2, 3", () => {
  const row = observationRow({
    taps: [
      0,
      1, 1,
      2, 2, 2,
      3, 3, 3, 3,
    ],
  });

  assert.deepEqual(
    row.slice(12, 16),

    [1, 2, 3, 4]
  );
});

test("Action sequence is preserved as text", () => {
  const row = observationRow({
    taps: [3, 0, 2, 1, 3],
  });

  assert.equal(
    row[16],
    "'3 0 2 1 3"
  );
});

test("All 2000 actions fit in the taps column", () => {
  const taps = Array.from(
    {
      length: MAX_ACTIONS,
    },

    (_, index) => index % 4
  );

  const row = observationRow({
    taps,
  });

  assert.equal(
    row[16],
    "'" + taps.join(" ")
  );
});

test("Spreadsheet text preserves Danish characters", () => {
  assert.equal(
    asSheetText("Bevægelse og Støttespiller"),

    "'Bevægelse og Støttespiller"
  );
});

test("Spreadsheet text cannot become a formula", () => {
  assert.equal(
    asSheetText("=1+1"),

    "'=1+1"
  );

  assert.equal(
    asSheetText("  =SUM(A1:A10)  "),

    "'=SUM(A1:A10)"
  );
});

test("Empty spreadsheet text remains blank", () => {
  assert.equal(
    asSheetText(""),
    ""
  );

  assert.equal(
    asSheetText(null),
    ""
  );

  assert.equal(
    asSheetText("   "),
    ""
  );
});

test("Original section and guide skill names are written", () => {
  const observation = prepareObservation({
    source: "monthly",

    sessionDate: "2026-05-10",

    skillId: "monthly.technical.first-touch",

    taps: [3],
  });

  const row = createObservationRow(
    observation
  );

  assert.equal(
    row[3],
    "'Technical skills"
  );

  assert.equal(
    row[4],
    "'First touch / ball control"
  );
});

/* ---------- Save summaries ---------- */

test("Monthly summary shows percentage and rating", () => {
  const observation = prepareObservation(
    monthlyInput()
  );

  assert.equal(
    observationSummary(observation),

    "4 actions · 50.0% · score 3/5"
  );
});

test("Weekly summary shows average", () => {
  const observation = prepareObservation(
    weeklyInput()
  );

  assert.equal(
    observationSummary(observation),

    "4 actions · 66.7% · average 2/3"
  );
});

test("Notes-only summary contains no artificial score", () => {
  const observation = prepareObservation(
    monthlyInput({
      taps: [],

      notes: "Observation without actions.",
    })
  );

  assert.equal(
    observationSummary(observation),

    "Notes only · no score"
  );
});

/* ---------- Shared calculation integration ---------- */

test("Server row calculations match shared scoring statistics", () => {
  const taps = [
    0, 0, 0,

    1, 1, 1, 1, 1,

    2, 2, 2, 2, 2,
    2, 2, 2, 2, 2,

    3, 3, 3, 3, 3, 3,
    3, 3, 3, 3, 3, 3,
  ];

  const statistics = calculateStatistics(
    taps
  );

  const observation = prepareObservation(
    monthlyInput({
      taps,
    })
  );

  const row = createObservationRow(
    observation
  );

  assert.deepEqual(
    observation.statistics,
    statistics
  );

  assert.equal(
    row[5],
    statistics.actions
  );

  assert.equal(
    row[6],
    statistics.points
  );

  assert.equal(
    row[7],
    statistics.maxPoints
  );

  assert.equal(
    row[8],
    roundNumber(statistics.percentage, 1)
  );

  assert.equal(
    row[9],
    statistics.monthlyScore
  );

  assert.equal(
    row[10],
    roundNumber(statistics.average, 2)
  );

  assert.equal(
    row[11],
    roundNumber(statistics.standardDeviation, 2)
  );

  assert.deepEqual(
    row.slice(12, 16),
    statistics.counts
  );
});